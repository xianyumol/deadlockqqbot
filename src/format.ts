import { h } from 'koishi'
import { icons, loadout } from './loadout'
import { SnapshotResult, formatShanghaiDateTime, shanghaiDateKey } from './snapshot'
import {
  Accolade,
  AccountRank,
  BadgeDistributionEntry,
  BuildItemStats,
  HealthStatus,
  Hero,
  HeroBuildStats,
  HeroCounterStats,
  HeroScoreboardEntry,
  HeroStats,
  LaneMatchupStats,
  Leaderboard,
  MatchInfo,
  MatchMetadata,
  MatchPlayer,
  NpcUnit,
  PlayerMatchHistoryEntry,
  PlayerRelationStats,
  PlayerScoreboardEntry,
  RankAsset,
  RankedSeason,
  RankResponse,
  ResolvedPlayer,
  SteamProfile,
} from './types'

const EMPTY = '—'
const STEAM_ID64_BASE = 76561197960265728n

export function steamId64(accountId: number) {
  return (BigInt(accountId) + STEAM_ID64_BASE).toString()
}

export function steamProfileUrl(player: ResolvedPlayer): string {
  const profileUrl = player.profile?.profileurl?.trim()
  if (profileUrl && /^https?:\/\//i.test(profileUrl)) return profileUrl
  return `https://steamcommunity.com/profiles/${steamId64(player.accountId)}`
}

export function safe(value: unknown): string {
  return h.escape(String(value ?? EMPTY))
}

export function truncate(value: string | undefined, length = 240): string {
  const normalized = value?.replace(/\s+/g, ' ').trim()
  if (!normalized) return EMPTY
  return normalized.length > length ? `${normalized.slice(0, length - 1)}…` : normalized
}

export function formatNumber(value: number | null | undefined, digits = 0): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return EMPTY
  return value.toLocaleString('zh-CN', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })
}

export function formatTimestamp(seconds: number | string | null | undefined): string {
  const timestamp = Number(seconds)
  if (!Number.isFinite(timestamp) || timestamp <= 0) return EMPTY
  const date = new Date(timestamp * 1000)
  if (Number.isNaN(date.getTime())) return EMPTY
  return date.toLocaleString('zh-CN', { hour12: false, timeZone: 'Asia/Shanghai' })
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return EMPTY
  const total = Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const rest = total % 60
  return hours
    ? `${hours}:${String(minutes).padStart(2, '0')}:${String(rest).padStart(2, '0')}`
    : `${minutes}:${String(rest).padStart(2, '0')}`
}

export function splitMessage(text: string, limit = 400, maxChunks = 4): string[] {
  const content = text.trim()
  if (!content) return []
  if (content.length <= limit) return [content]
  const bodyLimit = Math.max(16, limit - 8)
  const units: string[] = []
  for (const line of content.split('\n')) {
    if (!line) {
      units.push('')
      continue
    }
    for (let i = 0; i < line.length; i += bodyLimit) units.push(line.slice(i, i + bodyLimit))
  }

  const chunks: string[] = []
  let current = ''
  for (const unit of units) {
    if (current && current.length + 1 + unit.length > bodyLimit) {
      chunks.push(current)
      current = ''
    }
    current = current ? `${current}\n${unit}` : unit
  }
  if (current) chunks.push(current)

  const truncated = chunks.length > maxChunks
  const result = chunks.slice(0, maxChunks)
  if (truncated) {
    const notice = '\n（内容过长，已截断）'
    result[result.length - 1] = result[result.length - 1].slice(0, bodyLimit - notice.length) + notice
  }
  if (result.length === 1) return result
  return result.map((chunk, index) => `[${index + 1}/${result.length}]\n${chunk}`)
}

export function rankLabel(rank: RankResponse | undefined, ranks: RankAsset[]): string {
  if (!rank || !rank.rank) return '未定级'
  const name = ranks.find(item => item.tier === rank.rank)?.name ?? `段位 ${rank.rank}`
  return rank.subrank ? `${name} ${rank.subrank}` : name
}

export function formatCandidates(query: string, candidates: SteamProfile[]): string {
  const lines = candidates.map(profile =>
    `- ${safe(profile.personaname)}（SteamID3：${profile.account_id}）`,
  )
  return `“${safe(query)}”匹配到多个玩家，请改用 SteamID3 查询：\n${lines.join('\n')}`
}

export interface PlayerStatsSummary {
  matches?: number
  wins?: number
  winRate?: number
  headshotRate?: number
  updatedAt?: Date
  error?: string
}

export interface PlayerOverview {
  rank?: RankResponse
  ranks: RankAsset[]
  rankError?: string
  latestMatch?: PlayerMatchHistoryEntry
  historyError?: string
  heroes: Hero[]
  stats?: PlayerStatsSummary
}

export function formatPercentRate(value: number): string {
  const percent = value <= 1 ? value * 100 : value
  return `${formatNumber(percent, 1)}%`
}

export const headshotFormula = '爆头率 = Σ(各英雄强击率×场次) ÷ 有效总场次'

function playerStatsLines(stats: PlayerStatsSummary | undefined): string[] {
  if (!stats) return ['胜率：暂无数据', '爆头率：暂无数据', headshotFormula]
  if (stats.error && stats.winRate === undefined && stats.headshotRate === undefined) {
    return [
      `胜率：暂不可用（${safe(stats.error)}）`,
      `爆头率：暂不可用（${safe(stats.error)}）`,
      headshotFormula,
    ]
  }
  const winRate = stats.winRate === undefined
    ? '暂无数据'
    : `${formatPercentRate(stats.winRate)}` +
      `${stats.matches !== undefined ? `（${formatNumber(stats.matches)} 场 ${formatNumber(stats.wins ?? 0)} 胜）` : ''}`
  const headshot = stats.headshotRate === undefined ? '暂无数据' : formatPercentRate(stats.headshotRate)
  const lines = [
    `胜率：${winRate}`,
    `爆头率：${headshot}`,
    headshotFormula,
  ]
  if (stats.updatedAt) lines.push(`统计数据更新于 ${formatShanghaiDateTime(stats.updatedAt)}`)
  return lines
}

