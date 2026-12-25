import { ChristmasGroup, holidayDetail, holidayHint } from './christmas'
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { h } from 'koishi'
import type { PlayerCard } from './player-card'
import type { Gear } from './loadout'
import type { Point, Analysis } from './performance'
import { formatDuration, formatNumber, steamId64 } from './format'
import type { HistoryReport } from './format'
import { CopyList, copyHint } from './number-copy'
import { art } from './card-icons'
import { brass, circle, finish, fonts, ice, ink, label, line, muted, paper, Pen, rect, rule, seal, sheet, star } from './card-theme'

const w = 1080
const pad = 44
const end = w - pad

async function image(c: Pen, data: Buffer | undefined, x: number, y: number, size: number, crop = false) {
  if (!data || data.length < 45 || data.length > 5 * 1024 * 1024) return false
  const png = data.readUInt32BE(0) === 0x89504e47 && data.toString('ascii', 12, 16) === 'IHDR'
    && data.toString('ascii', data.length - 8, data.length - 4) === 'IEND'
    && data.readUInt32BE(16) <= 4096 && data.readUInt32BE(20) <= 4096
  const jpeg = data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9
  if (!png && !jpeg) return false
  c.save()
  try {
    const im = await loadImage(data)
    if (!im.width || !im.height) return false
    const scale = size / (crop ? Math.min : Math.max)(im.width, im.height)
    const width = im.width * scale, height = im.height * scale
    if (crop) {
      c.beginPath()
      c.arc(x, y, size / 2, 0, Math.PI * 2)
      c.clip()
    }
    c.drawImage(im, x - width / 2, y - height / 2, width, height)
    return true
  } catch {
    return false
  } finally { c.restore() }
}

function dial(c: Pen, x: number, y: number, r: number, color: string) {
  c.save()
  c.translate(x, y)
  circle(c, 0, 0, r, ink, color, 2)
  circle(c, 0, 0, r + 8, '#00000000', color + '55')
  for (let i = 0; i < 60; i++) {
    line(c, 0, r + 4, 0, r + (i % 5 ? 9 : 16), color + (i % 5 ? '66' : 'dd'), i % 5 ? 1 : 2)
    c.rotate(Math.PI / 30)
  }
  c.restore()
}

