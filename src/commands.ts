import { Context, h, Session } from 'koishi'
import { DeadlockApiError, DeadlockClient, PlayerResolution, UserInputError, errorMessage, parseAccountId } from './api'
import { Config } from './config'
import {
  BUILTIN_CROSSHAIRS,
  BuiltinCrosshair,
  findBuiltinCrosshair,
  formatBuiltinCrosshairDetail,
  formatCrosshairCode,
  formatCrosshairImageCaption,
  formatCrosshairSettings,
  parseCrosshairSettingsInput,
} from './crosshair'
import { DeadlockStorage, RoomRecord } from './database'
import { christmasReport, ChristmasGroup } from './christmas'
import type { Gear } from './loadout'
import { aliasesFor, formatHelpCategory, formatHelpDetail, findHelpCategory, HELP_ENTRIES } from './help'
import { HelpMenuController } from './help-menu'
import { CensorSession, maskOutput } from './output-censor'
import { CopyList, copyHint, NumberCopy, conversationKey } from './number-copy'
import { canRespondToCommands } from './prefix'
import type { PatchFeed } from './patches'
import { botUpdates, Broadcast } from './broadcast'
import { guide, heroAnalysis, itemReport, metaReport, BuildGuide } from './strategy'
import { matchAnalysis, comparison, formReport, Analysis } from './performance'
import { formatCardText, mostFrequentMate, playerCard, PlayerCard } from './player-card'
import { logRoom, roomErrorDetails, roomReference } from './room-diagnostics'
import {
  BatchRankItem,
  rankLabel,
  MetricDefinition,
  PlayerStatsSummary,
  RoomSummary,
  findHeroes,
  formatAccolade,
  formatBatchRanks,
  formatBindingStatus,
  formatBindingSuccess,
  buildItemsReport,
  formatCandidates,
  formatHealth,
  formatHeroBuilds,
  formatHeroCounters,
  formatHeroRank,
  formatHeroStats,
  formatLaneMatchups,
  formatLeaderboard,
  formatLiveIngest,
  formatLiveUrl,
  formatReport,
  matchReport,
  MatchReport,
  formatHistory,
  historyReport,
  HistoryReport,
  formatNpcDetail,
  formatNpcList,
  formatPlayer,
  formatPlayerRank,
  formatRank,
  formatRankDistribution,
  formatRankLastMatch,
  formatRankedSeasons,
  formatRelationStats,
  formatRoomAction,
  formatRoomCreated,
  formatRoomDetail,
  formatRoomList,
  formatUnbindSuccess,
  matchParticipants,
  safe,
  splitMessage,
} from './format'
import { SnapshotUnavailableError, nextShanghaiWeekKey, shanghaiWeekKey } from './snapshot'
import { CreateCustomRoomRequest, CustomGameMode, Hero, Region, ResolvedPlayer, ServerRegion } from './types'

const REGIONS: Region[] = ['Europe', 'Asia', 'NAmerica', 'SAmerica', 'Oceania']
const METRICS: Record<string, MetricDefinition> = {
  胜率: { api: 'winrate', label: '胜率', percent: true },
  场次: { api: 'matches', label: '场次' },
  胜场: { api: 'wins', label: '胜场' },
  击杀: { api: 'kills', label: '击杀' },
  死亡: { api: 'deaths', label: '死亡' },
  助攻: { api: 'assists', label: '助攻' },
  场均击杀: { api: 'avg_kills_per_match', label: '场均击杀' },
  经济: { api: 'net_worth', label: '经济' },
  段位: { api: 'rank', label: '段位' },
  最高段位: { api: 'peak_rank', label: '最高段位' },
  玩家伤害: { api: 'player_damage', label: '玩家伤害' },
}
const METRIC_NAMES = Object.keys(METRICS).join('、')

const ROOM_TTL = 15 * 60 * 1000
const CROSSHAIR_CODE_MAX_LENGTH = 1000

const SERVER_REGIONS: ServerRegion[] = [
  'europe', 'eu_amsterdam', 'eu_poland', 'eu_stockholm', 'eu_helsinki', 'eu_falkenstein',
  'eu_spain', 'eu_east', 'eu_london', 'south_africa', 'us_west', 'us_east', 'us_north_central',
  'us_south_central', 'us_south_east', 'us_south_west', 'australia', 'singapore', 'japan',
  'hong_kong', 'mp_hong_kong', 'seoul', 'chile', 'peru', 'argentina', 'south_america',
]
const REGION_ALIASES: Record<string, ServerRegion> = {
  ...Object.fromEntries(SERVER_REGIONS.map(region => [region, region])) as Record<string, ServerRegion>,
  新加坡: 'singapore',
  香港: 'hong_kong',
  日本: 'japan',
  首尔: 'seoul',
  韩国: 'seoul',
  澳洲: 'australia',
  澳大利亚: 'australia',
  美西: 'us_west',
  美东: 'us_east',
  欧洲: 'europe',
  南美: 'south_america',
}
const REGION_LABELS: Record<string, string> = {
  singapore: '新加坡',
  hong_kong: '香港',
  mp_hong_kong: '香港（匹配）',
  japan: '日本',
  seoul: '首尔',
  australia: '澳洲',
  us_west: '美西',
  us_east: '美东',
  us_north_central: '美中北部',
  us_south_central: '美中南部',
  us_south_east: '美东南',
  us_south_west: '美西南',
  europe: '欧洲',
  south_america: '南美',
  chile: '智利',
  peru: '秘鲁',
  argentina: '阿根廷',
  south_africa: '南非',
}

function resolveMetric(input: string | undefined, fallbackApi: string): MetricDefinition | string {
  const key = input?.trim()
  if (!key) {
    return Object.values(METRICS).find(metric => metric.api === fallbackApi) ?? METRICS['胜率']
  }
  const metric = METRICS[key] ?? Object.values(METRICS).find(item => item.api === key)
  return metric ?? `指标无效，可选：${METRIC_NAMES}。`
}

function pickHero(heroes: Hero[], name: string): Hero | string {
  const matches = findHeroes(heroes, name)
  if (!matches.length) return `未找到英雄“${safe(name)}”。`
  if (matches.length > 1) {
    return `找到多个英雄，请输入更准确的名称：\n${matches.slice(0, 5)
      .map(hero => `- ${safe(hero.name)}`).join('\n')}`
  }
  return matches[0]
}

function pickHeroPair(heroes: Hero[], input: string | undefined): [Hero, Hero] | string {
  const names = (input ?? '').split(/[,，]/).map(value => value.trim()).filter(Boolean)
  if (names.length !== 2) return '请用逗号提供两名英雄名，例如 亚伯拉姆斯,奇点。'
  const first = pickHero(heroes, names[0])
  if (typeof first === 'string') return first
  const second = pickHero(heroes, names[1])
  if (typeof second === 'string') return second
  return [first, second]
}

function userContext(session: Session | undefined): { platform: string; userId: string; key: string } | undefined {
  const userId = session?.userId?.trim()
  if (!userId) return
  const platform = session?.platform || 'unknown'
  return { platform, userId, key: `${platform}:${userId}` }
}

function normalizeRegion(input: string | undefined): { value?: ServerRegion; error?: string } {
  const raw = input?.trim()
  if (!raw) return {}
  const normalized = REGION_ALIASES[raw.toLocaleLowerCase()] ?? REGION_ALIASES[raw]
  if (normalized) return { value: normalized }
  return { error: '地区无效，可选：新加坡、香港、日本、首尔、美西、美东、欧洲、澳洲、南美，或 API 英文地区值。' }
}

function normalizeGameMode(input: string | undefined): { value?: CustomGameMode; error?: string } {
  const raw = input?.trim()
  if (!raw) return {}
  const normalized = raw.toLocaleLowerCase()
  if (normalized === 'normal' || raw === '普通' || raw === '普通模式') return { value: 'normal' }
  if (normalized === 'street_brawl' || normalized === 'street-brawl' || raw === '街头乱斗' || raw === '乱斗') {
    return { value: 'street_brawl' }
  }
  return { error: '模式无效，可选：normal、street_brawl。' }
}

function roomSummary(room: RoomRecord): RoomSummary {
  return {
    partyCode: room.partyCode,
    status: room.status,
    createdAt: room.createdAt,
    updatedAt: room.updatedAt,
    expiresAt: room.expiresAt,
    matchId: room.matchId || undefined,
    region: room.region ? REGION_LABELS[room.region] ?? room.region : undefined,
    regionCode: room.region || undefined,
    gameMode: room.gameMode,
    minRosterSize: room.minRosterSize,
    isPubliclyVisible: room.isPubliclyVisible,
    randomizeLanes: room.randomizeLanes,
  }
}

function statusActive(room: RoomRecord): boolean {
  return ['open', 'ready', 'unready', 'started'].includes(room.status)
}

function statusExpirable(room: RoomRecord): boolean {
  return room.status === 'open' || room.status === 'ready' || room.status === 'unready'
}

interface ImageMessageResult {
  buffer?: Buffer
  caption: string
  fallbackHint?: string
  followUps?: string[]
}

interface LiveTarget {
  matchId: string
  lobbyId?: string
  room?: RoomRecord
}

