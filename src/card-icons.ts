import { loadImage } from '@napi-rs/canvas'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { icons, artPath, Gear } from './loadout'
import { circle, ink, label, Pen, rect } from './card-theme'

let loading: Promise<Awaited<ReturnType<typeof loadImage>> | undefined> | undefined

export async function art() {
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
