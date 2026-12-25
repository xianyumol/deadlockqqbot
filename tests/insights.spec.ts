import assert from 'node:assert/strict'
import { compactUpgrades, mapUpgrades, Upgrade } from '../src/loadout'
import { itemReport } from '../src/strategy'
import { economy, formReport, matchAnalysis } from '../src/performance'
import { matchReport } from '../src/format'
import { createCanvas } from '@napi-rs/canvas'
import { art } from '../src/card-icons'
import { renderAnalysis } from '../src/cards'

describe('对局、表现和道具分析', () => {
  it('只累加完整时刻，排除观战者，使用最终经济校正最后一帧', async () => {
    const metadata = { match_info: { duration_s: 300, players: [
      { team: 0, kills: 2, assists: 1, player_damage: 30, net_worth: 400,
        stats: [{ time_stamp_s: 180, net_worth: 100 }, { time_stamp_s: 300, net_worth: 399 }] },
      { team: 0, kills: 1, assists: 1, player_damage: 70, net_worth: 600,
        stats: [{ time_stamp_s: 180, net_worth: 200 }] },
      { team: 1, kills: 0, player_damage: 0, net_worth: 800,
        stats: [{ time_stamp_s: 120, net_worth: 50 }, { time_stamp_s: 180, net_worth: 400 }] },
      { team: 16, net_worth: 123 },
    ] } }
    assert.deepEqual(economy(metadata), [
      { time: 180, amber: 300, blue: 400 }, { time: 300, amber: 1000, blue: 800 },
    ])
    const { text, analysis } = matchAnalysis(metadata, matchReport('1',metadata,[]))
    assert.equal(analysis.sides[0].rows[0].damage,'70.0%')
    assert.equal(analysis.sides[1].rows[0].involvement,'—')
    assert.doesNotMatch(text,/NaN|Infinity/)
    const png = await renderAnalysis(analysis, s => s)
    assert.equal(png.readUInt32BE(16),1080)
  })

  it('省略无胜负场次，按最新场次起算连胜，比较相邻区间且不修改原始记录', () => {
    const rows = [2,2,1,5,1].map((outcome,i) => ({
      match_id:i, hero_id:1, account_id:1, match_duration_s:300, start_time:i,
      player_match_outcome:outcome, player_kills:1,player_deaths:0,player_assists:0,
    }))
    const text = formReport({accountId:1},rows)
    assert.match(text,/4 场.+50\.0%[\s\S]+2 连胜[\s\S]+胜率上升/)
    assert.equal(rows[0].start_time,0)
  })

  it('图集外的新装备只接收资源域名的图片，并复用已下载的图标', async () => {
    const url = 'https://assets-bucket.deadlock-api.com/assets-api-res/images/items/mock.png'
    const row: Upgrade = { id:123456789, type:'upgrade', class_name:'example', name:'测试道具',
      item_slot_type:'weapon', item_tier:1, shop_image:url }
    const gear = mapUpgrades(compactUpgrades([row,{ ...row, id: 123456788, shop_image:'https://other.invalid/image.png' }]))
    assert.equal(gear[row.id].imageUrl,url)
    assert.equal(gear[123456788].imageUrl,undefined)
    const canvas = createCanvas(16,16), c = canvas.getContext('2d')
    c.fillStyle = '#ffffff'
    c.fillRect(0,0,16,16)
    const bytes = await canvas.encode('png')
    const original = globalThis.fetch
    let calls = 0
    try {
      globalThis.fetch = async input => {
        assert.equal(input,url)
        calls++
        return new Response(new Uint8Array(bytes))
      }
      for (let i=0; i<2; i++) {
        c.clearRect(0,0,16,16)
        const sprites = await art([gear[row.id]])
        sprites.equipment(c,gear[row.id],8,8,16)
        assert.equal(c.getImageData(0,0,1,1).data[3],255)
      }
      assert.equal(calls,1)
    } finally {
      globalThis.fetch = original
    }
  })

  it('道具详情保留价格、图标、中文效果、属性和双向升级关系，移除内嵌 SVG', () => {
    const base: Upgrade = { id:1998374645, type:'upgrade', class_name:'base', name:'秘术爆发',
      item_slot_type:'spirit', item_tier:1, cost:800, description:{desc:'造成<span>额外伤害</span><svg>图形</svg>'},
      properties:{ Damage:{label:'额外伤害',value:'40',tooltip_section:'passive'} } }
    const source = { note:'测试', gear:mapUpgrades(compactUpgrades([base,
      { ...base, id:2, name:'升级版', class_name:'end', component_items:['base'] },
    ])) }
    const result = itemReport('秘术爆发',source)
    assert.ok(typeof result !== 'string')
    assert.ok(result.gear[0].tile != null)
    assert.match(result.text,/800 灵魂[\s\S]+额外伤害 40[\s\S]+造成额外伤害[\s\S]+可升级为[\s\S]+升级版/)
    assert.doesNotMatch(result.text,/图形|svg|span/)
    const upgraded = itemReport('升级版',source)
    assert.ok(typeof upgraded !== 'string')
    assert.match(upgraded.text,/合成所需[\s\S]+秘术爆发/)
  })
})
