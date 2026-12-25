import { DeadlockClient } from './api'
import { headshotFormula, formatNumber, formatPercentRate, formatTimestamp, PlayerStatsSummary, rankLabel, safe, steamId64, steamProfileUrl } from './format'
import { formatShanghaiDateTime } from './snapshot'
import { Hero, HeroStats, MatchMetadata, RankAsset, RankResponse, ResolvedPlayer } from './types'

export interface PlayerCard {
  name: string
  accountId: number
  url: string
  avatar?: Buffer
  badge?: Buffer
  rank: string
  winRate: string
  headshot: string
  games: string
  activity: string
  updated: string
  heroes: Array<{ id: number; name: string; games: string; rate: string; kda: string; last: string; ratio: number }>
  heroStatus: string
  recent: string
  date: string
  delta: string
  honors: string
  mate: string
  together: string
}

function singleLine(text: string) {
  return text.replace(/\s+/g, ' ').trim()
}

export function matchHonors(metadata: MatchMetadata | undefined, accountId: number): string {
  const players = metadata?.match_info?.players ?? metadata?.players
  const accolades = Array.isArray(players) ? players.find(row => row.account_id === accountId)?.accolades : undefined
  if (!Array.isArray(accolades)) return '未知'
  return accolades.length ? `有 · ${accolades.length} 项` : '无'
}

function topHeroes(rows: HeroStats[], heroes: Hero[]) {
  const names = new Map(heroes.map(hero => [hero.id, hero.name]))
  return [...rows].sort((a, b) => b.matches_played - a.matches_played).slice(0, 5).map(row => {
    const count = row.matches_played
    const ratio = count ? row.wins / count : 0
    return {
      id: row.hero_id,
      name: singleLine(names.get(row.hero_id) ?? `英雄 ${row.hero_id}`),
      games: `${formatNumber(count)} 场 · ${formatNumber(row.wins)} 胜`,
      rate: count ? formatPercentRate(ratio) : '—',
      kda: count ? [row.kills, row.deaths, row.assists].map(n => formatNumber(n / count, 1)).join(' / ') : '—',
      last: formatTimestamp(row.last_played).split(' ')[0],
      ratio,
    }
  })
}

export async function mostFrequentMate(client: DeadlockClient, accountId: number) {
  const result = await client.getMateStats(accountId, true)
  const [mate] = result.data.filter(row => row.mate_id && row.mate_id !== accountId)
    .sort((a, b) => b.matches_played - a.matches_played)
  if (!mate?.mate_id) return { mate: '暂无记录', together: '' }
  const [profile] = await client.getProfiles([mate.mate_id]).catch(() => [])
  const rate = mate.matches_played ? formatPercentRate(mate.wins / mate.matches_played) : '—'
  return {
    mate: singleLine(profile?.personaname || `SteamID3 ${mate.mate_id}`),
    together: `同队 ${mate.matches_played} 场 · ${mate.wins} 胜 · 胜率 ${rate}`,
  }
}

export function playerCard(input: {
  player: ResolvedPlayer
  stats: PlayerStatsSummary
  rank?: RankResponse
  ranks: RankAsset[]
  rows: HeroStats[]
  heroes: Hero[]
  stale: boolean
  images: { avatar?: Buffer; badge?: Buffer }
  mate: Awaited<ReturnType<typeof mostFrequentMate>>
  metadata?: MatchMetadata
}): PlayerCard {
  const { player, stats, rank, ranks, rows, heroes, stale, images, mate, metadata } = input
  const last = rank?.last_match
  const delta = last?.player_rank_desired_progress_change
  return {
    name: singleLine(player.profile?.personaname || String(player.accountId)),
    accountId: player.accountId,
    url: steamProfileUrl(player),
    ...images,
    rank: rank ? rankLabel(rank, ranks) : '暂不可用',
    winRate: stats.winRate === undefined ? '—' : formatPercentRate(stats.winRate),
    headshot: stats.headshotRate === undefined ? '—' : formatPercentRate(stats.headshotRate),
    games: stats.matches ? `${formatNumber(stats.matches)} 场 · ${formatNumber(stats.wins)} 胜` : '暂无统计',
    activity: formatNumber(player.profile?.matches_played_last_30d),
    updated: stats.updatedAt ? `${formatShanghaiDateTime(stats.updatedAt)}${stale ? ' · 旧快照' : ''}` : '—',
    heroes: topHeroes(rows, heroes),
    heroStatus: stats.error ? '英雄统计暂不可用' : '暂无英雄统计',
    recent: last?.match_id ? `#${last.match_id}` : rank ? '暂无记录' : '暂不可用',
    date: formatTimestamp(last?.start_time),
    delta: delta == null ? '—' : `${delta > 0 ? '+' : ''}${formatNumber(delta)}`,
    honors: last ? matchHonors(metadata, player.accountId) : '—',
    ...mate,
  }
}

export function formatCardText(card: PlayerCard) {
  const lines = [
    `【玩家资料】${safe(card.name)}`,
    `SteamID3：${card.accountId} · 当前段位：${safe(card.rank)}`,
    `SteamID64：${steamId64(card.accountId)}`,
    `胜率 ${card.winRate}（${card.games}） · 爆头率 ${card.headshot}`,
    headshotFormula,
    `近 30 天场次：${card.activity}`,
    '', '【最近排位】',
    `${card.recent} · ${card.date}`,
    `排位变化 ${card.delta} · 荣誉 ${card.honors}`,
    '', '【常用英雄】',
    ...card.heroes.map(row =>
      `${safe(row.name)} · ${row.games} · 胜率 ${row.rate}\n场均 KDA ${row.kda} · 最近 ${row.last}`),
    ...(!card.heroes.length ? [card.heroStatus] : []),
    '', `【最常组队】${safe(card.mate)}`,
    card.together,
    `英雄统计更新于 ${card.updated}`,
    safe(card.url),
  ]
  return lines.join('\n')
}
