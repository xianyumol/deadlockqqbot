import { loadImage } from '@napi-rs/canvas'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { icons, artPath, Gear } from './loadout'
import { circle, ink, label, Pen, rect } from './card-theme'

let loading: Promise<Awaited<ReturnType<typeof loadImage>> | undefined> | undefined

type Bitmap = Awaited<ReturnType<typeof loadImage>>
// New upgrades may be published before the next bundled atlas refresh.
const downloads = new Map<string, { until: number; image: Promise<Bitmap | undefined> }>()

async function download(url: string) {
  if (!url.startsWith('https://assets-bucket.deadlock-api.com/')) return
  const response = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(3000) })
  if (!response.ok || !response.body) return
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of response.body) {
    total += chunk.byteLength
    if (total > 1024*1024) return
    chunks.push(Buffer.from(chunk))
  }
  const image = await loadImage(Buffer.concat(chunks))
  if (image.width <= 512 && image.height <= 512) return image
}

function extraIcon(url: string) {
  const cached = downloads.get(url)
  if (cached && cached.until > Date.now()) return cached.image
  if (downloads.size >= 64) downloads.delete(downloads.keys().next().value!)
  const entry = { until: Date.now()+60000, image: download(url).catch(() => undefined) }
  downloads.set(url, entry)
  entry.image.then(image => { if (image) entry.until = Date.now() + 86400_000 })
  return entry.image
}

export async function art(items: (Gear | undefined)[] = []) {
  const extras = new Map<string,Bitmap>()
  const urls = new Set(items.flatMap(g => g?.imageUrl && g.tile == null ? [g.imageUrl] : []))
  await Promise.all([...urls].map(async url => {
    const bitmap = await extraIcon(url)
    if (bitmap) extras.set(url,bitmap)
  }))
  loading ??= readFile(join(artPath, 'card-icons.webp')).then(bytes => loadImage(bytes)).catch(() => undefined)
  const image = await loading
  function tile(c: Pen, index: number | null | undefined, x: number, y: number, size: number) {
    if (!image || index == null) return false
    const { columns, size: step } = icons
    c.drawImage(image, index % columns * step, Math.floor(index / columns) * step, step, step,
      x - size / 2, y - size / 2, size, size)
    return true
  }
  function portrait(c: Pen, id: number | undefined, name: string, x: number, y: number, r: number, color: string) {
    circle(c, x, y, r + 2, ink, color, 1.6)
    circle(c, x, y, r - 2, color + '48')
    c.save()
    c.clip()
    if (!tile(c, id == null ? null : icons.portraits[id]?.tile, x, y + 1, r * 2.12)) {
      label(c, Array.from(name)[0] || '?', x, y, r, color, r * 1.8, 700, 'center', 'title')
    }
    c.restore()
  }
  function equipment(c: Pen, item: Gear, x: number, y: number, size: number) {
    if (tile(c, item.tile, x, y, size)) return
    const bitmap = item.imageUrl && extras.get(item.imageUrl)
    if (bitmap) {
      c.drawImage(bitmap,x-size/2,y-size/2,size,size)
      return
    }
    if (!item.name.includes('弹匣')) {
      label(c, Array.from(item.name)[0] || '?', x, y, size * .58, '#f0c38e', size, 700, 'center')
      return
    }
    // Three legacy magazine variants have no published image.
    c.save()
    c.translate(x, y)
    c.scale(size / 48, size / 48)
    c.rotate(.32)
    for (const dx of [-12, 0, 12]) {
      rect(c, dx - 4, -9, 8, 20, '#efbf72')
      rect(c, dx - 4, 13, 8, 3, '#ffdda7')
      c.beginPath()
      c.moveTo(dx - 4, -11)
      c.lineTo(dx, -19)
      c.lineTo(dx + 4, -11)
      c.fill()
    }
    c.restore()
  }
  return { tile, portrait, equipment }
}