export function registerCommands(
  ctx: Context,
  config: Config,
  client: DeadlockClient,
  storage: DeadlockStorage,
  copies: NumberCopy,
  helpMenu?: HelpMenuController,
  censor?: (session: CensorSession) => void,
  patches?: PatchFeed,
  broadcast?: Broadcast,
) {
  const imageMode = config.outputMode !== 'text'
  const cooldownMs = (config.commandCooldownSeconds ?? 15) * 1000
  const windowMs = (config.commandLimitWindowMinutes ?? 1) * 60000
  const limit = config.commandLimitCount ?? 10
  const pluginCommands = new Set(HELP_ENTRIES.map(entry => entry.key))
  const playerCommands = new Set(['player', 'rank', 'ranks', 'matches', 'hero-stats', 'enemies', 'mates', 'bind', 'compare', 'form'])
  const commandUsage = new Map<string, { calls: number[]; cooldowns: Map<string, number> }>()

  function pruneUsage(usage: { calls: number[]; cooldowns: Map<string, number> }, now: number) {
    usage.calls = usage.calls.filter(time => now - time < windowMs)
    for (const [key, expires] of usage.cooldowns) {
      if (expires <= now) usage.cooldowns.delete(key)
    }
  }

  if (limit || cooldownMs) {
    ctx.setInterval(() => {
      const now = Date.now()
      for (const [user, usage] of commandUsage) {
        pruneUsage(usage, now)
        if (!usage.calls.length && !usage.cooldowns.size) commandUsage.delete(user)
      }
    }, 60_000)
    ctx.before('command/execute', ({ command, session, args }) => {
      if (!command || !pluginCommands.has(command.name) || !session || !canRespondToCommands(session)) return
      const user = userContext(session)
      if (!user || isAdmin(session)) return
      const now = Date.now()
      const usage = commandUsage.get(user.key) ?? { calls: [], cooldowns: new Map<string, number>() }
      pruneUsage(usage, now)
      const targets = (args ?? []).map(arg => {
        if (typeof arg !== 'string') return arg
        const text = arg.trim().toLocaleLowerCase()
        if (!playerCommands.has(command.name)) return text
        try {
          return parseAccountId(text) ?? text
        } catch {
          return text
        }
      })
      const key = JSON.stringify([command.name, targets])
      const retryAt = usage.cooldowns.get(key)
      const seconds = (time: number) => Math.ceil((time - now) / 1000)
      if (retryAt && retryAt > now) return `这条指令正在冷却，请在 ${seconds(retryAt)} 秒后重试。`
      if (limit && usage.calls.length >= limit) {
        return `指令次数已达上限，请在 ${seconds(usage.calls[0] + windowMs)} 秒后重试。`
      }
      if (limit) usage.calls.push(now)
      if (cooldownMs) usage.cooldowns.set(key, now + cooldownMs)
      commandUsage.set(user.key, usage)
    })
  }
  ctx.on('command/before-execute', ({ command, session }) => {
    if (!command || !/^room-(create|info|ready|unready|start|leave)$/.test(command.name)) return
    logRoom(ctx, '收到指令', {
      command: command.name, platform: session?.platform, botType: session?.bot?.constructor.name,
      scope: session?.isDirect ? 'direct' : 'group',
      hasChannel: Boolean(session?.channelId), hasGuild: Boolean(session?.guildId),
    })
  })

  async function execute(
    session: Session | undefined,
    callback: () => Promise<string>,
    maxChunks?: number,
  ): Promise<string | void> {
    try {
      const content = copies.text(session, await callback())
      const chunks = splitMessage(content, config.maxMessageLength, maxChunks)
      if (chunks.length <= 1) return chunks[0] ?? ''
      if (!session) return chunks.join('\n\n')
      for (const chunk of chunks) await session.sendQueued(chunk)
      return
    } catch (error) {
      if (!(error instanceof DeadlockApiError || error instanceof UserInputError ||
        error instanceof SnapshotUnavailableError)) {
        ctx.logger.warn(error, 'Deadlock 指令执行失败')
      }
      return errorMessage(error)
    }
  }

  async function loadBoundPlayer(accountId: number): Promise<ResolvedPlayer> {
    try {
      const resolution = await client.resolvePlayer(String(accountId))
      if (resolution.status === 'ok') return resolution.player
    } catch (error) {
      ctx.logger.warn(error, '解析已绑定玩家资料失败')
    }
    return { accountId }
  }

  async function withPlayer<T>(
    session: Session | undefined,
    query: string | undefined,
    callback: (player: ResolvedPlayer) => Promise<T>,
  ): Promise<T | string> {
    const trimmed = query?.trim()
    let target = trimmed
    let fromBinding = false
    if (!target) {
      const user = userContext(session)
      let binding
      if (user) {
        try {
          binding = await storage.getBinding(user.key)
        } catch (error) {
          ctx.logger.warn(error, '读取 Steam 绑定失败')
        }
      }
      if (!binding) {
        return '缺少玩家参数，且当前账号尚未绑定 Steam 账户。\n用法：绑定 玩家\n示例：绑定 76561199741257120\n也可以直接填写玩家，例如 查询 76561199741257120。'
      }
      target = String(binding.accountId)
      fromBinding = true
    }
    const resolution: PlayerResolution = await client.resolvePlayer(target)
    if (resolution.status === 'notFound') {
      return fromBinding
        ? `绑定的 Steam 账户（SteamID3：${safe(target)}）未找到资料，请重新绑定。`
        : `未找到玩家“${safe(resolution.query)}”，请检查昵称或改用 SteamID3。`
    }
    if (resolution.status === 'ambiguous') return formatCandidates(resolution.query, resolution.candidates)
    return callback(resolution.player)
  }

  async function withOptionalHero<T>(
    name: string | undefined,
    callback: (hero: Hero | undefined, heroes: Hero[]) => Promise<T>,
  ): Promise<T | string> {
    const heroes = await client.getHeroes()
    if (!name?.trim()) return callback(undefined, heroes)
    const picked = pickHero(heroes, name)
    if (typeof picked === 'string') return picked
    return callback(picked, heroes)
  }

  async function profileNames(accountIds: number[]): Promise<Map<number, string>> {
    if (!accountIds.length) return new Map()
    try {
      const profiles = await client.getProfiles(accountIds)
      return new Map(profiles.map(profile => [profile.account_id, profile.personaname]))
    } catch {
      return new Map()
    }
  }

  function checkCrosshairCode(input: string | undefined): { code: string; preset?: BuiltinCrosshair } | string {
    const raw = input?.trim() ?? ''
    if (!raw) return '请提供准星分享码、准星控制台命令或内置准星编号。\n示例：准星解码 1'
    const preset = findBuiltinCrosshair(raw)
    if (preset) return { code: preset.code, preset }
    if (/^(?:#|preset|预设|内置)?\s*\d+$/i.test(raw)) {
      return `未找到内置准星“${safe(raw)}”，可选编号：${BUILTIN_CROSSHAIRS.map(item => item.index).join('、')}。`
    }
    if (raw.length > CROSSHAIR_CODE_MAX_LENGTH) return `准星码过长（最多 ${CROSSHAIR_CODE_MAX_LENGTH} 个字符）。`
    return { code: raw }
  }

  function parseRenderOptions(options: { height?: number; scale?: number } | undefined): {
    height: number
    scale: number
  } | string {
    const height = options?.height ?? 1080
    const scale = options?.scale ?? 1
    if (!Number.isInteger(height) || height < 480 || height > 4320) {
      return '屏幕高度必须是 480 到 4320 之间的整数。'
    }
    if (!Number.isInteger(scale) || scale < 1 || scale > 16) {
      return '放大倍率必须是 1 到 16 之间的整数。'
    }
    return { height, scale }
  }

  async function sendImageResult(
    session: Session | undefined,
    result: ImageMessageResult,
  ): Promise<string | void> {
    const { buffer, caption, fallbackHint, followUps = [] } = result
    if (!session) {
      const extra = followUps.filter(Boolean).join('\n\n')
      const imageNote = buffer ? `[图片 ${(buffer.length / 1024).toFixed(1)} KB]` : ''
      return [caption, imageNote, extra].filter(Boolean).join('\n\n')
    }
    try {
      const chunks = splitMessage(caption, config.maxMessageLength)
      if (buffer) {
        const image = h.image(`data:image/png;base64,${buffer.toString('base64')}`)
        if (!chunks.length) {
          await session.send([image])
        } else {
          await session.send([image, h.text(chunks[0])])
          for (const chunk of chunks.slice(1)) await session.send(chunk)
        }
      } else {
        for (const chunk of chunks) await session.send(chunk)
      }
      for (const followUp of followUps) {
        if (!followUp.trim()) continue
        for (const chunk of splitMessage(followUp, config.maxMessageLength)) await session.send(chunk)
      }
      return
    } catch (error) {
      ctx.logger.warn(error, '发送图片消息失败')
      const hint = fallbackHint ? ` ${fallbackHint}` : ''
      return `${caption}\n图片发送失败，当前环境可能不支持图片消息。${hint}`.trimEnd()
    }
  }

  async function executeImage(
    session: Session | undefined,
    callback: () => Promise<ImageMessageResult | string>,
  ): Promise<string | void> {
    try {
      const result = await callback()
      if (typeof result === 'string') return copies.text(session,result)
      const numbers = new CopyList()
      const caption = numbers.annotate(result.caption,false)
      const followUps = (result.followUps ?? []).map(line => numbers.annotate(line,false))
      if (numbers.values.length) {
        followUps.push(copyHint)
        if (session) copies.save(session,numbers)
      }
      return await sendImageResult(session, { ...result,caption,followUps })
    } catch (error) {
      if (!(error instanceof DeadlockApiError || error instanceof UserInputError ||
        error instanceof SnapshotUnavailableError)) {
        ctx.logger.warn(error, '图片指令执行失败')
      }
      return errorMessage(error)
    }
  }

  // Mask names on the display models only, never on cached profiles or the item atlas.
  function displayName(name: string) {
    return censor ? h.unescape(maskOutput(safe(name), censor)) : name
  }

  function executeQuery(
    session: Session | undefined,
    query: () => Promise<string | {
      text: string; card?: PlayerCard; badge?: Buffer; match?: MatchReport; history?: HistoryReport; gear?: Gear[]; build?: BuildGuide; analysis?: Analysis
      christmas?: { groups: ChristmasGroup[]; sourceNote: string }
    }>,
    maxChunks?: number,
  ) {
    return execute(session, async () => {
      const result = await query()
      const { text: original, card, badge, match, history, gear, christmas, analysis, build } = typeof result === 'string' ? { text: result } : result
      const text = maskOutput(original, censor)
      if (!imageMode || !session || !text.startsWith('【')) return text
      try {
        const { renderPlayer, renderQuery, renderHistory, renderChristmas } = await import('./cards')
        // 专用战报逐字段过滤，文字版中的千位分隔数字命中时也保留装备、头像与图表。
        const numbers = new CopyList()
        let png: Buffer
        if (build) {
          png = await (await import('./guide-card')).renderGuide(build, displayName)
        } else if (christmas && text === original) {
          png = await renderChristmas(christmas.groups, christmas.sourceNote)
        } else if (analysis) {
          png = await (await import('./cards')).renderAnalysis(analysis, displayName, numbers)
        } else if (match?.count) {
          png = await (await import('./match-card')).renderMatch(match, displayName, numbers)
        } else if (history && text === original) {
          png = await renderHistory(history, numbers)
        } else if (card && text === original) {
          png = await renderPlayer(card, numbers)
        } else {
          png = await renderQuery(numbers.annotate(text), badge, gear)
        }
        const ids = await session.send(h.image(png, 'image/png'))
        if (ids?.length) {
          copies.save(session,numbers)
          return ''
        }
        ctx.logger.warn('图片未收到适配器发送确认，已回退到文字。')
      } catch (error) {
        ctx.logger.warn('查询图片生成或发送失败，已回退到文字。%s', error instanceof Error ? error.name : 'Error')
      }
      return text
    }, maxChunks)
  }

  function formatHeroStatsSection(
    player: ResolvedPlayer,
    heroes: Hero[],
    result: PromiseSettledResult<Awaited<ReturnType<DeadlockClient['getHeroStats']>>>,
  ): string {
    if (result.status === 'rejected') {
      const error = result.reason
      if (!(error instanceof DeadlockApiError || error instanceof UserInputError ||
        error instanceof SnapshotUnavailableError)) {
        ctx.logger.warn(error, '查询玩家常用英雄统计失败')
      }
      return `【常用英雄】暂不可用（${errorMessage(error)}）`
    }
    if (!result.value.data.length) return '【常用英雄】暂无该玩家的英雄统计数据。'
    return formatHeroStats(player, result.value, heroes)
  }

  function summarizePlayerStats(
    result: PromiseSettledResult<Awaited<ReturnType<DeadlockClient['getHeroStats']>>>,
  ): PlayerStatsSummary {
    if (result.status === 'rejected') {
      const error = result.reason
      if (!(error instanceof DeadlockApiError || error instanceof UserInputError ||
        error instanceof SnapshotUnavailableError)) {
        ctx.logger.warn(error, '查询玩家胜率统计失败')
      }
      return { error: errorMessage(error) }
    }

    const snapshot = result.value
    let matches = 0
    let wins = 0
    let headshotWeighted = 0
    let headshotMatches = 0
    for (const row of snapshot.data) {
      const played = Number(row.matches_played)
      if (!Number.isFinite(played) || played <= 0) continue
      matches += played
      const rowWins = Number(row.wins)
      if (Number.isFinite(rowWins)) wins += rowWins
      if (row.crit_shot_rate != null) {
        const rate = Number(row.crit_shot_rate)
        if (Number.isFinite(rate)) {
          headshotWeighted += rate * played
          headshotMatches += played
        }
      }
    }

    return {
      matches,
      wins,
      winRate: matches > 0 ? wins / matches : undefined,
      headshotRate: headshotMatches > 0 ? headshotWeighted / headshotMatches : undefined,
      updatedAt: snapshot.updatedAt,
    }
  }

  function isAdmin(session: Session | undefined): boolean {
    const user = userContext(session)
    if (!user) return false
    const entries = config.roomAdmins ?? []
    return entries.some(entry => {
      const value = entry.trim()
      return Boolean(value) && (value === user.userId || value === user.key)
    })
  }

  function crosshairWeeklyLimit(): number {
    return Math.max(0, config.crosshairWeeklyLimit ?? 10)
  }

  async function checkCrosshairQuota(session: Session | undefined): Promise<string | undefined> {
    const user = userContext(session)
    if (!user || isAdmin(session)) return
    const limit = crosshairWeeklyLimit()
    const weekKey = shanghaiWeekKey()
    let usage
    try {
      usage = await storage.getCrosshairUsage(user.key, weekKey)
    } catch (error) {
      ctx.logger.warn(error, '读取准星调用额度失败')
      return
    }
    if ((usage?.count ?? 0) >= limit) {
      const reset = nextShanghaiWeekKey(weekKey)
      return `本周准星调用次数已用完（${limit}/${limit}）。\n额度将在 ${reset} 00:00（北京时间）重置；管理员不受限制。`
    }
    return
  }

  async function consumeCrosshairQuota(session: Session | undefined): Promise<void> {
    const user = userContext(session)
    if (!user || isAdmin(session)) return
    try {
      await storage.incrementCrosshairUsage(user.key, shanghaiWeekKey())
    } catch (error) {
      ctx.logger.warn(error, '记录准星调用额度失败')
    }
  }

  async function expireRoomIfNeeded(room: RoomRecord, now = Date.now()): Promise<RoomRecord> {
    if (statusExpirable(room) && room.expiresAt.getTime() <= now) {
      const updated: RoomRecord = { ...room, status: 'expired', updatedAt: new Date(now) }
      try {
        await storage.saveRoom(updated)
      } catch (error) {
        ctx.logger.warn(error, '更新自定义房间过期状态失败')
      }
      return updated
    }
    return room
  }

  async function loadOwnedRooms(ownerKey: string): Promise<RoomRecord[]> {
    const rows = await storage.listRooms(ownerKey)
    return Promise.all(rows.map(room => expireRoomIfNeeded(room)))
  }

  async function refreshMatchId(room: RoomRecord): Promise<RoomRecord> {
    if (room.status !== 'started' || room.matchId || !/^\d+$/.test(room.lobbyId)) return room
    try {
      const matchId = await client.getCustomMatchId(room.lobbyId)
      const updated: RoomRecord = {
        ...room,
        matchId: String(matchId),
        updatedAt: new Date(),
      }
      await storage.saveRoom(updated)
      logRoom(ctx, '手动查询已保存对局 ID', { room: roomReference(room.lobbyId) })
      return updated
    } catch (error) {
      logRoom(ctx, '手动查询对局 ID 暂不可用', { room: roomReference(room.lobbyId), ...roomErrorDetails(error) })
      return room
    }
  }

  async function updateRoomStatus(room: RoomRecord, status: string, extra: Partial<RoomRecord> = {}): Promise<RoomRecord> {
    const updated: RoomRecord = { ...room, status, updatedAt: new Date(), ...extra }
    await storage.saveRoom(updated)
    logRoom(ctx, '房间状态已保存', {
      room: roomReference(room.lobbyId), from: room.status, status, hasMatchId: Boolean(updated.matchId),
    })
    return updated
  }

  async function findOwnedRoom(user: { key: string }, code?: string): Promise<RoomRecord | string> {
    const rooms = await loadOwnedRooms(user.key)
    const keyword = code?.trim()
    if (keyword) {
      const normalized = keyword.toUpperCase()
      const match = rooms.find(room => room.partyCode.toUpperCase() === normalized)
      if (!match) return `未找到当前账号名下的房间“${safe(keyword)}”。\n查看自己的房间：房间信息`
      if (match.status === 'expired' || match.status === 'left' || match.status === 'finished') {
        const label = match.status === 'expired' ? '过期' : match.status === 'finished' ? '结束' : '关闭'
        return `房间 ${safe(match.partyCode)} 已${label}，无法继续操作。\n创建新房间：创建房间`
      }
      return match
    }
    const active = rooms.filter(statusActive)
    if (!active.length) {
      return '当前没有进行中的自定义房间。\n新建：创建房间\n查看记录：房间信息'
    }
    return active[0]
  }

  async function withOwnedRoom(
    session: Session | undefined,
    code: string | undefined,
    callback: (room: RoomRecord) => Promise<string>,
  ): Promise<string> {
    const user = userContext(session)
    if (!user) {
      logRoom(ctx, '房间操作未执行', { reason: 'user-context-unavailable' })
      return '无法识别当前用户，无法操作自定义房间。'
    }
    const room = await findOwnedRoom(user, code)
    if (typeof room === 'string') {
      logRoom(ctx, '房间操作未执行', { reason: 'no-eligible-owned-room', codeSpecified: Boolean(code) })
      return room
    }
    return callback(room)
  }

  async function resolveRoomLiveTarget(room: RoomRecord): Promise<LiveTarget | string> {
    let current = room
    if (!current.matchId) {
      if (current.status === 'started') current = await refreshMatchId(current)
      if (!current.matchId) {
        if (!statusActive(current)) return `房间 ${safe(current.partyCode)} 已结束或关闭。`
        return '房间尚未开始比赛或尚未获取到对局 ID，请先开始比赛或稍后重试。'
      }
    }
    return {
      matchId: current.matchId,
      lobbyId: /^\d+$/.test(current.lobbyId) ? current.lobbyId : undefined,
      room: current,
    }
  }

  async function resolveLiveTarget(session: Session | undefined, target: string | undefined): Promise<LiveTarget | string> {
    const keyword = target?.trim()
    if (keyword && /^\d+$/.test(keyword)) {
      if (/^[1-9]\d{0,15}$/.test(keyword)) return { matchId: keyword }
      return '比赛 ID 必须是正整数。'
    }
    const user = userContext(session)
    if (!keyword && !user) return '请提供比赛 ID 或房间码。'
    if (!user) return '无法识别当前用户，暂时无法通过房间码查找对局。'
    if (!keyword) {
      const room = await findOwnedRoom(user)
      if (typeof room === 'string') return room
      return resolveRoomLiveTarget(room)
    }
    const room = await findOwnedRoom(user, keyword)
    if (typeof room === 'string') return room
    return resolveRoomLiveTarget(room)
  }

  function normalizeBroadcastUrl(input: string | undefined): string {
    const raw = input?.trim() ?? ''
    if (!raw) return '请提供直播地址。'
    if (raw.length > 2048) return '直播地址过长（最多 2048 个字符）。'
    if (/\s/.test(raw)) return '直播地址不能包含空白字符。'
    let parsed: URL
    try {
      parsed = new URL(raw)
    } catch {
      return '直播地址格式无效，请以 http:// 或 https:// 开头。'
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return '直播地址仅支持 http:// 或 https://。'
    }
    if (!parsed.hostname) return '直播地址缺少主机名。'
    return raw
  }

  const defaultMatchCount = Math.min(config.defaultMatchCount, config.maxMatchCount)

  const introduction = [
    '【Deadlock 随身战绩助手】纽约的阿紫本人 developed by xianyumol',
    '刚打完一场？想看看自己打得怎么样、对手出了什么装备？把比赛 ID 或 Steam 昵称交给我，就能在 QQ 里查看图文战报。',
    '',
    '【查玩家与比赛】',
    '查询 纽约的阿紫本人',
    '一张玩家卡查看段位、胜率、常用英雄、最近排位和常组队好友。',
    '绑定 你的SteamID（示例：绑定 76561199741257120）',
    '绑定自己的 Steam 账号后，直接发送 查询、战绩 或 近期状态 即可查看本人数据。',
    '比赛 158875533',
    '查看双方玩家战绩、英雄技能和完整终局出装。发送 比赛分析 158875533 还能看经济走势和队内贡献。',
    '',
    '【上分攻略】',
    '推荐出装 阿紫',
    '查看热门完整出装、购买时间、胜率和技能加点，回复序号切换不同方案。',
    '英雄分析 阿紫 · 版本强度 · 道具详情 秘术爆发',
    '了解英雄对位、版本胜率和装备升级路线。',
    '',
    '【还有这些玩法】',
    '回放 比赛ID 获取录像下载链接，创建房间 组织好友约战，准星图片 1 预览内置准星，游戏更新 查看中文补丁日志。',
    '卡片上带编号的 ID 可以回复序号复制。发送 帮助 查看全部指令。',
    '群聊请先 @机器人，私聊直接发送。中文指令与参数连写也能识别，例如 比赛158875533。',
  ].join('\n')

  ctx.command('intro', '认识 Deadlock 机器人')
    .alias(...aliasesFor('intro'))
    .action(({ session }) => executeQuery(session, async () => introduction, Infinity))

  ctx.command('intro-broadcast', '群发机器人介绍')
    .alias(...aliasesFor('intro-broadcast'))
    .action(({ session }) => execute(session, async () => {
      if (!isAdmin(session)) return '仅机器人管理员可以群发。'
      if (!broadcast) return '群发服务暂不可用。'
      return broadcast('【deadlock机器人管理员通知】\n' + introduction, config.broadcastExcludedGroups)
    }))

  ctx.command('am-admin', '查询本人机器人管理员身份')
    .alias(...aliasesFor('am-admin'))
    .action(({ session }) => {
      if (!userContext(session)) return '无法识别当前用户。'
      return isAdmin(session) ? '你是本机器人的管理员。' : '你不是本机器人的管理员。'
    })

  ctx.command('help [command:string]', '查看分类帮助或单条指令用法', { authority: 0 })
    .alias(...aliasesFor('help'))
    .usage('不带参数显示分类菜单，回复序号后再弹出对应指令；带指令名查看单条用法，例如 帮助 查询。')
    .example('帮助')
    .example('帮助 2')
    .example('帮助 查询')
    .action(async ({ session }, command) => {
      if (!command?.trim()) helpMenu?.open(session)
      const category = findHelpCategory(command)
      const text = category ? formatHelpCategory(category, imageMode) : formatHelpDetail(command, imageMode)
      return helpMenu ? helpMenu.reply(session, text) : execute(session, async () => text)
    })

  ctx.command('admins', '查看机器人管理员')
    .alias(...aliasesFor('admins'))

    .action(({ session }) => executeQuery(session, async () => {
      const admins = [...new Set((config.roomAdmins ?? []).map(id => id.trim()).filter(Boolean))]
      return ['【机器人管理员】', ...(admins.length ? admins.map(id => safe(id)) : ['暂未设置管理员'])].join('\n')
    }, Infinity))

  if (broadcast) ctx.command('broadcast <message:text>', '向机器人所在群发送公告')
    .alias(...aliasesFor('broadcast'))

    .action(({ session }, message) => execute(session, async () => {
      if (!isAdmin(session)) return '仅机器人管理员可以群发。'
      const content = h.select(message || '', 'text').map(element => element.attrs.content).join('').trim()
      if (!content) return '请输入要群发的文字。'
      return broadcast('【deadlock机器人管理员通知】\n' + safe(content), config.broadcastExcludedGroups)
    }))

  if (patches) ctx.command('patch [page:posint]', '查看 Deadlock 游戏更新')
    .alias(...aliasesFor('patch'))

    .usage('先检查是否有新公告。更新日志默认显示第 1 页，后续可使用 游戏更新 2 查看。')
    .example('游戏更新')
    .example('游戏更新 2')
    .action(({ session }, page = 1) => executeQuery(session, () => patches.query(page), Infinity))

  ctx.command('bot-update', '查询机器人更新')
    .alias(...aliasesFor('bot-update'))
    .action(({ session }) => executeQuery(session, async () => botUpdates()))

  // Re-enter the normal command parser for number replies, preserving @ rules, permissions and cooldowns.
  type Selection = { expires: number; hero: string; ids: number[] }
  const menus = new Map<string, Selection>()
  const selectedBuild = new WeakMap<Session, number>()
  const menuKey = conversationKey
  ctx.setInterval(() => {
    for (const [key,menu] of menus) if (Date.now() >= menu.expires) menus.delete(key)
  }, 60000)
  ctx.before('attach', session => {
    if (!canRespondToCommands(session)) return
    const key = menuKey(session)
    const menu = menus.get(key)
    if (!menu) return
    const text = session.stripped.content.trim()
    if (Date.now() >= menu.expires || !/^[1-9]$/.test(text)) {
      menus.delete(key)
      return
    }
    const n = Number(text)
    if (menu.ids[n-1]) selectedBuild.set(session,menu.ids[n-1])
    session.stripped.content = 'guide ' + menu.hero + ' ' + n
    session.stripped.prefix = ''
  })

  ctx.command('guide <name:text>', '选择完整出装与技能加点')
    .alias(...aliasesFor('guide'))
    .example('推荐出装 阿紫 2')
    .action(({ session }, input) => executeQuery(session, async () => {
      const parsed = /^(.+?)\s+(\d+)$/.exec(input?.trim() ?? '')
      const name = parsed?.[1] ?? input
      return withOptionalHero(name, async hero => {
        if (!hero) return '示例：推荐出装 阿紫 2'
        const result = await guide(client,hero,parsed ? Number(parsed[2]) : 1,session && selectedBuild.get(session))
        if (session && typeof result !== 'string' && result.build.choices.length > 1) {
          menus.set(menuKey(session),{ hero: hero.name, expires:Date.now()+300000, ids:result.build.choices.map(c => c.id) })
        }
        return result
      })
    }, Infinity))

  ctx.command('hero-analysis <name:text>', '英雄胜率、对位与常购装备')
    .alias(...aliasesFor('hero-analysis'))
    .action(({ session }, name) => executeQuery(session, () => withOptionalHero(name, async (hero, heroes) =>
      hero ? heroAnalysis(client, hero, heroes) : '示例：英雄分析 阿紫')))

  ctx.command('item <name:text>', '道具属性与升级关系')
    .alias(...aliasesFor('item'))
    .action(({ session }, name) => executeQuery(session, async () => itemReport(name ?? '', await client.getItems())))

  ctx.command('meta', '版本强度')
    .alias(...aliasesFor('meta'))
    .action(({ session }) => executeQuery(session, async () => metaReport(client, await client.getHeroes())))

  ctx.command('form [query:text]', '近期状态')
    .alias(...aliasesFor('form'))
    .action(({ session }, query) => executeQuery(session, () => withPlayer(session, query, async player =>
      formReport(player, await client.getMatchHistory(player.accountId)))))

  ctx.command('compare <first:string> <second:string>', '实力对比')
    .alias(...aliasesFor('compare'))
    .action(({ session }, first, second) => executeQuery(session, async () => {
      if (!first || !second) return '用法：实力对比 玩家A 玩家B'
      const resolve = (input: string) => withPlayer(session, input, async player => player)
      const [a,b] = await Promise.all([resolve(first), resolve(second)])
      if (typeof a === 'string') return a
      if (typeof b === 'string') return b
      if (a.accountId === b.accountId) return '请指定两名不同的玩家。'
      const ranks = await client.getRanks().catch(() => [])
      async function side(player: ResolvedPlayer) {
        const id = player.accountId
        const [rank, stats, history] = await Promise.allSettled([
          client.getRank(id), client.getHeroStats(id), client.getMatchHistory(id),
        ])
        return { player, rank: rank.status === 'fulfilled' ? rankLabel(rank.value, ranks) : '暂不可用',
          stats: summarizePlayerStats(stats), history: history.status === 'fulfilled' ? history.value : undefined }
      }
      const [left,right] = await Promise.all([side(a),side(b)])
      return comparison(left,right)
    }))

  ctx.command('bind [query:text]', '绑定或查看本人 Steam 账户')
    .alias(...aliasesFor('bind'))
    .usage('不带参数查看当前绑定和用户标识；带参数支持 SteamID3、SteamID64、[U:1:账号ID] 或昵称。')
    .example('绑定 76561199741257120')
    .example('绑定')
    .action(async ({ session }, query) => execute(session, async () => {
      const user = userContext(session)
      if (!user) return '无法识别当前用户，暂时无法使用 Steam 绑定。'
      const binding = await storage.getBinding(user.key)
      if (!query?.trim()) {
        const player = binding ? await loadBoundPlayer(binding.accountId) : undefined
        return formatBindingStatus({ userKey: user.key, accountId: binding?.accountId, player })
      }
      const resolution = await client.resolvePlayer(query)
      if (resolution.status === 'notFound') {
        return `未找到玩家“${safe(resolution.query)}”，请检查昵称或改用 SteamID3。`
      }
      if (resolution.status === 'ambiguous') return formatCandidates(resolution.query, resolution.candidates)
      const updated = Boolean(binding && binding.accountId !== resolution.player.accountId)
      await storage.setBinding(user.key, resolution.player.accountId)
      return formatBindingSuccess(resolution.player, updated)
    }))

  ctx.command('unbind', '解除本人 Steam 账户绑定')
    .alias(...aliasesFor('unbind'))
    .usage('解除后，未指定玩家的查询将无法使用默认绑定账户。')
    .example('解绑')
    .action(async ({ session }) => execute(session, async () => {
      const user = userContext(session)
      if (!user) return '无法识别当前用户，暂时无法解除 Steam 绑定。'
      const binding = await storage.getBinding(user.key)
      if (!binding) return '【Steam 绑定】当前未绑定 Steam 账户。\n用法：绑定 玩家'
      const player = await loadBoundPlayer(binding.accountId)
      await storage.removeBinding(user.key)
      return formatUnbindSuccess(binding.accountId, player.profile?.personaname)
    }))

  const playerCommand = ctx.command('player [query:text]', '查看玩家资料')
    .alias(...aliasesFor('player'))
    .usage('省略玩家时查询本人绑定账户。支持 SteamID3、SteamID64、Steam 社区链接或昵称。图片模式包含段位、常用英雄、最近排位荣誉和最常组队好友。')
    .example('查询 76561199741257120')
    .example('查询')
    .action(({ session }, query) => executeQuery(session, () => withPlayer(session, query, async player => {
      const id = player.accountId
      const rankPromise = client.getRank(id)
      const [rankResult, ranksResult, heroStatsResult, heroesResult, badgeResult, avatarResult, mateResult, metadataResult] =
        await Promise.allSettled([
          rankPromise, client.getRanks(), client.getHeroStats(id),
          imageMode ? client.getHeroes() : [],
          imageMode ? client.getRankImage(id) : undefined,
          imageMode ? client.getSteamAvatar(id) : undefined,
          imageMode ? mostFrequentMate(client, id) : undefined,
          imageMode ? rankPromise.then(rank => {
            const matchId = rank.last_match?.match_id
            return matchId ? client.getMatchMetadata(String(matchId)) : undefined
          }) : undefined,
        ])
      const rank = rankResult.status === 'fulfilled' ? rankResult.value : undefined
      const ranks = ranksResult.status === 'fulfilled' ? ranksResult.value : []
      const stats = summarizePlayerStats(heroStatsResult)
      if (!imageMode) return formatPlayer(player, {
        rank, ranks, stats, heroes: [],
        rankError: rankResult.status === 'rejected' ? errorMessage(rankResult.reason) : undefined,
      })
      if (avatarResult.status === 'rejected') ctx.logger.warn('Steam 头像暂不可用，请检查 UApi 密钥和网络。')
      const snapshot = heroStatsResult.status === 'fulfilled' ? heroStatsResult.value : undefined
      const card = playerCard({
        player, rank, ranks, stats, rows: snapshot?.data ?? [], stale: snapshot?.stale ?? false,
        heroes: heroesResult.status === 'fulfilled' ? heroesResult.value : [],
        metadata: metadataResult.status === 'fulfilled' ? metadataResult.value : undefined,
        mate: mateResult.status === 'fulfilled' && mateResult.value ? mateResult.value : { mate: '暂不可用', together: '' },
        images: {
          avatar: avatarResult.status === 'fulfilled' ? avatarResult.value : undefined,
          badge: badgeResult.status === 'fulfilled' ? badgeResult.value : undefined,
        },
      })
      card.name = displayName(card.name)
      card.mate = displayName(card.mate)
      return { card, text: formatCardText(card) }
    })))

  if (imageMode) playerCommand.alias('rank', ...aliasesFor('rank'))
  else ctx.command('rank [query:text]', '查询玩家段位、胜率、爆头率和常用英雄')
    .alias(...aliasesFor('rank'))
    .usage('省略玩家时查询本人绑定账户；自动附带常用英雄统计；展示胜率、爆头率（按各英雄有效场次加权）；玩家参数格式与 查询 相同；未定级或暂无记录时会明确提示。')
    .example('段位 76561199741257120')
    .example('段位')
    .action(({ session }, query) => executeImage(session, () => withPlayer(session, query, async player => {
      const [rankResult, ranksResult, heroStatsResult, heroesResult] = await Promise.allSettled([
        client.getRank(player.accountId),
        client.getRanks(),
        client.getHeroStats(player.accountId),
        client.getHeroes(),
      ])
      if (rankResult.status === 'rejected') throw rankResult.reason
      if (ranksResult.status === 'rejected') throw ranksResult.reason
      const heroes = heroesResult.status === 'fulfilled' ? heroesResult.value : []
      return {
        caption: formatRank(player, rankResult.value, ranksResult.value, summarizePlayerStats(heroStatsResult)),
        followUps: [
          formatRankLastMatch(rankResult.value),
          formatHeroStatsSection(player, heroes, heroStatsResult),
        ],
      }
    })))

  ctx.command('ranks [queries:text]', '批量查询玩家段位')
    .alias(...aliasesFor('ranks'))
    .usage('用逗号分隔最多 5 个 SteamID3、SteamID64 或昵称；省略参数时查询本人绑定账户。')
    .example('批量查询 76561199741257120')
    .example('批量查询')
    .action(({ session }, queries) => executeQuery(session, async () => {
      let keywords = (queries ?? '').split(/[,，]/).map(value => value.trim()).filter(Boolean)
      if (!keywords.length) {
        const user = userContext(session)
        const binding = user ? await storage.getBinding(user.key) : undefined
        if (!binding) {
          return '缺少玩家参数，且当前账号尚未绑定 Steam 账户。\n用法：绑定 玩家\n示例：批量查询 76561199741257120'
        }
        keywords = [String(binding.accountId)]
      }
      if (keywords.length > 5) return '一次最多查询 5 名玩家的段位。'

      const resolutions = await Promise.all(keywords.map(keyword => client.resolvePlayer(keyword)))
      const items: BatchRankItem[] = []
      const accountIds: number[] = []
      for (const resolution of resolutions) {
        if (resolution.status === 'notFound') {
          items.push({ status: 'notFound', query: resolution.query })
        } else if (resolution.status === 'ambiguous') {
          items.push({ status: 'ambiguous', query: resolution.query, candidates: resolution.candidates })
        } else {
          items.push({
            status: 'ok',
            accountId: resolution.player.accountId,
            name: resolution.player.profile?.personaname,
          })
          accountIds.push(resolution.player.accountId)
        }
      }
      const ranks = await client.getRanks()
      if (accountIds.length) {
        const rankRows = await client.getRanksBatch(accountIds)
        const rankMap = new Map(rankRows.map(row => [row.account_id, row]))
        for (const item of items) {
          if (item.status === 'ok') item.rank = rankMap.get(item.accountId)
        }
      }
      const caption = formatBatchRanks(items, ranks)
      if (!imageMode || !accountIds.length) return caption
      return { text: caption, badge: await client.getRankAverageImage(accountIds).catch(() => undefined) }
    }))

  ctx.command('matches [query:text]', '查询玩家近期比赛')
    .alias(...aliasesFor('matches'))
    .usage('省略玩家时查询本人绑定账户；选项 -n 指定返回条数并需写在玩家参数前；默认 5 场，受 maxMatchCount 限制。')
    .option('count', '-n <count:posint> 返回条数', { fallback: defaultMatchCount })
    .example('战绩 -n 3 76561199741257120')
    .example('战绩')
    .action(async ({ session, options }, query) => executeQuery(session, () => withPlayer(session, query, async player => {
      const requestedCount = options?.count ?? defaultMatchCount
      if (requestedCount > config.maxMatchCount) return `一次最多查询 ${config.maxMatchCount} 场比赛。`
      const [history, heroes] = await Promise.all([client.getMatchHistory(player.accountId), client.getHeroes()])
      const matches = [...history].sort((a, b) => b.start_time - a.start_time).slice(0, requestedCount)
      if (!matches.length) return '暂无已收录的比赛记录。非 API 机器人 Steam 好友的账号可能存在数据延迟。'
      const report = historyReport(player, matches, heroes)
      if (imageMode) report.name = displayName(report.name)
      return { text: formatHistory(report), history: report }
    })))

  ctx.command('demo [matchId:string]', '获取比赛回放下载链接')
    .alias(...aliasesFor('demo'))
    .option('steam', '--steam 允许从 Steam 补查，消耗回源额度')
    .example('回放 12345678')
    .action(({ session, options }, matchId) => execute(session, async () => {
      const message = await client.getReplay(matchId ?? '', !!options?.steam)
      return safe(message)
    }))

  async function readMatch(matchId: string, equipment: boolean) {
    const [metadata, heroes] = await Promise.all([client.getMatchMetadata(matchId), client.getHeroes().catch(() => [])])
    const players = matchParticipants(metadata)
    const ids = players.flatMap(p => p.account_id ? [p.account_id] : [])
    const needItems = equipment && players.some(p => p.items?.length)
    const [names, items] = await Promise.all([profileNames(ids), needItems ? client.getItems() : undefined])
    return { metadata, report: matchReport(matchId, metadata, heroes, names, items?.gear) }
  }

  ctx.command('match-analysis <matchId:string>', '双方经济曲线与队内贡献')
    .alias(...aliasesFor('match-analysis'))
    .action(({ session }, matchId) => executeQuery(session, async () => {
      if (!/^[1-9]\d{0,31}$/.test(matchId)) return '比赛 ID 必须是正整数。'
      const { metadata, report } = await readMatch(matchId, false)
      if (!report.count) return '比赛暂无可分析的玩家数据。'
      return matchAnalysis(metadata, report)
    }, Infinity))

  ctx.command('match <matchId:string>', '查询单场比赛详情')
    .alias(...aliasesFor('match'))
    .usage('按阵营查看玩家、英雄、击杀/死亡/助攻、伤害、治疗和终局出装。首次查询可能需要等待 API 返回数据。')
    .example('比赛 12345678')
    .action(async ({ session }, matchId) => executeQuery(session, async () => {
      if (!/^[1-9]\d{0,31}$/.test(matchId)) return '比赛 ID 必须是正整数。'
      const { report: match } = await readMatch(matchId, true)
      if (imageMode) {
        for (const { members } of match.teams) {
          for (const row of members) {
            row.name = displayName(row.name)
            row.hero = displayName(row.hero)
          }
        }
      }
      return { text: formatReport(match), match }
    }, Infinity))

  ctx.command('hero-stats [query:text]', '查询玩家常用英雄统计')
    .alias(...aliasesFor('hero-stats'))
    .usage('省略玩家时查询本人绑定账户；输出按场次排序，最多显示 5 名英雄。')
    .example('常用英雄 76561199741257120')
    .example('常用英雄')
    .action(async ({ session }, query) => executeQuery(session, () => withPlayer(session, query, async player => {
      const [stats, heroes] = await Promise.all([client.getHeroStats(player.accountId), client.getHeroes()])
      if (!stats.data.length) return '暂无该玩家的英雄统计数据。'
      return formatHeroStats(player, stats, heroes)
    })))

  ctx.command('leaderboard [region:string]', '查询地区或英雄排行榜')
    .alias(...aliasesFor('leaderboard'))
    .usage('地区可选 Europe、Asia、NAmerica、SAmerica、Oceania；指定英雄时使用 --hero 英雄名。')
    .option('hero', '--hero <name:string> 英雄名称')
    .example('排行榜 Asia')
    .example('排行榜 Asia --hero 亚伯拉姆斯')
    .action(async ({ session, options }, region = 'Asia') => executeQuery(session, async () => {
      const normalized = REGIONS.find(item => item.toLocaleLowerCase() === region.toLocaleLowerCase())
      if (!normalized) return `地区无效，可选：${REGIONS.join('、')}。`
      const heroes = await client.getHeroes()
      let selectedHero
      if (options?.hero) {
        const picked = pickHero(heroes, options.hero)
        if (typeof picked === 'string') return picked
        selectedHero = picked
      }
      const leaderboard = await client.getLeaderboard(normalized, selectedHero?.id)
      if (!leaderboard.data.entries?.length) return '当前排行榜暂无数据。'
      return formatLeaderboard(leaderboard, normalized, heroes, selectedHero)
    }))

  ctx.command('rank-distribution', '查看各段位对局和玩家分布')
    .alias(...aliasesFor('rank-distribution'))
    .usage('数据每天更新一次，显示各段位的对局数和独立玩家数。')
    .action(({ session }) => executeQuery(session, async () => {
      const [distribution, ranks] = await Promise.all([client.getBadgeDistribution(), client.getRanks()])
      return formatRankDistribution(distribution, ranks)
    }))

  ctx.command('christmas [filter:text]', '查看圣诞物品图鉴')
    .alias(...aliasesFor('christmas'))
    .example('圣诞物品 武器 800')
    .action(({ session }, filter) => executeQuery(session, async () => christmasReport(filter, await client.getItems()), Infinity))

  ctx.command('build-items [name:text]', '查看英雄构筑中的常用物品统计')
    .alias(...aliasesFor('build-items'))
    .usage('可指定英雄名；不指定时统计全部英雄。数据每天更新一次。')
    .example('出装 亚伯拉姆斯')
    .action(async ({ session }, name) => executeQuery(session, () => withOptionalHero(name, async hero => {
      const [result, items] = await Promise.all([client.getBuildItemStats(hero?.id), client.getItems()])
      return buildItemsReport(result, hero, items.gear)
    })))

  ctx.command('hero-builds [name:text]', '查看英雄构筑表现')
    .alias(...aliasesFor('hero-builds'))
    .usage('可指定英雄名；显示场次最多的 5 套构筑，数据每天更新一次。')
    .example('英雄构筑 亚伯拉姆斯')
    .action(async ({ session }, name) => executeQuery(session, () => withOptionalHero(name, async (hero, heroes) => {
      const result = await client.getHeroBuildStats(hero?.id)
      return formatHeroBuilds(result, heroes, hero)
    })))

  ctx.command('counters <name:text>', '查看英雄对位数据')
    .alias(...aliasesFor('counters'))
    .usage('必须提供英雄名；可用 --enemy 英雄名 查看指定对位。数据每天更新一次。')
    .option('enemy', '--enemy <name:string> 对手英雄名')
    .example('英雄对位 --enemy 黑爪 亚伯拉姆斯')
    .action(async ({ session, options }, name) => executeQuery(session, async () => {
      if (!name?.trim()) return '请提供英雄名。\n示例：counters 亚伯拉姆斯'
      const heroes = await client.getHeroes()
      const hero = pickHero(heroes, name)
      if (typeof hero === 'string') return hero
      let enemy: Hero | undefined
      if (options?.enemy) {
        const picked = pickHero(heroes, options.enemy)
        if (typeof picked === 'string') return picked
        enemy = picked
      }
      const result = await client.getHeroCounterStats()
      return formatHeroCounters(result, heroes, hero, enemy)
    }))

  ctx.command('lane-matchups <name:text>', '查看双人路对线组合数据')
    .alias(...aliasesFor('lane-matchups'))
    .usage('使用 对线组合 --enemy 敌方英雄1,敌方英雄2 [--lane 分路编号] 我方英雄1,我方英雄2。数据每天更新一次。')
    .option('enemy', '--enemy <names:string> 敌方两名英雄，逗号分隔')
    .option('lane', '--lane <lane:string> 分路编号')
    .example('对线组合 --enemy 黑爪,暗影 亚伯拉姆斯,奇点')
    .action(async ({ session, options }, names) => executeQuery(session, async () => {
      const enemyNames = options?.enemy
      if (!enemyNames?.trim()) return '缺少敌方英雄。\n用法：lane-matchups 我方英雄1,我方英雄2 --enemy 敌方英雄1,敌方英雄2'
      if (options?.lane && !/^\d+(?:,\d+)*$/.test(options.lane)) return '分路编号必须是数字或逗号分隔的数字。'
      const heroes = await client.getHeroes()
      const ours = pickHeroPair(heroes, names)
      if (typeof ours === 'string') return ours
      const theirs = pickHeroPair(heroes, enemyNames)
      if (typeof theirs === 'string') return theirs
      const result = await client.getLaneMatchupStats(
        ours.map(hero => hero.id),
        theirs.map(hero => hero.id),
        options?.lane,
      )
      return formatLaneMatchups(result, heroes)
    }))

  ctx.command('hero-rank [metric:string]', '查看英雄指标榜单')
    .alias(...aliasesFor('hero-rank'))
    .usage(`指标可选：${METRIC_NAMES}；默认胜率。数据每天更新一次。`)
    .example('英雄榜 胜率')
    .action(async ({ session }, input) => executeQuery(session, async () => {
      const metric = resolveMetric(input, 'winrate')
      if (typeof metric === 'string') return metric
      const [result, heroes] = await Promise.all([client.getHeroScoreboard(metric.api), client.getHeroes()])
      return formatHeroRank(result, heroes, metric)
    }))

  ctx.command('top-players [metric:string]', '查看玩家指标榜单')
    .alias(...aliasesFor('top-players'))
    .usage(`指标可选：${METRIC_NAMES}；默认段位。可用 --hero 英雄名 筛选。数据每天更新一次。`)
    .option('hero', '--hero <name:string> 英雄名称')
    .example('玩家榜 胜率')
    .example('玩家榜 --hero 亚伯拉姆斯 胜率')
    .action(async ({ session, options }, input) => executeQuery(session, async () => {
      const metric = resolveMetric(input, 'rank')
      if (typeof metric === 'string') return metric
      const heroes = await client.getHeroes()
      let hero: Hero | undefined
      if (options?.hero) {
        const picked = pickHero(heroes, options.hero)
        if (typeof picked === 'string') return picked
        hero = picked
      }
      const result = await client.getPlayerScoreboard(metric.api, hero?.id)
      const names = await profileNames(result.data.slice(0, 10).map(entry => entry.account_id))
      const ranks = ['rank', 'peak_rank'].includes(metric.api) ? await client.getRanks() : []
      return formatPlayerRank(result, names, ranks, metric)
    }))

  ctx.command('accolade <query:text>', '查询荣誉说明')
    .alias(...aliasesFor('accolade'))
    .usage('可填写荣誉名称或数字 ID。')
    .example('荣誉 kills')
    .action(async ({ session }, query) => executeQuery(session, async () => {
      if (!query?.trim()) return '请提供荣誉名称或 ID。'
      const value = query.trim()
      const accolade = /^\d+$/.test(value)
        ? await client.getAccoladeById(Number(value))
        : await client.getAccoladeByName(value)
      return formatAccolade(accolade)
    }))

  ctx.command('npc [name:text]', '查看 NPC、野怪和首领资料')
    .alias(...aliasesFor('npc'))
    .usage('不带名称时分页列出单位；带名称查看生命、移速、赏金等资料。')
    .option('page', '-p <page:posint> 列表页码', { fallback: 1 })
    .example('野怪')
    .example('野怪 名称')
    .action(async ({ session, options }, name) => executeQuery(session, async () => {
      const npcs = await client.getNpcUnits()
      if (!name?.trim()) return formatNpcList(npcs, options?.page ?? 1)
      const keyword = name.trim().toLocaleLowerCase()
      const exact = npcs.filter(npc =>
        (npc.name ?? '').toLocaleLowerCase() === keyword || npc.class_name.toLocaleLowerCase() === keyword,
      )
      const matches = exact.length ? exact : npcs.filter(npc =>
        (npc.name ?? '').toLocaleLowerCase().includes(keyword) || npc.class_name.toLocaleLowerCase().includes(keyword),
      )
      if (!matches.length) return `未找到 NPC 单位“${safe(name)}”。`
      if (matches.length > 1) {
        return `找到多个 NPC 单位，请输入更准确的名称：\n${matches.slice(0, 5)
          .map(npc => `- ${safe(npc.name ?? npc.class_name)}`).join('\n')}`
      }
      return formatNpcDetail(matches[0])
    }))

  ctx.command('seasons', '查看排位赛季信息')
    .alias(...aliasesFor('seasons'))
    .usage('显示赛季类型、定级要求、最低胜场、允许组队人数和时间区间。')
    .action(({ session }) => executeQuery(session, async () => {
      return formatRankedSeasons(await client.getRankedSeasons())
    }))

  ctx.command('api-status', '查看 Deadlock API 服务状态')
    .alias(...aliasesFor('api-status'))
    .usage('显示 ClickHouse、数据库连接池和 Redis 是否正常。')
    .action(({ session }) => executeQuery(session, async () => {
      return formatHealth(await client.getHealth())
    }))

  ctx.command('enemies [query:text]', '查看玩家常遇到的对手')
    .alias(...aliasesFor('enemies'))
    .usage('省略玩家时查询本人绑定账户；显示交手次数最多的 5 名对手；数据每天更新一次。')
    .example('对手 76561199741257120')
    .example('对手')
    .action(async ({ session }, query) => executeQuery(session, () => withPlayer(session, query, async player => {
      const result = await client.getEnemyStats(player.accountId)
      const ids = [...result.data].sort((a, b) => b.matches_played - a.matches_played).slice(0, 5)
        .map(item => item.enemy_id).filter((id): id is number => id !== undefined)
      const names = await profileNames(ids)
      return formatRelationStats(result, 'enemy', player, names)
    })))

  ctx.command('mates [query:text]', '查看玩家常组队的队友')
    .alias(...aliasesFor('mates'))
    .usage('省略玩家时查询本人绑定账户；显示同队次数最多的 5 名队友；--party 仅统计同队 Steam 好友。数据每天更新一次。')
    .option('party', '--party 仅统计同队 Steam 好友')
    .example('队友 76561199741257120')
    .example('队友 --party')
    .action(async ({ session, options }, query) => executeQuery(session, () => withPlayer(session, query, async player => {
      const party = Boolean(options?.party)
      const result = await client.getMateStats(player.accountId, party)
      const ids = [...result.data].sort((a, b) => b.matches_played - a.matches_played).slice(0, 5)
        .map(item => item.mate_id).filter((id): id is number => id !== undefined)
      const names = await profileNames(ids)
      return formatRelationStats(result, 'mate', player, names, party)
    })))

  ctx.command('crosshair-image <code:text>', '将准星分享码渲染为 PNG 图片')
    .alias(...aliasesFor('crosshair-image'))
    .usage('准星码可以是游戏内复制的 DL.… 分享码、准星控制台命令，或内置准星编号 1-4；选项写在准星码前。')
    .option('height', '--height <height:posint> 屏幕高度像素，480-4320，默认 1080')
    .option('scale', '--scale <scale:posint> 放大倍率，1-16，默认 1')
    .example('准星图片 DL.xxxx')
    .example('准星图片 1')
    .example('准星图片 --height 1080 --scale 4 DL.xxxx')
    .action(({ session, options }, code) => executeImage(session, async () => {
      const checked = checkCrosshairCode(code)
      if (typeof checked === 'string') return checked
      const render = parseRenderOptions(options)
      if (typeof render === 'string') return render
      const quotaError = await checkCrosshairQuota(session)
      if (quotaError) return quotaError
      const buffer = await client.getCrosshairImage(checked.code, {
        screenHeight: render.height,
        scale: render.scale,
      })
      await consumeCrosshairQuota(session)
      return {
        buffer,
        caption: formatCrosshairImageCaption('code', render.height, render.scale, checked.preset?.label),
        fallbackHint: '可使用 准星解码 查看准星参数。',
      }
    }))

  ctx.command('crosshair-decode <code:text>', '将准星分享码解码为设置参数')
    .alias(...aliasesFor('crosshair-decode'))
    .usage('支持 DL.… 分享码、准星控制台命令或内置准星编号 1-4；输出中文设置摘要。')
    .example('准星解码 DL.xxxx')
    .example('准星解码 1')
    .action(async ({ session }, code) => execute(session, async () => {
      const checked = checkCrosshairCode(code)
      if (typeof checked === 'string') return checked
      const quotaError = await checkCrosshairQuota(session)
      if (quotaError) return quotaError
      const settings = await client.decodeCrosshairCode(checked.code)
      await consumeCrosshairQuota(session)
      return formatCrosshairSettings(settings)
    }))

  ctx.command('crosshair-encode [settings:text]', '将准星设置编码为分享码')
    .alias(...aliasesFor('crosshair-encode'))
    .usage('使用 key=value 设置项，空格、分号或逗号分隔；省略项使用游戏默认值。可用项见 帮助 准星生成。')
    .example('准星生成 dot_size=4 color_r=255 color_g=0 color_b=0')
    .example('准星生成')
    .action(async ({ session }, input) => execute(session, async () => {
      const parsed = parseCrosshairSettingsInput(input)
      if (typeof parsed === 'string') return parsed
      const quotaError = await checkCrosshairQuota(session)
      if (quotaError) return quotaError
      const code = await client.encodeCrosshairSettings(parsed)
      await consumeCrosshairQuota(session)
      return formatCrosshairCode(code)
    }))

  ctx.command('crosshair-preview [settings:text]', '将准星设置渲染为 PNG 预览图')
    .alias(...aliasesFor('crosshair-preview'))
    .usage('设置写法与 准星生成 相同；选项写在设置前。')
    .option('height', '--height <height:posint> 屏幕高度像素，480-4320，默认 1080')
    .option('scale', '--scale <scale:posint> 放大倍率，1-16，默认 1')
    .example('准星预览 dot_size=4 pip_gap=6')
    .example('准星预览 --height 1080 --scale 4 color_r=255 color_g=0 color_b=0')
    .action(({ session, options }, input) => executeImage(session, async () => {
      const render = parseRenderOptions(options)
      if (typeof render === 'string') return render
      const parsed = parseCrosshairSettingsInput(input)
      if (typeof parsed === 'string') return parsed
      const quotaError = await checkCrosshairQuota(session)
      if (quotaError) return quotaError
      const buffer = await client.getCrosshairSettingsImage(parsed, {
        screenHeight: render.height,
        scale: render.scale,
      })
      await consumeCrosshairQuota(session)
      return {
        buffer,
        caption: formatCrosshairImageCaption('settings', render.height, render.scale),
        fallbackHint: '可使用 准星生成 生成分享码。',
      }
    }))

  ctx.command('crosshair-presets [index:string]', '查看内置准星列表或完整分享码')
    .alias(...aliasesFor('crosshair-presets'))
    .usage('不带参数列出内置准星；带编号 1-4 查看完整分享码。内置准星可直接用编号传给 准星解码 和 准星图片。')
    .example('内置准星')
    .example('内置准星 1')
    .action(({ session }, index) => execute(session, async () => formatBuiltinCrosshairDetail(index)))

  ctx.command('room-create', '创建自定义房间')
    .alias(...aliasesFor('room-create'))
    .usage('普通用户需先 绑定 Steam 账户，并受房间数量和创建冷却限制；管理员白名单不受限制。可自定义地区、模式、最低人数、公开房间和随机分路。')
    .option('region', '--region <region:string> 服务器地区，例如 新加坡、香港、日本、美西')
    .option('mode', '--mode <mode:string> 游戏模式：normal（普通）或 street_brawl（街头乱斗），默认 normal')
    .option('minRoster', '--min-roster <minRoster:posint> 最低人数，1-12')
    .option('public', '--public 创建公开房间')
    .option('randomLanes', '--random-lanes 随机分路')
    .example('创建房间')
    .example('创建房间 --region 新加坡 --mode normal --min-roster 8')
    .example('创建房间 --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes')
    .action(async ({ session, options }) => execute(session, async () => {
      const user = userContext(session)
      if (!user) return '无法识别当前用户，无法创建自定义房间。'
      const regionResult = normalizeRegion(options?.region)
      if (regionResult.error) return regionResult.error
      const region = regionResult.value
      const modeResult = normalizeGameMode(options?.mode)
      if (modeResult.error) return modeResult.error
      const mode = modeResult.value
      const minRoster = options?.minRoster
      if (minRoster !== undefined && (!Number.isInteger(minRoster) || minRoster < 1 || minRoster > 12)) {
        return '最低人数必须是 1 到 12 之间的整数。'
      }

      const admin = isAdmin(session)
      if (!admin) {
        const binding = await storage.getBinding(user.key)
        if (!binding) {
          return '创建自定义房间前请先绑定 Steam 账户。\n用法：绑定 玩家\n示例：绑定 76561199741257120'
        }
        const rooms = await loadOwnedRooms(user.key)
        const active = rooms.filter(statusActive)
        if (active.length >= (config.roomMaxActive ?? 1)) {
          const room = active[0]
          return `你已有进行中的自定义房间（房间码 ${safe(room.partyCode)}）。\n查看：房间信息\n先关闭：关闭房间 ${safe(room.partyCode)}`
        }
        const cooldown = config.roomCreateCooldown ?? 300000
        if (cooldown > 0 && rooms.length) {
          const latest = Math.max(...rooms.map(room => room.createdAt.getTime()))
          const remaining = latest + cooldown - Date.now()
          if (remaining > 0) {
            return `创建自定义房间的冷却中，请在 ${Math.ceil(remaining / 1000)} 秒后再试。`
          }
        }
      }

      const body: CreateCustomRoomRequest = {}
      if (region) body.server_region = region
      if (mode) body.game_mode = mode
      if (minRoster !== undefined) body.min_roster_size = minRoster
      if (options?.public) body.is_publicly_visible = true
      if (options?.randomLanes) body.randomize_lanes = true

      const created = await client.createCustomRoom(body)
      const now = new Date()
      const room: RoomRecord = {
        id: `${user.key}:${created.party_id}`,
        ownerKey: user.key,
        lobbyId: created.party_id,
        partyCode: created.party_code,
        status: 'open',
        matchId: '',
        region: region ?? '',
        gameMode: mode ?? 'normal',
        minRosterSize: minRoster,
        isPubliclyVisible: Boolean(options?.public),
        randomizeLanes: Boolean(options?.randomLanes),
        createdAt: now,
        updatedAt: now,
        expiresAt: new Date(now.getTime() + ROOM_TTL),
        platform: session?.platform,
        selfId: session?.selfId ?? session?.bot?.selfId,
        channelId: session?.channelId,
        guildId: session?.guildId,
        ownerUserId: session?.userId ?? user.userId,
        isDirect: session ? (typeof session.isDirect === 'boolean' ? session.isDirect : !session.guildId) : undefined,
      }
      await storage.saveRoom(room)
      logRoom(ctx, '房间已保存', {
        room: roomReference(room.lobbyId), platform: room.platform, status: room.status,
        hasChannel: Boolean(room.channelId), hasBotId: Boolean(room.selfId), hasGuild: Boolean(room.guildId),
      })
      return formatRoomCreated(roomSummary(room), now.getTime())
    }))

  ctx.command('room-info [code:string]', '查看自己的自定义房间')
    .alias(...aliasesFor('room-info'))
    .usage('不带房间码时查看当前有效房间；显示地区、模式、最低人数、公开房间、随机分路、有效期和对局 ID；管理员可查看多个房间，使用 房间信息 房间码 选择。')
    .example('房间信息')
    .example('房间信息 ABC123')
    .action(async ({ session }, code) => execute(session, async () => {
      const user = userContext(session)
      if (!user) return '无法识别当前用户。'
      let rooms = await loadOwnedRooms(user.key)
      logRoom(ctx, '房间记录已读取', { count: rooms.length })
      rooms = await Promise.all(rooms.map(room =>
        room.status === 'started' && !room.matchId ? refreshMatchId(room) : room,
      ))
      const keyword = code?.trim()
      if (keyword) {
        const normalized = keyword.toUpperCase()
        const room = rooms.find(item => item.partyCode.toUpperCase() === normalized)
        if (!room) return `未找到当前账号名下的房间“${safe(keyword)}”。\n查看自己的房间：房间信息`
        return formatRoomDetail(roomSummary(room))
      }
      const active = rooms.filter(statusActive)
      if (active.length === 1) return formatRoomDetail(roomSummary(active[0]))
      if (active.length > 1) return formatRoomList(active.map(roomSummary))
      if (rooms.length) return formatRoomList(rooms.slice(0, 5).map(roomSummary))
      return formatRoomList([])
    }))

  ctx.command('room-ready [code:string]', '让自定义房间 Bot 准备')
    .alias(...aliasesFor('room-ready'))
    .usage('默认操作最新有效房间；带房间码可指定自己的房间。')
    .example('准备')
    .example('准备 ABC123')
    .action(({ session }, code) => execute(session, () => withOwnedRoom(session, code, async room => {
      await client.readyCustomRoom(room.lobbyId)
      const updated = await updateRoomStatus(room, 'ready')
      return formatRoomAction(roomSummary(updated), 'ready')
    })))

  ctx.command('room-unready [code:string]', '取消自定义房间 Bot 准备')
    .alias(...aliasesFor('room-unready'))
    .usage('默认操作最新有效房间；带房间码可指定自己的房间。')
    .example('取消准备')
    .example('取消准备 ABC123')
    .action(({ session }, code) => execute(session, () => withOwnedRoom(session, code, async room => {
      await client.unreadyCustomRoom(room.lobbyId)
      const updated = await updateRoomStatus(room, 'unready')
      return formatRoomAction(roomSummary(updated), 'unready')
    })))

  ctx.command('room-start [code:string]', '开始自定义房间比赛')
    .alias(...aliasesFor('room-start'))
    .usage('默认操作最新有效房间；带房间码可指定自己的房间。开始后尝试获取对局 ID，比赛结束后自动推送结果。')
    .example('开始比赛')
    .example('开始比赛 ABC123')
    .action(({ session }, code) => execute(session, () => withOwnedRoom(session, code, async room => {
      await client.startCustomRoom(room.lobbyId)
      let updated = await updateRoomStatus(room, 'started')
      let matchId: number | undefined
      try {
        if (/^\d+$/.test(updated.lobbyId)) {
          matchId = await client.getCustomMatchId(updated.lobbyId)
          updated = await updateRoomStatus(updated, 'started', { matchId: String(matchId) })
        }
      } catch (error) {
        logRoom(ctx, '开赛后对局 ID 暂不可用', { room: roomReference(room.lobbyId), ...roomErrorDetails(error) })
      }
      return formatRoomAction(roomSummary(updated), 'started', { matchId })
    })))

  ctx.command('room-leave [code:string]', '让 Bot 离开自定义房间')
    .alias(...aliasesFor('room-leave'))
    .usage('默认操作最新有效房间；带房间码可指定自己的房间。离开后本地房间关闭。')
    .example('关闭房间')
    .example('关闭房间 ABC123')
    .action(({ session }, code) => execute(session, () => withOwnedRoom(session, code, async room => {
      await client.leaveCustomRoom(room.lobbyId)
      const updated = await updateRoomStatus(room, 'left')
      return formatRoomAction(roomSummary(updated), 'left')
    })))

  ctx.command('live-url [target:string]', '查询比赛直播地址')
    .alias(...aliasesFor('live-url'))
    .usage('参数可以是比赛 ID 或自己的自定义房间码；省略时使用自己最新开始的自定义房间。需要直播地址已由玩家或赛事方上报。')
    .example('比赛直播 12345678')
    .example('比赛直播 CODE1')
    .action(({ session }, target) => execute(session, async () => {
      const resolved = await resolveLiveTarget(session, target)
      if (typeof resolved === 'string') return resolved
      const live = await client.getLiveUrl(resolved.matchId)
      return formatLiveUrl(resolved.matchId, live)
    }))

  ctx.command('live-publish <url:string> [target:string]', '上报比赛直播地址')
    .alias(...aliasesFor('live-publish'))
    .usage('通过 N4 上报直播地址，记录保留 1 小时，比赛仍在进行时请定期重新上报；目标可以是比赛 ID 或自己的自定义房间码，省略时使用自己最新开始的自定义房间。')
    .example('上报直播 https://example.com/live 12345678')
    .example('上报直播 https://example.com/live CODE1')
    .action(({ session }, url, target) => execute(session, async () => {
      const broadcastUrl = normalizeBroadcastUrl(url)
      if (!/^https?:\/\//i.test(broadcastUrl)) return broadcastUrl
      const resolved = await resolveLiveTarget(session, target)
      if (typeof resolved === 'string') return resolved
      const lobbyId = resolved.lobbyId ? Number(resolved.lobbyId) : undefined
      await client.ingestLiveUrls([{
        match_id: Number(resolved.matchId),
        broadcast_url: broadcastUrl,
        ...(lobbyId !== undefined && Number.isSafeInteger(lobbyId) ? { lobby_id: lobbyId } : {}),
      }])
      return formatLiveIngest(resolved.matchId, broadcastUrl, resolved.lobbyId)
    }))
}
