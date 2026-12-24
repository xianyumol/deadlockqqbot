// Run manually after a game update. Never fetch hundreds of icons in a QQ command.
import { createCanvas, loadImage } from '@napi-rs/canvas'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { setTimeout as delay } from 'node:timers/promises'

const output = new URL('../assets/', import.meta.url)
const root = 'https://api.deadlock-api.com/v1/assets/'
async function get(url, json = false) {
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(json ? 45000 : 12000) })
      if (!res.ok) throw new Error(String(res.status))
      return json ? await res.json() : await loadImage(Buffer.from(await res.arrayBuffer()))
    } catch (e) {
      if (attempt === 2) throw e
      await delay(800 * (attempt + 1))
    }
  }
}
const [heroes, items] = await Promise.all([
  get(root + 'heroes?language=schinese&only_active=true', true),
  get(root + 'items?language=schinese', true),
])
const translations = JSON.parse(await readFile(new URL('./item-names.zh.json', import.meta.url), 'utf8'))
const byClass = new Map(items.map(item => [item.class_name, item]))
const tasks = []
function tile(url) {
  if (!url?.startsWith('https://assets-bucket.deadlock-api.com/')) return null
  const index = tasks.length
  tasks.push({ index, url })
  return index
}
function christmasData(item) {
  if (![item.image, item.shop_image].some(url => url?.includes('/seasonal/christmas/'))) return
  const related = item.class_name === 'upgrade_white_elephant_gift' || item.class_name === 'upgrade_six_geese_a_laying_hatched'
  return { cost: item.cost, active: item.is_active_item, related }
}
const portraits = {}, gear = {}, skills = {}
for (const hero of heroes) {
  const abilities = [1, 2, 3, 4].map(n => {
    const skill = byClass.get(hero.items?.['signature' + n])
    if (!skill) return null
    skills[skill.id] ??= { tile: tile(skill.image) }
    return skill.id
  })
  portraits[hero.id] = { tile: tile(hero.images?.icon_image_small), abilities }
}
for (const item of items) {
  if (item.type !== 'upgrade') continue
  const shop = item.shop_image?.endsWith('.png')
  gear[item.id] = {
    christmas: christmasData(item),
    name: /[一-龥]/.test(item.name) ? item.name : translations[item.class_name] ?? '未收录道具', slot: item.item_slot_type, tier: item.item_tier,
    tile: tile(shop ? item.shop_image : item.image), shop: !!shop,
  }
}
const size = 80, columns = 24
const canvas = createCanvas(size * columns, size * Math.ceil(tasks.length / columns))
const c = canvas.getContext('2d')
c.imageSmoothingQuality = 'high'
const results = []
let next = 0
async function worker() {
  while (next < tasks.length) {
    const { index, url } = tasks[next++]
    try {
      const image = await get(url)
      c.drawImage(image, index % columns * size, Math.floor(index / columns) * size, size, size)
      results[index] = true
    } catch {
      console.warn('Missing:', url)
    }
  }
}
await Promise.all(Array.from({ length: 6 }, worker))
const count = results.filter(Boolean).length
if (!heroes.length || !items.length || count < tasks.length * 0.95) throw new Error('Incomplete atlas')
for (const entry of [...Object.values(portraits), ...Object.values(gear), ...Object.values(skills)]) {
  if (!results[entry.tile]) entry.tile = null
}
await mkdir(output, { recursive: true })
await writeFile(new URL('card-icons.webp', output), await canvas.encode('webp', 92))
await writeFile(new URL('card-icons.json', output), JSON.stringify({ columns, size, portraits, gear, skills }, null, 2) + '\n')
console.log('Packed', count, '/', tasks.length, 'icons for', heroes.length, 'heroes')