export function formatPlayer(player: ResolvedPlayer, overview: PlayerOverview): string {
  const profile = player.profile
  const rankError = overview.rankError
  return [
    '【玩家资料】',
    `昵称：${safe(profile?.personaname ?? player.accountId)}`,
    `SteamID3：${player.accountId}`,
    `SteamID64：${steamId64(player.accountId)}`,
    `Steam 链接：${safe(steamProfileUrl(player))}`,
    `当前段位：${safe(rankError ? `暂不可用（${rankError}）` : rankLabel(overview.rank, overview.ranks))}`,
    `近 30 天场次：${formatNumber(profile?.matches_played_last_30d)}`,
    ...playerStatsLines(overview.stats),
  ].join('\n')
}

export function formatPlayerMatchRecord(player: ResolvedPlayer, overview: PlayerOverview): string {
  const lines = ['【最近比赛】']
  const match = overview.latestMatch
  if (overview.historyError) {
    lines.push(`最近比赛：暂不可用（${safe(overview.historyError)}）`)
  } else if (!match) {
    lines.push('最近比赛：暂无已收录记录')
  } else {
    const heroMap = new Map(overview.heroes.map(hero => [hero.id, hero.name]))
    const hero = heroMap.get(match.hero_id) ?? `英雄 ${match.hero_id}`
    lines.push(
      `最近比赛：#${match.match_id} ${formatOutcome(match.player_match_outcome)}｜${safe(hero)}`,
      `  KDA ${[match.player_kills, match.player_deaths, match.player_assists].map(value => formatNumber(value)).join('/')}` +
        `｜时长 ${formatDuration(match.match_duration_s)}｜净资产 ${formatNumber(match.net_worth)}`,
      `  时间：${formatTimestamp(match.start_time)}`,
    )
  }
  lines.push('查看全部近期比赛：matches 玩家')
  return lines.join('\n')
}

export function formatRank(
  player: ResolvedPlayer,
  rank: RankResponse,
  ranks: RankAsset[],
  stats?: PlayerStatsSummary,
): string {
  return [
    '【段位信息】',
    `玩家：${safe(player.profile?.personaname ?? player.accountId)}`,
    `SteamID3：${player.accountId}`,
    `SteamID64：${steamId64(player.accountId)}`,
    `Steam 链接：${safe(steamProfileUrl(player))}`,
    `当前段位：${safe(rankLabel(rank, ranks))}`,
    ...playerStatsLines(stats),
  ].join('\n')
}

export function formatRankLastMatch(rank: RankResponse): string {
  const lines = ['【最近排位】']
  if (rank.last_match) {
    lines.push(`最近排位：#${rank.last_match.match_id ?? EMPTY}｜${formatTimestamp(rank.last_match.start_time)}`)
    const delta = rank.last_match.player_rank_desired_progress_change
    if (delta !== undefined) lines.push(`排位变化：${delta > 0 ? '+' : ''}${formatNumber(delta)}`)
  } else {
    lines.push('最近排位：暂无记录')
  }
  return lines.join('\n')
}

function normalizedHeroNames(hero: Hero): string[] {
  const className = hero.class_name.toLocaleLowerCase()
  return [hero.name, hero.class_name, hero.search_name ?? '', className.replace(/^hero_/, '')]
    .map(value => value.toLocaleLowerCase())
}

export function findHeroes(heroes: Hero[], query: string): Hero[] {
  const normalized = query.trim().toLocaleLowerCase().replace(/^hero_/, '')
  if (!normalized) return []
  const exact = heroes.filter(hero => normalizedHeroNames(hero).some(name =>
    name === normalized || name.replace(/^hero_/, '') === normalized,
  ))
  if (exact.length) return exact
  return heroes.filter(hero => normalizedHeroNames(hero).some(name => name.includes(normalized)))
}

export function formatOutcome(outcome: number | undefined): string {
  return ({
    1: '胜利',
    2: '失败',
    3: '处罚',
    4: '队伍处罚',
    5: '不计分',
  } as Record<number, string>)[outcome ?? 0] ?? '未知'
}

export function historyReport(
  player: ResolvedPlayer,
  matches: PlayerMatchHistoryEntry[],
  heroes: Hero[],
) {
  const heroMap = new Map(heroes.map(hero => [hero.id, hero.name]))
  return {
    name: String(player.profile?.personaname ?? player.accountId),
    rows: matches.map(match => ({
      id: match.match_id, heroId: match.hero_id,
      hero: heroMap.get(match.hero_id) ?? `英雄 ${match.hero_id}`,
      result: formatOutcome(match.player_match_outcome),
      kda: [match.player_kills, match.player_deaths, match.player_assists].map(n => formatNumber(n)).join('/'),
      duration: formatDuration(match.match_duration_s), wealth: formatNumber(match.net_worth),
      delta: match.ranked_delta == null ? '' : (match.ranked_delta > 0 ? '+' : '') + formatNumber(match.ranked_delta),
      date: formatTimestamp(match.start_time),
    })),
  }
}
export type HistoryReport = ReturnType<typeof historyReport>

export function formatHistory(report: HistoryReport) {
  const rows = report.rows.map((row, index) => {
    const details = [`KDA ${row.kda}`, `时长 ${row.duration}`, `净资产 ${row.wealth}`]
    if (row.delta) details.push(`排位 ${row.delta}`)
    return [
      `${index + 1}. #${row.id} ${row.result}｜${safe(row.hero)}`,
      `   ${details.join('｜')}`,
      `   时间：${row.date}`,
    ].join('\n')
  })
  return `【近期比赛】${safe(report.name)}｜最近 ${rows.length} 场\n${rows.join('\n')}`
}

