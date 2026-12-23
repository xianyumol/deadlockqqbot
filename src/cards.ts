import { createCanvas, GlobalFonts, loadImage, SKRSContext2D } from '@napi-rs/canvas'
import { h } from 'koishi'
import type { PlayerCard } from './player-card'

const width = 1000
const ink = '#112b2a'
const deep = '#0d2222'
const mint = '#a7e9ca'
const gold = '#e5c181'
const paper = '#f7f1df'
const muted = '#a6c3b8'
const grey = '#526760'
const fonts = ['Microsoft YaHei', 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'SimHei', 'SimSun', 'DengXian']
const chinese = fonts.find(name => GlobalFonts.has(name))

function label(c: SKRSContext2D, text: string, x: number, y: number, size: number, color: string,
  max = width - x - 48, weight = 500, align: 'left' | 'center' | 'right' = 'left') {
  c.fillStyle = color
  c.font = `${weight} ${size}px "Segoe UI", "${chinese}", sans-serif`
  c.textAlign = align
  c.textBaseline = 'middle'
  if (c.measureText(text).width > max) {
    const chars = Array.from(text)
    let lo = 0, hi = chars.length
    while (lo < hi) {
      const mid = Math.ceil((lo + hi) / 2)
      if (c.measureText(chars.slice(0, mid).join('') + '…').width <= max) lo = mid
      else hi = mid - 1
    }
    text = chars.slice(0, lo).join('') + '…'
  }
  c.fillText(text, x, y)
}

function box(c: SKRSContext2D, x: number, y: number, w: number, height: number, color: string, radius = 0) {
  c.fillStyle = color
  c.beginPath()
  c.roundRect(x, y, w, height, radius)
  c.fill()
}

function diamond(c: SKRSContext2D, x: number, y: number, r: number, color: string) {
  c.save()
  c.translate(x, y)
  c.rotate(Math.PI / 4)
  box(c, -r, -r, 2 * r, 2 * r, color)
  c.restore()
}

function sheet(height: number, title: string) {
  if (!chinese) throw new Error('缺少中文字体')
  const canvas = createCanvas(width, height)
  const c = canvas.getContext('2d')
  const bg = c.createLinearGradient(0, 0, 950, 580)
  bg.addColorStop(0, '#1e4841')
  bg.addColorStop(1, deep)
  c.fillStyle = bg
  c.fillRect(0, 0, width, height)
  diamond(c, 63, 46, 13, gold)
  diamond(c, 63, 46, 7, ink)
  diamond(c, 63, 46, 3, gold)
  label(c, 'D E A D L O C K', 96, 36, 23, gold, 244, 700)
  label(c, '纽约的阿紫本人 developed by xianyumol', 96, 67, 19, muted, 525)
  box(c, 311, 36, 390, 1, '#54736a')
  label(c, title, 950, 50, 25, paper, 235, 600, 'right')
  return { canvas, c }
}

async function drawImage(c: SKRSContext2D, data: Buffer | undefined, x: number, y: number, size: number, round = false) {
  if (!data || data.length < 45 || data.length > 5 * 1024 * 1024) return false
  const png = data.readUInt32BE(0) === 0x89504e47 && data.toString('ascii', 12, 16) === 'IHDR'
    && data.toString('ascii', data.length - 8, data.length - 4) === 'IEND'
    && data.readUInt32BE(16) <= 4096 && data.readUInt32BE(20) <= 4096
  const jpeg = data.readUInt16BE(0) === 0xffd8 && data.readUInt16BE(data.length - 2) === 0xffd9
  if (!png && !jpeg) return false
  c.save()
  try {
    const image = await loadImage(data)
    if (!image.width || !image.height) return false
    const scale = size / Math.max(image.width, image.height)
    const w = image.width * scale, height = image.height * scale
    if (round) {
      c.beginPath()
      c.arc(x, y, size / 2, 0, Math.PI * 2)
      c.clip()
    }
    c.drawImage(image, x - w / 2, y - height / 2, w, height)
    return true
  } catch {
    return false
  } finally {
    c.restore()
  }
}

