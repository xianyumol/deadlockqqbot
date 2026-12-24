import { createCanvas, GlobalFonts, SKRSContext2D } from '@napi-rs/canvas'

export type Pen = SKRSContext2D
export const ink = '#101314'
export const paper = '#fff1d7'
export const brass = '#edbb73'
export const muted = '#c0b7a6'
export const ice = '#a6cfed'
const font = (...options: string[]) => options.find(name => GlobalFonts.has(name))
const body = font('Microsoft YaHei', 'Noto Sans SC', 'Noto Sans CJK SC', 'Source Han Sans SC', 'PingFang SC', 'DengXian', 'SimHei', 'SimSun')
const song = font('Source Han Serif SC', 'Noto Serif CJK SC', 'SimSun', 'Songti SC') ?? body
const roman = font('Georgia', 'Constantia', 'Times New Roman', 'DejaVu Serif')
const ui = font('Segoe UI', 'Arial', 'DejaVu Sans')
export const fonts = {
  body: `"${ui}", "${body}", sans-serif`,
  title: `"${roman}", "${song}", serif`,
  number: `"${font('Bahnschrift', 'Arial', 'DejaVu Sans')}", "${body}", sans-serif`,
}

export function label(c: Pen, value: string, x: number, y: number, size: number, color: string,
  max: number, weight = 500, align: 'left' | 'center' | 'right' = 'left', face: keyof typeof fonts = 'body') {
  c.fillStyle = color
  c.textAlign = align
  c.textBaseline = 'middle'
  c.font = `${weight} ${size}px ${fonts[face]}`
  let text = value.replace(/[\r\n\t]/g, ' ')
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

export function rect(c: Pen, x: number, y: number, w: number, h: number, color: string) {
  c.fillStyle = color
  c.fillRect(x, y, w, h)
}

export function line(c: Pen, x: number, y: number, x2: number, y2: number, color: string, width = 1) {
  c.strokeStyle = color
  c.lineWidth = width
  c.beginPath()
  c.moveTo(x, y)
  c.lineTo(x2, y2)
  c.stroke()
}

export function circle(c: Pen, x: number, y: number, r: number, fill: string, stroke?: string, width = 1) {
  c.beginPath()
  c.arc(x, y, r, 0, Math.PI * 2)
  c.fillStyle = fill
  c.fill()
  if (!stroke) return
  c.strokeStyle = stroke
  c.lineWidth = width
  c.stroke()
}

export function star(c: Pen, x: number, y: number, r: number, color: string, tips = 4, inner = 0.22) {
  c.beginPath()
  for (let i = 0; i < tips * 2; i++) {
    const a = i * Math.PI / tips
    const length = i % 2 ? inner * r : r
    c.lineTo(x + Math.sin(a) * length, y + Math.cos(a) * length)
  }
  c.closePath()
  c.fillStyle = color
  c.fill()
}

// An engraved eye with a keyhole pupil. All coordinates use a 100-unit dial.
export function seal(c: Pen, x: number, y: number, radius: number, color = brass) {
  c.save()
  c.translate(x, y)
  c.scale(radius / 50, radius / 50)
  for (let i = 0; i < 60; i++) {
    line(c, 0, 29, 0, i % 5 ? 36 + (i % 2) * 6 : 49, color, i % 5 ? 0.9 : 2)
    c.rotate(Math.PI / 30)
  }
  circle(c, 0, 0, 26, ink, color, 1.5)
  c.beginPath()
  c.moveTo(-36, 0)
  c.quadraticCurveTo(0, -37, 36, 0)
  c.quadraticCurveTo(0, 37, -36, 0)
  c.fillStyle = color
  c.fill()
  circle(c, 0, 0, 16, ink)
  circle(c, 0, 0, 12, color)
  circle(c, 0, -1, 7, ink)
  c.beginPath()
  c.moveTo(0, -4)
  c.lineTo(-10, 31)
  c.lineTo(10, 31)
  c.fill()
  circle(c, -3, -4, 1.9, paper)
  c.restore()
}

function randomStream() {
  let s = 1719
  return () => ((s = Math.imul(1664525, s) + 1013904223 >>> 0) / 4294967296)
}

let grain: ReturnType<typeof makeGrain> | undefined
function makeGrain() {
  const canvas = createCanvas(241, 241)
  const c = canvas.getContext('2d'), rand = randomStream()
  const img = c.createImageData(241, 241)
  for (let i = 0; i < img.data.length; i += 4) {
    const tint = rand() > 0.53 ? 255 : 0
    img.data[i] = img.data[i + 1] = img.data[i + 2] = tint
    img.data[i + 3] = rand() > .86 ? (tint ? 11 : 32) : 0
  }
  c.putImageData(img, 0, 0)
  return canvas
}

// Stepped Manhattan rooftops in two planes, printed behind the masthead.
function skyline(c: Pen, w: number, bottom: number) {
  const rand = randomStream()
  const mid = w / 2
  const glow = c.createRadialGradient(mid, bottom - 25, 0, mid, bottom, w * .36)
  glow.addColorStop(0, '#614628')
  glow.addColorStop(.5, '#30302a')
  glow.addColorStop(1, '#141719')
  c.fillStyle = glow
  c.fillRect(0, 0, w, bottom)
  for (let i = 0; i < w / 6; i++) {
    const x = rand() * w, y = rand() * bottom
    if (i % 24) rect(c, x, y, 1.8, 1.8, '#ecd49766')
    else star(c, x, y, 3 + rand() * 5, '#edcd9188')
  }
  for (const radius of [84, 90, 134, 136, 197, 266]) {
    circle(c, mid, bottom - 62, radius, '#00000000', '#fed99a3a')
  }
  for (const side of [-1, 1]) {
    for (const plane of [0, 1]) {
      let d = plane ? 94 : 52
      const color = plane ? '#111416' : '#21211f'
      while (d < w / 2) {
        const bw = 18 + Math.floor(rand() * 33)
        const x = Math.round(mid + side * d - (side === 1 ? 0 : bw))
        const tall = d >= 116 && d < 154
        const h = Math.floor((tall ? 105 : 18 + 60 * rand()) * (plane ? .74 : 1))
        const y = bottom - h
        rect(c, x, y, bw, h, color)
        rect(c, x + 4, y - 8, bw - 8, 9, color)
        if (tall || rand() < .25) {
          rect(c, x + bw * .3, y - 20, bw * .4, 13, color)
          rect(c, x + bw / 2, y - 35, 2, 19, color)
        }
        for (let i = 5; i < bw - 4; i += 6) {
          for (let j = y + 4; j < bottom - 5; j += 8) {
            if (rand() < .16) rect(c, x + i, j, 2, 4, '#ffd39354')
          }
        }
        d += bw - 1
      }
    }
  }
  const shade = c.createLinearGradient(0, 0, w, 0)
  for (const [at, alpha] of [[0,'ed'],[.26,'af'],[.46,'00'],[.54,'00'],[.74,'af'],[1,'ed']] as const) {
    shade.addColorStop(at, '#101215' + alpha)
  }
  c.fillStyle = shade
  c.fillRect(0, 0, w, bottom)
}

export function sheet(w: number, height: number, title: string, detail: string, wide = false) {
  if (!body) throw new Error('缺少中文字体')
  const canvas = createCanvas(w, height)
  const c = canvas.getContext('2d')
  const top = wide ? 146 : 136
  rect(c, 0, 0, w, height, '#141618')
  c.save()
  c.beginPath()
  c.rect(0, 0, w, top)
  c.clip()
  skyline(c, w, top)
  c.restore()
  seal(c, w / 2, top / 2, wide ? 63 : 54)
  const pad = wide ? 50 : 42
  label(c, 'DEADLOCK', pad, top / 2 - 19, wide ? 54 : 43, paper, 385, 800, 'left', 'title')
  label(c, '纽约的阿紫本人  developed by xianyumol', pad + 2, top / 2 + 30, wide ? 22 : 18, '#d1b790', 423, 500)
  label(c, title, w - pad, top / 2 - 16, wide ? 42 : 34, paper, w * .39, 700, 'right', 'title')
  label(c, detail, w - pad, top / 2 + 30, wide ? 23 : 19, brass, w * .4, 600, 'right')
  for (const x of [0, w - 1]) line(c, x, 0, x, height, '#62543f')
  rule(c, top, w, pad)
  return { canvas, c }
}

export function rule(c: Pen, y: number, w: number, pad = 44) {
  const mid = w / 2
  for (const x of [pad, mid + 22]) line(c, x, y, x + mid - pad - 22, y, '#927447', 1.5)
  star(c, mid, y, 11, brass)
  for (const x of [mid - 16, mid + 16]) circle(c, x, y, 2, brass)
}

export function finish(c: Pen, w: number, h: number) {
  grain ??= makeGrain()
  c.fillStyle = c.createPattern(grain, 'repeat')!
  c.fillRect(0, 0, w, h)
  return c.canvas.encode('png')
}