export function formatMatches(player: ResolvedPlayer, matches: PlayerMatchHistoryEntry[], heroes: Hero[]) {
  return formatHistory(historyReport(player, matches, heroes))
}

function playerTotals(player: MatchPlayer) {
  const last = Array.isArray(player.stats) ? player.stats.at(-1) : undefined
  return [
    player.kills ?? player.player_kills ?? last?.kills,
    player.deaths ?? player.player_deaths ?? last?.deaths,
    player.assists ?? player.player_assists ?? last?.assists,
    player.player_damage ?? last?.player_damage,
    player.boss_damage ?? last?.boss_damage,
    player.player_healing ?? last?.player_healing,
    player.net_worth ?? last?.net_worth,
  ]
}

function kda(values: ReturnType<typeof playerTotals>) {
  return values.slice(0, 3).map(n => formatNumber(n)).join('/')
}

export function matchParticipants(metadata: MatchMetadata): MatchPlayer[] {
  const nested = metadata.match_info?.players
  const players = Array.isArray(nested) && nested.length
    ? nested
    : Array.isArray(metadata.players) ? metadata.players : []
  return players.filter(player => player && (player.team ?? player.player_team) !== 16)
}

export function matchReport(matchId: string, metadata: MatchMetadata, heroes: Hero[],
  names: ReadonlyMap<number, string> = new Map(), catalogue = icons.gear) {
  const info = (metadata.match_info ?? metadata) as MatchInfo
  const heroMap = new Map(heroes.map(hero => [hero.id, hero.name]))
  const players = matchParticipants(metadata)
  const winner = info.winning_team
  function member(player: MatchPlayer) {
    const id = player.account_id
    const hero = player.hero_id == null ? '未知英雄' : heroMap.get(player.hero_id) ?? `英雄 ${player.hero_id}`
    return {
      id, heroId: player.hero_id, hero: truncate(hero, 40),
      name: id ? truncate(names.get(id) || '昵称暂不可用', 72) : '未知玩家',
      values: playerTotals(player), ...loadout(player, catalogue),
    }
  }
  const groups = new Map<number | undefined, ReturnType<typeof member>[]>()
  for (const player of players) {
    const team = player.team ?? player.player_team ?? undefined
    const group = groups.get(team) ?? []
    group.push(member(player))
    groups.set(team, group)
  }
  const rounds = Array.isArray(info.street_brawl_rounds) ? info.street_brawl_rounds.filter(Boolean) : []
  return {
    id: String(info.match_id ?? matchId), date: formatTimestamp(info.start_time),
    duration: formatDuration(info.duration_s ?? info.match_duration_s),
    rounds, score: info.team_score, count: players.length,
    winner: winner === 0 || winner === 1 ? winner : undefined,
    teams: [...groups].sort(([a], [b]) => (a ?? Infinity) - (b ?? Infinity))
      .map(([team, members]) => ({ team, members })),
  }
}
export type MatchReport = ReturnType<typeof matchReport>

export function formatReport(report: MatchReport) {
  const { id, date, duration, count, winner } = report
  const lines = [
    `【比赛详情】#${safe(id)}`,
    `开始时间：${date}`,
    `时长：${duration}｜玩家：${count} 人`,
    `获胜队伍：${winner == null ? EMPTY : `队伍 ${winner}`}`,
  ]
  if (!count) lines.push('玩家数据：API 暂未返回可识别的数据。')
  if (count) lines.push('下载录像请发送「回放 ' + safe(id) + '」')
  for (const { team, members } of report.teams) {
    const teamName = team == null ? '未分队' : `队伍 ${team}`
    const outcome = winner == null ? '' : team === winner ? '｜胜利' : team === 0 || team === 1 ? '｜失败' : ''
    lines.push('', `【${teamName}】${members.length} 人${outcome}`)
    for (const row of members) {
      lines.push(
        `${safe(row.name)}｜SteamID3 ${row.id ? safe(row.id) : EMPTY}`,
        `  ${safe(row.hero)}｜击杀/死亡/助攻 ${kda(row.values)}｜净资产 ${formatNumber(row.values[6])}`,
      )
      const stats = row.values.slice(3, 6)
      if (stats.some(Number.isFinite)) {
        lines.push('  ' + stats.map((n,i) => ['玩家伤害', '目标伤害', '治疗'][i] + ' ' + formatNumber(n)).join('｜'))
      }
      if (row.gear.length) lines.push('  出装：' + row.gear.map(item => safe(item.name)).join('、'))
    }
  }
  return lines.join('\n')
}

export function formatMatch(matchId: string, metadata: MatchMetadata, heroes: Hero[], names?: ReadonlyMap<number, string>) {
  return formatReport(matchReport(matchId, metadata, heroes, names))
}

export function formatLiveUrl(
  matchId: string,
  live: { broadcast_url: string; lobby_id?: number | null },
): string {
  const lines = [
    '【比赛直播】',
    `比赛 ID：${safe(matchId)}`,
    `直播地址：${safe(live.broadcast_url)}`,
  ]
  if (live.lobby_id !== undefined && live.lobby_id !== null) lines.push(`大厅 ID：${live.lobby_id}`)
  lines.push('该地址可用于支持 Deadlock 直播流的解析器观看比赛。')
  return lines.join('\n')
}

export function formatLiveIngest(matchId: string, broadcastUrl: string, lobbyId?: string): string {
  const lines = [
    '【比赛直播】已上报直播地址',
    `比赛 ID：${safe(matchId)}`,
    `直播地址：${safe(broadcastUrl)}`,
  ]
  if (lobbyId) lines.push(`大厅 ID：${safe(lobbyId)}`)
  lines.push('记录保留 1 小时，比赛仍在进行时请定期重新上报。')
  return lines.join('\n')
}

