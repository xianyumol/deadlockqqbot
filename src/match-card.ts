import { CopyList } from './number-copy'
import { art } from './card-icons'
import { brass, circle, finish, ink, label, line, paper, Pen, rect, rule, sheet, star } from './card-theme'
import { formatDuration, MatchReport } from './format'

type Member = MatchReport['teams'][number]['members'][number]
type Art = Awaited<ReturnType<typeof art>>
const width = 2000
const pad = 48
function layout(row: Member) {
  const cols = row.gear.length > 9 ? 4 : 3
  const rows = Math.ceil(row.gear.length / cols)
  const step = cols === 4 ? 43 : 48
  return { cols, rows, step, height: Math.max(108, rows * step + 14) }
}
const columns = [476, 543, 610, 729, 849, 969, 1084]
const headings = ['击杀', '死亡', '助攻', '玩家伤害', '目标伤害', '治疗量', '净资产']
const slots = { weapon: '#edaa59', vitality: '#a4cb76', spirit: '#c19ae7' }
const amber = { name: '隐王', color: '#ffbc63', type: '#ebc796', shade: '#54381f', row: '#34271e', bar: '#ed9c3e' }
const blue = { name: '源祖', color: '#92bcff', type: '#b5ceeb', shade: '#283f63', row: '#202939', bar: '#699be2' }
type Palette = typeof amber

function compact(value?: number) {
  if (value == null || !Number.isFinite(value)) return '—'
  return value < 1000 ? String(value) : (value / 1000).toFixed(1).replace(/\.0$/, '') + 'k'
}

function numbers(c: Pen, row: Member, max: number[], y: number, theme: Palette, mask: Mask) {
  columns.forEach((x, i) => {
    const n = row.values[i]
    const best = i !== 1 && max[i] > 0 && n === max[i]
    if (best) {
      star(c, x, y, i < 3 ? 31 : 41, theme.bar + '4a', 12, .77)
      star(c, x, y, i < 3 ? 25 : 34, theme.bar + '25', 12, .77)
    }
    const text = mask(compact(n))
    const color = best ? '#fff2be' : n === 0 || text === '—' ? '#b4b0aa' : paper
    label(c, text, x, y, i < 3 ? 35 : 32, color, i < 3 ? 61 : 111, 700, 'center', 'number')
  })
}

function build(c: Pen, row: Member, y: number, sprites: Art, theme: Palette) {
  const { cols, rows, step } = layout(row)
  const size = step - 7
  if (!row.gear.length) label(c, '暂无出装记录', 1164, y, 23, theme.type, 350)
  row.gear.forEach((item, i) => {
    const pitch = Math.floor(594 / cols)
    const x = 1162 + size / 2 + (i % cols) * pitch
    const cy = y + (Math.floor(i / cols) - (rows - 1) / 2) * step
    const available = pitch - size - 11
    const fontSize = Math.min(cols === 4 ? 20 : 22, Math.floor(available / Array.from(item.name).length))
    label(c, item.name, x + size / 2 + 5, cy, fontSize, paper, available, 600)
    const tint = slots[item.slot] ?? theme.type
    rect(c, x - size / 2, cy - size / 2, size, size, item.shop ? tint : ink)
    sprites.equipment(c, item, x, cy, size)
    rect(c, x - size / 2, cy + size / 2, size, 3, tint)
    if (size >= 35 && item.tier) {
      const rank = ['','I','II','III','IV','V'][item.tier] ?? String(item.tier)
      const right = x + size / 2, top = cy - size / 2
      rect(c, right - 18, top, 18, 15, '#181516d8')
      label(c, rank, right - 9, top + 7, 11, paper, 18, 700, 'center', 'title')
    }
  })
  for (let i = 0; i < 4; i++) {
    const x = 1790 + i * 44
    const skill = row.skills[i]
    c.save()
    if (skill?.level == null) c.globalAlpha = .46
    circle(c, x, y, 18, '#12151894', skill ? theme.type : theme.type + '55', 1.5)
    if (!skill || !sprites.tile(c, skill.tile, x, y, 29)) {
      label(c, skill ? String(i + 1) : '·', x, y, 22, theme.type, 26, 600, 'center')
    }
    if (skill?.level) {
      for (let j = 1; j <= 3; j++) circle(c, x + (j - 2) * 7, y + 26, 2.5, j < skill.level ? theme.color : '#ffffff22')
    }
    c.restore()
  }
}

