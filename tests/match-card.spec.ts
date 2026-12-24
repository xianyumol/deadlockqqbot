import assert from 'node:assert/strict'
import { formatReport, matchReport } from '../src/format'
import { icons, loadout } from '../src/loadout'

describe('单场战报', () => {
  it('只保留终局时拥有的装备，已售出再购买按新记录展示，技能独立计算', () => {
    const ability = icons.portraits[1].abilities[0]!
    const { gear, skills } = loadout({
      hero_id: 1,
      items: [
        { item_id: 1998374645, sold_time_s: 13 },
        { item_id: 7409189, sold_time_s: 170 },
        { item_id: ability, upgrade_info: 7 << 16 },
        { item_id: 334300056, sold_time_s: 0 },
        { item_id: ability, upgrade_info: (15 << 16) | 1 },
        { item_id: 1998374645, sold_time_s: null },
        { item_id: 334300056 },
        { item_id: -1 },
      ],
    })
    assert.deepEqual(gear, [icons.gear[334300056], icons.gear[1998374645]])
    assert.equal(skills.length, 4)
    assert.equal(skills[0]?.level, 4)
    assert.equal(skills[1]?.level, undefined)
  })

  it('战报和文字共用终局统计，保留零值和缺失值，排除旁观者', () => {
    const report = matchReport('99', { match_info: {
      winning_team: 0, team_score: [1, 0],
      street_brawl_rounds: [{ round_duration_s: 138, winning_team: 0 }],
      players: [
        { player_team: 1, player_kills: 2 },
        { team: 16, account_id: 23 },
        { team: 0, account_id: 1, kills: 0, stats: [
          { player_damage: 5 }, { kills: 3, deaths: 2, assists: 7, player_damage: 392, boss_damage: 0, net_worth: 810 },
        ], items: [{ item_id: 1998374645 }] },
      ],
    } }, [], new Map([[1, '玩家<一>']]))
    assert.equal(report.count, 2)
    assert.equal(report.winner, 0)
    assert.equal(report.rounds[0].round_duration_s, 138)
    assert.equal(report.score?.[0], 1)
    const [first, second] = report.teams
    assert.equal(first.team, 0)
    assert.deepEqual(first.members[0].values, [0, 2, 7, 392, 0, undefined, 810])
    assert.equal(second.members[0].values[0], 2)
    assert.deepEqual(second.members[0].gear, [])
    const text = formatReport(report)
    assert.ok(text.includes('玩家&lt;一&gt;'))
    assert.ok(text.includes('出装：' + icons.gear[1998374645].name))
    assert.ok(!text.includes('SteamID3 23'))
  })
})
