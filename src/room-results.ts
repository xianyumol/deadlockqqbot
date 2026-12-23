import { Context, h } from 'koishi'
import { DeadlockApiError, DeadlockClient, UserInputError, hasMatchResult } from './api'
import { Config } from './config'
import { DeadlockStorage, RoomRecord } from './database'
import { formatCustomRoomResult, splitMessage } from './format'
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
): RoomResultPoller {
  const interval = Math.max(100, config.roomResultPollInterval ?? 15000)
  const sendAttempts = new Map<string, number>()
  let timer: NodeJS.Timeout | undefined
  let running = false
  let disposed = false

  function findBot(room: RoomRecord) {
    if (!room.platform) return
    return ctx.bots.find(bot => bot.platform === room.platform && bot.selfId === room.selfId) ??
      ctx.bots.find(bot => bot.platform === room.platform)
  }

  async function markFinished(room: RoomRecord) {
    const latest = await storage.getRoom(room.id)
    if (!latest || latest.status !== 'started') return
    await storage.saveRoom({ ...latest, status: 'finished', updatedAt: new Date() })
    sendAttempts.delete(room.id)
  }

  async function sendResult(bot: Context['bots'][number], room: RoomRecord, text: string) {
    if (!room.channelId) return
    const guildId = room.guildId || undefined
    const owner = room.ownerUserId
    if (!owner) {
      for (const chunk of splitMessage(text, config.maxMessageLength)) {
        await bot.sendMessage(room.channelId, chunk, guildId)
      }
      return
    }

    if (room.platform === 'qq' && !room.isDirect) {
      try {
        const mention = `<qqbot-at-user id="${h.escape(owner, true)}" />`
        const markdown = h('qq:markdown', {}, h.text(`${mention}\n\n${text}`))
        await bot.sendMessage(room.channelId, markdown, guildId)
        return
      } catch (error) {
        ctx.logger.warn(error, 'QQ 群 Markdown @ 消息发送失败，改用文本消息发送')
      }
    }

    const chunks = splitMessage(text, config.maxMessageLength)
    const fallbackMention = room.platform === 'qq' && !room.isDirect ? `@${owner}\n` : ''
    for (let index = 0; index < chunks.length; index += 1) {
      if (index === 0) {
        const fragment = fallbackMention
          ? `${fallbackMention}${chunks[index]}`
          : [h.at(owner), h.text(`\n${chunks[index]}`)]
        await bot.sendMessage(room.channelId, fragment, guildId)
      } else {
        await bot.sendMessage(room.channelId, chunks[index], guildId)
      }
    }
  }

  async function loadProfileNames(metadata: MatchMetadata): Promise<Map<number, string>> {
    const ids = playerAccountIds(metadata)
    if (!ids.length) return new Map()
    try {
      const profiles = await client.getProfiles(ids)
      return new Map(profiles.map(profile => [profile.account_id, profile.personaname]))
    } catch (error) {
      if (!(error instanceof DeadlockApiError)) ctx.logger.warn(error, '查询自定义比赛玩家昵称失败')
      return new Map()
    }
  }

  async function pollRoom(room: RoomRecord) {
    if (disposed) return
    const now = Date.now()
    const baseTime = room.updatedAt?.getTime?.() ?? room.createdAt.getTime()
    if (now - baseTime > MAX_RESULT_WAIT) {
      ctx.logger.warn(`自定义房间 ${room.partyCode} 等待比赛结果超时，停止轮询。`)
      const latest = await storage.getRoom(room.id)
      if (latest && latest.status === 'started') {
        await storage.saveRoom({ ...latest, status: 'expired', updatedAt: new Date() })
      }
      return
    }

    let current = room
    if (!current.matchId) {
      if (!/^\d+$/.test(current.lobbyId)) return
      if (now - baseTime > MAX_MATCH_ID_WAIT) {
        ctx.logger.warn(`自定义房间 ${room.partyCode} 等待对局 ID 超时，停止轮询。`)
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
      } catch (error) {
        if (!(error instanceof UserInputError || error instanceof DeadlockApiError)) {
          ctx.logger.warn(error, '轮询自定义房间对局 ID 失败')
        }
        return
      }
    }

    let metadata: MatchMetadata
    try {
      metadata = await client.getMatchMetadata(current.matchId, { requireResult: true })
    } catch (error) {
      if (error instanceof DeadlockApiError && (error.status === 404 || error.status === 429)) return
      if (error instanceof UserInputError || error instanceof DeadlockApiError) return
      ctx.logger.warn(error, '轮询自定义比赛元数据失败')
      return
    }
    if (!hasMatchResult(metadata)) return

    const lastAttempt = sendAttempts.get(current.id) ?? 0
    if (Date.now() - lastAttempt < RETRY_SEND_DELAY) return

    if (!current.channelId) {
      ctx.logger.warn(`自定义房间 ${current.partyCode} 缺少频道信息，无法推送比赛结果。`)
      await markFinished(current)
      return
    }

    const bot = findBot(current)
    if (!bot) {
      sendAttempts.set(current.id, Date.now())
      ctx.logger.warn(`未找到可用于推送自定义比赛结果的机器人：${current.platform ?? 'unknown'}`)
      return
    }

    const heroes = await client.getHeroes().catch(() => [])
    const profiles = await loadProfileNames(metadata)
    const text = formatCustomRoomResult(roomSummary(current), metadata, heroes, profiles)
    sendAttempts.set(current.id, Date.now())
    try {
      await sendResult(bot, current, text)
    } catch (error) {
      ctx.logger.warn(error, `推送自定义比赛结果失败：${current.partyCode}`)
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
          ctx.logger.warn(error, `处理自定义房间结果推送失败：${room.partyCode}`)
        }
      }
    } catch (error) {
      ctx.logger.warn(error, '轮询自定义房间比赛结果失败')
    } finally {
      running = false
    }
  }

  timer = setInterval(() => {
    void poll()
  }, interval)
  timer.unref?.()

  ctx.on('dispose', () => {
    disposed = true
    if (timer) clearInterval(timer)
    timer = undefined
    sendAttempts.clear()
  })

  return { poll }
}