function memberRow(c: Pen, row: Member, idx: number, max: number[], y: number, sprites: Art, theme: Palette, rowHeight: number, mask: Mask, copies: CopyList) {
  const bg = c.createLinearGradient(pad, 0, width - pad, 0)
  bg.addColorStop(0, theme.shade)
  bg.addColorStop(.38, theme.row)
  bg.addColorStop(1, theme.row)
  c.fillStyle = bg
  c.fillRect(pad, y - rowHeight / 2 + 2, width - 2 * pad, rowHeight - 4)
  if (idx % 2) rect(c, pad, y - rowHeight / 2 + 2, width - 2 * pad, rowHeight - 4, '#080a1038')
  rect(c, pad, y - rowHeight / 2 + 2, 5, rowHeight - 4, theme.bar + (idx % 2 ? '80' : 'bc'))
  for (const x of [431, 658, 1145, 1759]) line(c, x, y - 31, x, y + 31, theme.color + '34')
  sprites.portrait(c, row.heroId, row.hero, 104, y, 36, theme.color)
  const tag = row.id ? copies.mark(row.id) : ''
  label(c, row.name, 157, y - 17, 29, paper, tag ? 201 : 264, 700)
  if (tag) label(c,tag,422,y-17,22,theme.color,76,700,'right')
  label(c, row.hero, 158, y + 19, 21, theme.type, 111, 600)
  label(c, row.id ? 'ID ' + mask(String(row.id)) : 'ID —', 413, y + 20, 20, '#d8d4cd', 147, 500, 'right', 'number')
  numbers(c, row, max, y, theme, mask)
  build(c, row, y, sprites, theme)
}

function crest(c: Pen, x: number, y: number, blueSide: boolean, color: string) {
  c.save()
  c.translate(x, y)
  if (blueSide) {
    circle(c, 0, -4, 17, ink, color, 2)
    circle(c, 0, -10, 13, color)
    circle(c, 0, -15, 10, ink)
    star(c, 0, 11, 14, color)
    for (const sign of [-1,1]) {
      line(c, 24*sign, -16, 24*sign, 2, color, 2)
      line(c, 24*sign, 2, 9*sign, 20, color, 2)
    }
  } else {
    for (const sign of [-1,1]) {
      const points = [[0,19],[9,9],[12,-5],[22,-11],[26,-24],[19,-14],[11,-11],[11,-23],[6,-6],[2,0]]
      c.beginPath()
      for (const [x1,y1] of points) c.lineTo(x1*sign, y1)
      c.fillStyle = color
      c.fill()
      line(c, 8*sign, 2, 4*sign, 5, ink, 2)
    }
    star(c, 0, -13, 7, color)
  }
  c.restore()
}

function timeline(c: Pen, report: MatchReport, mask: Mask) {
  const rounds = report.rounds
  const valid = rounds.length && rounds.every(r => Number.isFinite(r.round_duration_s))
  const time = valid ? formatDuration(rounds.reduce((n,r) => n + r.round_duration_s!, 0)) : report.duration
  const blocks = [
    ...rounds.map((round,i) => ({
      title: `第 ${i + 1} 回合`, time: formatDuration(round.round_duration_s),
      color: round.winning_team === 0 ? amber.color : round.winning_team === 1 ? blue.color : paper,
    })),
    { title: valid ? '总回合时间' : '比赛时长', time, color: paper },
  ]
  const step = Math.min(270, 1750 / blocks.length)
  blocks.forEach((b, i) => {
    const x = width / 2 + (i - (blocks.length - 1) / 2) * step
    if (i) star(c, x - step / 2, 191, 6, '#998665')
    label(c, b.title, x + 4, 190, 24, '#c5bbaa', step * .45, 600, 'right')
    label(c, mask(b.time.replace(/^(\d):/, '0$1:')), x + 20, 191, 30, b.color, step * .43, 700, 'left', 'number')
  })
}

