import { art } from './card-icons'
import { brass, circle, finish, ice, ink, label, muted, paper, rect, rule, sheet, star } from './card-theme'
import { formatDuration } from './format'
import { Gear, icons } from './loadout'
import type { BuildGuide } from './strategy'

const width = 1360
const left = 44
const right = width - left
const tint = { weapon: '#e9a050', vitality: '#9dcb72', spirit: '#bc94da' }
const pitch = (right-left)/3

export async function renderGuide(data: BuildGuide, mask: (s: string) => string) {
  const { choices, selected, groups, author, reference } = data
  const sprites = await art([...choices.flatMap(p => p.icons), ...groups.flatMap(g => g.entries.map(e => e.item))])
  const chosen = choices[selected]
  const skillHeight = (author.length ? 163 : 0) + (reference.length ? 191 : 0)
  const height = 273 + choices.length*78 + 163 + skillHeight +
    groups.reduce((n,g) => n + 77 + Math.ceil(g.entries.length/3)*114,0) + 108
  if (height > 7500) throw new Error('构筑过长，使用完整文字版')
  const { c } = sheet(width,height,'出装与加点',data.note + '   ·   普通模式')
  sprites.portrait(c,data.heroId,mask(data.hero),94,211,40,brass)
  label(c,mask(data.hero),158,209,43,paper,337,800,'left','title')
  label(c,'热门方案',514,212,25,brass,165,700)
  label(c,'使用场次',690,212,23,muted,150,600,'center')
  label(c,'胜率',841,212,23,muted,120,600,'center')
  label(c,'起始装备预览',1112,212,23,muted,335,600,'center')
  function icon(item: Gear, x: number, y: number, size: number) {
    const color = tint[item.slot] ?? brass
    rect(c,x-size/2,y-size/2,size,size,item.shop ? color : ink)
    sprites.equipment(c,item,x,y,size)
    rect(c,x-size/2,y+size/2-3,size,3,color)
  }

  let y = 273
  choices.forEach((option,i) => {
    const active = i === selected
    rect(c,left,y,right-left,74,active ? '#4c351f' : i%2 ? '#202225' : '#282a2c')
    if (active) rect(c,left,y,5,74,brass)
    circle(c,94,y+37,23,active ? brass : ink,active ? brass : '#867557',1)
    label(c,String(i+1),94,y+37,26,active ? ink : brass,46,800,'center','title')
    label(c,mask(option.name),144,y+37,28,active ? paper : '#ddd7cc',450,700)
    label(c,option.matches,690,y+37,28,paper,156,600,'center','number')
    label(c,option.win,841,y+37,28,brass,126,700,'center','number')
    option.icons.forEach((item,j) => icon(item,967+j*59,y+37,49))
    y += 78
  })
  label(c,mask(data.switchHint),width/2,y+34,25,brass,right-left,600,'center')
  rule(c,y+71,width,left)
  label(c,'方案 ' + (selected+1) + '    ' + mask(chosen.name),left+12,y+119,33,paper,825,800)
  label(c,'按作者顺序排列   ·   备选按需购买',right-13,y+119,23,muted,421,500,'right')
  y += 163
  function route(steps: BuildGuide['author'], sample?: string) {
    if (!steps.length) return
    const accent = sample ? ice : brass
    const h = sample ? 191 : 163
    rect(c,left,y,right-left,h-6,sample ? '#1d2933' : '#30271e')
    label(c,sample ? '英雄高胜率参考' : '作者加点',left+21,y+28,25,accent,290,700)
    const detail = sample ? sample + '    ·    仅完整路线    ·    下方为平均加点时间' : '数字对应技能栏，从左至右依次加点'
    label(c,detail,right-24,y+28,22,muted,950,500,'right')
    steps.forEach((step,i) => {
      const x = left + 43 + i * 79
      circle(c,x,y+89,31,ink,accent,1.5)
      sprites.tile(c,icons.skills[step.id]?.tile,x,y+89,52)
      label(c,String(step.slot),x,y+138,22,paper,55,700,'center')
      if (sample) label(c,formatDuration(step.time),x,y+166,19,accent,76,600,'center','number')
    })
    y += h
  }
  route(author)
  route(reference,data.sample)
  for (const [index,g] of groups.entries()) {
    const color = g.optional ? ice : brass
    star(c,left+16,y+38,11,color)
    label(c,(index+1) + '   ' + mask(g.title),left+44,y+38,30,color,946,700)
    label(c,(g.optional ? '备选   ·   ' : '') + g.entries.length + ' 件',right-15,y+38,25,color,233,600,'right')
    y += 77
    g.entries.forEach((e,i) => {
      const x = left+(i%3)*pitch, top = y + Math.floor(i/3)*114
      rect(c,x,top,pitch-5,109,i%2 ? '#202325' : '#282b2c')
      if (e.item) icon(e.item,x+53,top+54,76)
      else star(c,x+53,top+54,22,muted)
      label(c,e.name,x+108,top+32,26,paper,212,700)
      label(c,e.time,x+pitch-22,top+32,24,color,86,600,'right','number')
      label(c,'胜率 ' + e.win,x+108,top+77,22,'#dedacf',150,500)
      label(c,'售出 ' + e.sold,x+pitch-22,top+77,22,muted,151,500,'right')
    })
    y += Math.ceil(g.entries.length/3)*114
  }
  rule(c,y+20,width,left)
  label(c,'所选方案的平均购买时间、购入胜率与售出比例    ·    — 表示暂无样本',left+5,y+62,22,muted,878)
  label(c,'查看属性   道具详情 装备名',right-7,y+62,23,brass,362,600,'right')
  return finish(c,width,height)
}
