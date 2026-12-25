import { Context, h } from 'koishi'
import { DeadlockClient, hasMatchResult } from './api'
import { Config } from './config'
import { DeadlockStorage, RoomRecord } from './database'
import { formatCustomRoomResult, splitMessage } from './format'
import { logRoom, roomErrorDetails, roomReference } from './room-diagnostics'
import { CopyList, NumberCopy } from './number-copy'
import { MatchMetadata } from './types'

const MAX_RESULT_WAIT = 3 * 60 * 60 * 1000
const MAX_MATCH_ID_WAIT = 30 * 60 * 1000
const RETRY_SEND_DELAY = 60 * 1000

export interface RoomResultPoller {
  poll(): Promise<void>
}

function roomSummary(room: RoomRecord) {
  return {
    partyCode: room.partyCode,
    status: room.status,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    expiresAt: room.expiresAt,
    matchId: room.matchId || undefined,
    region: room.region || undefined,
    regionCode: room.region || undefined,
    gameMode: room.gameMode,
    minRosterSize: room.minRosterSize,
    isPubliclyVisible: room.isPubliclyVisible,
    randomizeLanes: room.randomizeLanes,
  }
}

function playerAccountIds(metadata: MatchMetadata): number[] {
  const info = metadata.match_info ?? metadata
  const players = info.players ?? metadata.players
  if (!Array.isArray(players)) return []
  const ids = players
    .map(player => player.account_id)
    .filter((id): id is number => typeof id === 'number' && Number.isFinite(id))
  return [...new Set(ids)]
}