type Mask = (value: string) => string

export async function renderMatch(report: MatchReport, mask: Mask = s => s, copies = new CopyList()) {
  if (!report.count || report.count > 24 || report.teams.length > 4 || report.rounds.length > 6) {
    throw new Error('当前阵容不适合单张战报')
  }
  const sprites = await art(report.teams.flatMap(t => t.members.flatMap(p => p.gear)))
  const height = 216 + report.teams.length * 113 + 92 +
    report.teams.flatMap(t => t.members).reduce((h, row) => h + layout(row).height, 0)
  if (height > 5400) throw new Error('出装过多，改用文字战报')
  const { c } = sheet(width, height, copies.mark(report.id) + '对局  #' + mask(report.id), mask(report.date) + '   ·   北京时间', true)
  timeline(c, report, mask)
  let y = 216
  for (const { team, members } of report.teams) {
    const theme = team === 1 ? blue : amber
    const regular = team === 0 || team === 1
    const name = regular ? theme.name : team == null ? '未分队' : '队伍 ' + team
    const victor = report.winner != null && team === report.winner
    const baseline = y + 59
    crest(c, 79, baseline, team === 1, theme.color)
    label(c, name, 124, baseline - 2, 52, theme.color, 160, 900, 'left', 'title')
    if (regular && report.winner != null) {
      if (victor) rect(c, 248, baseline - 20, 79, 40, theme.color)
      label(c, victor ? '胜利' : '战败', 287, baseline, 25, victor ? ink : theme.type, 75, 700, 'center')
    }
    const score = regular && report.rounds.length ? report.score?.[team] : undefined
    if (score != null) label(c, score + ' 胜', 408, baseline, 24, theme.type, 76, 600, 'right')
    columns.forEach((x,i) => label(c, headings[i], x, baseline + 7, 23, theme.type, 104, 600, 'center'))
    label(c, '终局出装', 1164, baseline + 7, 23, theme.type, 230, 600)
    label(c, '英雄技能', 1856, baseline + 7, 23, theme.type, 170, 600, 'center')
    line(c, pad, y + 105, width-pad, y + 105, theme.bar, 2)
    y += 113
    const max = columns.map((_,i) => {
      const values = members.map(m => m.values[i] ?? 0)
      return new Set(values).size > 1 ? Math.max(...values) : 0
    })
    members.forEach((row, i) => {
      const rowHeight = layout(row).height
      memberRow(c, row, i, max, y + rowHeight / 2, sprites, theme, rowHeight, mask, copies)
      y += rowHeight
    })
  }
  rule(c, y + 19, width, pad)
  star(c, 67, y + 54, 15, brass, 12, .75)
  label(c, '队内最高', 94, y + 53, 22, paper, 148)
  label(c, '回复序号复制 ID · 群聊先 @', 241, y + 53, 22, '#bdb6a9', 368)
  label(c, '比赛分析 ' + mask(report.id) + '    ·    回放 ' + mask(report.id), 950, y + 53, 23, brass, 705, 600, 'center')
  for (const [i, tint] of Object.values(slots).entries()) {
    rect(c, 1370 + 120 * i, y + 46, 15, 15, tint)
    label(c, ['武器', '活力', '元灵'][i], 1398 + 120 * i, y + 53, 22, paper, 80)
  }
  label(c, '技能下方圆点为升级次数', width-pad, y + 53, 21, '#c6bbaa', 256, 500, 'right')
  return finish(c, width, height)
}