export function formatHeroStats(
  player: ResolvedPlayer,
  snapshot: SnapshotResult<HeroStats[]>,
  heroes: Hero[],
): string {
  const heroMap = new Map(heroes.map(hero => [hero.id, hero.name]))
  const sorted = [...snapshot.data].sort((a, b) => b.matches_played - a.matches_played).slice(0, 5)
  const rows = sorted.map((stat, index) => {
    const winRate = stat.matches_played ? stat.wins / stat.matches_played * 100 : 0
    const averageKda = stat.matches_played
      ? [stat.kills, stat.deaths, stat.assists]
        .map(value => formatNumber(value / stat.matches_played, 1)).join('/')
      : EMPTY
    return [
      `${index + 1}. ${safe(heroMap.get(stat.hero_id) ?? `英雄 ${stat.hero_id}`)}｜` +
        `${formatNumber(stat.matches_played)} 场 ${formatNumber(stat.wins)} 胜｜胜率 ${formatNumber(winRate, 1)}%`,
      `   场均 KDA ${averageKda}｜最近：${formatTimestamp(stat.last_played)}`,
    ].join('\n')
  })
  const updated = `数据更新于 ${formatShanghaiDateTime(snapshot.updatedAt)}${snapshot.stale ? '（当前为旧快照）' : ''}`
  return `【常用英雄】${safe(player.profile?.personaname ?? player.accountId)}｜最多显示 5 名\n${rows.join('\n')}\n${updated}`
}

export function formatLeaderboard(
  snapshot: SnapshotResult<Leaderboard>,
  region: string,
  heroes: Hero[],
  hero?: Hero,
): string {
  const leaderboard = snapshot.data
  const heroMap = new Map(heroes.map(item => [item.id, item.name]))
  const entries = leaderboard.entries?.slice(0, 10) ?? []
  const title = hero ? `【英雄排行榜】${region}｜${safe(hero.name)}` : `【排行榜】${region}`
  const rows = entries.map(entry => {
    const topHeroes = entry.top_hero_ids?.slice(0, 3)
      .map(id => heroMap.get(id) ?? `英雄 ${id}`).join('、') || EMPTY
    const id = entry.possible_account_ids?.[0]
    const account = entry.account_name || (id ? 'SteamID3 ' + id : EMPTY)
    return `${entry.rank}. ${safe(account)}｜常用：${safe(topHeroes)}`
  })
  const lines = [
    `${title}｜前 ${entries.length} 名`,
    ...rows,
    `数据日期：${shanghaiDateKey(snapshot.updatedAt)}`,
  ]
  if (snapshot.stale) lines.push('今日更新失败，当前显示最近一次数据。')
  return lines.join('\n')
}

function snapshotFooter(snapshot: SnapshotResult<unknown>): string[] {
  const lines = [`数据日期：${shanghaiDateKey(snapshot.updatedAt)}`]
  if (snapshot.stale) lines.push('今日更新失败，当前显示最近一次数据。')
  return lines
}

function heroName(heroes: Hero[], id: number): string {
  return heroes.find(hero => hero.id === id)?.name ?? `英雄 ${id}`
}

function winRate(wins: number, matches: number): string {
  return matches ? `${formatNumber(wins / matches * 100, 1)}%` : EMPTY
}

function badgeLabel(badge: number | null | undefined, ranks: RankAsset[]): string {
  if (!badge) return '未定级'
  return rankLabel({ rank: Math.floor(badge / 10), subrank: badge % 10, badge }, ranks)
}

export interface MetricDefinition {
  api: string
  label: string
  percent?: boolean
}

function metricValue(metric: MetricDefinition, value: number): string {
  if (metric.percent) {
    const percent = value <= 1 ? value * 100 : value
    return `${formatNumber(percent, 1)}%`
  }
  return formatNumber(value, Number.isInteger(value) ? 0 : 1)
}

export function formatRankDistribution(
  snapshot: SnapshotResult<BadgeDistributionEntry[]>,
  ranks: RankAsset[],
): string {
  const byTier = new Map<number, { matches: number; players: number }>()
  for (const entry of snapshot.data) {
    const tier = Math.floor(entry.badge_level / 10)
    const current = byTier.get(tier) ?? { matches: 0, players: 0 }
    current.matches += entry.total_matches
    current.players += entry.unique_players
    byTier.set(tier, current)
  }
  const rows = [...byTier.entries()]
    .sort((a, b) => b[1].matches - a[1].matches)
    .slice(0, 10)
    .map(([tier, item], index) =>
      `${index + 1}. ${safe(ranks.find(rank => rank.tier === tier)?.name ?? `段位 ${tier}`)}｜` +
      `对局 ${formatNumber(item.matches)}｜独立玩家 ${formatNumber(item.players)}`,
    )
  if (!rows.length) return '暂无段位分布数据。'
  return ['【段位分布】', ...rows, ...snapshotFooter(snapshot)].join('\n')
}

export function buildItemsReport(
  snapshot: SnapshotResult<BuildItemStats[]>,
  hero?: Hero,
  catalogue = icons.gear,
) {
  const items = [...snapshot.data]
    .sort((a, b) => b.builds - a.builds)
    .slice(0, 5)
  const gear = items.map(item => catalogue[item.item_id] ?? icons.gear[item.item_id])
  const rows = items.map((item, i) => `${i + 1}. ${safe(gear[i]?.name ?? '未收录道具')}｜出现在 ${formatNumber(item.builds)} 套构筑`)
  if (!rows.length) return '暂无出装物品统计数据。'
  const text = [`【出装物品统计】${hero ? safe(hero.name) : '全部英雄'}`, ...rows,
    '查属性：道具详情 ' + safe(gear[0]?.name ?? '秘术爆发') + '   ·   实战：推荐出装 ' + safe(hero?.name ?? '阿紫'), ...snapshotFooter(snapshot)].join('\n')
  return { text, gear }
}