export function registerRoomResultPoller(
  ctx: Context,
  config: Config,
  client: DeadlockClient,
  storage: DeadlockStorage,
  copies: NumberCopy,
): RoomResultPoller {
  const interval = Math.max(100, config.roomResultPollInterval ?? 15000)
  const sendAttempts = new Map<string, number>()
  let timer: NodeJS.Timeout | undefined
  let running = false
  let disposed = false

  function findBot(room: RoomRecord) {
    if (!room.platform) return
    return ctx.bots.find(bot => bot.platform === room.platform && (!room.selfId || bot.selfId === room.selfId))
  }

  async function markFinished(room: RoomRecord) {
    const latest = await storage.getRoom(room.id)
    if (!latest || latest.status !== 'started') return
    await storage.saveRoom({ ...latest, status: 'finished', updatedAt: new Date() })
    sendAttempts.delete(room.id)
    logRoom(ctx, '记录结果已推送', { room: roomReference(room.lobbyId), status: 'finished' })
  }

  async function sendResult(bot: Context['bots'][number], room: RoomRecord, text: string) {
    const { channelId, guildId } = room
    if (!channelId) return
    const target = channelId
    const reference = roomReference(room.lobbyId)
    async function send(fragment: h.Fragment, mode: string, part: number, total: number) {
      const startedAt = Date.now()
      logRoom(ctx, '发送结果', { room: reference, mode, part, total })
      try {
        const ids = await bot.sendMessage(target, fragment, guildId || undefined)
        if (!ids.length) {
          const error = new Error('适配器没有返回消息 ID')
          throw Object.assign(error, { code: 'NO_MESSAGE_ID' })
        }
        logRoom(ctx, '发送接口已确认', {
          room: reference, mode, part, total, messageCount: ids.length, elapsedMs: Date.now() - startedAt,
        })
      } catch (error) {
        logRoom(ctx, '发送结果失败', {
          room: reference, mode, part, total, elapsedMs: Date.now() - startedAt, ...roomErrorDetails(error),
        }, 'warn')
        throw error
      }
    }
    const chunks = splitMessage(text, config.maxMessageLength, Infinity)
    const owner = room.ownerUserId
    if (!owner) {
      for (const [index, chunk] of chunks.entries()) {
        await send(chunk, 'text', index + 1, chunks.length)
      }
      return
    }

    if (room.platform === 'qq' && !room.isDirect) {
      try {
        const mention = `<qqbot-at-user id="${h.escape(owner, true)}" />`
        const markdown = h('qq:markdown', {}, h.text(`${mention}\n\n${text}`))
        await send(markdown, 'qq-markdown', 1, 1)
        return
      } catch {
        logRoom(ctx, 'QQ Markdown 未确认，改用文本', { room: reference }, 'warn')
      }
    }

    const fallbackMention = room.platform === 'qq' && !room.isDirect ? `@${owner}\n` : ''
    for (let index = 0; index < chunks.length; index += 1) {
      if (index === 0) {
        const fragment = fallbackMention
          ? `${fallbackMention}${chunks[index]}`
          : [h.at(owner), h.text(`\n${chunks[index]}`)]
        await send(fragment, fallbackMention ? 'text' : 'mention', index + 1, chunks.length)
      } else {
        await send(chunks[index], 'text', index + 1, chunks.length)
      }
    }
  }

  async function loadProfileNames(metadata: MatchMetadata, room: string | undefined): Promise<Map<number, string>> {
    const ids = playerAccountIds(metadata)
    if (!ids.length) return new Map()
    try {
      const profiles = await client.getProfiles(ids)
      return new Map(profiles.map(profile => [profile.account_id, profile.personaname]))
    } catch (error) {
      logRoom(ctx, '比赛玩家昵称暂不可用', { room, ...roomErrorDetails(error) })
      return new Map()
    }
  }

  async function pollRoom(room: RoomRecord) {
    if (disposed) return
    const reference = roomReference(room.lobbyId)
    const now = Date.now()
    const baseTime = room.updatedAt?.getTime?.() ?? room.createdAt.getTime()
    logRoom(ctx, '轮询房间', {
      room: reference, platform: room.platform, hasMatchId: Boolean(room.matchId), elapsedMs: now - baseTime,
    })
    if (now - baseTime > MAX_RESULT_WAIT) {
      logRoom(ctx, '等待比赛结果超时', { room: reference }, 'warn')
      const latest = await storage.getRoom(room.id)
      if (latest && latest.status === 'started') {
        await storage.saveRoom({ ...latest, status: 'expired', updatedAt: new Date() })
      }
      return
    }

    let current = room
    if (!current.matchId) {
      if (!/^\d+$/.test(current.lobbyId)) {
        logRoom(ctx, '房间 ID 格式无效，无法查询对局 ID', { room: reference }, 'warn')
        return
      }
      if (now - baseTime > MAX_MATCH_ID_WAIT) {
        logRoom(ctx, '等待对局 ID 超时', { room: reference }, 'warn')
        const latest = await storage.getRoom(room.id)
        if (latest && latest.status === 'started') {
          await storage.saveRoom({ ...latest, status: 'expired', updatedAt: new Date() })
        }
        return
      }
      try {
        const matchId = await client.getCustomMatchId(current.lobbyId)
        const latest = await storage.getRoom(current.id)
        if (!latest || latest.status !== 'started') return
        current = { ...latest, matchId: String(matchId), updatedAt: new Date() }
        await storage.saveRoom(current)
        sendAttempts.delete(current.id)
        logRoom(ctx, '已保存对局 ID', { room: reference })
      } catch (error) {
        logRoom(ctx, '对局 ID 暂不可用', { room: reference, ...roomErrorDetails(error) })
        return
      }
    }

    let metadata: MatchMetadata
    try {
      metadata = await client.getMatchMetadata(current.matchId, { requireResult: true, roomId: current.lobbyId })
    } catch (error) {
      logRoom(ctx, '比赛元数据暂不可用', { room: reference, ...roomErrorDetails(error) })
      return
    }
    if (!hasMatchResult(metadata)) {
      logRoom(ctx, '元数据尚无完整赛果', { room: reference, players: playerAccountIds(metadata).length })
      return
    }

    const lastAttempt = sendAttempts.get(current.id) ?? 0
    if (Date.now() - lastAttempt < RETRY_SEND_DELAY) {
      logRoom(ctx, '等待发送重试', { room: reference, retryInMs: RETRY_SEND_DELAY - (Date.now() - lastAttempt) })
      return
    }

    if (!current.channelId) {
      sendAttempts.set(current.id, Date.now())
      logRoom(ctx, '缺少原频道，无法发送结果', { room: reference, platform: current.platform }, 'warn')
      return
    }

    const bot = findBot(current)
    if (!bot) {
      sendAttempts.set(current.id, Date.now())
      logRoom(ctx, '未找到创建房间时的机器人', {
        room: reference, platform: current.platform, hasBotId: Boolean(current.selfId),
      }, 'warn')
      return
    }

    logRoom(ctx, '赛果可用', {
      room: reference, platform: bot.platform, botType: bot.constructor.name, botStatus: bot.status,
      scope: current.isDirect ? 'direct' : 'group',
      hasGuild: Boolean(current.guildId), hasOwner: Boolean(current.ownerUserId),
    })
    const heroes = await client.getHeroes().catch(() => [])
    const profiles = await loadProfileNames(metadata, reference)
    const numbers = new CopyList()
    const raw = formatCustomRoomResult(roomSummary(current), metadata, heroes, profiles)
    const text = current.ownerUserId ? numbers.annotate(raw).replace('5 分钟内回复编号','房主可在 5 分钟内回复编号') : raw
    sendAttempts.set(current.id, Date.now())
    try {
      await sendResult(bot, current, text)
      copies.save({ platform:bot.platform ?? current.platform ?? '', selfId:bot.selfId, channelId:current.channelId, userId:current.ownerUserId },numbers)
    } catch {
      return
    }
    await markFinished(current)
  }

  async function poll() {
    if (running || disposed) return
    running = true
    try {
      const rooms = await storage.listRoomsByStatus('started')
      for (const room of rooms) {
        if (disposed) break
        try {
          await pollRoom(room)
        } catch (error) {
          logRoom(ctx, '处理结果失败', { room: roomReference(room.lobbyId), ...roomErrorDetails(error) }, 'warn')
        }
      }
    } catch (error) {
      logRoom(ctx, '读取待轮询房间失败', roomErrorDetails(error), 'warn')
    } finally {
      running = false
    }
  }

  timer = setInterval(() => {
    void poll()
  }, interval)
  timer.unref?.()
  logRoom(ctx, '结果轮询已启动', { intervalMs: interval })

  ctx.on('dispose', () => {
    disposed = true
    if (timer) clearInterval(timer)
    timer = undefined
    sendAttempts.clear()
  })

  return { poll }
}