export async function renderPlayer(card: PlayerCard) {
  const count = Math.max(card.heroes.length, 1)
  const bottom = 575 + count * 93
  const { canvas, c } = sheet(bottom + 394, '玩家档案')
  // The badge sits inside a dial, with a separate ring around the Steam portrait.
  for (let i = 0; i < 48; i++) {
    c.save()
    c.translate(819, 180)
    c.rotate(i * Math.PI / 24)
    box(c, -1, 92, 2, i % 6 ? 6 : 13, i % 6 ? '#476861' : gold)
    c.restore()
  }
  box(c, 50, 108, 164, 164, gold, 82)
  box(c, 53, 111, 158, 158, deep, 79)
  if (!await drawImage(c, card.avatar, 132, 190, 148, true)) {
    label(c, Array.from(card.name)[0]?.toUpperCase() || '?', 132, 185, 72, mint, 122, 700, 'center')
  }
  label(c, card.name, 249, 160, 53, paper, 449, 700)
  label(c, `SteamID3   ${card.accountId}`, 251, 228, 26, muted)
  if (!await drawImage(c, card.badge, 819, 180, 169)) {
    label(c, '徽章暂无', 819, 180, 24, muted, 169, 500, 'center')
  }
  label(c, card.rank, 819, 308, 30, gold, 319, 700, 'center')
  const metrics = [
    ['胜率', card.winRate, card.games],
    ['爆头率', card.headshot, '武器强击伤害占比'],
    ['近 30 天', card.activity, '比赛场次'],
  ]
  box(c, 44, 354, 912, 165, '#254741', 22)
  metrics.forEach(([name, value, detail], i) => {
    const x = 196 + i * 304
    if (i) box(c, x - 152, 379, 1, 115, '#46675e')
    label(c, name, x, 387, 25, muted, 260, 600, 'center')
    label(c, value, x, 436, 49, i ? paper : mint, 268, 700, 'center')
    label(c, detail, x, 489, 22, muted, 284, 500, 'center')
  })

  box(c, 44, 545, 912, 100 + count * 93, paper, 22)
  label(c, '常用英雄', 79, 593, 32, ink, 243, 700)
  label(c, '场次与胜场', 365, 595, 24, grey)
  label(c, '胜率', 635, 595, 24, grey, 116, 500, 'right')
  label(c, '场均 K / D / A', 920, 595, 24, grey, 268, 500, 'right')
  if (!card.heroes.length) label(c, card.heroStatus, 80, 685, 27, grey)
  card.heroes.forEach((hero, i) => {
    const y = 681 + i * 93
    box(c, 79, y - 48, 842, 1, '#d8d7c5')
    label(c, String(i + 1).padStart(2, '0'), 78, y - 1, 24, '#917043', 44, 700)
    label(c, hero.name, 127, y - 16, 29, ink, 210, 700)
    label(c, hero.last, 128, y + 19, 20, grey, 214)
    label(c, hero.games, 365, y, 23, ink, 189)
    label(c, hero.rate, 635, y - 9, 26, ink, 105, 700, 'right')
    box(c, 555, y + 16, 80, 5, '#d4dbcb', 2)
    box(c, 555, y + 16, 80 * Math.min(1, Math.max(0, hero.ratio)), 5, '#28816b', 2)
    label(c, hero.kda, 920, y, 26, ink, 256, 600, 'right')
  })
  const y = bottom + 100
  box(c, 44, y, 912, 214, '#1b3936', 22)
  box(c, 490, y + 26, 1, 162, '#44645b')
  label(c, '最近排位', 78, y + 39, 26, mint, 247, 600)
  label(c, card.delta, 456, y + 40, 27, gold, 135, 700, 'right')
  label(c, card.recent, 78, y + 87, 35, paper, 375, 700)
  label(c, card.date, 79, y + 133, 23, muted, 377)
  label(c, `本场荣誉   ${card.honors}`, 79, y + 173, 24, gold, 379)
  label(c, '最常组队', 528, y + 39, 26, mint, 340, 600)
  label(c, card.mate, 528, y + 98, 33, paper, 389, 700)
  label(c, card.together, 528, y + 158, 23, muted, 396)
  label(c, `英雄统计更新于  ${card.updated}`, 52, bottom + 354, 21, muted, 680)
  label(c, '北京时间', 950, bottom + 354, 21, muted, 200, 500, 'right')
  return canvas.encode('png')
}