export function formatHeroBuilds(
  snapshot: SnapshotResult<HeroBuildStats[]>,
  heroes: Hero[],
  hero?: Hero,
): string {
  const rows = [...snapshot.data]
    .sort((a, b) => b.matches - a.matches)
    .slice(0, 5)
    .map((item, index) =>
      `${index + 1}. ${safe(heroName(heroes, item.hero_id))}｜构筑 #${item.hero_build_id}｜` +
      `${formatNumber(item.matches)} 场 ${formatNumber(item.wins)} 胜｜胜率 ${winRate(item.wins, item.matches)}｜` +
      `${formatNumber(item.players)} 名玩家`,
    )
  if (!rows.length) return '暂无英雄构筑统计数据。'
  return [`【英雄构筑表现】${hero ? safe(hero.name) : '全部英雄'}`, ...rows, '查询整套装备和技能请发「推荐出装 ' + safe(hero?.name ?? '阿紫') + '」。', ...snapshotFooter(snapshot)].join('\n')
}

export function formatHeroCounters(
  snapshot: SnapshotResult<HeroCounterStats[]>,
  heroes: Hero[],
  hero: Hero,
  enemy?: Hero,
): string {
  const rows = snapshot.data
    .filter(item => item.hero_id === hero.id && (enemy ? item.enemy_hero_id === enemy.id : true))
    .sort((a, b) => b.matches_played - a.matches_played)
    .slice(0, 5)
    .map((item, index) => {
      const kda = [item.kills, item.deaths, item.assists].map(value => formatNumber(value)).join('/')
      const enemyKda = [item.enemy_kills, item.enemy_deaths, item.enemy_assists]
        .map(value => formatNumber(value)).join('/')
      return [
        `${index + 1}. 敌方 ${safe(heroName(heroes, item.enemy_hero_id))}｜${formatNumber(item.matches_played)} 场｜` +
          `胜率 ${winRate(item.wins, item.matches_played)}`,
        `   我方 KDA ${kda}｜对方 KDA ${enemyKda}`,
      ].join('\n')
    })
  if (!rows.length) return `暂无 ${safe(hero.name)} 的对位统计数据。`
  return [
    `【英雄对位】${safe(hero.name)}${enemy ? ` vs ${safe(enemy.name)}` : ''}`,
    ...rows,
    ...snapshotFooter(snapshot),
  ].join('\n')
}

export function formatLaneMatchups(
  snapshot: SnapshotResult<LaneMatchupStats[]>,
  heroes: Hero[],
): string {
  const rows = [...snapshot.data]
    .sort((a, b) => b.matches_played - a.matches_played)
    .slice(0, 5)
    .map((item, index) => {
      const ours = item.hero_ids.map(id => heroName(heroes, id)).join('+')
      const theirs = item.enemy_hero_ids.map(id => heroName(heroes, id)).join('+')
      const diff = item.net_worth_diff
      const diffText = `${diff > 0 ? '+' : ''}${formatNumber(diff)}`
      return `${index + 1}. ${safe(ours)} vs ${safe(theirs)}｜${formatNumber(item.matches_played)} 场｜` +
        `胜率 ${winRate(item.wins, item.matches_played)}｜采样 ${formatDuration(item.sample_time_s)}｜` +
        `平均经济差 ${diffText}｜分路 ${item.assigned_lane}`
    })
  if (!rows.length) return '暂无该对线组合的数据。'
  return ['【双人路对线组合】', ...rows, ...snapshotFooter(snapshot)].join('\n')
}

export function formatHeroRank(
  snapshot: SnapshotResult<HeroScoreboardEntry[]>,
  heroes: Hero[],
  metric: MetricDefinition,
): string {
  const rows = [...snapshot.data]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 10)
    .map((item, index) =>
      `${index + 1}. ${safe(heroName(heroes, item.hero_id))}｜${metric.label} ${metricValue(metric, item.value)}｜` +
      `${formatNumber(item.matches)} 场`,
    )
  if (!rows.length) return '暂无英雄榜单数据。'
  return [`【英雄榜单】${metric.label}`, ...rows, ...snapshotFooter(snapshot)].join('\n')
}

export function formatPlayerRank(
  snapshot: SnapshotResult<PlayerScoreboardEntry[]>,
  profiles: Map<number, string>,
  ranks: RankAsset[],
  metric: MetricDefinition,
): string {
  const rows = [...snapshot.data]
    .sort((a, b) => a.rank - b.rank)
    .slice(0, 10)
    .map((item, index) => {
      const name = profiles.get(item.account_id)
      const player = name ? `${safe(name)}（SteamID3：${item.account_id}）` : `SteamID3：${item.account_id}`
      const badge = item.badge !== undefined && item.badge !== null ? `｜段位 ${safe(badgeLabel(item.badge, ranks))}` : ''
      return `${index + 1}. ${player}｜${metric.label} ${metricValue(metric, item.value)}｜` +
        `${formatNumber(item.matches)} 场${badge}`
    })
  if (!rows.length) return '暂无玩家榜单数据。'
  return [`【玩家榜单】${metric.label}`, ...rows, ...snapshotFooter(snapshot)].join('\n')
}

export function formatAccolade(accolade: Accolade): string {
  return [
    `【荣誉】${safe(accolade.flavor_name ?? accolade.class_name)}`,
    `说明：${safe(truncate(accolade.description, 200))}`,
    `统计项：${safe(accolade.tracked_stat_name)}`,
    `阈值类型：${safe(accolade.threshold_type)}`,
    `可用模式：${accolade.enabled_game_modes?.length ? safe(accolade.enabled_game_modes.join('、')) : EMPTY}`,
  ].join('\n')
}

