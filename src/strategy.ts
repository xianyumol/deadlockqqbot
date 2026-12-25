import type { DeadlockClient, HeroSample, ItemSample } from './api'
import { formatDuration, formatNumber, formatTimestamp, safe } from './format'
import { Gear, icons, ItemSource } from './loadout'
import type { Hero } from './types'

type Sample = { matches: number; wins: number }
const rate = (r: Sample) => r.wins / r.matches
const pct = (value: number) => Number.isFinite(value) ? (value * 100).toFixed(1) + '%' : '—'
const heroName = (heroes: Hero[], id: number) => safe(heroes.find(h => h.id === id)?.name ?? '未知英雄')
const stamp = (s: number) => formatTimestamp(s).replace(/:\d\d$/, '')
const valid = (r: Sample) => r.matches > 0 && Number.isFinite(r.wins) && r.wins >= 0 && r.wins <= r.matches

export function itemReport(input: string, source: ItemSource) {
  const name = input.trim()
  if (!name) return '请输入道具名称，例如 道具详情 秘术爆发。'
  const all = Object.values(source.gear)
  const exact = all.filter(g => g.name === name)
  const results = source.gear[Number(name)] ? [source.gear[Number(name)]] :
    exact.length ? exact : all.filter(g => g.name.includes(name))
  if (!results.length) return '没有找到这个道具。请使用装备中文名，例如 道具详情 秘术爆发。'
  if (results.length > 1) {
    const gear = results.slice(0, 12)
    return { gear, text: ['【道具检索】请用完整名称查询',
      ...gear.map((g,i) => (i+1) + '. ' + safe(g.name) + ' · ' + g.tier + ' 阶')].join('\n') }
  }
  const item = results[0]
  const d = item.detail
  const gear = [item]
  const lines = ['【道具详情】' + source.note, '1. ' + safe(item.name) + '   ·   ' +
    ({ weapon:'武器', vitality:'活力', spirit:'元灵' })[item.slot] + ' ' + item.tier + ' 阶   ·   ' +
    (d?.cost == null ? '价格未知' : formatNumber(d.cost) + ' 灵魂')]
  if (!d) lines.push('本地图鉴仅含基础信息，待接口恢复后可查看详细属性。')
  else {
    lines.push('【基础属性】', safe(d.attributes.join('   ·   ') || '未列出额外属性'),
      '【道具效果】', ...d.effects.map(safe))
    if (!d.effects.length) lines.push('接口未列出额外效果。')
    for (const [label, group] of [
      ['合成所需', all.filter(g => g.detail && d.components.includes(g.detail.key))],
      ['可升级为', all.filter(g => g.detail?.components.includes(d.key))],
    ] as const) {
      lines.push('【' + label + '】' + (group.length ? '' : '未列出'))
      for (const g of group) lines.push(gear.push(g) + '. ' + safe(g.name) +
        (g.detail?.cost == null ? '' : '   ·   ' + formatNumber(g.detail.cost) + ' 灵魂'))
    }
  }
  return { gear, text: lines.join('\n') }
}

function shopping(items: ItemSample[], source: ItemSource, limit: number) {
  const rows = items.filter(r => valid(r) && source.gear[r.item_id] && Number.isFinite(r.avg_buy_time_s))
    .sort((a,b) => b.matches - a.matches).slice(0, limit).sort((a,b) => a.avg_buy_time_s - b.avg_buy_time_s)
  const gear = rows.map(r => source.gear[r.item_id])
  const lines = rows.map((r,i) => (i+1) + '. ' + safe(gear[i].name) + '   ·   ' + formatDuration(r.avg_buy_time_s) +
    ' 购入   ·   胜率 ' + pct(rate(r)) + '   ·   售出 ' + pct(r.sold / r.matches))
  return { gear, lines }
}

const categoryLabels: Record<string, string> = {
  earlygame: '前期', midgame: '中期', lategame: '后期', lane: '对线期', laning: '对线期',
  situational: '视局势选择', optional: '可选装备', core: '核心装备', counters: '针对装备',
  'active item choices': '主动装备备选', 'per game ultra flex': '灵活补强', 'lane optional': '对线备选',
  'def items': '防御装备', 'upgrades/optional': '升级与备选', 'late greens': '后期活力',
}