export async function renderHelp(content: string) {
  const [heading, ...lines] = content.split('\n')
  const title = heading.replace(/^【(?:Deadlock )?(.+)】$/, '$1')
  const measure = createCanvas(1, 1).getContext('2d')
  const wrap = (value: string, size: number, weight: number, max: number) => {
    measure.font = `${weight} ${size}px "Segoe UI", "${chinese}", sans-serif`
    const parts: string[] = []
    let line = ''
    for (const char of value) {
      if (line && measure.measureText(line + char).width > max) {
        parts.push(line.trimEnd())
        line = ''
      }
      line += char
    }
    if (line) parts.push(line.trim())
    return parts
  }
  const rows = lines.filter(line => line.trim()).map(line => {
    const category = line.match(/^(\d+)\. 【(.+)】 — (.+)$/)
    const command = line.match(/^(\S.*?) — (.+)$/)
    if (category || command) {
      const number = category?.[1]
      const primary = category?.[2] ?? command![1]
      const description = category?.[3] ?? command![2]
      const body = wrap(description, 24, 500, number ? 734 : 820)
      return { type: 'entry' as const, number, primary, body, height: 76 + body.length * 32 }
    }
    const section = line.startsWith('· ') || /示例：$/.test(line)
    const featured = section || line.startsWith('用法：')
    const example = /^\s/.test(line)
    const body = wrap(line.replace(/^· /, '').trim(), featured ? 27 : 24, featured ? 700 : 500, 827)
    return { type: 'note' as const, section, featured, example, body, height: body.length * 35 + (featured ? 24 : 13) }
  })
  const height = 193 + rows.reduce((sum, row) => sum + row.height, 0)
  const { canvas, c } = sheet(height, '指令帮助')
  label(c, title, 50, 130, 46, paper, 900, 700)
  let y = 175
  for (const row of rows) {
    if (row.type === 'entry') {
      const x = row.number ? 144 : 78
      box(c, 50, y, 900, row.height - 12, paper, 15)
      if (row.number) {
        box(c, 75, y + 20, 46, 46, ink, 10)
        label(c, row.number, 98, y + 43, 26, gold, 40, 700, 'center')
      }
      label(c, row.primary, x, y + 32, 30, ink, 912 - x, 700)
      row.body.forEach((line, index) => label(c, line, x, y + 70 + index * 32, 24, grey, 912 - x))
    } else {
      const size = row.featured ? 27 : 24
      if (row.example || (row.featured && !row.section)) box(c, 50, y + 1, 900, row.height - 8, '#254741', 8)
      row.body.forEach((line, index) => {
        label(c, line, 66, y + 22 + index * 35, size, row.section ? gold : row.featured ? mint : paper, 865, row.featured ? 700 : 500)
      })
    }
    y += row.height
  }
  return canvas.encode('png')
}

export async function renderQuery(content: string, badge?: Buffer) {
  const [heading, ...lines] = h.unescape(content).split('\n')
  const [, title, subtitle] = heading.match(/^【([^】]+)】(.*)$/) ?? ['', '数据查询', heading]
  const measure = createCanvas(1, 1).getContext('2d')
  measure.font = `500 28px "Segoe UI", "${chinese}", sans-serif`
  const rows: string[][] = []
  for (const line of lines) {
    if (!line.trim()) continue
    const indent = /^\s/.test(line)
    const parts: string[] = []
    let current = ''
    for (const ch of line.trim()) {
      if (measure.measureText(current + ch).width > 810) {
        parts.push(current)
        current = ''
      }
      current += ch
    }
    parts.push(current)
    if (indent && rows.length) rows[rows.length - 1].push(...parts)
    else rows.push(parts)
  }
  const start = Math.max(subtitle ? 242 : 198, badge ? 256 : 0)
  const height = start + rows.reduce((sum, row) => sum + 44 * row.length + 39, 0) + 65
  if (height > 4500 || !rows.length) throw new Error('查询内容不适合单张图片')
  const { canvas, c } = sheet(height, '数据查询')
  label(c, title, 55, 131, 44, paper, badge ? 680 : 890, 700)
  if (subtitle) label(c, subtitle, 55, 193, 27, mint, 849)
  if (badge) await drawImage(c, badge, 862, 157, 143)
  box(c, 44, start, 912, height - start - 42, paper, 20)
  let y = start + 19
  for (const [i, parts] of rows.entries()) {
    if (title === '比赛详情' && /^【(?:队伍 \d+|未分队)】\d+ 人(?:｜(?:胜利|失败))?$/.test(parts[0])) {
      box(c, 66, y + 8, 868, 60, '#254741', 10)
      label(c, parts[0].replace(/【([^】]+)】/, '$1 · '), 89, y + 39, 27, mint, 820, 700)
      y += 44 * parts.length + 39
      continue
    }
    if (i) box(c, 79, y, 842, 1, '#d1d6c9')
    diamond(c, 89, y + 39, 5, '#b28b54')
    for (const [index, part] of parts.entries()) {
      label(c, part, 116, y + 39, index ? 25 : 28, index ? grey : ink, 813, 500)
      y += 44
    }
    y += 39
  }
  return canvas.encode('png')
}
