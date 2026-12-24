import { readFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import type { MatchPlayer } from './types'

interface Tile { tile: number | null }
export interface Gear extends Tile {
  slot: 'weapon' | 'vitality' | 'spirit'
  tier: number
  christmas?: { cost: number; active: boolean; related: boolean }
  shop: boolean
  name: string
}
interface Catalogue {
  size: number
  columns: number
  portraits: Record<number, Tile & { abilities: (number | null)[] }>
  skills: Record<number, Tile>
  gear: Record<number, Gear>
}

// lib/ in a deployed plugin, .test-dist/src/ during integration tests.
export const artPath = resolve(__dirname, basename(dirname(__dirname)) === '.test-dist' ? '../../assets' : '../assets')
function readCatalogue(): Catalogue {
  try {
    return JSON.parse(readFileSync(resolve(artPath, 'card-icons.json'), 'utf8'))
  } catch {
    return { size: 80, columns: 24, portraits: {}, skills: {}, gear: {} }
  }
}
export const icons = readCatalogue()

export interface ItemSource {
  gear: Record<number, Gear>
  note: string
}

export interface Upgrade {
  id: number
  type: string
  class_name: string
  name: string
  item_slot_type: Gear['slot']
  item_tier: number
  cost?: number
  is_active_item?: boolean
  image?: string
  shop_image?: string
}

// Keep sprite indices out of persistent snapshots. The atlas may change on deployment.
export function compactUpgrades(rows: Upgrade[]) {
  const data: Record<number, Pick<Gear, 'slot' | 'tier' | 'name' | 'christmas'>> = {}
  for (const row of rows) {
    if (row?.type !== 'upgrade' || !Number.isSafeInteger(row.id) || !Number.isInteger(row.item_tier)
      || !['weapon', 'vitality', 'spirit'].includes(row.item_slot_type)) continue
    const item: typeof data[number] = {
      slot: row.item_slot_type, tier: row.item_tier,
      name: typeof row.name === 'string' && /[\u4e00-\u9fff]/.test(row.name) ? row.name.trim() : '',
    }
    if ([row.image, row.shop_image].some(url => typeof url === 'string' && url.includes('/seasonal/christmas/'))) {
      if (typeof row.cost !== 'number' || !Number.isFinite(row.cost) || typeof row.is_active_item !== 'boolean') {
        throw new Error('圣诞物品属性不完整')
      }
      item.christmas = {
        cost: row.cost, active: row.is_active_item,
        related: ['upgrade_white_elephant_gift', 'upgrade_six_geese_a_laying_hatched'].includes(row.class_name),
      }
    }
    data[row.id] = item
  }
  if (!Object.keys(data).length) throw new Error('物品列表为空')
  return data
}

export function mapUpgrades(data: ReturnType<typeof compactUpgrades>): Record<number, Gear> {
  const gear: Record<number, Gear> = {}
  for (const [key, item] of Object.entries(data)) {
    const id = Number(key)
    const local = icons.gear[id]
    gear[id] = {
      ...item, name: item.name || local?.name || '待翻译道具',
      tile: local?.tile ?? null, shop: local?.shop ?? false,
    }
  }
  return gear
}

export function loadout(player: MatchPlayer, catalogue = icons.gear) {
  const gear: Gear[] = []
  const seen = new Set<number>()
  const skills = new Map<number, number>()
  const events = Array.isArray(player.items) ? player.items : []
  for (const event of events) {
    if (!event || !Number.isInteger(event.item_id)) continue
    const id = event.item_id
    // Ability upgrades share the item log. The upper 16 bits are cumulative unlock flags.
    if (icons.skills[id]) {
      const stage = (event.upgrade_info ?? 0) >>> 16
      skills.set(id, Math.max(skills.get(id) ?? 0, [1, 3, 7, 15].indexOf(stage) + 1))
    } else if ((event.sold_time_s ?? 0) <= 0 && (catalogue[id] || icons.gear[id]) && !seen.has(id)) {
      seen.add(id)
      gear.push(catalogue[id] ?? icons.gear[id])
    }
  }
  const slots = player.hero_id == null ? [] : icons.portraits[player.hero_id]?.abilities ?? []
  return {
    gear,
    skills: slots.map(id => id ? { tile: icons.skills[id]?.tile, level: skills.get(id) } : undefined),
  }
}