export function formatNpcList(npcs: NpcUnit[], page: number, pageSize = 10): string {
  const sorted = [...npcs].sort((a, b) => (a.name ?? a.class_name).localeCompare(b.name ?? b.class_name, 'zh-CN'))
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize))
  if (page > pageCount) return `页码超出范围，共 ${pageCount} 页。`
  const rows = sorted.slice((page - 1) * pageSize, page * pageSize)
    .map(npc => `- ${safe(npc.name ?? npc.class_name)}（${safe(npc.class_name.replace(/^npc_/, ''))}）`)
  return [
    `【NPC 单位列表】第 ${page}/${pageCount} 页｜共 ${sorted.length} 个`,
    ...rows,
    page < pageCount ? `下一页：npc -p ${page + 1}` : '查看详情：npc 名称',
  ].join('\n')
}

export function formatNpcDetail(npc: NpcUnit): string {
  const speed = [npc.walk_speed, npc.run_speed].filter(value => value !== undefined).map(value => formatNumber(value)).join('/')
  return [
    `【NPC 单位】${safe(npc.name ?? npc.class_name)}`,
    `类型：${safe(npc.neutral_type)}｜等级：${formatNumber(npc.tier)}`,
    `生命：${formatNumber(npc.max_health)}｜移速：${speed || EMPTY}｜赏金：${formatNumber(npc.gold_reward)}`,
  ].join('\n')
}

export function formatRankedSeasons(seasons: RankedSeason[]): string {
  if (!seasons.length) return '暂无排位赛季数据。'
  const now = Date.now() / 1000
  const lines = ['【排位赛季】']
  for (const season of seasons) {
    lines.push(`${safe(season.name)}（${safe(season.ranked_type)}）`)
    lines.push(`定级赛 ${formatNumber(season.calibration_matches)} 场｜最低胜场 ${formatNumber(season.min_wins)}｜` +
      `允许组队人数 ${season.valid_party_sizes?.join('、') || EMPTY}`)
    const interval = season.intervals?.find(item => item.start_timestamp <= now && now <= item.end_timestamp) ??
      season.intervals?.[season.intervals.length - 1]
    if (interval) {
      lines.push(`时间：${formatTimestamp(interval.start_timestamp)} 至 ${formatTimestamp(interval.end_timestamp)}`)
    }
  }
  return lines.join('\n')
}

export function formatHealth(status: HealthStatus): string {
  const label = (value: boolean | undefined) => value ? '正常' : '异常'
  return [
    '【API 状态】',
    `ClickHouse：${label(status.services?.clickhouse)}`,
    `数据库连接池：${label(status.services?.postgres)}`,
    `Redis：${label(status.services?.redis)}`,
  ].join('\n')
}

export function formatRelationStats(
  snapshot: SnapshotResult<PlayerRelationStats[]>,
  kind: 'enemy' | 'mate',
  player: ResolvedPlayer,
  profiles: Map<number, string>,
  partyOnly = false,
): string {
  const rows = [...snapshot.data]
    .sort((a, b) => b.matches_played - a.matches_played)
    .slice(0, 5)
    .map((item, index) => {
      const id = item.enemy_id ?? item.mate_id ?? 0
      const name = profiles.get(id)
      const target = name ? `${safe(name)}（SteamID3：${id}）` : `SteamID3：${id}`
      const action = kind === 'enemy' ? '交手' : '同队'
      return `${index + 1}. ${target}｜${action} ${formatNumber(item.matches_played)} 场｜` +
        `${formatNumber(item.wins)} 胜｜胜率 ${winRate(item.wins, item.matches_played)}`
    })
  if (!rows.length) return kind === 'enemy' ? '暂无对手统计数据。' : '暂无队友统计数据。'
  const title = kind === 'enemy' ? '【常遇对手】' : `【常组队队友】${partyOnly ? '（仅同队好友）' : ''}`
  return [
    `${title}${safe(player.profile?.personaname ?? player.accountId)}`,
    ...rows,
    ...snapshotFooter(snapshot),
  ].join('\n')
}

export type BatchRankItem =
  | { status: 'ok'; accountId: number; name?: string; rank?: AccountRank }
  | { status: 'notFound'; query: string }
  | { status: 'ambiguous'; query: string; candidates: SteamProfile[] }

export function formatBatchRanks(items: BatchRankItem[], ranks: RankAsset[]): string {
  const lines = ['【批量查询】']
  for (const item of items) {
    if (item.status === 'notFound') {
      lines.push(`- ${safe(item.query)}：未找到玩家`)
      continue
    }
    if (item.status === 'ambiguous') {
      const candidates = item.candidates.slice(0, 3).map(profile => profile.account_id).join('、')
      lines.push(`- ${safe(item.query)}：匹配到多个玩家，请改用 SteamID3（候选：${candidates}）`)
      continue
    }
    const display = item.name ? `${safe(item.name)}（SteamID3：${item.accountId}）` : `SteamID3：${item.accountId}`
    if (!item.rank) {
      lines.push(`- ${display}：暂无段位数据（未定级或账号受保护）`)
      continue
    }
    const lastMatch = item.rank.last_match?.start_time
      ? `｜最近排位 ${formatTimestamp(item.rank.last_match.start_time)}`
      : ''
    lines.push(`- ${display}：${safe(rankLabel(item.rank, ranks))}${lastMatch}`)
  }
  return lines.join('\n')
}

