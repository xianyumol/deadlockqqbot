import { formatDuration, formatNumber, formatPercentRate, headshotFormula, matchParticipants, MatchReport, PlayerStatsSummary, safe } from './format'
import type { MatchMetadata, PlayerMatchHistoryEntry, ResolvedPlayer } from './types'

export interface Point { time: number; amber: number; blue: number }

export function economy(metadata: MatchMetadata) {
  const players = matchParticipants(metadata)
  const teams = [0,1].map(t => players.filter(p => (p.team ?? p.player_team) === t))
  if (teams.some(t => !t.length)) return []
  const info = metadata.match_info ?? metadata
  const duration = info.duration_s ?? info.match_duration_s
  const series = teams.map(team => team.map(player => {
    const samples = new Map<number,number>()
    for (const s of player.stats ?? []) {
      if (s.time_stamp_s != null && s.time_stamp_s >= 0 && s.net_worth != null && Number.isFinite(s.net_worth))
        samples.set(s.time_stamp_s, s.net_worth)
    }
    // The match summary can differ by a soul from the last periodic sample.
    if (typeof duration === 'number' && duration > 0 && player.net_worth != null)
      samples.set(duration, player.net_worth)
    return samples
  }))
  const curve: Point[] = []
  for (const time of [...series[0][0].keys()].sort((a,b) => a-b)) {
    if (!series.every(team => team.every(row => row.has(time)))) continue
    const [amber, blue] = series.map(team => team.reduce((sum, row) => sum + row.get(time)!, 0))
    curve.push({ time, amber, blue })
  }
  return curve
}

function share(value?: number, total?: number) {
  return value != null && total ? formatPercentRate(value / total) : '—'
}

export function matchAnalysis(metadata: MatchMetadata, report: MatchReport) {
  const curve = economy(metadata)
  const lines = ['【比赛分析】#' + safe(report.id) + '   ·   ' + report.duration,
    '【团队经济】隐王 / 源祖   ·   仅统计全员都有数据的时刻']
  if (!curve.length) lines.push('没有完整的双方经济快照。')
  const samples = curve.filter((p,i) => i % Math.ceil(curve.length / 5) === 0 || p === curve.at(-1))
  for (const { time, amber, blue } of samples) lines.push(formatDuration(time) + '   ·   ' +
    formatNumber(amber) + ' / ' + formatNumber(blue) + '   ·   ' +
    (amber === blue ? '持平' : (amber > blue ? '隐王' : '源祖') + '领先 ' + formatNumber(Math.abs(amber-blue))))
  const sides = report.teams.map(({ team, members }) => {
    const sum = (i: number) => members.every(p => p.values[i] != null) ?
      members.reduce((a,p) => a + p.values[i]!,0) : undefined
    const kills = sum(0), dmg = sum(3), gold = sum(6)
    const title = team === 0 ? '隐王' : team === 1 ? '源祖' : '其他'
    lines.push('【' + title + (report.winner != null && team === report.winner ? ' · 胜利' : '') +
      '】玩家伤害 ' + formatNumber(dmg) + '   ·   经济 ' + formatNumber(gold))
    const rows = [...members].sort((a,b) => (b.values[3] ?? -1) - (a.values[3] ?? -1)).map(p => {
      const [k,,a,d,,,n] = p.values
      const damage = share(d,dmg), income = share(n,gold)
      const involvement = share(k == null || a == null ? undefined : k+a, kills)
      lines.push(safe(p.hero) + '   ·   ' + safe(p.name),
        '  伤害 ' + damage + '     经济 ' + income + '     参团 ' + involvement)
      return { hero: p.hero, heroId: p.heroId, name: p.name, damage, income, involvement }
    })
    return { title, team, rows, dmg, gold, won: team != null && team === report.winner }
  })
  lines.push('伤害和经济均为队内占比。参团率 =（击杀 + 助攻）÷ 队伍击杀。')
  return { analysis: { id: report.id, duration: report.duration, sides, curve }, text: lines.join('\n') }
}

export type Analysis = ReturnType<typeof matchAnalysis>['analysis']

type History = PlayerMatchHistoryEntry[]
function recent(history: History) {
  return history.filter(m => m.player_match_outcome === 1 || m.player_match_outcome === 2)
    .sort((a,b) => b.start_time - a.start_time).slice(0,20)
}
const win = (m: History[number]) => m.player_match_outcome === 1
const wins = (rows: History) => rows.filter(win).length
function kda(rows: History) {
  if (!rows.length || !rows.every(m => m.player_kills != null && m.player_assists != null && m.player_deaths != null)) return '—'
  const score = rows.reduce((s,m) => s + m.player_kills! + m.player_assists!, 0)
  return (score / Math.max(1,rows.reduce((s,m) => s + m.player_deaths!,0))).toFixed(2)
}
function summary(rows: History) {
  return rows.length ? rows.length + ' 场   ·   胜率 ' + share(wins(rows),rows.length) + '   ·   KDA ' + kda(rows) : '暂无有效比赛'
}
const name = (p: ResolvedPlayer) => safe(p.profile?.personaname || 'SteamID3 ' + p.accountId)

export function formReport(player: ResolvedPlayer, history: History) {
  const rows = recent(history)
  if (!rows.length) return '近期没有明确胜负的比赛。'
  const stop = rows.findIndex(m => win(m) !== win(rows[0]))
  const streak = (stop < 0 ? rows.length : stop) + (win(rows[0]) ? ' 连胜' : ' 连败')
  const n = Math.min(5,Math.floor(rows.length / 2))
  const now = rows.slice(0,n), before = rows.slice(n,n*2)
  const delta = wins(now) - wins(before)
  return ['【近期状态】' + name(player), summary(rows), '本段最近   ·   ' + streak,
    '【胜负轨迹】左侧最新',rows.map(m => win(m) ? '胜' : '负').join(' '),
    ...(n >= 2 ? ['【发挥趋势】近两段胜率' + (delta > 0 ? '上升' : delta < 0 ? '下降' : '持平'),
      '最近 ' + summary(now), '此前 ' + summary(before)] : ['比赛场次不足，暂不比较趋势。']),
    '仅取最近 20 场有胜负的比赛。KDA =（击杀 + 助攻）÷ 死亡，零死亡按 1 计算。',
  ].join('\n')
}

interface Side {
  player: ResolvedPlayer; rank: string; stats: PlayerStatsSummary; history?: History
}

export function comparison(a: Side, b: Side) {
  const lines = ['【实力对比】' + name(a.player) + '   /   ' + name(b.player)]
  const pair = (label: string, value: (s: Side) => string) => lines.push(label + '   ｜   ' + value(a) + '    /    ' + value(b))
  pair('当前段位', s => safe(s.rank))
  pair('统计场次', s => formatNumber(s.stats.matches))
  pair('综合胜率', s => s.stats.winRate == null ? '—' : formatPercentRate(s.stats.winRate))
  pair('爆头率', s => s.stats.headshotRate == null ? '—' : formatPercentRate(s.stats.headshotRate))
  lines.push('  ' + headshotFormula, '【近期表现】最多 20 场有胜负的比赛')
  pair('近期胜率', s => {
    const rows = recent(s.history ?? [])
    return rows.length ? share(wins(rows),rows.length) + '（' + rows.length + ' 场）' : '—'
  })
  pair('近期 KDA', s => kda(recent(s.history ?? [])))
  return lines.join('\n')
}