export async function renderPlayer(card: PlayerCard, copies = new CopyList()) {
  const count = Math.max(card.heroes.length, 1)
  const bottom = 658 + count * 103
  const { c } = sheet(w, bottom + 350, '玩家档案', 'P L A Y E R    •    R E C O R D')
  const sprites = await art()
  const glow = c.createRadialGradient(886, 263, 34, 886, 263, 440)
  glow.addColorStop(0, '#58462a')
  glow.addColorStop(.5, '#2e2a21')
  glow.addColorStop(1, '#17191b')
  c.fillStyle = glow
  c.fillRect(pad, 166, end - pad, 237)
  dial(c, 171, 284, 86, brass)
  if (!await image(c, card.avatar, 171, 284, 161, true)) {
    label(c, Array.from(card.name)[0] || '?', 171, 281, 76, paper, 138, 800, 'center', 'title')
  }
  label(c, card.name, 307, 235, 49, paper, 425, 700)
  label(c, copies.mark(card.accountId) + ' SteamID3    ' + card.accountId, 298, 300, 24, muted, 447, 600)
  const steam64 = steamId64(card.accountId)
  label(c, copies.mark(steam64) + ' SteamID64  ' + steam64, 298, 346, 23, muted, 447, 600)
  for (let i = 0; i < 48; i++) {
    c.save()
    c.translate(881, 260)
    c.rotate(i * Math.PI / 24)
    line(c, 0, 59, 0, i % 3 ? 89 : 109, '#dca95b55', i % 3 ? 1 : 2)
    c.restore()
  }
  if (!await image(c, card.badge, 881, 259, 167)) seal(c, 881, 259, 64, '#a78f68')
  label(c, card.rank, 881, 364, 31, brass, 294, 700, 'center', 'title')
  const metrics = [
    ['胜率', card.winRate, card.games],
    ['爆头率', card.headshot, 'Σ(强击率×场次)÷有效场次'],
    ['近 30 天', card.activity, '比赛场次'],
  ]
  metrics.forEach(([name, value, detail], i) => {
    const x = 210 + i * 330
    if (i) {
      line(c, x - 165, 440, x - 165, 554, '#665442')
      star(c, x - 165, 497, 7, brass)
    }
    label(c, name, x, 443, 26, muted, 290, 600, 'center')
    label(c, value, x, 500, 55, i ? paper : brass, 290, 700, 'center', 'number')
    label(c, detail, x, 554, i === 1 ? 19 : 22, muted, 306, 500, 'center')
  })
  rule(c, 588, w)
  label(c, '常用英雄', 64, 625, 32, brass, 243, 800, 'left', 'title')
  label(c, '场次与胜场', 402, 627, 23, muted, 170, 500, 'center')
  label(c, '胜率', 628, 627, 23, muted, 116, 500, 'center')
  label(c, '场均 K / D / A', 998, 627, 23, muted, 268, 500, 'right')
  if (!card.heroes.length) label(c, card.heroStatus, 67, 710, 27, muted, 900)
  card.heroes.forEach((hero, i) => {
    const y = 709 + i * 103
    rect(c, pad, y - 49, end - pad, 98, i % 2 ? '#1b1f22' : '#232629')
    sprites.portrait(c, hero.id, hero.name, 105, y, 34, i ? '#a59a86' : brass)
    label(c, hero.name, 165, y - 16, 27, paper, 145, 700)
    label(c, hero.last, 166, y + 20, 20, muted, 141)
    label(c, hero.games, 402, y, 23, paper, 211, 500, 'center')
    label(c, hero.rate, 628, y - 9, 30, hero.ratio >= .5 ? brass : ice, 166, 700, 'center', 'number')
    rect(c, 553, y + 19, 150, 5, '#44423c')
    rect(c, 553, y + 19, 150 * Math.min(1, Math.max(0, hero.ratio)), 5, hero.ratio >= .5 ? brass : ice)
    rect(c, 627, y + 16, 2, 11, paper)
    label(c, hero.kda, 998, y, 29, paper, 267, 600, 'right', 'number')
  })
  const y = bottom + 26
  for (const [i, color] of [brass, ice].entries()) {
    const x = i ? 549 : pad
    rect(c, x, y, 487, 222, i ? '#1e2935' : '#30271e')
    rect(c, x, y, 487, 3, color)
    star(c, x + 33, y + 42, 10, color)
    label(c, i ? '最常组队' : '最近排位', x + 57, y + 43, 29, color, 265, 700, 'left', 'title')
  }
  label(c, card.delta, 497, y + 44, 29, brass, 142, 700, 'right', 'number')
  label(c, copies.mark(card.recent.replace(/^#/,'')) + card.recent, 65, y + 95, 33, paper, 420, 700, 'left', 'number')
  label(c, card.date, 76, y + 141, 23, muted, 426)
  label(c, '本场荣誉   ' + card.honors, 76, y + 184, 23, brass, 424)
  label(c, copies.mark(/^SteamID3 (\d+)$/.exec(card.mate)?.[1]) + card.mate, 580, y + 107, 31, paper, 423, 700)
  label(c, card.together, 580, y + 170, 23, '#ccdbe7', 425)
  label(c, '英雄统计更新于  ' + card.updated, pad, y + 271, 22, muted, 737)
  label(c, '北京时间', end, y + 271, 22, muted, 217, 500, 'right')
  label(c, copyHint, w/2, y+304, 21, brass, 965, 600, 'center')
  return finish(c, w, bottom + 350)
}

export async function renderHistory({ rows, name }: HistoryReport, copies = new CopyList()) {
  const height = 422 + rows.length * 122
  if (!rows.length || height > 5100) throw new Error('近期比赛不适合单张图片')
  const { c } = sheet(w, height, '近期比赛', 'M A T C H    •    H I S T O R Y')
  const sprites = await art()
  const wins = rows.filter(r => r.result === '胜利').length
  const losses = rows.filter(r => r.result === '失败').length
  label(c, name, pad, 201, 39, paper, 603, 700)
  label(c, `近 ${rows.length} 场`, 775, 205, 26, muted, 150, 500, 'right')
  label(c, wins + ' 胜', 900, 201, 33, brass, 108, 700, 'right')
  label(c, losses + ' 负', end, 201, 33, ice, 108, 700, 'right')
  rule(c, 251, w)
  const titles = ['英雄 / 结果', '比赛编号 / 时间', '击杀 / 死亡 / 助攻', '时长', '净资产', '排位']
  const centers = [164, 392, 615, 767, 886, 989]
  titles.forEach((s,i) => label(c, s, centers[i], 290, 22, muted, 196, 600, 'center'))
  rows.forEach((row, i) => {
    const y = 378 + 122 * i
    const win = row.result === '胜利', loss = row.result === '失败'
    const color = win ? brass : loss ? ice : muted
    const bg = c.createLinearGradient(pad, 0, end, 0)
    bg.addColorStop(0, win ? '#483321' : loss ? '#243750' : '#272a2d')
    bg.addColorStop(.74, i % 2 ? '#1d2023' : '#222527')
    c.fillStyle = bg
    c.fillRect(pad, y - 59, end - pad, 117)
    rect(c, pad, y - 59, 5, 117, color)
    sprites.portrait(c, row.heroId, row.hero, 106, y, 39, color)
    label(c, row.hero, 165, y - 21, 25, paper, 125, 700)
    label(c, row.result, 166, y + 20, 24, color, 122, 600)
    label(c, copies.mark(row.id) + '#' + row.id, centers[1], y - 19, 24, paper, 231, 700, 'center')
    label(c, row.date.replace(/:\d\d$/, ''), centers[1], y + 21, 21, '#ccc6bd', 209, 500, 'center', 'number')
    label(c, row.kda.split('/').join(' / '), centers[2], y, 30, paper, 187, 700, 'center', 'number')
    label(c, row.duration, centers[3], y, 27, paper, 104, 500, 'center', 'number')
    label(c, row.wealth, centers[4], y, 27, paper, 121, 500, 'center', 'number')
    label(c, row.delta || '—', centers[5], y, 28, row.delta ? color : muted, 83, 700, 'center', 'number')
  })
  rule(c, height - 78, w)
  label(c,copyHint,w/2,height-39,23,brass,970,600,'center')
  return finish(c, w, height)
}

// Measure with the actual rendering face. Split a long link only if a whole word won't fit.
function wrap(content: string, size: number, max: number, weight = 500) {
  const c = createCanvas(1, 1).getContext('2d')
  c.font = `${weight} ${size}px ${fonts.body}`
  const lines: string[] = []
  let line = ''
  for (const token of content.match(/[a-zA-Z0-9_-]+|./gu) ?? []) {
    for (const part of c.measureText(token).width > max ? Array.from(token) : [token]) {
      if (line && c.measureText(line + part).width > max) {
        lines.push(line.trimEnd())
        line = ''
      }
      line += part
    }
  }
  if (line.trim()) lines.push(line.trim())
  return lines
}

export async function renderHelp(content: string) {
  const [heading, ...lines] = content.split('\n')
  const title = heading.replace(/^【(?:Deadlock )?(.+)】$/, '$1')
  const rows = lines.filter(line => line.trim()).map(line => {
    const category = line.match(/^(\d+)\. 【(.+)】 — (.+)$/)
    const command = line.match(/^(\S.*?) — (.+)$/)
    if (category || command) {
      const number = category?.[1]
      const [primary, english] = (category?.[2] ?? command![1]).split('  /  ')
      const description = category?.[3] ?? command![2]
      const body = wrap(description, 25, number ? 795 : 907)
      const titles = wrap(primary, number ? 35 : 31, number ? 795 : english ? 681 : 907, 700)
      return { type: 'entry' as const, number, titles, body, english,
        height: (number ? 60 : 38) + titles.length * 43 + body.length * 36 }
    }
    const section = line.startsWith('· ') || /示例：$/.test(line)
    const example = /^\s/.test(line) || line.startsWith('用法：')
    const size = section ? 29 : 26
    const body = wrap(line.replace(/^· /, '').trim(), size, 922, section ? 700 : 500)
    return { type:'note' as const, section, example, body, size, height: body.length * 38 + (section ? 38 : 24) }
  })
  const height = 229 + rows.reduce((sum, row) => sum + row.height, 0)
  if (height > 5100) throw new Error('指令内容过长')
  const { c } = sheet(w, height, title, 'F I E L D    •    G U I D E')
  let y = 167, entry = 0
  for (const row of rows) {
    if (row.type === 'entry') {
      const x = row.number ? 197 : 84
      const accent = row.number ? brass : ice
      rect(c, pad, y, end-pad, row.height - 5, entry++ % 2 ? '#1d2023' : '#25282a')
      if (row.number) {
        const cy = y + (row.height - 5) / 2
        circle(c, 121, cy, 43, '#1a1916', '#8c724c')
        circle(c, 121, cy, 38, '#1a1916', '#584b35')
        star(c, 121, cy - 41, 6, brass)
        label(c, row.number, 121, cy - 1, 41, brass, 67, 700, 'center', 'title')
      } else rect(c, pad, y, 4, row.height - 5, '#6f93aa')
      const top = y + (row.number ? 43 : 34)
      if (row.english) label(c, row.english, end - 26, top, 23, muted, 225, 500, 'right')
      row.titles.forEach((s,i) => label(c, s, x, top + i * 43, row.number ? 35 : 31, row.number ? paper : accent, end - x - 26, 700))
      row.body.forEach((s,i) => label(c, s, x, top + row.titles.length * 43 + 5 + i * 36, 25, '#cec9bb', end - x - 26))
    } else {
      if (row.example) rect(c, pad, y + 2, end-pad, row.height - 4, '#33291e')
      if (row.section) star(c, 67, y + 42, 10, brass)
      row.body.forEach((s,i) => label(c, s, row.section ? 95 : 71, y + (row.section ? 42 : 30) + i * 38,
        row.size, row.section || row.example ? brass : '#dfdbd0', 927, row.section ? 700 : 500))
    }
    y += row.height
  }
  rule(c, height - 32, w)
  return finish(c, w, height)
}

function drawCurve(c: Pen, curve: Point[], top: number, mask: (s: string) => string) {
  const left = 149, right = 981, bottom = top + 287
  const start = curve[0].time, duration = curve.at(-1)!.time - start
  const ceiling = Math.max(10000, Math.ceil(Math.max(...curve.map(p => Math.max(p.amber,p.blue))) / 40000) * 40000)
  rect(c, pad, top, end-pad, 351, '#1c1e20')
  const x = (t: number) => left + (right-left) * (t-start) / duration
  const y = (n: number) => bottom - 205 * n / ceiling
  for (let i = 0; i <= 4; i++) {
    const value = ceiling * i / 4
    line(c,left,y(value),right,y(value),'#414243')
    label(c,value / 1000 + 'k',128,y(value),20,muted,74,500,'right')
  }
  let last = -Infinity
  for (const p of curve) {
    const pos = x(p.time)
    if (p !== curve.at(-1) && (pos-last < 132 || right-pos < 116)) continue
    label(c,mask(formatDuration(p.time)),pos,bottom+29,21,paper,104,500,'center')
    last = pos
  }
  for (const [key, color, title, center] of [['amber', '#ffba5b','隐王',310], ['blue','#8fbfff','源祖',747]] as const) {
    label(c,title + '   ' + mask(formatNumber(curve.at(-1)![key])),center,top+39,27,color,395,700,'center')
    for (let i=1; i<curve.length; i++) {
      const prev = curve[i-1], p = curve[i]
      line(c,x(prev.time),y(prev[key]),x(p.time),y(p[key]),color,5)
    }
    for (const p of curve) circle(c,x(p.time),y(p[key]),5,color,ink,1)
  }
}

export async function renderAnalysis(data: Analysis, mask: (s: string) => string, copies = new CopyList()) {
  const sprites = await art()
  const chart = data.curve.length > 1
  const start = chart ? 608 : 315
  const height = start + data.sides.reduce((n,t) => n + 100 + 86*t.rows.length, 0) + 110
  if (height > 5100) throw new Error('参赛人数过多')
  const { c } = sheet(w, height, '比赛分析', copies.mark(data.id) + '#' + mask(data.id) + '   ·   ' + mask(data.duration))
  label(c, '双方经济走势', pad+14, 192, 31, paper, 240, 700)
  label(c,'回复 1 复制比赛 ID',278,193,21,muted,235)
  const final = data.curve.at(-1)
  if (final) {
    const diff = final.amber - final.blue
    const lead = diff === 0 ? '持平' : (diff > 0 ? '隐王领先 ' : '源祖领先 ') + mask(formatNumber(Math.abs(diff)))
    label(c, mask(formatDuration(final.time)) + '    ' + lead, end-14, 193, 27, diff >= 0 ? brass : ice, 635, 600, 'right')
  }
  if (chart) drawCurve(c,data.curve,227,mask)
  else label(c,'全员经济采样点不足，暂时无法绘制曲线。',pad+14,257,25,muted,900)
  let y = start
  for (const side of data.sides) {
    const blue = side.team === 1
    const accent = blue ? '#93beff' : '#ffc06a'
    rect(c,pad,y,end-pad,94,blue ? '#253a5a' : '#4b331d')
    label(c,side.title + (side.won ? '   胜利' : ''),pad+21,y+30,29,accent,292,800)
    label(c,'伤害 ' + mask(formatNumber(side.dmg)) + '   ·   经济 ' + mask(formatNumber(side.gold)),
      pad+21,y+69,21,paper,465)
    const cols = [606,782,953]
    const headings = ['伤害占比','经济占比','参团率']
    headings.forEach((s,i) => label(c,s,cols[i],y+48,25,accent,162,700,'center'))
    y += 100
    for (const [i,r] of side.rows.entries()) {
      rect(c,pad,y,end-pad,82,i%2 ? '#1e2124' : '#25282a')
      sprites.portrait(c,r.heroId,mask(r.hero),92,y+41,31,accent)
      label(c,mask(r.name),145,y+25,26,paper,365,700)
      label(c,mask(r.hero),145,y+58,22,accent,365)
      const values = [r.damage,r.income,r.involvement]
      values.forEach((s,j) => {
        const x = cols[j]
        label(c,mask(s),x,y+32,29,paper,134,700,'center','number')
        rect(c,x-58,y+60,116,5,'#414449')
        if (s !== '—') rect(c,x-58,y+60,116*Math.min(1,parseFloat(s)/100),5,accent)
      })
      y += 86
    }
  }
  rule(c, y+16, w)
  label(c,'伤害和经济为队内占比    ·    参团率 =（击杀 + 助攻）÷ 队伍击杀',w/2,y+59,24,muted,974,500,'center')
  return finish(c,w,height)
}

export async function renderQuery(content: string, badge?: Buffer, gear?: Gear[]) {
  const sprites = gear ? await art(gear) : undefined
  const [heading, ...lines] = h.unescape(content).split('\n')
  const [, title, subtitle] = heading.match(/^【([^】]+)】(.*)$/) ?? ['', '数据查询', heading]
  const titleLines = wrap(subtitle.trim(), 31, badge ? 750 : 937, 700)
  const rows: { lines: string[]; section: boolean; numbered: string; height: number }[] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const indent = /^\s/.test(line)
    const previous = rows.at(-1)
    if (indent && previous && !previous.section) {
      const extra = wrap(line.trim(), 26, 848)
      previous.lines.push(...extra)
      previous.height += extra.length * 41
      continue
    }
    const section = /^【.+】/.test(line)
    const numbered = line.match(/^(\d+)\. /)?.[1] ?? ''
    const body = wrap(line.trim().replace(/^(\d+)\. /, ''), 29, numbered ? 850 : 913, 600)
    rows.push({ lines:body, section, numbered, height: 41 * body.length + 40 })
  }
  const start = 169 + Math.max(titleLines.length ? 45 * titleLines.length + 33 : 0, badge ? 142 : 0)
  const height = start + rows.reduce((sum,row) => sum + row.height,0) + 62
  if (height > 5100 || !rows.length) throw new Error('查询内容不适合单张图片')
  const { c } = sheet(w, height, title, 'D A T A    •    A R C H I V E')
  titleLines.forEach((s,i) => label(c, s, 68, 196 + i * 45 + (badge ? 27 : 0), 31, brass, badge ? 750 : 937, 700))
  if (badge) await image(c, badge, 935, 229, 134)
  let y = start
  for (const [i,row] of rows.entries()) {
    rect(c, pad, y, end-pad, row.height - 4, row.section ? '#3a2c20' : i % 2 ? '#1e2124' : '#25282a')
    if (row.numbered) label(c, row.numbered.padStart(2,'0'), 103, y + 39, 31, brass, 89, 700, 'center', 'title')
    else star(c, 74, y + 39, row.section ? 10 : 6, row.section ? brass : '#998367')
    const item = gear?.[Number(row.numbered) - 1]
    if (item && sprites) {
      rect(c, 155, y + 10, 56, 56, '#393329')
      sprites.equipment(c, item, 183, y + 38, 56)
    }
    const x = item ? 232 : row.numbered ? 164 : 97
    for (const [index, part] of row.lines.entries()) {
      const resultColor = part.includes('胜利') ? brass : part.includes('失败') ? ice : paper
      label(c, part, x, y + 39 + index * 41, index ? 26 : 29,
        row.section ? brass : index ? '#cec9be' : resultColor, end - x - 19, index ? 500 : 600)
    }
    y += row.height
  }
  rule(c, height - 32, w)
  return finish(c, w, height)
}

export async function renderChristmas(groups: ChristmasGroup[], sourceNote: string) {
  const width = 1320
  const height = 319 + groups.reduce((h, g) => h + 82 + Math.ceil(g.items.length / 3) * 108, 0)
  if (height > 5500) throw new Error('图鉴过长')
  const { c } = sheet(width, height, '圣诞物品图鉴', 'W I N T E R    •    2 0 2 6')
  const sprites = await art(groups.flatMap(g => g.items))
  label(c, holidayHint, width / 2, 193, 26, paper, width - 110, 600, 'center')
  label(c, sourceNote, width / 2, 238, 22, muted, width - 110, 500, 'center')
  let y = 265
  for (const { title, color, items } of groups) {
    star(c, 62, y + 40, 14, color, 8, .36)
    label(c, title, 93, y + 40, 34, color, 223, 700, 'left', 'title')
    line(c, 278, y + 40, width - 180, y + 40, color + '66')
    label(c, items.length + ' 件', width - pad, y + 40, 26, color, 123, 600, 'right')
    y += 82
    items.forEach((item, i) => {
      const x = pad + (i % 3) * 414
      const top = y + Math.floor(i / 3) * 108
      rect(c, x, top, 404, 99, '#202326')
      rect(c, x, top, 404, 99, color + '0c')
      rect(c, x, top, 4, 99, color)
      sprites.equipment(c, item, x + 58, top + 50, 74)
      label(c, item.name, x + 114, top + 31, 28, paper, 275, 700)
      label(c, holidayDetail(item), x + 114, top + 71, 21, color, 283, 500)
    })
    y += Math.ceil(items.length / 3) * 108
  }
  rule(c, height - 28, width)
  return finish(c, width, height)
}