function categoryName(name: string, index: number) {
  const key = name.replace(/^#Citadel_HeroBuilds_/i, '').toLowerCase()
  if (Object.hasOwn(categoryLabels,key)) return categoryLabels[key]
  if (!name || /^#Citadel_|^category \d+$/i.test(name)) return '装备组 ' + (index+1)
  return name
}

export async function guide(client: DeadlockClient, hero: Hero, choice = 1, expectedId?: number) {
  const options = await client.getBuildOptions(hero.id).catch(() => undefined)
  if (!options?.data.length) return '暂时没有可读取的完整出装。可先发送「出装 ' + safe(hero.name) + '」查看常用道具。'
  const selected = expectedId == null ? choice - 1 : options.data.findIndex(p => p.id === expectedId)
  const plan = options.data[selected]
  if (!plan) return expectedId != null ? '方案已更新，请重新查询「推荐出装 ' + safe(hero.name) + '」。' :
    '请选择 1 至 ' + options.data.length + ' 号方案，例如 推荐出装 ' + safe(hero.name) + ' 1。'

  const [source, items, skills] = await Promise.all([client.getItems(),
    client.getItemSamples(hero.id,plan.id).catch(() => undefined), client.getSkillSamples(hero.id).catch(() => undefined)])
  const stats = new Map(items?.data.filter(valid).map(r => [r.item_id,r]))
  const gear = (id: number) => source.gear[id] ?? icons.gear[id]
  const choices = options.data.map(p => ({
    id: p.id, name: p.name, matches: formatNumber(p.matches), win: pct(rate(p)),
    icons: p.groups.flatMap(g => g.ids).map(gear).filter(Boolean).slice(0,6),
  }))
  const groups = plan.groups.map((g,i) => ({
    title: categoryName(g.name,i), optional: g.optional,
    entries: g.ids.map(id => {
      const r = stats.get(id)
      const item: Gear | undefined = gear(id)
      return { item, name: item?.name ?? '图鉴暂未收录',
        time: r ? formatDuration(r.avg_buy_time_s) : '—',
        win: r ? pct(rate(r)) : '—', sold: r ? pct(r.sold / r.matches) : '—' }
    }),
  }))
  const slots = icons.portraits[hero.id]?.abilities ?? []
  const route = (ids: number[], times: number[] = []) => ids.map((id,i) =>
    ({ id, slot:slots.indexOf(id)+1, time:times[i] }))
  // Some published plans append an older route. Stop at the first complete set of four upgrades per skill.
  const authored: number[] = []
  for (const id of plan.abilities) {
    if (!slots.includes(id) || authored.filter(x => x === id).length >= 4) continue
    authored.push(id)
    if (authored.length === 16) break
  }
  const path = skills?.data.find(r => r.abilities.every(id => slots.includes(id)) && valid(r))
  const reference = path ? route(path.abilities,path.avg_upgrade_times_s) : []
  const author = route(authored)
  const sample = path ? formatNumber(path.matches) + ' 场   ·   胜率 ' + pct(rate(path)) : '可用样本不足'
  const note = options.stale || items?.stale || skills?.stale ? '部分数据使用上次缓存' : '近 7 天实战'
  const switchHint = choices.length > 1 ? '切换方案   推荐出装 ' + hero.name + ' 2   ·   或在 5 分钟内回复序号' : '当前仅有一套可用方案'
  const lines = [
    '【出装与加点】' + safe(hero.name) + '   ·   ' + note,
    ...choices.map((c,i) => (i === selected ? '◆ ' : '') + (i+1) + '. ' + safe(c.name) + '   ·   ' + c.matches + ' 场   ·   胜率 ' + c.win),
    safe(switchHint),
    '【方案 ' + (selected+1) + '】' + safe(plan.name),
    ...(author.length ? ['作者加点   ' + author.map(s => s.slot).join('→')] : []),
    '英雄高胜率参考   ' + sample,
    ...(reference.length ? ['  ' + reference.map(s => s.slot).join('→')] : []),
    '下列各组保留原方案顺序，备选按需购买。时间与胜率、出售比例仅统计该方案。',
    ...groups.flatMap(g => ['【' + safe(g.title) + '】' + (g.optional ? '备选' : ''),
      ...g.entries.map(e => safe(e.name) + '   ·   ' + e.time + ' 购入   ·   胜率 ' + e.win + '   ·   售出 ' + e.sold)]),
    '— 表示缺少该装备的购买样本。查属性请发「道具详情 装备名」。',
  ]
  return { text: lines.join('\n'), build: { hero: hero.name, heroId: hero.id, choices, selected, groups,
    switchHint, author, reference, sample, note } }
}

export type BuildGuide = Exclude<Awaited<ReturnType<typeof guide>>,string>['build']

async function balance(client: DeadlockClient) {
  const window = await client.getBalanceWindow()
  const result = await client.getHeroSamples(window.start, window.end)
  const { start, end, rows } = result.data
  const period = (window.patch && window.start === start ? '按最新公告划分' : '统计区间') +
    '   ·   ' + stamp(start) + ' 至 ' + stamp(end) + (result.stale ? '（缓存）' : '')
  const samples = rows.filter(valid)
  const total = samples.reduce((n,r) => n + r.matches, 0)
  const pick = (r: HeroSample) => pct(12 * r.matches / total)
  return { start, end, samples, period, pick }
}

export async function heroAnalysis(client: DeadlockClient, hero: Hero, heroes: Hero[]) {
  const [stats, matchups, items, source] = await Promise.all([balance(client),
    client.getHeroCounterStats().catch(() => undefined), client.getItemSamples(hero.id).catch(() => undefined),
    client.getItems()])
  const sample = stats.samples.find(r => r.hero_id === hero.id)
  const enemies = (matchups?.data ?? []).filter(r => r.hero_id === hero.id && r.matches_played >= 100)
    .map(r => ({ id: r.enemy_hero_id, wr: r.wins / r.matches_played })).sort((a,b) => b.wr - a.wr)
  const list = (rows: typeof enemies) => rows.slice(0, 3).map(r => heroName(heroes,r.id) + ' ' + pct(r.wr)).join('   ·   ') || '暂无'
  const { gear, lines } = shopping(items?.data ?? [], source, 3)
  return { gear, text: [
    '【英雄分析】' + safe(hero.name), stats.period,
    sample ? '胜率 ' + pct(rate(sample)) + '   ·   约 ' + stats.pick(sample) + ' 对局出场   ·   ' + formatNumber(sample.matches) + ' 场' : '暂无出场数据',
    '出场率按 6v6 的 12 个英雄席位估算。',
    '【英雄对位】独立统计 · 至少 100 场 · 本英雄胜率',
    '优势   ' + list(enemies.filter(r => r.wr > .5)), '劣势   ' + list(enemies.filter(r => r.wr < .5).reverse()),
    '【常购装备】近 7 天', ...(lines.length ? lines : ['暂无购买数据']),
    '完整攻略   推荐出装 ' + safe(hero.name) + '   ·   对位详情   英雄对位 ' + safe(hero.name),
  ].join('\n') }
}

export async function metaReport(client: DeadlockClient, heroes: Hero[]) {
  const { samples, period, start, end, pick } = await balance(client)
  const previous = (await client.getHeroSamples(2 * start - end, start, true).catch(() => undefined))?.data
  const rows = samples.filter(r => r.matches >= 100).sort((a,b) => rate(b) - rate(a))
  const change = (r: HeroSample) => {
    const old = previous?.end === start && previous.start === 2 * start - end &&
      previous.rows.find(p => p.hero_id === r.hero_id && valid(p) && p.matches >= 100)
    return old ? rate(r) - rate(old) : undefined
  }
  const diff = (r: HeroSample) => {
    const n = change(r)
    return n == null ? '—' : Math.abs(n) < .0005 ? '持平' : (n > 0 ? '+' : '') + (n * 100).toFixed(1) + ' 点'
  }
  const movement = rows.filter(r => change(r) != null).sort((a,b) => change(b)! - change(a)!)
  return ['【版本强度】' + period, '【胜率前十】至少 100 场 · 与此前等长时段比较',
    ...rows.slice(0,10).map((r,i) => (i+1) + '. ' + heroName(heroes,r.hero_id) + '   ·   胜率 ' + pct(rate(r)) +
      '   ·   出场约 ' + pick(r) + '   ·   ' + diff(r)),
    ...(!rows.length ? ['本期样本不足。'] : []),
    '【环境变化】胜率变化以百分点计',
    ...(movement.length ? [movement[0],movement.at(-1)!].filter((r,i,a) => i === a.indexOf(r))
      .map(r => heroName(heroes,r.hero_id) + '   ' + diff(r) + '   ·   本期 ' + formatNumber(r.matches) + ' 场') : ['暂无可比数据。']),
    '出场率按 6v6 估算。查询单个英雄   ·   英雄分析 阿紫',
  ].join('\n')
}
