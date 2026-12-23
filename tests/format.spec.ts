import assert from 'node:assert/strict'
import {
  findHeroes,
  formatDuration,
  formatMatch,
  formatMatches,
  formatOutcome,
  formatPlayer,
  formatPlayerMatchRecord,
  formatRank,
  formatRankLastMatch,
  splitMessage,
} from '../src/format'
import { Hero } from '../src/types'

const heroes: Hero[] = [{
  id: 1,
  name: '测试<英雄>',
  class_name: 'hero_test',
  search_name: 'test',
  hero_type: 'brawler',
  tags: ['近战'],
  complexity: 2,
  description: { role: '前排', playstyle: '测试玩法', lore: '测试背景' },
}]

describe('格式化', () => {
  it('玩家主信息包含 Steam 链接、胜率和爆头率，最近比赛记录单独输出', () => {
    const player = {
      accountId: 1,
      profile: {
        account_id: 1,
        personaname: '<玩家>',
        matches_played_last_30d: 8,
        profileurl: 'https://example.test/profile',
      },
    }
    const overview = {
      rank: { rank: 6, subrank: 2, badge: 62 },
      ranks: [{ tier: 6, name: '测试段位' }],
      latestMatch: {
        match_id: 99,
        account_id: 1,
        hero_id: 1,
        start_time: 1700000000,
        match_duration_s: 1800,
        player_match_outcome: 1,
        player_kills: 5,
        player_deaths: 2,
        player_assists: 3,
        net_worth: 30000,
      },
      heroes,
      stats: {
        matches: 10,
        wins: 5,
        winRate: 0.5,
        headshotRate: 0.25,
        updatedAt: new Date('2026-01-02T03:04:05Z'),
      },
    }
    const output = formatPlayer(player, overview)
    assert.match(output, /【玩家资料】/)
    assert.match(output, /昵称：&lt;玩家&gt;/)
    assert.match(output, /当前段位：测试段位 2/)
    assert.match(output, /近 30 天场次：8/)
    assert.match(output, /Steam 链接：https:\/\/example\.test\/profile/)
    assert.match(output, /胜率：50\.0%（10 场 5 胜）/)
    assert.match(output, /爆头率（武器-强击伤害百分比）：25\.0%/)
    assert.match(output, /统计数据更新于 \d{4}\/\d{2}\/\d{2}/)
    assert.doesNotMatch(output, /最近比赛：|【最近比赛】|【常用英雄】/)

    const withoutStats = formatPlayer(player, { ranks: [], heroes: [] })
    assert.match(withoutStats, /胜率：暂无数据/)
    assert.match(withoutStats, /爆头率（武器-强击伤害百分比）：暂无数据/)

    const record = formatPlayerMatchRecord(player, overview)
    assert.match(record, /【最近比赛】/)
    assert.match(record, /最近比赛：#99 胜利｜测试&lt;英雄&gt;/)
    assert.match(record, /KDA 5\/2\/3/)
  })

  it('段位主信息包含 Steam 链接与胜率统计，最近排位记录单独输出且不暴露内部 Badge 数值', () => {
    const player = { accountId: 1, profile: { account_id: 1, personaname: '玩家' } }
    const rank = {
      rank: 6,
      subrank: 2,
      badge: 62,
      last_match: { match_id: 88, start_time: 1700000000, player_rank_desired_progress_change: -5 },
    }
    const output = formatRank(player, rank, [{ tier: 6, name: '测试段位' }], {
      matches: 20,
      wins: 12,
      winRate: 0.6,
      headshotRate: 0.35,
    })
    assert.match(output, /【段位信息】/)
    assert.match(output, /当前段位：测试段位 2/)
    assert.match(output, /Steam 链接：https:\/\/steamcommunity\.com\/profiles\/76561197960265729/)
    assert.match(output, /胜率：60\.0%（20 场 12 胜）/)
    assert.match(output, /爆头率（武器-强击伤害百分比）：35\.0%/)
    assert.doesNotMatch(output, /最近排位：/)
    assert.doesNotMatch(output, /Badge|62/)

    const percentOutput = formatRank(player, rank, [{ tier: 6, name: '测试段位' }], {
      matches: 4,
      wins: 3,
      winRate: 75,
      headshotRate: 25,
    })
    assert.match(percentOutput, /胜率：75\.0%/)
    assert.match(percentOutput, /爆头率（武器-强击伤害百分比）：25\.0%/)

    const lastMatch = formatRankLastMatch(rank)
    assert.match(lastMatch, /【最近排位】/)
    assert.match(lastMatch, /最近排位：#88/)
    assert.match(lastMatch, /排位变化：-5/)
  })

  it('按中文名、短名和类名查找英雄', () => {
    assert.equal(findHeroes(heroes, '测试<英雄>').length, 1)
    assert.equal(findHeroes(heroes, 'test').length, 1)
    assert.equal(findHeroes(heroes, 'hero_test').length, 1)
  })

  it('格式化胜负、时长和近期比赛', () => {
    assert.equal(formatOutcome(1), '胜利')
    assert.equal(formatOutcome(2), '失败')
    assert.equal(formatDuration(3671), '1:01:11')
    const output = formatMatches({ accountId: 1 }, [{
      match_id: 99,
      account_id: 1,
      hero_id: 1,
      start_time: 1700000000,
      match_duration_s: 61,
      player_match_outcome: 1,
      player_kills: 5,
      player_deaths: 2,
      player_assists: 3,
      net_worth: 30000,
      ranked_delta: 12,
    }], heroes)
    assert.match(output, /【近期比赛】/)
    assert.match(output, /1\. #99 胜利/)
    assert.match(output, /KDA 5\/2\/3/)
    assert.match(output, /排位 \+12/)
  })

  it('比赛元数据缺少字段时仍能输出', () => {
    const empty = formatMatch('99', {}, heroes)
    assert.match(empty, /【比赛详情】#99/)
    assert.match(empty, /暂未返回/)

    const output = formatMatch('99', {
      match_info: {
        match_id: 99,
        duration_s: 61,
        winning_team: 1,
        players: [{ account_id: 1, hero_id: 1, team: 0, kills: 2, deaths: 1, assists: 4 }],
      },
    }, heroes)
    assert.match(output, /时长：1:01/)
    assert.match(output, /获胜队伍：队伍 1/)
    assert.match(output, /【队伍 0】1 人｜失败/)
    assert.match(output, /昵称暂不可用｜SteamID3 1/)
    assert.match(output, /击杀\/死亡\/助攻 2\/1\/4/)

    const legacy = formatMatch('99', {
      players: [{ account_id: 1, hero_id: 1, team: 0, kills: 2, deaths: 1, assists: 4 }],
    }, heroes)
    assert.match(legacy, /击杀\/死亡\/助攻 2\/1\/4/)
  })

  it('短消息不分段，长消息按行分段并带序号', () => {
    assert.deepEqual(splitMessage('短消息', 400), ['短消息'])
    const text = Array.from({ length: 30 }, (_, index) => `第${index + 1}行`).join('\n')
    const chunks = splitMessage(text, 100)
    assert.ok(chunks.length > 1)
    assert.match(chunks[0], /^\[1\/\d\]\n第1行/)
    for (const chunk of chunks) assert.ok(chunk.length <= 100)
    assert.ok(chunks.join('').includes('第30行'))
  })

  it('超长单行会被硬切分，超过段数上限时提示截断', () => {
    const longLine = 'a'.repeat(350)
    const chunks = splitMessage(longLine, 100)
    assert.ok(chunks.length >= 3)
    for (const chunk of chunks) assert.ok(chunk.length <= 100)

    const huge = Array.from({ length: 60 }, (_, index) => `第${index + 1}行内容`).join('\n')
    const truncated = splitMessage(huge, 100, 2)
    assert.equal(truncated.length, 2)
    assert.match(truncated[1], /内容过长，已截断/)
    assert.ok(truncated[1].length <= 100)
  })
})