export function formatBindingStatus(view: {
  userKey?: string
  accountId?: number
  player?: ResolvedPlayer
}): string {
  const lines = ['【Steam 绑定】']
  if (view.userKey) lines.push(`用户标识：${safe(view.userKey)}`)
  if (view.accountId === undefined) {
    lines.push('当前未绑定 Steam 账户。', '用法：绑定 玩家', '示例：绑定 76561199741257120')
    return lines.join('\n')
  }
  const name = view.player?.profile?.personaname
  lines.push(`当前绑定：${name ? `${safe(name)}（SteamID3：${view.accountId}）` : `SteamID3：${view.accountId}`}`)
  lines.push('修改：绑定 玩家｜解除：解绑')
  return lines.join('\n')
}

export function formatBindingSuccess(player: ResolvedPlayer, updated: boolean): string {
  const name = player.profile?.personaname
  return [
    `【Steam 绑定】已${updated ? '更新' : '完成'}绑定`,
    `玩家：${name ? safe(name) : '未获取到昵称'}`,
    `SteamID3：${player.accountId}`,
    '之后查询可省略玩家参数，例如 player、matches、hero-stats。',
  ].join('\n')
}

export function formatUnbindSuccess(accountId: number, name?: string): string {
  const target = name ? `${safe(name)}（SteamID3：${accountId}）` : `SteamID3：${accountId}`
  return `【Steam 绑定】已解除绑定\n原绑定：${target}\n可直接查询玩家，也可以发送“绑定 玩家”重新绑定。`
}

export interface RoomSummary {
  partyCode: string
  status: string
  createdAt: Date
  updatedAt?: Date
  expiresAt: Date
  matchId?: string
  region?: string
  regionCode?: string
  gameMode?: string
  minRosterSize?: number
  isPubliclyVisible?: boolean
  randomizeLanes?: boolean
}

function roomStatusLabel(status: string): string {
  return ({
    open: '等待玩家',
    ready: '已准备',
    unready: '已取消准备',
    started: '已开始',
    left: '已关闭',
    expired: '已过期',
    finished: '已结束',
  } as Record<string, string>)[status] ?? '未知'
}

function roomRemaining(expiresAt: Date, now = Date.now()): string {
  const remaining = expiresAt.getTime() - now
  if (remaining <= 0) return '已过期'
  const minutes = Math.floor(remaining / 60000)
  const seconds = Math.floor((remaining % 60000) / 1000)
  if (minutes > 0) return `剩余 ${minutes} 分钟`
  return `剩余 ${seconds} 秒`
}

function roomCodeLabel(room: RoomSummary): string {
  return `房间码 ${safe(room.partyCode)}`
}

function roomModeLabel(mode?: string): string {
  if (mode === 'street_brawl') return '街头乱斗（street_brawl）'
  return '普通模式（normal）'
}

function roomRegionText(room: RoomSummary): string {
  if (!room.region) return '默认（由 API 选择）'
  if (room.regionCode && room.regionCode !== room.region) return `${room.region}（${room.regionCode}）`
  return room.region
}

function roomSettingLines(room: RoomSummary): string[] {
  return [
    `地区：${safe(roomRegionText(room))}`,
    `模式：${roomModeLabel(room.gameMode)}`,
    `最低人数：${room.minRosterSize !== undefined ? `${room.minRosterSize} 人` : '默认'}`,
    `公开房间：${room.isPubliclyVisible === true ? '是' : room.isPubliclyVisible === false ? '否' : '默认'}`,
    `随机分路：${room.randomizeLanes === true ? '是' : room.randomizeLanes === false ? '否' : '默认'}`,
  ]
}

function roomActionExamples(room: RoomSummary): string[] {
  const code = safe(room.partyCode)
  return [
    `- 查看信息：房间信息 ${code}`,
    `- 让 Bot 准备：准备 ${code}`,
    `- 取消准备：取消准备 ${code}`,
    `- 开始比赛：开始比赛 ${code}`,
    `- 关闭房间：关闭房间 ${code}`,
  ]
}

function roomDetailLines(room: RoomSummary, now: number): string[] {
  const lines = [
    `【自定义房间】${roomCodeLabel(room)}`,
    `状态：${roomStatusLabel(room.status)}`,
    ...roomSettingLines(room),
  ]
  if (room.status === 'finished') {
    lines.push(`创建时间：${formatShanghaiDateTime(room.createdAt)}`)
    if (room.updatedAt) lines.push(`结束时间：${formatShanghaiDateTime(room.updatedAt)}`)
  } else if (room.status === 'started') {
    lines.push(
      `创建时间：${formatShanghaiDateTime(room.createdAt)}`,
      '比赛已开始，正在等待比赛结束并推送结果。',
    )
  } else {
    lines.push(
      `创建时间：${formatShanghaiDateTime(room.createdAt)}`,
      `有效期至：${formatShanghaiDateTime(room.expiresAt)}（${roomRemaining(room.expiresAt, now)}）`,
    )
  }
  if (room.status === 'started' || room.status === 'finished') {
    lines.push(room.matchId ? `对局 ID：${safe(room.matchId)}` : '对局 ID：暂不可用，可稍后使用 房间信息 重试')
  }
  if (room.status === 'expired') {
    lines.push('房间已超过 15 分钟有效期，机器人已自动离开。')
  } else if (room.status === 'left') {
    lines.push('房间已关闭，机器人已离开。')
  } else if (room.status === 'finished') {
    lines.push('比赛已结束，结果已自动发送到创建房间的频道。')
  } else if (room.status === 'started') {
    lines.push('比赛结束后会自动输出结果并 @ 创建者。')
  } else if (room.status === 'open' || room.status === 'ready' || room.status === 'unready') {
    lines.push('', '操作示例：', ...roomActionExamples(room))
  }
  return lines
}

