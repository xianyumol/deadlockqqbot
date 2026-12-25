import { createHash, randomUUID } from 'node:crypto'
import { mkdir, open, rename, unlink, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { logRoom, roomErrorDetails, roomReference } from './room-diagnostics'
import { Context } from 'koishi'
import { Config } from './config'
import { compactUpgrades, icons, ItemSource, mapUpgrades, Upgrade } from './loadout'
import { ReplayRecord, replayMessage } from './replay'
import { DeadlockStorage } from './database'
import { EndpointId, buildEndpointPath, resolveEndpoint } from './policy'
import { formatShanghaiDateTime, SnapshotCache, SnapshotResult, SnapshotUnavailableError } from './snapshot'
import {
  Accolade,
  AccountRank,
  BadgeDistributionEntry,
  BuildItemStats,
  CreateCustomRoomRequest,
  CrosshairCode,
  CrosshairSettings,
  CustomMatchIdResponse,
  CustomRoomCreated,
  HealthStatus,
  Hero,
  HeroBuildStats,
  HeroCounterStats,
  HeroScoreboardEntry,
  HeroStats,
  IngestLiveUrl,
  LaneMatchupStats,
  Leaderboard,
  MatchMetadata,
  MatchSpectateResponse,
  NpcUnit,
  PlayerMatchHistoryEntry,
  PlayerRelationStats,
  PlayerScoreboardEntry,
  RankAsset,
  RankedSeason,
  RankResponse,
  Region,
  ResolvedPlayer,
  SteamProfile,
} from './types'

const STEAM_ID64_BASE = 76561197960265728n
const MAX_ACCOUNT_ID = 4294967295n
const HERO_STATS_TTL = 60 * 60 * 1000
const HERO_STATS_STALE = 24 * 60 * 60 * 1000
const RANK_TTL = 60 * 1000
const RANK_BATCH_TTL = 60 * 1000
const MATCH_HISTORY_TTL = 60 * 1000
const PROFILE_TTL = 5 * 60 * 1000
const SEARCH_TTL = 60 * 1000
const HEALTH_TTL = 30 * 1000
const MAX_CROSSHAIR_IMAGE_BYTES = 5 * 1024 * 1024
const RANK_IMAGE_TTL = 5 * 60 * 1000
const AVATAR_REFRESH_MS = 30 * 24 * 60 * 60 * 1000
const AVATAR_MEMORY_MS = 5 * 60 * 1000
const MAX_AVATAR_BYTES = 1024 * 1024

function isSteamAvatar(data: Buffer) {
  return data.length >= 45 && data.length <= MAX_AVATAR_BYTES
    && data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9
}

function publicProfile(profile: SteamProfile): SteamProfile {
  return {
    account_id: profile.account_id,
    personaname: profile.personaname,
    profileurl: profile.profileurl,
    matches_played_last_30d: profile.matches_played_last_30d,
  }
}

type HttpClient = Context['http']
export interface HeroSample { hero_id: number; wins: number; matches: number }
interface PublishedBuild {
  hero_build?: {
    hero_build_id: number; hero_id: number; name?: string
    details?: {
      mod_categories?: { name?: string; optional?: boolean; mods?: { ability_id: number }[] }[]
      ability_order?: { currency_changes?: { ability_id: number; delta: number }[] }
    }
  }
}

export interface BuildOption {
  id: number; name: string; matches: number; wins: number; players: number
  groups: { name: string; optional: boolean; ids: number[] }[]
  abilities: number[]
}

export interface ItemSample { item_id: number; wins: number; matches: number; sold: number; avg_buy_time_s: number }
export interface SkillSample { abilities: number[]; matches: number; wins: number; avg_upgrade_times_s: number[] }

type Query = Record<string, string | number | boolean>

interface CacheEntry<T> {
  value: T
  expiresAt: number
}

export type PlayerResolution =
  | { status: 'ok'; player: ResolvedPlayer }
  | { status: 'notFound'; query: string }
  | { status: 'ambiguous'; query: string; candidates: SteamProfile[] }

export class UserInputError extends Error {}

export class DeadlockApiError extends Error {
  constructor(message: string, public status?: number, public retryAfter?: string) {
    super(message)
    this.name = 'DeadlockApiError'
  }
}

export function parseAccountId(input: string): number | undefined {
  const value = input.trim()
  const steamId3 = value.match(/^\[U:1:(\d{1,10})\]$/)
  const communityProfile = value.match(
    /^(?:https?:\/\/)?(?:www\.)?steamcommunity\.com\/profiles\/(\d+)(?:[/?#].*)?$/i,
  )
  const digits = steamId3?.[1] ?? communityProfile?.[1] ?? (/^\d+$/.test(value) ? value : undefined)
  if (!digits) return

  const id = BigInt(digits)
  if (id <= MAX_ACCOUNT_ID) return Number(id)
  const accountId = id - STEAM_ID64_BASE
  if (accountId >= 0n && accountId <= MAX_ACCOUNT_ID) return Number(accountId)
  throw new UserInputError('Steam ID 无效，请输入 SteamID3、SteamID64、[U:1:账号ID] 或 Steam 社区个人资料链接。')
}

function readHeader(headers: unknown, name: string): string | undefined {
  if (!headers || typeof headers !== 'object') return
  const getter = (headers as { get?: unknown }).get
  if (typeof getter === 'function') {
    const value = getter.call(headers, name) as unknown
    return value == null ? undefined : String(value)
  }
  const record = headers as Record<string, unknown>
  return String(record[name] ?? record[name.toLowerCase()] ?? '') || undefined
}

function ensureArray<T>(value: T[], endpoint: string): T[] {
  if (!Array.isArray(value)) throw new DeadlockApiError(`API 返回了无效数据：${endpoint}`)
  return value
}

export function hasMatchPlayers(metadata: MatchMetadata): boolean {
  const players = metadata.match_info?.players ?? metadata.players
  return Array.isArray(players) && players.length > 0
}

export function hasMatchResult(metadata: MatchMetadata): boolean {
  if (!metadata || typeof metadata !== 'object') return false
  const info = metadata.match_info ?? metadata
  const players = info.players ?? metadata.players
  if (!Array.isArray(players) || !players.length) return false
  const duration = info.duration_s ?? info.match_duration_s
  return (typeof duration === 'number' && duration > 0) || info.winning_team !== undefined
}

function crosshairParams(settings: CrosshairSettings, extra: Query = {}): Query {
  const params: Query = { ...extra }
  for (const [key, value] of Object.entries(settings)) {
    if (value !== undefined && value !== null) params[key] = value as string | number | boolean
  }
  return params
}

function sanitizeCustomRoomRequest(options: CreateCustomRoomRequest): Record<string, unknown> {
  const body: Record<string, unknown> = {}
  if (options.server_region !== undefined) body.server_region = options.server_region
  if (options.game_mode !== undefined) body.game_mode = options.game_mode
  if (options.min_roster_size !== undefined) body.min_roster_size = options.min_roster_size
  if (options.is_publicly_visible !== undefined) body.is_publicly_visible = options.is_publicly_visible
  if (options.randomize_lanes !== undefined) body.randomize_lanes = options.randomize_lanes
  return body
}

function mapCrosshairError(error: unknown): unknown {
  if (error instanceof DeadlockApiError && error.status === 400) {
    return new UserInputError('准星码无效、设置超出范围或准星过大，请检查后重试。')
  }
  return error
}

function cacheHash(value: string): string {
  return createHash('sha256').update(value).digest('hex')
}

function canonicalCrosshairSettings(settings: CrosshairSettings): string {
  const keys = Object.keys(settings)
    .filter(key => (settings as Record<string, unknown>)[key] !== undefined)
    .sort()
  return JSON.stringify(keys.map(key => [key, (settings as Record<string, unknown>)[key]]))
}

function mapRoomError(error: unknown, action: string): unknown {
  if (error instanceof DeadlockApiError) {
    if (error.status === 400) {
      return new UserInputError(`自定义房间${action}失败：参数无效或房间已失效。`)
    }
    if (error.status === 500) {
      return new DeadlockApiError(`自定义房间${action}失败，请稍后重试或调整房间参数。`, error.status)
    }
  }
  return error
}

function mapRankImageError(error: unknown): unknown {
  if (error instanceof DeadlockApiError) {
    if (error.status === 400) return new UserInputError('账号 ID 无效，无法获取段位图片。')
    if (error.status === 403) return new DeadlockApiError('该玩家段位信息受保护或段位图片暂不可用。', error.status)
    if (error.status === 404) return new DeadlockApiError('该段位暂无可用图片。', error.status)
    if (error.status === 500) return new DeadlockApiError('段位图片生成失败，请稍后重试。', error.status)
  }
  return error
}

function mapLiveUrlError(error: unknown, action: 'query' | 'ingest'): unknown {
  if (error instanceof DeadlockApiError) {
    if (error.status === 400) {
      return new UserInputError(action === 'ingest'
        ? '直播地址或比赛 ID 无效，请检查格式后重试。'
        : '比赛 ID 无效。')
    }
    if (error.status === 404 && action === 'query') {
      return new UserInputError('该比赛暂无可用直播地址，或比赛尚未开始直播。')
    }
    if (error.status === 500) {
      return new DeadlockApiError(action === 'ingest'
        ? '上报直播地址失败，请稍后重试。'
        : '获取比赛直播地址失败，请稍后重试。', error.status)
    }
  }
  return error
}

export class DeadlockClient {
  private http: HttpClient
  private storage: DeadlockStorage
  private cache: SnapshotCache
  private heroes?: CacheEntry<Hero[]>
  private ranks?: CacheEntry<RankAsset[]>
  private heroesPending?: Promise<Hero[]>
  private ranksPending?: Promise<RankAsset[]>

  constructor(
    private ctx: Context,
    private config: Config,
    options: { now?: () => number; storage?: DeadlockStorage } = {},
  ) {
    this.http = ctx.http.extend({
      baseURL: config.baseUrl.replace(/\/+$/, ''),
      timeout: config.timeout,
      headers: config.apiKey?.trim() ? { 'X-API-KEY': config.apiKey.trim() } : {},
    })
    this.storage = options.storage ?? new DeadlockStorage(ctx)
    if (!options.storage) this.storage.setup()
    this.cache = new SnapshotCache(this.storage, ctx.logger, options.now)
  }

  dispose() {
    this.heroes = undefined
    this.ranks = undefined
    this.heroesPending = undefined
    this.ranksPending = undefined
    this.cache.dispose()
  }

  async getPatches(): Promise<unknown[]> {
    return ensureArray(await this.request<unknown[]>('Q1'), '/v2/patches')
  }

  private toApiError(error: unknown, path: string): DeadlockApiError {
    if (error instanceof DeadlockApiError) return error
    const response = (error as { response?: {
      status?: number
      headers?: unknown
    } }).response
    const status = response?.status
    const retryAfter = readHeader(response?.headers, 'retry-after')
    this.ctx.logger.debug(`Deadlock API 请求失败：${path}，状态 ${status ?? '无响应'}`)

    const wait = retryAfter ? `，请在 ${retryAfter} 秒后重试` : ''
    if (status === 400) return new DeadlockApiError('API 拒绝了请求参数，请检查输入。', status)
    if (status === 404) return new DeadlockApiError('未找到对应数据，请检查 ID 是否正确。', status)
    if (status === 429) return new DeadlockApiError(`API 请求过于频繁${wait}。`, status, retryAfter)
    if (status === 500) return new DeadlockApiError('Deadlock API 服务内部错误，请稍后重试。', status)
    if (status === 503) return new DeadlockApiError(`API 服务当前繁忙${wait}。`, status, retryAfter)
    if (status === 504) return new DeadlockApiError(`API 查询超时${wait}，请稍后重试。`, status, retryAfter)
    if (status) return new DeadlockApiError(`Deadlock API 请求失败（HTTP ${status}），请稍后重试。`, status)
    return new DeadlockApiError('无法连接 Deadlock API 或请求已超时，请稍后重试。')
  }

  private async request<T>(
    id: EndpointId,
    options: { path?: Record<string, string | number>; params?: Query; body?: unknown; roomId?: string } = {},
  ): Promise<T> {
    const endpoint = resolveEndpoint(id)
    const path = buildEndpointPath(id, options.path)
    const trace = /^O[1-6]$/.test(id) || options.roomId !== undefined
    const startedAt = Date.now()
    const room = roomReference(options.roomId ?? options.path?.party_id ?? options.path?.lobby_id)
    const route = `${endpoint.method} ${endpoint.path}`
    let result: T
    try {
      result = endpoint.method === 'POST'
        ? await this.http.post<T>(path, options.body ?? {})
        : await this.http.get<T>(path, { params: options.params })
    } catch (error) {
      if (trace) logRoom(this.ctx, 'API 失败', {
        room, endpoint: id, route, elapsedMs: Date.now() - startedAt, ...roomErrorDetails(error),
      }, 'warn')
      throw this.toApiError(error, trace ? route : `${endpoint.method} ${path}`)
    }
    if (trace) logRoom(this.ctx, 'API 成功', { room, endpoint: id, route, elapsedMs: Date.now() - startedAt })
    return result
  }

  private async requestBinary(
    id: EndpointId,
    options: { path?: Record<string, string | number>; params?: Query } = {},
  ): Promise<Buffer> {
    const endpoint = resolveEndpoint(id)
    if (endpoint.method !== 'GET') throw new Error(`接口 ${id} 不支持二进制 GET 请求。`)
    const path = buildEndpointPath(id, options.path)
    let data: ArrayBuffer | Buffer | Uint8Array
    try {
      data = await this.http.get<ArrayBuffer | Buffer | Uint8Array>(path, {
        params: options.params,
        responseType: 'arraybuffer',
      } as any)
    } catch (error) {
      throw this.toApiError(error, `GET ${path}`)
    }
    const buffer = Buffer.isBuffer(data) ? data : Buffer.from(data as ArrayBuffer)
    if (!buffer.length) throw new DeadlockApiError('图片生成失败，API 返回了空内容。')
    if (buffer.length > MAX_CROSSHAIR_IMAGE_BYTES) {
      throw new DeadlockApiError('图片过大，请稍后重试。')
    }
    if (buffer.length < 8 || buffer[0] !== 0x89 || buffer[1] !== 0x50 || buffer[2] !== 0x4e || buffer[3] !== 0x47) {
      throw new DeadlockApiError('API 返回了无效的图片数据。')
    }
    return buffer
  }

  private async readAsset<T>(key: string, ttl: number): Promise<{ data: T; expiresAt: number } | undefined> {
    try {
      return await this.storage.getAsset<T>(key, ttl)
    } catch (error) {
      this.ctx.logger.warn(error, `读取 Deadlock 数据库缓存失败：${key}`)
      return
    }
  }

  private async writeAsset(key: string, data: unknown) {
    try {
      await this.storage.setAsset(key, data)
    } catch (error) {
      this.ctx.logger.warn(error, `写入 Deadlock 数据库缓存失败：${key}`)
    }
  }

  private async readCrosshairCache<T>(key: string): Promise<T | undefined> {
    try {
      const row = await this.storage.getCrosshairCache(key)
      return row?.data as T | undefined
    } catch (error) {
      this.ctx.logger.warn(error, `读取 Deadlock 准星缓存失败：${key}`)
      return
    }
  }

  private async writeCrosshairCache(key: string, data: unknown) {
    try {
      await this.storage.setCrosshairCache(key, data)
    } catch (error) {
      this.ctx.logger.warn(error, `写入 Deadlock 准星缓存失败：${key}`)
    }
  }

  private async loadAsset<T>(key: string, loader: () => Promise<T>): Promise<T> {
    const cached = await this.readAsset<T>(key, this.config.assetCacheTtl)
    if (cached) return cached.data
    const data = await loader()
    await this.writeAsset(key, data)
    return data
  }

  private dailyList<T>(
    id: EndpointId,
    key: string,
    options: { path?: Record<string, string | number>; params?: Query },
    endpointLabel: string,
  ): Promise<SnapshotResult<T[]>> {
    return this.cache.daily(key, async () =>
      ensureArray(await this.request<T[]>(id, options), endpointLabel),
    )
  }

  // 固定缓存键，按小时更新，避免每次查询生成新的时间戳快照。
  async getBalanceWindow() {
    return this.cache.memory('meta-window', 15 * 60_000, async () => {
      const end = Math.floor(Date.now() / 3600000) * 3600
      const patches = await this.getPatches().catch(() => [])
      const start = Math.max(0, ...patches.map(p => Date.parse((p as { pub_date?: string })?.pub_date ?? '') / 1000)
        .filter(t => t > 0 && t < end))
      return { start: start || end - 7 * 86400, end, patch: !!start }
    })
  }

  async getHeroSamples(start: number, end: number, previous = false) {
    return this.cache.ttl('meta:' + (previous ? 'previous' : 'current'), 1800_000, 86400_000, async () => {
      const params = { bucket: 'no_bucket', min_unix_timestamp: start, max_unix_timestamp: end - 1 }
      const rows = ensureArray(await this.request<HeroSample[]>('A30', { params }), '英雄表现')
      return { start, end, rows: rows.map(({ hero_id, matches, wins }) => ({ hero_id, matches, wins })) }
    })
  }

  async getBuildOptions(heroId: number) {
    return this.cache.ttl('guide-plans:' + heroId, 3600_000, 86400_000, async () => {
      const params = { hero_ids: heroId, bucket: 'no_bucket', min_unix_timestamp: Math.floor(Date.now()/1000) - 7*86400,
        game_mode: 'normal', match_mode: 'ranked,unranked', min_matches: 5 }
      const rows = ensureArray(await this.request<HeroBuildStats[]>('A9', { params }), '热门构筑')
      const top = rows.filter(r => r.hero_id === heroId && r.hero_build_id > 0 && r.matches > 0)
        .sort((a,b) => b.matches-a.matches || a.hero_build_id-b.hero_build_id).slice(0,5)
      const options = await Promise.allSettled(top.map(async (row): Promise<BuildOption> => {
        const id = row.hero_build_id
        const results = await this.request<PublishedBuild[]>('B4', {
          params: { hero_id: heroId, build_id: id, only_latest: true, limit: 1 },
        })
        const plan = results[0]?.hero_build
        if (plan?.hero_id !== heroId || plan.hero_build_id !== id) throw new Error('构筑与英雄不符')
        const groups = (plan.details?.mod_categories ?? []).map(group => ({
          name: (group.name ?? '').replace(/\s+/g,' ').trim().slice(0,80), optional: group.optional === true,
          ids: (group.mods ?? []).map(m => m.ability_id).filter(id => Number.isSafeInteger(id) && id > 0),
        })).filter(group => group.ids.length)
        if (!groups.length) throw new Error('构筑没有物品')
        const abilities = (plan.details?.ability_order?.currency_changes ?? [])
          .filter(c => c.delta < 0).map(c => c.ability_id)
        return { id, groups, abilities, matches: row.matches, wins: row.wins, players: row.players,
          name: (plan.name ?? '').replace(/\s+/g,' ').trim().slice(0,100) || '未命名方案' }
      }))
      const plans = options.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])
      if (!plans.length && top.length) throw new Error('暂时无法读取构筑明细')
      return plans
    })
  }

  async getItemSamples(heroId: number, buildId?: number) {
    const key = 'shopping:' + heroId + (buildId ? ':' + buildId : '')
    return this.cache.ttl(key, 3600_000, 86400_000, async () => {
      const params: Query = { hero_id: heroId, min_unix_timestamp: Math.floor(Date.now() / 1000) - 7 * 86400 }
      if (buildId) params.hero_build_id = buildId
      return ensureArray(await this.request<ItemSample[]>('A31', { params }), '购买统计')
    })
  }

  async getSkillSamples(heroId: number) {
    return this.cache.ttl('skill-order:full:' + heroId, 3600_000, 86400_000, async () => {
      const params = { hero_id: heroId, min_unix_timestamp: Math.floor(Date.now() / 1000) - 7 * 86400,
        min_matches: 100, min_ability_upgrades: 16, max_ability_upgrades: 16 }
      const rows = ensureArray(await this.request<SkillSample[]>('A32', { params }), '技能顺序')
      return rows.filter(r => r.matches >= 100 && r.abilities?.length === 16)
        .sort((a,b) => b.matches - a.matches).slice(0, 10)
        .sort((a,b) => b.wins / b.matches - a.wins / a.matches || b.matches - a.matches)
    })
  }

  async getItems(): Promise<ItemSource> {
    return this.cache.memory('items:schinese', 60_000, async () => {
      try {
        const snapshot = await this.cache.ttl('items:schinese:v3', 3600_000, 7 * 86400_000, async () => {
          const rows = await this.request<Upgrade[]>('E2', { params: { language: 'schinese' } })
          return compactUpgrades(ensureArray(rows, '物品列表'))
        })
        const note = (snapshot.stale ? '更新失败 · 缓存 ' : 'Deadlock API · ') + formatShanghaiDateTime(snapshot.updatedAt)
        return { gear: mapUpgrades(snapshot.data), note }
      } catch {
        this.ctx.logger.warn('物品接口暂不可用，使用随插件发布的图鉴。')
        return { gear: icons.gear, note: '接口暂不可用 · 本地图鉴' }
      }
    })
  }

  async getReplay(id: string, steam = false) {
    if (!/^[1-9]\d{0,19}$/.test(id) || BigInt(id) > 18446744073709551615n) {
      throw new UserInputError('请输入有效比赛 ID，例如 回放 12345678。')
    }
    return this.cache.memory('demo:' + id + ':' + steam, 120_000, async () => {
      let record: ReplayRecord
      try {
        record = await this.request<ReplayRecord>('N9', {
          path: { match_id: id }, params: { disable_steam: !steam },
        })
      } catch (error) {
        if (!(error instanceof DeadlockApiError)) throw error
        if (error.status === 404 || (!steam && error.status === 500)) {
          return steam ? '暂时查不到该比赛的回放。' : '暂时查不到回放，可尝试 回放 --steam ' + id
        }
        throw error
      }
      const message = await replayMessage(id, record)
      return !steam && record && String(record.match_id) === id && !record.demo_url
        ? message + '\n可尝试 回放 --steam ' + id : message
    })
  }

  async getHeroes(): Promise<Hero[]> {
    if (this.heroes && this.heroes.expiresAt > Date.now()) return this.heroes.value
    if (this.heroesPending) return this.heroesPending

    this.heroesPending = (async () => {
      const key = `heroes:${this.config.language}`
      const cached = await this.readAsset<Hero[]>(key, this.config.assetCacheTtl)
      const heroes = cached?.data ?? ensureArray(await this.request<Hero[]>('E1', {
        params: {
          language: this.config.language,
          only_active: true,
        },
      }), '/v1/assets/heroes')
      if (!cached) await this.writeAsset(key, heroes)
      this.heroes = {
        value: heroes,
        expiresAt: cached?.expiresAt ?? Date.now() + this.config.assetCacheTtl,
      }
      return heroes
    })()

    try {
      return await this.heroesPending
    } finally {
      this.heroesPending = undefined
    }
  }

  async getRanks(): Promise<RankAsset[]> {
    if (this.ranks && this.ranks.expiresAt > Date.now()) return this.ranks.value
    if (this.ranksPending) return this.ranksPending

    this.ranksPending = (async () => {
      const key = `ranks:${this.config.language}`
      const cached = await this.readAsset<RankAsset[]>(key, this.config.assetCacheTtl)
      const ranks = cached?.data ?? ensureArray(await this.request<RankAsset[]>('H1', {
        params: {
          language: this.config.language,
        },
      }), '/v1/assets/ranks')
      if (!cached) await this.writeAsset(key, ranks)
      this.ranks = {
        value: ranks,
        expiresAt: cached?.expiresAt ?? Date.now() + this.config.assetCacheTtl,
      }
      return ranks
    })()

    try {
      return await this.ranksPending
    } finally {
      this.ranksPending = undefined
    }
  }

  async searchPlayers(query: string): Promise<SteamProfile[]> {
    const keyword = query.trim()
    return this.cache.query(`search:${cacheHash(keyword.toLocaleLowerCase())}`, SEARCH_TTL, async () =>
      ensureArray(await this.request<SteamProfile[]>('S2', {
        params: {
          search_query: keyword,
          limit: 6,
          min_matches_played_last_30d: 0,
        },
      }), '/v1/players/steam-search').map(publicProfile),
    )
  }

  async getProfiles(accountIds: number[]): Promise<SteamProfile[]> {
    const ids = [...new Set(accountIds)].sort((a, b) => a - b)
    if (!ids.length) return []
    return this.cache.query(`profiles:${cacheHash(ids.join(','))}`, PROFILE_TTL, async () =>
      ensureArray(await this.request<SteamProfile[]>('S1', {
        params: { account_ids: ids.join(',') },
      }), '/v1/players/steam').map(publicProfile),
    )
  }

  async resolvePlayer(input: string | undefined): Promise<PlayerResolution> {
    const query = input?.trim() ?? ''
    if (!query) throw new UserInputError('请输入 Steam ID 或玩家昵称。')
    const accountId = parseAccountId(query)
    if (accountId !== undefined) {
      const profiles = await this.getProfiles([accountId])
      return { status: 'ok', player: { accountId, profile: profiles[0] } }
    }

    const profiles = await this.searchPlayers(query)
    if (!profiles.length) return { status: 'notFound', query }
    const normalized = query.toLocaleLowerCase()
    const exact = profiles.filter(profile => profile.personaname.toLocaleLowerCase() === normalized)
    if (exact.length === 1) return { status: 'ok', player: { accountId: exact[0].account_id, profile: exact[0] } }
    if (profiles.length === 1) return { status: 'ok', player: { accountId: profiles[0].account_id, profile: profiles[0] } }
    return { status: 'ambiguous', query, candidates: (exact.length ? exact : profiles).slice(0, 5) }
  }

  async getRank(accountId: number): Promise<RankResponse> {
    return this.cache.query(`rank:${accountId}`, RANK_TTL, () =>
      this.request<RankResponse>('R9', { path: { account_id: accountId } }),
    )
  }

  async getRanksBatch(accountIds: number[]): Promise<AccountRank[]> {
    const ids = [...new Set(accountIds)].sort((a, b) => a - b)
    if (!ids.length) throw new UserInputError('请至少提供一个玩家。')
    if (ids.length > 5) throw new UserInputError('一次最多查询 5 名玩家的段位。')
    return this.cache.query(`rank-batch:${ids.join(',')}`, RANK_BATCH_TTL, async () =>
      ensureArray(await this.request<AccountRank[]>('R2', {
        params: { account_ids: ids.join(',') },
      }), '/v1/players/rank'),
    )
  }

  async getMatchHistory(accountId: number): Promise<PlayerMatchHistoryEntry[]> {
    return this.cache.query(`match-history:${accountId}`, MATCH_HISTORY_TTL, async () =>
      ensureArray(await this.request<PlayerMatchHistoryEntry[]>('R7', {
        path: { account_id: accountId },
      }), '/v1/players/{account_id}/match-history'),
    )
  }

  async getMatchMetadata(
    matchId: string,
    options: { requireResult?: boolean; roomId?: string } = {},
  ): Promise<MatchMetadata> {
    const isUsable = options.requireResult ? hasMatchResult : hasMatchPlayers
    let cached: MatchMetadata | undefined
    try {
      cached = await this.storage.getMatch(matchId)
    } catch (error) {
      this.ctx.logger.warn(error, `读取 Deadlock 比赛缓存失败：${matchId}`)
    }
    if (cached && isUsable(cached)) {
      if (options.roomId !== undefined) {
        logRoom(this.ctx, '比赛元数据命中缓存', { room: roomReference(options.roomId), endpoint: 'N8' })
      }
      return cached
    }

    const metadata = await this.request<MatchMetadata>('N8', { path: { match_id: matchId }, roomId: options.roomId })
    if (!metadata || typeof metadata !== 'object' || Array.isArray(metadata)) {
      throw new DeadlockApiError('API 返回了无效的比赛元数据。')
    }
    if (hasMatchPlayers(metadata)) {
      try {
        await this.storage.setMatch(matchId, metadata)
      } catch (error) {
        this.ctx.logger.warn(error, `写入 Deadlock 比赛缓存失败：${matchId}`)
      }
    }
    return metadata
  }

  async getHeroStats(accountId: number): Promise<SnapshotResult<HeroStats[]>> {
    return this.cache.ttl(`hero-stats:${accountId}`, HERO_STATS_TTL, HERO_STATS_STALE, async () =>
      ensureArray(await this.request<HeroStats[]>('R1', {
        params: {
          account_ids: accountId,
          game_mode: 'normal',
          match_mode: 'ranked,unranked',
        },
      }), '/v1/players/hero-stats'),
    )
  }

  async getLeaderboard(region: Region, heroId?: number): Promise<SnapshotResult<Leaderboard>> {
    const key = heroId === undefined ? `leaderboard:${region}` : `leaderboard:${region}:${heroId}`
    return this.cache.daily(key, async () => {
      const leaderboard = await this.request<Leaderboard>(heroId === undefined ? 'M1' : 'M3', {
        path: heroId === undefined ? { region } : { region, hero_id: heroId },
      })
      if (!leaderboard || typeof leaderboard !== 'object' || Array.isArray(leaderboard)) {
        throw new DeadlockApiError('API 返回了无效的排行榜数据。')
      }
      return leaderboard
    })
  }

  async getBadgeDistribution(): Promise<SnapshotResult<BadgeDistributionEntry[]>> {
    return this.dailyList<BadgeDistributionEntry>('A4', 'badge-distribution', {
      params: { game_mode: 'normal', match_mode: 'ranked,unranked' },
    }, '/v1/analytics/badge-distribution')
  }

  async getBuildItemStats(heroId?: number): Promise<SnapshotResult<BuildItemStats[]>> {
    const params: Query = {}
    if (heroId !== undefined) params.hero_id = heroId
    return this.dailyList<BuildItemStats>('A6', `build-items:${heroId ?? 'all'}`, { params },
      '/v1/analytics/build-item-stats')
  }

  async getHeroBuildStats(heroId?: number): Promise<SnapshotResult<HeroBuildStats[]>> {
    const params: Query = { game_mode: 'normal', match_mode: 'ranked,unranked' }
    if (heroId !== undefined) params.hero_ids = heroId
    return this.dailyList<HeroBuildStats>('A9', `hero-builds:${heroId ?? 'all'}`, { params },
      '/v1/analytics/hero-build-stats')
  }

  async getHeroCounterStats(): Promise<SnapshotResult<HeroCounterStats[]>> {
    return this.dailyList<HeroCounterStats>('A12', 'hero-counters', {
      params: { game_mode: 'normal', match_mode: 'ranked,unranked' },
    }, '/v1/analytics/hero-counter-stats')
  }

  async getLaneMatchupStats(
    heroIds: number[],
    enemyHeroIds: number[],
    assignedLanes?: string,
  ): Promise<SnapshotResult<LaneMatchupStats[]>> {
    const params: Query = {
      game_mode: 'normal',
      match_mode: 'ranked,unranked',
      hero_ids: heroIds.join(','),
      enemy_hero_ids: enemyHeroIds.join(','),
    }
    if (assignedLanes) params.assigned_lanes = assignedLanes
    const key = `lane-matchups:${heroIds.join('-')}:${enemyHeroIds.join('-')}:${assignedLanes ?? 'all'}`
    return this.cache.daily(key, async () => {
      const value = await this.request<LaneMatchupStats[]>('A21', { params })
      if (!Array.isArray(value)) throw new DeadlockApiError('API 返回了无效的对线统计数据。')
      const valid = value.filter(item => item && typeof item === 'object' &&
        Array.isArray(item.hero_ids) && Array.isArray(item.enemy_hero_ids) &&
        typeof item.wins === 'number' && typeof item.matches_played === 'number')
      if (value.length && !valid.length) throw new DeadlockApiError('对线统计暂不可用，请检查数据是否完整。')
      return valid
    })
  }

  async getHeroScoreboard(metric: string): Promise<SnapshotResult<HeroScoreboardEntry[]>> {
    return this.dailyList<HeroScoreboardEntry>('A25', `hero-scoreboard:${metric}`, {
      params: {
        sort_by: metric,
        sort_direction: 'desc',
        game_mode: 'normal',
        match_mode: 'ranked,unranked',
      },
    }, '/v1/analytics/scoreboards/heroes')
  }

  async getPlayerScoreboard(metric: string, heroId?: number): Promise<SnapshotResult<PlayerScoreboardEntry[]>> {
    const params: Query = {
      sort_by: metric,
      sort_direction: 'desc',
      game_mode: 'normal',
      match_mode: 'ranked,unranked',
      limit: 10,
    }
    if (heroId !== undefined) params.hero_id = heroId
    return this.dailyList<PlayerScoreboardEntry>('A26', `player-scoreboard:${metric}:${heroId ?? 'all'}`, { params },
      '/v1/analytics/scoreboards/players')
  }

  async getAccoladeByName(name: string): Promise<Accolade> {
    const key = `accolade:name:${name.toLocaleLowerCase()}:${this.config.language}`
    return this.loadAsset(key, async () => {
      const value = await this.request<Accolade>('B2', {
        path: { name },
        params: { language: this.config.language },
      })
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new DeadlockApiError('API 返回了无效的荣誉数据。')
      }
      return value
    })
  }

  async getAccoladeById(accoladeId: number): Promise<Accolade> {
    const key = `accolade:id:${accoladeId}:${this.config.language}`
    return this.loadAsset(key, async () => {
      const value = await this.request<Accolade>('B3', {
        path: { accolade_id: accoladeId },
        params: { language: this.config.language },
      })
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new DeadlockApiError('API 返回了无效的荣誉数据。')
      }
      return value
    })
  }

  async getNpcUnits(): Promise<NpcUnit[]> {
    return this.loadAsset(`npcs:${this.config.language}`, async () =>
      ensureArray(await this.request<NpcUnit[]>('G6', {
        params: { language: this.config.language },
      }), '/v1/assets/npc-units'),
    )
  }

  async getRankedSeasons(): Promise<RankedSeason[]> {
    return this.loadAsset(`ranked-seasons:${this.config.language}`, async () =>
      ensureArray(await this.request<RankedSeason[]>('G8', {
        params: { language: this.config.language },
      }), '/v1/assets/ranked-seasons'),
    )
  }

  async getHealth(): Promise<HealthStatus> {
    return this.cache.memory('api-health', HEALTH_TTL, async () => {
      const value = await this.request<HealthStatus>('L2')
      if (!value || typeof value !== 'object' || !value.services) {
        throw new DeadlockApiError('API 返回了无效的服务状态。')
      }
      return value
    })
  }

  async getEnemyStats(accountId: number): Promise<SnapshotResult<PlayerRelationStats[]>> {
    return this.dailyList<PlayerRelationStats>('R6', `enemy-stats:${accountId}`, {
      path: { account_id: accountId },
      params: { game_mode: 'normal', match_mode: 'ranked,unranked' },
    }, '/v1/players/{account_id}/enemy-stats')
  }

  async getMateStats(accountId: number, sameParty = false): Promise<SnapshotResult<PlayerRelationStats[]>> {
    return this.dailyList<PlayerRelationStats>('R8', `mate-stats:${accountId}:${sameParty ? 'party' : 'all'}`, {
      path: { account_id: accountId },
      params: { game_mode: 'normal', match_mode: 'ranked,unranked', same_party: sameParty },
    }, '/v1/players/{account_id}/mate-stats')
  }

  async getCrosshairImage(
    code: string,
    options: { screenHeight?: number; scale?: number } = {},
  ): Promise<Buffer> {
    const height = options.screenHeight ?? 1080
    const scale = options.scale ?? 1
    const key = `image:code:${cacheHash(code)}:${height}:${scale}`
    const cached = await this.readCrosshairCache<{ base64?: unknown }>(key)
    if (cached && typeof cached.base64 === 'string' && cached.base64.length > 0) {
      return Buffer.from(cached.base64, 'base64')
    }
    try {
      const buffer = await this.requestBinary('K1', {
        params: {
          code,
          screen_height: height,
          scale,
        },
      })
      await this.writeCrosshairCache(key, { base64: buffer.toString('base64') })
      return buffer
    } catch (error) {
      throw mapCrosshairError(error)
    }
  }

  async decodeCrosshairCode(code: string): Promise<CrosshairSettings> {
    const key = `decode:${cacheHash(code)}`
    const cached = await this.readCrosshairCache<CrosshairSettings>(key)
    if (cached && typeof cached === 'object' && !Array.isArray(cached)) return cached
    try {
      const value = await this.request<CrosshairSettings>('K2', { params: { code } })
      if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new DeadlockApiError('API 返回了无效的准星设置。')
      }
      await this.writeCrosshairCache(key, value)
      return value
    } catch (error) {
      throw mapCrosshairError(error)
    }
  }

  async encodeCrosshairSettings(settings: CrosshairSettings): Promise<string> {
    const key = `encode:${cacheHash(canonicalCrosshairSettings(settings))}`
    const cached = await this.readCrosshairCache<{ code?: unknown }>(key)
    if (cached && typeof cached.code === 'string' && cached.code.trim()) return cached.code
    try {
      const value = await this.request<CrosshairCode>('K3', { params: crosshairParams(settings) })
      if (!value || typeof value !== 'object' || typeof value.code !== 'string' || !value.code.trim()) {
        throw new DeadlockApiError('API 返回了无效的准星分享码。')
      }
      await this.writeCrosshairCache(key, { code: value.code })
      return value.code
    } catch (error) {
      throw mapCrosshairError(error)
    }
  }

  async getCrosshairSettingsImage(
    settings: CrosshairSettings,
    options: { screenHeight?: number; scale?: number } = {},
  ): Promise<Buffer> {
    const height = options.screenHeight ?? 1080
    const scale = options.scale ?? 1
    const key = `image:settings:${cacheHash(canonicalCrosshairSettings(settings))}:${height}:${scale}`
    const cached = await this.readCrosshairCache<{ base64?: unknown }>(key)
    if (cached && typeof cached.base64 === 'string' && cached.base64.length > 0) {
      return Buffer.from(cached.base64, 'base64')
    }
    try {
      const buffer = await this.requestBinary('K4', {
        params: crosshairParams(settings, {
          screen_height: height,
          scale,
        }),
      })
      await this.writeCrosshairCache(key, { base64: buffer.toString('base64') })
      return buffer
    } catch (error) {
      throw mapCrosshairError(error)
    }
  }

  async createCustomRoom(options: CreateCustomRoomRequest): Promise<CustomRoomCreated> {
    try {
      const value = await this.request<Partial<CustomRoomCreated>>('O1', {
        body: sanitizeCustomRoomRequest(options),
      })
      const partyId = value && typeof value === 'object' ? value.party_id : undefined
      const partyCode = value && typeof value === 'object' ? value.party_code : undefined
      const normalizedId = typeof partyId === 'string' || typeof partyId === 'number' ? String(partyId).trim() : ''
      const normalizedCode = typeof partyCode === 'string' ? partyCode.trim() : ''
      if (!normalizedId || !normalizedCode) {
        logRoom(this.ctx, 'API 创建响应缺字段', {
          endpoint: 'O1', hasPartyId: Boolean(normalizedId), hasPartyCode: Boolean(normalizedCode),
        }, 'warn')
        throw new DeadlockApiError('API 返回了无效的房间数据。')
      }
      return { party_id: normalizedId, party_code: normalizedCode }
    } catch (error) {
      throw mapRoomError(error, '创建')
    }
  }

  private async customRoomAction(id: EndpointId, lobbyId: string, action: string): Promise<void> {
    try {
      await this.request<unknown>(id, { path: { lobby_id: lobbyId }, body: {} })
    } catch (error) {
      throw mapRoomError(error, action)
    }
  }

  async leaveCustomRoom(lobbyId: string): Promise<void> {
    return this.customRoomAction('O2', lobbyId, '离开')
  }

  async readyCustomRoom(lobbyId: string): Promise<void> {
    return this.customRoomAction('O3', lobbyId, '准备')
  }

  async startCustomRoom(lobbyId: string): Promise<void> {
    return this.customRoomAction('O4', lobbyId, '开始')
  }

  async unreadyCustomRoom(lobbyId: string): Promise<void> {
    return this.customRoomAction('O5', lobbyId, '取消准备')
  }

  async getCustomMatchId(partyId: string | number): Promise<number> {
    try {
      const value = await this.request<CustomMatchIdResponse>('O6', { path: { party_id: partyId } })
      if (!value || typeof value !== 'object' || typeof value.match_id !== 'number' ||
        !Number.isFinite(value.match_id) || value.match_id <= 0) {
        logRoom(this.ctx, 'API 未返回有效对局 ID', { endpoint: 'O6', room: roomReference(partyId) })
        throw new DeadlockApiError('API 返回了无效的对局 ID。')
      }
      return value.match_id
    } catch (error) {
      if (error instanceof DeadlockApiError) {
        if (error.status === 400) return Promise.reject(new UserInputError('房间号无效或房间已失效。'))
        if (error.status === 500) return Promise.reject(new UserInputError('对局 ID 暂不可用，比赛可能尚未开始。'))
      }
      throw error
    }
  }

  async getSteamAvatar(accountId: number): Promise<Buffer | undefined> {
    if (!Number.isInteger(accountId) || accountId < 0 || accountId > Number(MAX_ACCOUNT_ID)) return
    const directory = join(this.ctx.baseDir || process.cwd(), 'data', 'deadlock-cache', 'steam-avatars')
    const steamid = (STEAM_ID64_BASE + BigInt(accountId)).toString()
    const filename = join(directory, `${steamid}.jpg`)
    return this.cache.memory(`steam-avatar:${accountId}`, AVATAR_MEMORY_MS, async () => {
      let saved: Buffer | undefined
      try {
        const file = await open(filename, 'r')
        try {
          const stat = await file.stat()
          if (stat.isFile() && stat.size <= MAX_AVATAR_BYTES) {
            const data = await file.readFile()
            if (isSteamAvatar(data)) {
              if (Date.now() - stat.mtimeMs < AVATAR_REFRESH_MS) return data
              saved = data
            }
          }
        } finally {
          await file.close()
        }
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
          this.ctx.logger.warn('读取 Steam 头像缓存失败。')
        }
      }

      const key = this.config.uapiKey?.trim()
      if (!key) return saved
      let data: Buffer
      try {
        const timeout = Math.min(this.config.timeout, 4000)
        const profile = await this.ctx.http.get<SteamProfile & { steamid?: string }>(
          'https://uapis.cn/api/v1/game/steam/summary',
          { params: { steamid }, headers: { Authorization: `Bearer ${key}` }, timeout, redirect: 'error' },
        )
        if (profile.steamid && String(profile.steamid) !== steamid) return saved
        const url = profile.avatarfull || profile.avatarmedium || profile.avatar
        if (!url || !/^https:\/\/avatars(?:\.[a-z0-9-]+)?\.steamstatic\.com\/[a-f0-9]{40}(?:_full|_medium)?\.jpg$/i.test(url)) return saved
        const bytes = await this.ctx.http.get<ArrayBuffer>(url, { responseType: 'arraybuffer', timeout, redirect: 'error' })
        data = Buffer.from(bytes)
        if (!isSteamAvatar(data)) return saved
      } catch {
        this.ctx.logger.warn('Steam 头像刷新失败，请检查 UApi 密钥和网络。')
        return saved
      }

      const temporary = join(directory, `${steamid}.${randomUUID()}.tmp`)
      try {
        await mkdir(directory, { recursive: true })
        await writeFile(temporary, data, { flag: 'wx' })
        await rename(temporary, filename)
      } catch {
        this.ctx.logger.warn('写入 Steam 头像缓存失败。')
        await unlink(temporary).catch(() => {})
      }
      return data
    })
  }

  async getRankImage(accountId: number): Promise<Buffer> {
    return this.cache.memory(`rank-image:${accountId}`, RANK_IMAGE_TTL, async () => {
      try {
        return await this.requestBinary('R10', { path: { account_id: accountId } })
      } catch (error) {
        throw mapRankImageError(error)
      }
    })
  }

  async getRankAverageImage(accountIds: number[]): Promise<Buffer> {
    const ids = [...new Set(accountIds)].sort((a, b) => a - b)
    if (!ids.length) throw new UserInputError('请至少提供一名玩家。')
    if (ids.length > 12) throw new UserInputError('段位图片一次最多查询 12 名玩家。')
    return this.cache.memory(`rank-average-image:${ids.join(',')}`, RANK_IMAGE_TTL, async () => {
      try {
        return await this.requestBinary('R11', { params: { account_ids: ids.join(',') } })
      } catch (error) {
        throw mapRankImageError(error)
      }
    })
  }

  async getLiveUrl(matchId: string | number): Promise<MatchSpectateResponse> {
    const normalized = String(matchId).trim()
    if (!/^[1-9]\d{0,31}$/.test(normalized)) throw new UserInputError('比赛 ID 必须是正整数。')
    try {
      const value = await this.request<MatchSpectateResponse>('N7', { path: { match_id: normalized } })
      if (!value || typeof value !== 'object' || typeof value.broadcast_url !== 'string' ||
        !value.broadcast_url.trim()) {
        throw new DeadlockApiError('API 返回了无效的直播地址。')
      }
      return {
        broadcast_url: value.broadcast_url.trim(),
        lobby_id: value.lobby_id ?? null,
      }
    } catch (error) {
      throw mapLiveUrlError(error, 'query')
    }
  }

  async ingestLiveUrls(urls: IngestLiveUrl[]): Promise<void> {
    if (!Array.isArray(urls) || !urls.length) throw new UserInputError('请至少提供一条直播地址。')
    const body = urls.map(item => {
      const matchId = Number(item.match_id)
      if (!Number.isSafeInteger(matchId) || matchId <= 0) {
        throw new UserInputError('比赛 ID 必须是正整数。')
      }
      const broadcastUrl = typeof item.broadcast_url === 'string' ? item.broadcast_url.trim() : ''
      if (!broadcastUrl) throw new UserInputError('请提供有效的直播地址。')
      const entry: IngestLiveUrl = { match_id: matchId, broadcast_url: broadcastUrl }
      if (item.lobby_id !== undefined && item.lobby_id !== null) entry.lobby_id = item.lobby_id
      if (item.started_at !== undefined && item.started_at !== null) entry.started_at = item.started_at
      return entry
    })
    try {
      await this.request<unknown>('N4', { body })
    } catch (error) {
      throw mapLiveUrlError(error, 'ingest')
    }
  }
}

export function errorMessage(error: unknown): string {
  if (error instanceof DeadlockApiError || error instanceof UserInputError ||
    error instanceof SnapshotUnavailableError) return error.message
  return '查询时发生未知错误，请稍后重试。'
}
