import { Gear, icons, ItemSource } from './loadout'
import { safe } from './format'

const sections = [
  ['weapon', '武器', '#efb66d'],
  ['vitality', '活力', '#b4d989'],
  ['spirit', '元灵', '#cfacf0'],
  ['related', '关联物品', '#a6cfed'],
] as const

type HolidayItem = Gear & { christmas: NonNullable<Gear['christmas']> }
export interface ChristmasGroup { title: string; color: string; items: HolidayItem[] }

export const holidayHint = '圣诞物品 武器 800  ·  圣诞物品 元灵 主动  ·  道具详情 圣诞雪橇'

export function holidayDetail(item: HolidayItem) {
  const { cost, active, related } = item.christmas
  const action = active ? '主动' : '被动'
  return related ? '关联形态 · ' + action : item.tier + ' 阶  ·  ' + cost + ' 灵魂  ·  ' + action
}

export function christmasReport(filter = '', source: ItemSource = { gear: icons.gear, note: '本地图鉴' }) {
  const archived = !Object.values(source.gear).some(item => item.christmas)
  const catalogue = Object.values(archived ? icons.gear : source.gear)
    .filter((item): item is HolidayItem => !!item.christmas)
    .sort((a, b) => a.tier - b.tier || a.name.localeCompare(b.name, 'zh-CN'))
  const sourceNote = (archived ? '活动存档 · 本地图鉴' : source.note) + '  ·  名称含暂译，关联形态按资源名归类'
  const words = filter.trim().split(/\s+/).filter(Boolean)
  const christmas: ChristmasGroup[] = []
  for (const [key, title, color] of sections) {
    const items = catalogue.filter(item => {
      const { related, active, cost } = item.christmas
      if ((related ? 'related' : item.slot) !== key) return false
      return words.every(word => {
        if (word === '主动' || word === '被动') return active === (word === '主动')
        if (word === '关联' || word === '关联物品') return related
        if (sections.some(s => s[1] === word)) return word === title
        if (/^[1-4一二三四][阶级]?$/.test(word)) {
          const tier = Number(word[0]) || '一二三四'.indexOf(word[0]) + 1
          return !related && item.tier === tier
        }
        if (/^\d+$/.test(word)) return !related && cost === Number(word)
        return item.name.includes(word)
      })
    })
    if (items.length) christmas.push({ title, color, items })
  }
  if (!christmas.length) return '没有符合条件的圣诞物品。发送“圣诞物品”查看全部，或尝试“圣诞物品 武器 800”。'
  const text = ['【圣诞物品图鉴】', sourceNote, holidayHint, ...christmas.flatMap(({ title, items }) => [
    '【' + title + '】' + items.length + ' 件',
    ...items.map(item => safe(item.name) + '｜' + holidayDetail(item)),
  ])].join('\n')
  return { text, christmas: { groups: christmas, sourceNote } }
}