export function formatRoomCreated(room: RoomSummary, now = Date.now()): string {
  const code = safe(room.partyCode)
  return [
    `【自定义房间】${roomCodeLabel(room)}`,
    `状态：${roomStatusLabel(room.status)}`,
    ...roomSettingLines(room),
    `有效期：15 分钟（至 ${formatShanghaiDateTime(room.expiresAt)}，${roomRemaining(room.expiresAt, now)}）`,
    '',
    '使用步骤：',
    `1. 游戏内进入 自定义比赛 → 输入房间码 ${code} 加入`,
    `2. 房主开始比赛：开始比赛 ${code}`,
    `3. 查看房间信息：房间信息 ${code}`,
    `4. 其他人可准备或取消准备：准备 ${code} / 取消准备 ${code}`,
    `5. 关闭房间：关闭房间 ${code}`,
  ].join('\n')
}

export function formatRoomDetail(room: RoomSummary, now = Date.now()): string {
  return roomDetailLines(room, now).join('\n')
}

export function formatRoomList(rooms: RoomSummary[], now = Date.now()): string {
  if (!rooms.length) {
    return [
      '当前没有自定义房间记录。',
      '创建示例：',
      '- 默认房间：创建房间',
      '- 新加坡 8 人普通房：创建房间 --region 新加坡 --mode normal --min-roster 8',
      '- 香港 12 人街头乱斗公开房：创建房间 --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes',
      '查看完整说明：帮助 创建房间',
    ].join('\n')
  }
  const lines = [`【我的自定义房间】共 ${rooms.length} 个`]
  rooms.forEach((room, index) => {
    let line = `${index + 1}. ${roomCodeLabel(room)}｜${roomStatusLabel(room.status)}`
    if (room.status === 'started') {
      line += '｜等待比赛结果'
    } else if (room.status !== 'finished' && room.status !== 'expired') {
      line += `｜${roomRemaining(room.expiresAt, now)}`
    }
    lines.push(line)
    lines.push(`   ${safe(roomRegionText(room))}｜${roomModeLabel(room.gameMode)}｜` +
      `最低 ${room.minRosterSize !== undefined ? `${room.minRosterSize} 人` : '默认'}`)
    if ((room.status === 'started' || room.status === 'finished') && room.matchId) {
      lines.push(`   对局 ID：${safe(room.matchId)}`)
    }
  })
  lines.push('查看详情：房间信息 房间码', '准备/开始/关闭：准备 房间码｜开始比赛 房间码｜关闭房间 房间码')
  return lines.join('\n')
}

export function formatCustomRoomResult(
  room: RoomSummary,
  metadata: MatchMetadata,
  heroes: Hero[],
  profiles: Map<number, string> = new Map(),
): string {
  const info = (metadata.match_info ?? metadata) as MatchInfo
  const heroMap = new Map(heroes.map(hero => [hero.id, hero.name]))
  const players = Array.isArray(info.players)
    ? info.players
    : Array.isArray(metadata.players) ? metadata.players : []
  const winner = info.winning_team
  const lines = [
    `【自定义比赛结果】房间码 ${safe(room.partyCode)}`,
    `对局 ID：${safe(room.matchId ?? info.match_id ?? EMPTY)}`,
    `开始时间：${formatTimestamp(info.start_time)}｜时长：${formatDuration(info.duration_s ?? info.match_duration_s)}`,
    `获胜队伍：${winner === undefined ? EMPTY : `队伍 ${winner}`}`,
  ]
  if (!players.length) {
    lines.push('比赛已结束，API 暂未返回可识别的玩家数据。')
    return lines.join('\n')
  }

  const groups = new Map<string, { team: number | undefined; members: MatchPlayer[] }>()
  for (const player of players) {
    const team = player.team ?? player.player_team
    const key = team === undefined ? '未分队' : `队伍 ${team}`
    const group = groups.get(key) ?? { team, members: [] }
    group.members.push(player)
    groups.set(key, group)
  }
  const ordered = [...groups.entries()].sort((a, b) =>
    (a[1].team ?? Number.MAX_SAFE_INTEGER) - (b[1].team ?? Number.MAX_SAFE_INTEGER),
  )
  for (const [label, group] of ordered) {
    const outcome = winner === undefined || group.team === undefined
      ? ''
      : group.team === winner ? '（胜利）' : '（失败）'
    lines.push(`${label}${outcome}：`)
    for (const player of group.members) {
      const id = player.account_id
      const name = id !== undefined ? profiles.get(id) : undefined
      const who = id === undefined
        ? '未知账号'
        : name ? `${safe(name)}（SteamID3：${id}）` : `SteamID3：${id}`
      const hero = player.hero_id === undefined
        ? EMPTY
        : heroMap.get(player.hero_id) ?? `英雄 ${player.hero_id}`
      lines.push(`- ${who}｜${safe(hero)}｜KDA ${kda(playerTotals(player))}｜净资产 ${formatNumber(player.net_worth)}`)
    }
  }
  return lines.join('\n')
}

export type RoomActionOutcome = 'ready' | 'unready' | 'started' | 'left'

export function formatRoomAction(
  room: RoomSummary,
  outcome: RoomActionOutcome,
  details: { matchId?: number; matchError?: string } = {},
): string {
  const labels: Record<RoomActionOutcome, string> = {
    ready: '已准备',
    unready: '已取消准备',
    started: '已开始比赛',
    left: '已离开房间',
  }
  const lines = [`【自定义房间】${labels[outcome]}`, roomCodeLabel(room)]
  if (outcome === 'started') {
    if (details.matchId) {
      lines.push(`对局 ID：${details.matchId}`, `稍后可使用 比赛 ${details.matchId} 查询比赛详情。`)
    } else {
      lines.push('对局 ID：暂不可用，可稍后使用 房间信息 重试。')
    }
    lines.push('比赛结束后会自动在本频道输出比赛结果并 @ 创建者。')
  } else if (outcome === 'left') {
    lines.push('机器人已退出房间，本地房间已关闭。')
  }
  return lines.join('\n')
}
