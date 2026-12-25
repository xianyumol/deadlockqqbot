import assert from 'node:assert/strict'
import { writeFileSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { createServer, Server } from 'node:http'
import { AddressInfo } from 'node:net'
import { Context, h } from '@koishijs/core'
import memory from '@koishijs/plugin-database-memory'
import { HTTP } from '@koishijs/plugin-http'
import mock from '@koishijs/plugin-mock'
import { Config } from '../src/config'
import * as plugin from '../src'
import { CopyList } from '../src/number-copy'
import { HELP_ENTRIES } from '../src/help'
import { matchHonors } from '../src/player-card'

function json(response: import('node:http').ServerResponse, data: unknown) {
  response.writeHead(200, { 'content-type': 'application/json' })
  response.end(JSON.stringify(data))
}

function jsonError(response: import('node:http').ServerResponse, status: number, data: unknown = { error: 'request failed' }) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(data))
}

async function readBody(request: import('node:http').IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = []
  for await (const chunk of request) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk))
  }
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (!text) return undefined
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

const PNG_BUFFER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4])

const HEROES = [
  {
    id: 1,
    name: '测试英雄',
    class_name: 'hero_test',
    hero_type: 'brawler',
    complexity: 2,
    tags: ['近战'],
    description: { role: '前排', playstyle: '测试玩法', lore: '测试背景' },
  },
  {
    id: 2,
    name: '测试对手',
    class_name: 'hero_enemy',
    hero_type: 'assassin',
    complexity: 2,
    tags: [],
    description: {},
  },
]

const ACCOLADE = {
  id: 9,
  class_name: 'kills',
  tracked_stat_name: 'kills',
  flavor_name: '击杀达人',
  description: '完成大量击杀',
  threshold_type: 'flat',
  enabled_game_modes: ['normal'],
}

const NPC = {
  id: 11,
  class_name: 'npc_trooper',
  name: '士兵',
  max_health: 500,
  walk_speed: 5,
  run_speed: 8,
  gold_reward: 30,
  neutral_type: 'trooper',
}

const MATCH_METADATA = {
  match_info: {
    match_id: 99,
    start_time: 1700000000,
    duration_s: 2400,
    winning_team: 1,
    players: [
      { account_id: 1, hero_id: 1, team: 0, kills: 10, deaths: 2, assists: 3, net_worth: 30000, items: [{ item_id: 1998374645 }] },
      { account_id: 2, hero_id: 1, team: 1, kills: 4, deaths: 6, assists: 2, net_worth: 20000 },
      ...Array.from({ length: 9 }, (_, index) => ({
        account_id: index + 4, hero_id: 1, team: index < 5 ? 0 : 1, kills: index, deaths: 4, assists: 8,
      })),
      { account_id: 13, hero_id: 99, team: 1, stats: [{ kills: 0 }, { kills: 7, deaths: 1, assists: 8 }] },
      { account_id: 14, team: 16 },
    ],
  },
  hero_build_ids: {},
  pregame_hero_ids: {},
  banned_hero_ids: [],
}

const MATCH_HISTORY = [
  {
    match_id: 98, account_id: 1, hero_id: 1, start_time: 1700000000, match_duration_s: 1200,
    player_match_outcome: 2, player_kills: 2, player_deaths: 5, player_assists: 1, net_worth: 15000,
  },
  {
    match_id: 99, account_id: 1, hero_id: 1, start_time: 1700001000, match_duration_s: 1920,
    player_match_outcome: 1, player_kills: 10, player_deaths: 2, player_assists: 3,
    net_worth: 30000, ranked_delta: 12,
  },
]

describe('Deadlock 指令', () => {
  let app: Context
  let server: Server
  let client: ReturnType<Context['mock']['client']>
  let leaderboardCalls = 0
  let heroStatsCalls = 0
  let distributionCalls = 0
  let npcCalls = 0
  let accoladeCalls = 0
  let roomSeq = 0
  let match555Finished = false
  const crosshairRequests: Array<{ path: string; params: Record<string, string> }> = []
  const roomRequests: Array<{ method: string; path: string; body?: unknown }> = []
  const liveRequests: Array<{ method: string; path: string; body?: unknown }> = []

  before(async () => {
    server = createServer(async (request, response) => {
      const url = new URL(request.url!, 'http://localhost')
      const body = await readBody(request)
      if (url.pathname === '/v2/patches') {
        return json(response, [{
          guid: { text: 'patch-image-test' }, source: 'steam', title: 'Test Patch',
          pub_date: '2026-12-20T09:00:00Z', content: '<p>Fixed a bug.</p>',
          link: 'https://store.steampowered.com/test-patch',
        }])
      }
      if (url.pathname.startsWith('/v1/crosshair/')) {
        const params = Object.fromEntries(url.searchParams.entries())
        crosshairRequests.push({ path: url.pathname, params })
        if (params.code === 'BAD') return jsonError(response, 400)
        if (url.pathname === '/v1/crosshair/code/settings') {
          return json(response, {
            color_r: 255, color_g: 0, color_b: 0,
            outline_color_r: 0, outline_color_g: 0, outline_color_b: 0,
            dot_size: 4, dot_opacity: 0.7, dot_outline_border: 2, dot_outline_gap: 0, dot_outline_opacity: 0.7,
            pip_width: 2, pip_height: 16, pip_gap: 4, pip_gap_static: false, pip_opacity: 0.5,
            pip_outline_border: 1, pip_outline_gap: 0, pip_outline_opacity: 0.7, themed: false,
          })
        }
        if (url.pathname === '/v1/crosshair/settings/code') {
          return json(response, { code: 'DL.TESTCODE' })
        }
        if (url.pathname === '/v1/crosshair/code/image' || url.pathname === '/v1/crosshair/settings/image') {
          response.writeHead(200, { 'content-type': 'image/png' })
          response.end(PNG_BUFFER)
          return
        }
      }
      if (url.pathname === '/v1/matches/custom/create' && request.method === 'POST') {
        roomRequests.push({ method: 'POST', path: url.pathname, body })
        roomSeq += 1
        return json(response, { party_id: String(1000 + roomSeq), party_code: `CODE${roomSeq}` })
      }
      if (/^\/v1\/matches\/custom\/[^/]+\/(?:leave|ready|unready|start)$/.test(url.pathname) && request.method === 'POST') {
        roomRequests.push({ method: 'POST', path: url.pathname, body })
        return json(response, {})
      }
      if (/^\/v1\/matches\/custom\/[^/]+\/match-id$/.test(url.pathname) && request.method === 'GET') {
        roomRequests.push({ method: 'GET', path: url.pathname })
        if (url.pathname.includes('/9999/')) return jsonError(response, 500)
        return json(response, { match_id: 555 })
      }
      if (url.pathname === '/v1/matches/99/salts') {
        return json(response, { match_id: 99, demo_url: url.searchParams.get('disable_steam') === 'true' ? null : 'https://example.com/invalid' })
      }
      if (url.pathname === '/v1/matches/live/urls' && request.method === 'POST') {
        liveRequests.push({ method: 'POST', path: url.pathname, body })
        return json(response, {})
      }
      if (/^\/v1\/matches\/\d+\/live\/url$/.test(url.pathname) && request.method === 'GET') {
        liveRequests.push({ method: 'GET', path: url.pathname })
        if (url.pathname.includes('/999/')) return jsonError(response, 404)
        if (url.pathname.includes('/500/')) return jsonError(response, 500)
        return json(response, {
          broadcast_url: url.pathname.includes('/555/')
            ? 'https://live.example/555'
            : 'https://live.example/match',
          lobby_id: 1001,
        })
      }
      if (url.pathname === '/v1/players/3/rank/image') return jsonError(response, 404)
      if (url.pathname === '/v1/players/rank/image' || /^\/v1\/players\/\d+\/rank\/image$/.test(url.pathname)) {
        response.writeHead(200, { 'content-type': 'image/png' })
        response.end(PNG_BUFFER)
        return
      }
      if (url.pathname === '/v1/matches/555/metadata') {
        if (!match555Finished) return json(response, { match_info: { match_id: 555, players: [] } })
        return json(response, {
          match_info: {
            match_id: 555,
            start_time: 1700000000,
            duration_s: 1800,
            winning_team: 1,
            players: [
              { account_id: 1, hero_id: 1, team: 0, kills: 5, deaths: 4, assists: 2, net_worth: 20000 },
              { account_id: 2, hero_id: 2, team: 1, kills: 8, deaths: 2, assists: 5, net_worth: 26000 },
            ],
          },
        })
      }
      if (url.pathname === '/v1/players/steam') {
        const ids = (url.searchParams.get('account_ids') ?? '').split(',')
        return json(response, ids.filter(id => id !== '13').map(id => {
          if (id === '2') return { account_id: 2, personaname: '空记录玩家' }
          if (id === '3') return { account_id: 3, personaname: '受保护玩家' }
          if (Number(id) >= 4) return { account_id: Number(id), personaname: `比赛玩家${id}` }
          return {
            account_id: 1,
            personaname: '测试玩家',
            matches_played_last_30d: 8,
            profileurl: 'https://steamcommunity.com/profiles/1',
          }
        }))
      }
      if (url.pathname === '/v1/players/steam-search') {
        if (url.searchParams.get('search_query') === '无结果') return json(response, [])
        return json(response, [
          { account_id: 1, personaname: '同名' },
          { account_id: 2, personaname: '同名' },
        ])
      }
      if (url.pathname === '/v1/players/rank') {
        const ids = (url.searchParams.get('account_ids') ?? '').split(',')
        const rows = ids.filter(id => id !== '3').map(id => id === '2'
          ? { account_id: 2, rank: 0, subrank: 0, badge: 0, last_match: null }
          : {
              account_id: 1,
              rank: 6,
              subrank: 2,
              badge: 62,
              last_match: { match_id: 88, start_time: 1700000000 },
            })
        return json(response, rows)
      }
      if (url.pathname === '/v1/players/1/rank') {
        return json(response, {
          rank: 6,
          subrank: 2,
          badge: 62,
          last_match: { match_id: 88, start_time: 1700000000, player_rank_desired_progress_change: 12 },
        })
      }
      if (url.pathname === '/v1/assets/ranks') return json(response, [{ tier: 6, name: '测试段位' }])
      if (url.pathname === '/v1/assets/heroes') return json(response, HEROES)
      if (url.pathname === '/v1/players/1/match-history') return json(response, MATCH_HISTORY)
      if (url.pathname === '/v1/players/2/match-history') return json(response, [])
      if (url.pathname === '/v1/players/hero-stats') {
        heroStatsCalls += 1
        const ids = (url.searchParams.get('account_ids') ?? '').split(',')
        if (!ids.includes('1')) return json(response, [])
        return json(response, [{
          account_id: 1, hero_id: 1, matches_played: 10, wins: 5, kills: 30, deaths: 10, assists: 20,
          crit_shot_rate: 0.25,
        }])
      }
      if (url.pathname === '/v1/matches/88/metadata') return json(response, {
        match_info: { players: [{ account_id: 1, accolades: [{ accolade_id: 20 }] }] },
      })
      if (url.pathname === '/v1/matches/99/metadata') return json(response, MATCH_METADATA)
      if (url.pathname === '/v1/leaderboard/Asia' || url.pathname === '/v1/leaderboard/Asia/1') {
        leaderboardCalls += 1
        return json(response, { entries: [{ rank: 1, account_name: '测试玩家', top_hero_ids: [1] }] })
      }
      if (url.pathname === '/v1/analytics/badge-distribution') {
        distributionCalls += 1
        return json(response, [{ badge_level: 62, total_matches: 100, unique_players: 20 }])
      }
      if (url.pathname === '/v1/analytics/hero-stats') {
        return json(response, Array.from({ length: 12 }, (_, i) => ({ hero_id: i+1, matches: 200, wins: 120-i })))
      }
      if (url.pathname === '/v1/builds') {
        const id = Number(url.searchParams.get('build_id'))
        return json(response, [{ hero_build: { hero_id: 1, hero_build_id: id, name: id === 77 ? '方案甲' : '方案乙',
          details: { mod_categories: [
            { name:'#Citadel_HeroBuilds_EarlyGame', mods: Array(9).fill({ability_id:1998374645}) },
            { name:'后期替换', optional:true, mods:[{ability_id:334300056}] },
          ], ability_order: { currency_changes: [{ability_id:491391007,delta:-1}] } },
        } }])
      }
      if (url.pathname === '/v1/analytics/item-stats') {
        if (url.searchParams.get('hero_build_id') === '88')
          return json(response, [{ item_id:1998374645, wins:25, matches:50, sold:5, avg_buy_time_s:190 }])
        return json(response, [{ item_id: 1998374645, wins: 60, matches: 100, sold: 25, avg_buy_time_s: 246 }])
      }
      if (url.pathname === '/v1/analytics/ability-order-stats') {
        return json(response, [{ abilities: Array(4).fill([491391007,3516947824,1593133799,1142270357]).flat(),
          avg_upgrade_times_s: Array(16).fill(60), matches: 150, wins: 90 }])
      }
      if (url.pathname === '/v1/analytics/build-item-stats') {
        return json(response, [{ item_id: 1998374645, builds: 12 }, { item_id: 334300056, builds: 8 }])
      }
      if (url.pathname === '/v1/analytics/hero-build-stats') {
        return json(response, [{
          hero_id: 1, hero_build_id: 77, bucket: 0, wins: 6, losses: 4, matches: 10, players: 5,
        }, { hero_id:1, hero_build_id:88, bucket:0, wins:5, losses:4, matches:9, players:4 }])
      }
      if (url.pathname === '/v1/analytics/hero-counter-stats') {
        return json(response, [{
          hero_id: 1, enemy_hero_id: 2, wins: 6, matches_played: 10,
          kills: 50, deaths: 20, assists: 30, enemy_kills: 25, enemy_deaths: 40, enemy_assists: 15,
        }])
      }
      if (url.pathname === '/v1/analytics/lane-matchup-stats') {
        return json(response, [{
          assigned_lane: 1, hero_ids: [1, 2], enemy_hero_ids: [1, 2],
          wins: 6, matches_played: 10, sample_time_s: 900, net_worth_diff: 1200, sample_matches: 8,
        }])
      }
      if (url.pathname === '/v1/analytics/scoreboards/heroes') {
        return json(response, [{ rank: 1, hero_id: 1, value: 0.55, matches: 100 }])
      }
      if (url.pathname === '/v1/analytics/scoreboards/players') {
        return json(response, [{ rank: 1, account_id: 1, value: 6, matches: 100, badge: 62 }])
      }
      if (url.pathname === '/v1/assets/accolades/by-name/kills' || url.pathname === '/v1/assets/accolades/9') {
        accoladeCalls += 1
        return json(response, ACCOLADE)
      }
      if (url.pathname === '/v1/assets/npc-units') {
        npcCalls += 1
        return json(response, [NPC])
      }
      if (url.pathname === '/v1/assets/ranked-seasons') {
        return json(response, [{
          class_name: 'season_1', name: '第1赛季', ranked_type: 'standard', min_wins: 10,
          min_hero_unlocks: 5, calibration_matches: 5, valid_party_sizes: [1, 2],
          intervals: [{ interval: 1, start_timestamp: 1700000000, end_timestamp: 1800000000, leaderboard_id: 1 }],
        }])
      }
      if (url.pathname === '/v1/info/health') {
        return json(response, { services: { clickhouse: true, postgres: true, redis: false } })
      }
      if (url.pathname === '/v1/players/1/enemy-stats') {
        return json(response, [{ enemy_id: 2, wins: 3, matches_played: 5 }])
      }
      if (url.pathname === '/v1/players/1/mate-stats') {
        if (url.searchParams.get('same_party') === 'true') {
          return json(response, [{ mate_id: 3, wins: 1, matches_played: 2 }, { mate_id: 2, wins: 3, matches_played: 5 }])
        }
        return json(response, [{ mate_id: 2, wins: 4, matches_played: 6 }])
      }
      json(response, {})
    })
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
    app = await startApp()
    client = app.mock.client('deadlock-test')
  })

  after(async () => {
    await app.stop()
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
  })

  async function startApp(overrides: Partial<Config> = {}) {
    const port = (server.address() as AddressInfo).port
    const app = new Context()
    app.plugin(mock as any)
    app.plugin(memory as any)
    app.plugin(HTTP as any)
    app.plugin(plugin, {
      outputMode: 'text',
      patchPushEnabled: false,
      commandCooldownSeconds: 0,
      commandLimitCount: 0,
      apiKey: 'not-a-real-key',
      baseUrl: `http://127.0.0.1:${port}`,
      language: 'schinese',
      timeout: 1000,
      defaultMatchCount: 5,
      maxMatchCount: 10,
      assetCacheTtl: 60000,
      maxMessageLength: 400,
      outputCensorWordFile: '',
      ...overrides,
    })
    await app.start()
    return app
  }

  it('player 返回玩家主信息、Steam 链接、胜率和爆头率，不显示近期比赛和常用英雄', async () => {
    const messages = await client.receive('player 1')
    const playerText = messages.join('\n')
    assert.equal(messages.length, 1)
    assert.match(messages[0], /【玩家资料】/)
    assert.match(messages[0], /当前段位：测试段位 2/)
    assert.match(messages[0], /Steam 链接：https:\/\/steamcommunity\.com\/profiles\/1/)
    assert.match(messages[0], /胜率：50\.0%（10 场 5 胜）/)
    assert.match(messages[0], /爆头率：25\.0%/)
    assert.match(messages[0], /统计数据更新于 \d{4}\/\d{2}\/\d{2}/)
    assert.doesNotMatch(playerText, /<img/)
    assert.doesNotMatch(playerText, /最近比赛：|【最近比赛】|【常用英雄】|#98|#99|"(account_id|personaname|match_id)":/)
  })

  it('图片模式替换昵称后继续生成图片，回退文字也已过滤', async () => {
    const wordFile = join(__dirname, `card-filter-${process.pid}.json`)
    writeFileSync(wordFile, JSON.stringify(['测试玩家', '秘术爆发', '30,000']), { flag: 'wx' })
    try {
      const cards = await startApp({ outputMode: 'image', outputCensorWordFile: wordFile, outputCensorAutoWhitelist: false })
      try {
        const user = cards.mock.client('card-filter')
        for (const command of ['player 1', 'hero-stats 1', 'matches 1', 'match 99']) {
          const messages = await user.receive(command)
          assert.ok(messages[0]?.startsWith('<img'), command)
          if (command === 'match 99') {
            const png = Buffer.from(messages[0].match(/base64,([a-zA-Z0-9+/=]+)/)![1], 'base64')
            assert.equal(png.readUInt32BE(16), 2000, '昵称被过滤、装备和数字豁免后仍保留 6v6 战报版式')
          }
          const fallback = messages.slice(1).join('\n')
          assert.doesNotMatch(fallback, /测试玩家|命中违禁词/)
          if (fallback && command === 'match 99') assert.match(fallback, /30,000[\s\S]+秘术爆发/)
          if (fallback) assert.match(fallback, /\*/)
        }
      } finally {
        await cards.stop()
      }
    } finally {
      unlinkSync(wordFile)
    }
  })

  it('默认图片模式用一张 PNG 返回查询，rank 指向 player，发送失败回退到完整文字', async () => {
    const cards = await startApp({ outputMode: undefined })
    try {
      for (const entry of HELP_ENTRIES) {
        const command = cards.$commander.resolve(entry.key)
        assert.ok(command, entry.key)
        assert.match(entry.lookup[1], /[一-龥]/)
        assert.equal(cards.$commander.resolve(entry.lookup[1]), command, entry.key)
      }
      const user = cards.mock.client('card-test')
      await user.shouldReply('回放 99', /暂无回放地址[\s\S]*回放 --steam 99/)
      await user.shouldReply('demo --steam 99', /回放地址格式异常/)
      await user.shouldReply('回放 abc', /有效比赛 ID/)
      const bot = cards.bots[0]
      const send = bot.sendMessage.bind(bot)
      let fail = false
      bot.sendMessage = async (...args) => {
        if (h.normalize(args[1])[0]?.type !== 'img') return send(...args)
        if (fail) return []
        await send(...args)
        return ['card-sent']
      }
      for (const command of [
        '查询 1', '段位 1', '出装', '推荐出装 测试英雄 2', '圣诞物品', 'matches 1', 'mates 1', 'ranks 1,2', 'hero-stats 1', 'match 99',
        'help', '2', 'help 3', 'help rank', 'patch',
      ]) {
        const replies = await user.receive(command)
        assert.equal(replies.length, 1, command)
        assert.ok(replies[0].startsWith('<img'), command)
        const data = replies[0].match(/base64,([a-zA-Z0-9+/=]+)/)
        assert.ok(data)
        const png = Buffer.from(data[1], 'base64')
        assert.equal(png.readUInt32BE(0), 0x89504e47)
        assert.equal(png.readUInt32BE(16), command === 'match 99' ? 2000 : command === '推荐出装 测试英雄 2' ? 1360 : command === '圣诞物品' ? 1320 : 1080)
      }
      await user.receive('查询 1')
      assert.deepEqual(await user.receive('2'),['76561197960265729'])
      await user.receive('比赛 99')
      assert.deepEqual(await user.receive('1'),['99'])
      assert.deepEqual(await user.receive('2'),['1'])
      await user.receive('战绩 1')
      assert.deepEqual(await user.receive('2'),['98'])
      await user.shouldReply('help 不存在', /未找到指令/)
      await user.shouldReply('bind 1', /已完成绑定/)
      fail = true
      await user.shouldReply('help', /【Deadlock 帮助菜单】/)
      const help = (await user.receive('2')).join('\n')
      assert.match(help, /查询 \[玩家\] · 段位 +\/ +player · rank/)
      assert.doesNotMatch(help, /\nrank \[/)
      await user.shouldReply('help rank', /用法：player/)
      const text = (await user.receive('player')).join('\n')
      for (const part of ['测试玩家', '测试段位 2', '50.0%', '25.0%', '测试英雄', '#88', '荣誉 有 · 1 项', '同队 5 场']) {
        assert.ok(text.includes(part), part)
      }
      assert.doesNotMatch(text, /<img/)
      await user.shouldReply('matches 1', /【近期比赛】/)
      await user.shouldReply('圣诞物品 武器 800', /【圣诞物品图鉴】[\s\S]*冰锥弹/)
      await user.shouldReply('patch', /【Deadlock 游戏更新】/)
      assert.equal(matchHonors({ players: [{ account_id: 1, accolades: [] }] }, 1), '无')
      assert.equal(matchHonors({ players: [{ account_id: 2, accolades: [] }] }, 1), '未知')
    } finally {
      await cards.stop()
    }
  })

  it('管理员名单可查询，普通用户不能群发，管理员可以调用群发', async () => {
    const instance = await startApp({ roomAdmins: ['mock:sender'] })
    try {
      const user = instance.mock.client('guest')
      await user.shouldReply('admins', /mock:sender/)
      await user.shouldReply('群发 测试', /仅机器人管理员可以群发/)
      await instance.mock.client('sender').shouldReply('broadcast 测试', /未找到 OneBot/)
      await user.shouldReply('我是管理员吗', '你不是本机器人的管理员。')
      await instance.mock.client('sender').shouldReply('我是管理员吗', '你是本机器人的管理员。')
      await user.shouldReply('群发介绍', /仅机器人管理员可以群发/)
      await instance.mock.client('sender').shouldReply('群发介绍', /未找到 OneBot/)
      const intro = (await user.receive('机器人介绍')).join('\n')
      assert.match(intro, /查询 纽约的阿紫本人[\s\S]*比赛 158875533[\s\S]*推荐出装 阿紫/)
    } finally {
      await instance.stop()
    }
  })

  it('中文查询与圣诞图鉴支持分类、名称和组合筛选', async () => {
    await client.shouldReply('查询 1', /玩家资料/)
    await client.shouldReply('批量查询 1,2', /批量查询/)
    const all = (await client.receive('圣诞物品')).join('\n')
    for (const group of ['【武器】22 件', '【活力】23 件', '【元灵】22 件', '【关联物品】2 件']) {
      assert.ok(all.includes(group), group)
    }
    assert.doesNotMatch(all, /upgrade_|item_id|跑酷大师/)
    const filtered = (await client.receive('圣诞道具 元灵 主动 四阶')).join('\n')
    assert.match(filtered, /奇迹之星｜4 阶  ·  6400 灵魂  ·  主动/)
    assert.doesNotMatch(filtered, /被动|【活力】|【武器】/)
    await client.shouldReply('christmas 雪橇', /雪橇铃[\s\S]*圣诞雪橇/)
    await client.shouldReply('圣诞物品 不存在', /没有符合条件/)
  })

  it('同目标冷却、独立目标和每人次数限制，管理员豁免', async () => {
    const limited = await startApp({ commandCooldownSeconds: 15, commandLimitCount: 2, roomAdmins: ['limit-admin'] })
    try {
      const user = limited.mock.client('limited-user')
      await user.shouldReply('player 1', /玩家资料/)
      await user.shouldReply('/查询 76561197960265729', /冷却/)
      await user.shouldReply('player 2', /玩家资料/)
      await user.shouldReply('help', /次数已达上限/)
      await limited.mock.client('another-user').shouldReply('player 1', /玩家资料/)
      const admin = limited.mock.client('limit-admin')
      for (let index = 0; index < 3; index++) await admin.shouldReply('player 1', /玩家资料/)
    } finally {
      await limited.stop()
    }
  })

  it('player 和 rank 支持 Steam 社区个人资料链接并自动转换为玩家 ID', async () => {
    const url = 'https://steamcommunity.com/profiles/76561197960265729/'
    const playerText = (await client.receive(`player ${url}`)).join('\n')
    assert.match(playerText, /【玩家资料】[\s\S]*昵称：测试玩家[\s\S]*SteamID3：1/)
    assert.match(playerText, /当前段位：测试段位 2/)

    const slashPlayerText = (await client.receive(`/player ${url}`)).join('\n')
    assert.match(slashPlayerText, /【玩家资料】[\s\S]*昵称：测试玩家[\s\S]*SteamID3：1/)

    const rankText = (await client.receive(`rank ${url}`)).join('\n')
    assert.match(rankText, /【段位信息】[\s\S]*玩家：测试玩家[\s\S]*SteamID3：1/)
    assert.match(rankText, /当前段位：测试段位 2/)
  })

  it('rank 和 ranks 返回段位摘要、Steam 链接、常用英雄，文字模式不发送图片', async () => {
    const rankMessages = await client.receive('rank 1')
    const rank = rankMessages.join('\n')
    assert.ok(rankMessages.length >= 3)
    assert.match(rankMessages[0], /【段位信息】[\s\S]*Steam 链接：https:\/\/steamcommunity\.com\/profiles\/1/)
    assert.match(rankMessages[0], /当前段位：测试段位 2/)
    assert.match(rankMessages[0], /胜率：50\.0%（10 场 5 胜）/)
    assert.match(rankMessages[0], /爆头率：25\.0%/)
    assert.doesNotMatch(rankMessages[0], /<img[^>]+src="data:image\/png;base64,/)
    assert.doesNotMatch(rankMessages[0], /最近排位：|【常用英雄】/)
    assert.match(rankMessages[1], /【最近排位】[\s\S]*最近排位：#88[\s\S]*排位变化：\+12/)
    assert.match(rankMessages[2], /【常用英雄】测试玩家[\s\S]*10 场 5 胜｜胜率 50\.0%/)
    assert.doesNotMatch(rank, /Badge/)

    const ranks = (await client.receive('ranks 1,2,3,无结果')).join('\n')
    assert.match(ranks, /【批量查询】/)
    assert.match(ranks, /测试玩家（SteamID3：1）：测试段位 2/)
    assert.match(ranks, /空记录玩家（SteamID3：2）：未定级/)
    assert.match(ranks, /受保护玩家（SteamID3：3）：暂无段位数据/)
    assert.match(ranks, /无结果：未找到玩家/)
    assert.doesNotMatch(ranks, /<img[^>]+src="data:image\/png;base64,/)
    const fallback = (await client.receive('rank 3')).join('\n')
    assert.match(fallback, /【段位信息】[\s\S]*玩家：受保护玩家[\s\S]*Steam 链接：https:\/\/steamcommunity\.com\/profiles\/76561197960265731[\s\S]*胜率：暂无数据/)
    assert.doesNotMatch(fallback, /<img/)
    await client.shouldReply('ranks 1,2,3,4,5,6', /最多查询 5 名玩家/)
    await client.shouldReply('ranks', /缺少玩家参数/)
  })

  it('昵称重名时列出 SteamID3 候选', async () => {
    await client.shouldReply('player 同名', /SteamID3：2/)
  })

  it('没有比赛记录时给出明确提示，player 无统计时不显示近期比赛', async () => {
    await client.shouldReply('matches 2', /暂无已收录/)
    const playerMessages = await client.receive('player 2')
    const playerText = playerMessages.join('\n')
    assert.match(playerText, /胜率：暂无数据/)
    assert.match(playerText, /爆头率：暂无数据/)
    assert.doesNotMatch(playerText, /最近比赛：|【最近比赛】|【常用英雄】/)
  })

  it('近期比赛按时间倒序并精简展示', async () => {
    const [message] = await client.receive('matches 1')
    assert.ok(message)
    assert.match(message, /【近期比赛】测试玩家｜最近 2 场/)
    assert.match(message, /1\. #99 胜利｜测试英雄/)
    assert.match(message, /KDA 10\/2\/3/)
    assert.match(message, /排位 \+12/)
    assert.match(message, /2\. #98 失败｜测试英雄/)
    assert.doesNotMatch(message, /"(account_id|hero_id|player_match_outcome)":/)
  })

  it('单场详情按队伍展示全部 12 名参赛玩家，保留查不到昵称的行', async () => {
    const compact = await startApp({ maxMessageLength: 180 })
    let messages: string[]
    try {
      messages = await compact.mock.client('match-test').receive('match 99')
    } finally {
      await compact.stop()
    }
    const message = messages.join('\n')
    assert.match(message, /【比赛详情】#99/)
    assert.match(message, /获胜队伍：队伍 1/)
    assert.match(message, /【队伍 0】6 人｜失败/)
    assert.match(message, /【队伍 1】6 人｜胜利/)
    assert.match(message, /测试玩家｜SteamID3 1\b/)
    assert.match(message, /空记录玩家｜SteamID3 2\b/)
    assert.match(message, /测试英雄｜击杀\/死亡\/助攻 10\/2\/3/)
    assert.match(message, /昵称暂不可用｜SteamID3 13\b/)
    assert.match(message, /英雄 99｜击杀\/死亡\/助攻 7\/1\/8/)
    assert.equal((message.match(/SteamID3 \d+/g) ?? []).length, 12)
    assert.doesNotMatch(message, /SteamID3 14\b|已截断/)
    await client.shouldReply('match invalid', /正整数/)
  })

  it('英雄统计和排行榜输出摘要与数据日期', async () => {
    const [stats] = await client.receive('hero-stats 1')
    assert.ok(stats)
    assert.match(stats, /【常用英雄】测试玩家/)
    assert.match(stats, /10 场 5 胜｜胜率 50\.0%/)
    assert.match(stats, /数据更新于 \d{4}\/\d{2}\/\d{2}/)
    const [board] = await client.receive('leaderboard')
    assert.ok(board)
    assert.match(board, /【排行榜】Asia/)
    assert.match(board, /数据日期：\d{4}-\d{2}-\d{2}/)
    await client.shouldReply('leaderboard Asia --hero test', /【英雄排行榜】Asia｜测试英雄/)
    await client.shouldReply('leaderboard Mars', /地区无效/)
  })

  it('中文分析指令使用真实接口结构，出装与加点共用入口', async () => {
    const guide = (await client.receive('推荐出装 测试英雄')).join('\n')
    assert.match(guide,/150 场[\s\S]+60\.0%[\s\S]+秘术爆发[\s\S]+4:06[\s\S]+售出 25\.0%/)
    assert.equal((await client.receive('技能加点 测试英雄')).join('\n'),guide)
    await client.shouldReply('英雄分析 测试英雄', /胜率 60\.0%[\s\S]+秘术爆发/)
    await client.shouldReply('版本强度', /胜率前十[\s\S]+测试英雄/)
    await client.shouldReply('道具详情 秘术爆发', /【道具详情】[\s\S]*秘术爆发/)
    await client.shouldReply('近期状态 1', /胜率 50\.0%[\s\S]+1 连胜/)
    await client.shouldReply('实力对比 1 2', /实力对比[\s\S]+爆头率 = Σ/)
    await client.shouldReply('查询机器人更新', /【查询机器人更新】/)
    await client.shouldReply('更新日志', /【查询机器人更新】/)
    await client.shouldReply('游戏更新', /【Deadlock 游戏更新】/)
    const report = (await client.receive('比赛分析 99')).join('\n')
    assert.match(report, /比赛分析[\s\S]*隐王[\s\S]*源祖[\s\S]*参团率/)
  })

  it('复制不改变数字精度和前导零，也不误收时间、伤害或示例中的号码', () => {
    const numbers = new CopyList()
    const result = numbers.annotate([
      '【自定义房间】房间码 001234',
      '对局 ID：158875533',
      '大厅 ID：10001000100010001',
      '玩家伤害 123,456  2026/12/24  03:20',
      '房间码 001234',
      '示例：绑定 76561199741257120',
      '匹配到多个玩家，请改用 SteamID3（候选：100、200）',
    ].join('\n'))
    assert.deepEqual(numbers.values,['001234','158875533','10001000100010001','100','200'])
    assert.match(result,/〔4〕100、〔5〕200/)
    const admins = new CopyList()
    admins.annotate('【机器人管理员】\nonebot:01234567\n99887766')
    assert.deepEqual(admins.values,['01234567','99887766'])
  })

  it('回复编号只发原数字，群聊必须 @，按人、群和最近查询隔离', async () => {
    const group = app.mock.client('copy-user','copy-group')
    const at = h.at(app.bots[0].selfId).toString() + ' '
    const text = (await group.receive(at + '战绩 1')).join('\n')
    assert.match(text,/1\. #99[\s\S]+2\. #98[\s\S]+回复编号/)
    assert.deepEqual(await group.receive('1'),[])
    assert.deepEqual(await app.mock.client('different','copy-group').receive(at+'1'),[])
    assert.deepEqual(await app.mock.client('copy-user','other-group').receive(at+'1'),[])
    assert.deepEqual(await group.receive(at+'1'),['99'])
    assert.deepEqual(await group.receive(at+'2'),['98'])
    await group.receive(at+'比赛 99')
    assert.deepEqual(await group.receive(at+'2'),['1'])
    await group.receive(at+'帮助')
    await group.shouldReply(at+'2',/玩家段位信息和比赛查询/)
    const user = app.mock.client('copy-direct')
    await user.receive('查询 1')
    assert.deepEqual(await user.receive('2'),['76561197960265729'])
    await user.receive('英雄构筑 测试英雄')
    assert.deepEqual(await user.receive('1'),['77'])
    await user.receive('推荐出装 测试英雄')
    assert.match((await user.receive('2')).join('\n'),/【方案 2】方案乙/)
    await user.receive('批量查询 1,2')
    assert.deepEqual(await user.receive('2'),['2'])
    await user.receive('绑定 1')
    assert.deepEqual(await user.receive('1'),['1'])
  })

  it('整套构筑保留第九件和备选，按群、用户隔离序号选择，使用所选构筑的购买统计', async () => {
    const group = app.mock.client('picker','a')
    const mention = h.at(app.bots[0].selfId).toString() + ' '
    const first = (await group.receive(mention + '推荐出装 测试英雄')).join('\n')
    assert.equal(first.match(/秘术爆发/g)?.length,9)
    assert.match(first,/【前期】[\s\S]*【后期替换】备选/)
    assert.doesNotMatch(first,/1998374645|334300056|item_id/)
    assert.deepEqual(await group.receive('2'),[])
    assert.deepEqual(await app.mock.client('picker','b').receive(mention+'2'),[])
    assert.deepEqual(await app.mock.client('other','a').receive(mention+'2'),[])
    const second = (await group.receive(mention+'2')).join('\n')
    assert.match(second,/【方案 2】方案乙[\s\S]+3:10 购入[\s\S]+售出 10\.0%/)
    assert.equal((await group.receive(mention+'推荐出装 测试英雄 2')).join('\n'),second)
    await group.shouldReply(mention+'推荐出装 测试英雄 9',/请选择 1 至 2/)
    const direct = app.mock.client('direct-picker')
    await direct.receive('推荐出装 测试英雄')
    assert.match((await direct.receive('2')).join('\n'),/【方案 2】方案乙/)
    await direct.receive('帮助')
    await direct.shouldReply('2',/玩家段位信息和比赛查询/)
  })

  it('rank-distribution 与 build-items 输出业务摘要', async () => {
    const [distribution] = await client.receive('rank-distribution')
    assert.ok(distribution)
    assert.match(distribution, /【段位分布】/)
    assert.match(distribution, /测试段位｜对局 100｜独立玩家 20/)
    assert.match(distribution, /数据日期：/)

    const [items] = await client.receive('出装 测试英雄')
    assert.doesNotMatch(items, /物品 #|item_id/)
    assert.ok(items)
    assert.match(items, /【出装物品统计】测试英雄/)
    assert.match(items, /秘术爆发｜出现在 12 套构筑/)
    assert.match(items, /跑酷大师｜出现在 8 套构筑/)
  })

  it('hero-builds 与 counters 输出构筑和对位摘要', async () => {
    const [builds] = await client.receive('hero-builds 测试英雄')
    assert.ok(builds)
    assert.match(builds, /【英雄构筑表现】测试英雄/)
    assert.match(builds, /构筑 #77｜10 场 6 胜｜胜率 60\.0%｜5 名玩家/)

    const [counters] = await client.receive('counters --enemy 测试对手 测试英雄')
    assert.ok(counters)
    assert.match(counters, /【英雄对位】测试英雄 vs 测试对手/)
    assert.match(counters, /敌方 测试对手｜10 场｜胜率 60\.0%/)
    assert.match(counters, /我方 KDA 50\/20\/30｜对方 KDA 25\/40\/15/)
    await client.shouldReply('counters', /请提供英雄名/)
  })

  it('lane-matchups、hero-rank 和 top-players 输出榜单与对线数据', async () => {
    const [lane] = await client.receive('lane-matchups --enemy 测试英雄,测试对手 测试英雄,测试对手')
    assert.ok(lane)
    assert.match(lane, /【双人路对线组合】/)
    assert.match(lane, /胜率 60\.0%｜采样 15:00｜平均经济差 \+1,200/)
    await client.shouldReply('lane-matchups 测试英雄,测试对手', /缺少敌方英雄/)

    const [heroRank] = await client.receive('hero-rank 胜率')
    assert.ok(heroRank)
    assert.match(heroRank, /【英雄榜单】胜率/)
    assert.match(heroRank, /1\. 测试英雄｜胜率 55\.0%｜100 场/)
    await client.shouldReply('hero-rank 乱写', /指标无效/)

    const [topPlayers] = await client.receive('top-players --hero 测试英雄 段位')
    assert.ok(topPlayers)
    assert.match(topPlayers, /【玩家榜单】段位/)
    assert.match(topPlayers, /测试玩家（SteamID3：1）｜段位 6｜100 场｜段位 测试段位 2/)
  })

  it('accolade、npc、seasons 和 api-status 使用精炼中文输出', async () => {
    await client.shouldReply('accolade kills', /【荣誉】击杀达人/)
    await client.shouldReply('accolade 9', /完成大量击杀/)
    const [npcList] = await client.receive('npc')
    assert.ok(npcList)
    assert.match(npcList, /【NPC 单位列表】第 1\/1 页｜共 1 个/)
    assert.match(npcList, /士兵（trooper）/)
    const [npc] = await client.receive('npc 士兵')
    assert.ok(npc)
    assert.match(npc, /【NPC 单位】士兵/)
    assert.match(npc, /生命：500/)
    const [seasons] = await client.receive('seasons')
    assert.ok(seasons)
    assert.match(seasons, /【排位赛季】/)
    assert.match(seasons, /第1赛季/)
    assert.match(seasons, /定级赛 5 场/)
    const status = await client.receive('api-status')
    const statusText = status.join('\n')
    assert.match(statusText, /ClickHouse：正常/)
    assert.match(statusText, /数据库连接池：正常/)
    assert.match(statusText, /Redis：异常/)
  })

  it('enemies 和 mates 输出玩家关系摘要', async () => {
    const [enemies] = await client.receive('enemies 1')
    assert.ok(enemies)
    assert.match(enemies, /【常遇对手】测试玩家/)
    assert.match(enemies, /空记录玩家（SteamID3：2）｜交手 5 场｜3 胜｜胜率 60\.0%/)
    const [mates] = await client.receive('mates 1')
    assert.ok(mates)
    assert.match(mates, /【常组队队友】测试玩家/)
    assert.match(mates, /空记录玩家（SteamID3：2）｜同队 6 场｜4 胜｜胜率 66\.7%/)
    await client.shouldReply('mates --party 1', /仅同队好友/)
  })

  it('静态资产和每日统计在同一天重复查询时不重复请求 API', async () => {
    leaderboardCalls = 0
    heroStatsCalls = 0
    distributionCalls = 0
    npcCalls = 0
    accoladeCalls = 0
    const freshApp = await startApp()
    try {
      const freshClient = freshApp.mock.client('cache-test')
      await freshClient.receive('leaderboard')
      await freshClient.receive('leaderboard')
      assert.equal(leaderboardCalls, 1)

      await freshClient.receive('hero-stats 1')
      await freshClient.receive('hero-stats 1')
      assert.equal(heroStatsCalls, 1)

      await freshClient.receive('rank-distribution')
      await freshClient.receive('rank-distribution')
      assert.equal(distributionCalls, 1)

      await freshClient.receive('npc')
      await freshClient.receive('npc 士兵')
      assert.equal(npcCalls, 1)

      await freshClient.receive('accolade kills')
      await freshClient.receive('accolade kills')
      assert.equal(accoladeCalls, 1)
    } finally {
      await freshApp.stop()
    }
  })

  it('限制近期比赛条数并处理缺参', async () => {
    await client.shouldReply('matches -n 11 1', /一次最多查询 10 场/)
    const clampedApp = await startApp({ defaultMatchCount: 15 })
    try {
      await clampedApp.mock.client('clamp-test').shouldReply('matches 2', /暂无已收录/)
    } finally {
      await clampedApp.stop()
    }
    await client.shouldReply('player', /缺少玩家参数/)
    await client.shouldReply('rank', /缺少玩家参数/)
    await client.shouldReply('hero-stats', /缺少玩家参数/)
  })

  it('自定义 help 提供二级分类菜单并展示准星模块', async () => {
    const menu = (await client.receive('help')).join('\n')
    assert.match(menu, /【Deadlock 帮助菜单】/)
    assert.match(menu, /请回复分类序号/)
    for (const category of [
      '1. 【账户与绑定】',
      '2. 【玩家段位信息和比赛查询】',
      '3. 【游戏数据查询】',
      '4. 【自定义约战房间】',
      '5. 【系统与帮助】',
    ]) {
      assert.ok(menu.includes(category), `help 缺少分类 ${category}`)
    }
    assert.match(menu, /6. 【准星工具】/)
    assert.doesNotMatch(menu, /(^|\n)\s*\/(?:help|player|rank|dl\.)/)
    assert.doesNotMatch(menu, /\bdl\.|\bdeadlock\./)
    assert.doesNotMatch(menu, /<[^>]+>/)
    assert.doesNotMatch(menu, /内容过长，已截断/)

    const replyPlayerMenu = (await client.receive('2')).join('\n')
    assert.match(replyPlayerMenu, /【玩家段位信息和比赛查询】/)
    assert.match(replyPlayerMenu, /· 玩家信息/)
    assert.match(replyPlayerMenu, /· 比赛与战绩/)

    await client.receive('help')
    const replyAccountMenu = (await client.receive('账户与绑定')).join('\n')
    assert.match(replyAccountMenu, /【账户与绑定】/)
    assert.match(replyAccountMenu, /^绑定 \[玩家\] +\/ +bind — /m)
    assert.match(replyAccountMenu, /^解绑 +\/ +unbind — /m)

    const accountMenu = (await client.receive('help 1')).join('\n')
    const gameMenu = (await client.receive('help 3')).join('\n')
    const roomMenu = (await client.receive('help 4')).join('\n')
    const systemMenu = (await client.receive('help 5')).join('\n')
    const combined = [accountMenu, replyPlayerMenu, gameMenu, roomMenu, systemMenu].join('\n')

    const visibleCommands = [
      'help', 'player', 'rank', 'ranks', 'bind', 'unbind', 'matches', 'match', 'hero-stats', 'leaderboard',
      'rank-distribution', 'build-items', 'hero-builds', 'counters', 'lane-matchups',
      'hero-rank', 'top-players', 'accolade', 'npc', 'seasons', 'api-status', 'enemies', 'mates',
      'live-url', 'live-publish',
      'room-create', 'room-info', 'room-ready', 'room-unready', 'room-start', 'room-leave',
    ]
    for (const command of visibleCommands) {
      assert.ok(combined.includes(command), `help 二级菜单缺少 ${command}`)
    }
    assert.doesNotMatch(combined, /crosshair/i)
    assert.match(gameMenu, /· 榜单与分布/)
    assert.match(gameMenu, /· 英雄构筑与对位/)
    assert.match(gameMenu, /· 游戏基础资料/)
    assert.match(replyPlayerMenu, /· 比赛直播/)
    assert.match(roomMenu, /【自定义约战房间】/)
    assert.match(roomMenu, /常用示例：/)
    assert.match(roomMenu, /创建房间 --region 新加坡 --mode normal --min-roster 8/)
    assert.match(roomMenu, /创建房间 --region 香港 --mode street_brawl --min-roster 12 --public --random-lanes/)

    const [detail] = await client.receive('帮助 查询')
    assert.match(detail, /用法：查询 \[玩家\][\s\S]*英文用法：player/)
    assert.ok(detail)
    assert.match(detail, /【玩家查询】/)
    assert.match(detail, /分类：玩家段位信息和比赛查询 · 玩家信息/)
    assert.match(detail, /用法：player \[玩家\]/)
    await client.shouldReply('help counters', /【英雄对位】/)
    assert.match((await client.receive('help room-create')).join('\n'), /分类：自定义约战房间/)
    assert.match((await client.receive('help bind')).join('\n'), /分类：账户与绑定/)
    assert.match((await client.receive('help help')).join('\n'), /分类：系统与帮助/)
    await client.shouldReply('help crosshair-encode', /用法：准星生成/)
    await client.shouldReply('help 不存在', /未找到指令/)
  })

  it('help 二级菜单支持取消、无效序号和切换到普通指令', async () => {
    await client.receive('help')
    await client.shouldReply('9', /分类序号无效，请回复 1-6 或 0 取消。/)
    await client.shouldReply('1', /【账户与绑定】/)

    await client.receive('help')
    await client.shouldReply('0', /已关闭帮助菜单。/)
    await client.shouldNotReply('1')

    await client.receive('help')
    const menuPlayer = (await client.receive('player 1')).join('\n')
    assert.match(menuPlayer, /【玩家资料】/)
    assert.deepEqual(await client.receive('2'), ['76561197960265729'])
    await client.shouldNotReply('3')
  })

  it('旧 dl 和 hero 指令不再注册', async () => {
    await client.shouldNotReply('dl.player 1')
    await client.shouldNotReply('deadlock')
    await client.shouldNotReply('hero')
    await client.shouldNotReply('dl.help')
  })

  it('群聊只响应 @ 本机器人的指令和帮助选项，私聊直接响应', async () => {
    const group = app.mock.client('mention-user', 'mention-group')
    const direct = app.mock.client('mention-user')
    const self = h.at(app.bots[0].selfId).toString()
    const other = h.at('other-user').toString()
    for (const text of ['help', '/help', '/no-such-command', `${other} help`]) {
      assert.deepEqual(await group.receive(text), [], text)
    }
    await group.shouldReply(`${self} /help`, /分类序号/)
    assert.deepEqual(await group.receive('2'), [])
    await group.shouldReply(`${self} 2`, /玩家段位信息和比赛查询/)
    await group.shouldReply(`${self} help 2`, /玩家段位信息和比赛查询/)
    await direct.shouldReply('help', /分类序号/)
    await direct.shouldReply('2', /玩家段位信息和比赛查询/)
    await direct.shouldReply('/help', /分类序号/)
    await direct.shouldReply(`${other} help 2`, /玩家段位信息和比赛查询/)
  })

  it('斜杠前缀与无前缀调用行为一致且保持参数解析', async () => {
    const plainHelp = (await client.receive('help')).join('\n')
    const slashHelp = (await client.receive('/help')).join('\n')
    assert.equal(slashHelp, plainHelp)

    const plainPlayer = (await client.receive('player 1')).join('\n')
    const slashPlayer = (await client.receive('/player 1')).join('\n')
    assert.equal(slashPlayer, plainPlayer)

    const plainMatches = (await client.receive('matches -n 1 1')).join('\n')
    const slashMatches = (await client.receive('/matches -n 1 1')).join('\n')
    assert.equal(slashMatches, plainMatches)

    assert.match((await client.receive('/rank 1')).join('\n'), /【段位信息】/)
    await client.shouldReply('/counters --enemy 测试对手 测试英雄', /【英雄对位】测试英雄 vs 测试对手/)
    await client.shouldReply('/leaderboard Asia --hero 测试英雄', /【英雄排行榜】Asia｜测试英雄/)
    await client.shouldReply('/help counters', /【英雄对位】/)
    await client.shouldReply('/HELP counters', /【英雄对位】/)
    await client.shouldReply('/rank_distribution', /【段位分布】/)

    const plainPreset = (await client.receive('crosshair-presets 1')).join('\n')
    const slashPreset = (await client.receive('/crosshair-presets 1')).join('\n')
    assert.equal(slashPreset, plainPreset)
    assert.match(slashPreset, /【内置准星 1】/)
  })

  it('中文指令连写参数、最长别名和群聊 @ 规则', async () => {
    const expected = (await client.receive('查询 1')).join('\n')
    assert.equal((await client.receive('查询1')).join('\n'), expected)
    assert.equal((await client.receive('/玩家查询1')).join('\n'), expected)
    assert.match((await client.receive('比赛分析99')).join('\n'), /比赛分析/)
    assert.match((await client.receive('批量查询1,2')).join('\n'), /批量查询/)
    assert.match((await client.receive('推荐出装测试英雄 2')).join('\n'), /方案 2/)
    const group = app.mock.client('joined-user', 'joined-group')
    const at = h.at(app.bots[0].selfId).toString() + ' '
    assert.deepEqual(await group.receive('查询1'), [])
    await group.shouldReply(at + '查询1', /玩家资料/)
  })

  it('未识别的斜杠指令返回清晰反馈', async () => {
    await client.shouldReply(
      '/not-a-command arg',
      /未找到指令“\/not-a-command”[\s\S]*输入 帮助 查看分类菜单。/,
    )
    await client.shouldReply('/dl.player 1', /未找到指令“\/dl\.player”/)
    await client.shouldReply('/hero', /未找到指令“\/hero”/)
    await client.shouldNotReply('not-a-command arg')
  })

  it('后续新增命令自动支持斜杠前缀', async () => {
    const futureApp = await startApp()
    try {
      futureApp.$commander.command('future-check [value:string]', '测试未来指令')
        .action((_, value) => `future:${value ?? ''}`)
      const futureClient = futureApp.mock.client('prefix-future')
      await futureClient.shouldReply('/future-check 参数', 'future:参数')
      await futureClient.shouldReply('future-check 参数', 'future:参数')
      await futureClient.shouldReply('/FUTURE_CHECK 参数', 'future:参数')
      await futureClient.shouldReply('/future-missing', /未找到指令“\/future-missing”/)
    } finally {
      await futureApp.stop()
    }
  })

  it('help 长消息按 QQ 消息长度限制分段', async () => {
    const splitApp = await startApp({ maxMessageLength: 180 })
    try {
      const messages = await splitApp.mock.client('split-test').receive('help 2')
      assert.ok(messages.length >= 2)
      assert.ok(messages.length <= 4)
      for (const message of messages) assert.ok(message.length <= 180)
    } finally {
      await splitApp.stop()
    }
  })

  it('QQ 账户绑定按用户隔离并作为默认玩家查询参数', async () => {
    const clientA = app.mock.client('bind-user-a')
    const clientB = app.mock.client('bind-user-b')
    const clientC = app.mock.client('bind-user-c')
    const clientD = app.mock.client('bind-user-d')

    await clientA.shouldReply('bind 1', /已完成绑定[\s\S]*测试玩家[\s\S]*SteamID3：1/)
    await clientA.shouldReply('bind', /用户标识：mock:bind-user-a[\s\S]*当前绑定：测试玩家（SteamID3：1）/)
    await clientB.shouldReply('bind 2', /已完成绑定[\s\S]*空记录玩家/)

    const playerAMessages = await clientA.receive('player')
    const playerA = playerAMessages.join('\n')
    assert.ok(playerA)
    assert.equal(playerAMessages.length, 1)
    assert.match(playerAMessages[0], /昵称：测试玩家/)
    assert.match(playerAMessages[0], /Steam 链接：https:\/\/steamcommunity\.com\/profiles\/1/)
    assert.match(playerAMessages[0], /当前段位：测试段位 2/)
    assert.match(playerAMessages[0], /胜率：50\.0%（10 场 5 胜）/)
    assert.match(playerAMessages[0], /爆头率：25\.0%/)
    assert.doesNotMatch(playerA, /最近比赛：|【最近比赛】|【常用英雄】|dl\.matches/)

    const playerBMessages = await clientB.receive('player')
    const playerB = playerBMessages.join('\n')
    assert.ok(playerB)
    assert.equal(playerBMessages.length, 1)
    assert.match(playerBMessages[0], /昵称：空记录玩家/)
    assert.match(playerBMessages[0], /胜率：暂无数据/)
    assert.doesNotMatch(playerB, /最近比赛：|【最近比赛】|【常用英雄】/)
    assert.match((await clientB.receive('player 1')).join('\n'), /昵称：测试玩家/)
    assert.match((await clientA.receive('rank')).join('\n'), /当前段位：测试段位 2/)
    await clientA.shouldReply('ranks', /测试玩家（SteamID3：1）：测试段位 2/)
    await clientA.shouldReply('matches', /【近期比赛】测试玩家｜最近 2 场/)
    await clientA.shouldReply('hero-stats', /【常用英雄】测试玩家/)
    await clientA.shouldReply('enemies', /【常遇对手】测试玩家/)
    await clientA.shouldReply('mates', /【常组队队友】测试玩家/)

    await clientC.shouldReply('player', /缺少玩家参数[\s\S]*尚未绑定 Steam 账户[\s\S]*绑定 玩家/)
    await clientC.shouldReply('ranks', /缺少玩家参数[\s\S]*尚未绑定 Steam 账户/)
    await clientD.shouldReply('bind 同名', /匹配到多个玩家[\s\S]*SteamID3：2/)
    await clientD.shouldReply('bind', /当前未绑定 Steam 账户/)

    await clientA.shouldReply('unbind', /已解除绑定[\s\S]*SteamID3：1/)
    await clientA.shouldReply('player', /尚未绑定 Steam 账户/)
    await clientA.shouldReply('unbind', /当前未绑定 Steam 账户/)
  })

  it('准星指令输出设置、分享码和 PNG 图片', async () => {
    crosshairRequests.length = 0

    const [decoded] = await client.receive('crosshair-decode DL.TEST')
    assert.ok(decoded)
    assert.match(decoded, /【准星设置】/)
    assert.match(decoded, /颜色：RGB\(255, 0, 0\)｜#FF0000/)
    assert.match(decoded, /准星点：大小 4｜不透明度 70%/)
    assert.match(decoded, /英雄专属：否/)
    assert.doesNotMatch(decoded, /"(dot_size|color_r)"\s*:/)
    assert.deepEqual(crosshairRequests.at(-1), {
      path: '/v1/crosshair/code/settings',
      params: { code: 'DL.TEST' },
    })

    const [encoded] = await client.receive('crosshair-encode dot_size=4 color_r=255 color_g=0 color_b=0 themed=on')
    assert.ok(encoded)
    assert.match(encoded, /【准星分享码】[\s\S]*DL\.TESTCODE/)
    assert.deepEqual(crosshairRequests.at(-1), {
      path: '/v1/crosshair/settings/code',
      params: {
        dot_size: '4',
        color_r: '255',
        color_g: '0',
        color_b: '0',
        themed: 'true',
      },
    })
    await client.shouldReply('crosshair-encode color_r=300', /必须在 0 到 255 之间/)
    await client.shouldReply('crosshair-encode unknown=1', /未知准星设置项/)
    await client.shouldReply('crosshair-decode BAD', /准星码无效/)

    const imageMessages = await client.receive('crosshair-image --height 1080 --scale 2 DL.TEST')
    const imageText = imageMessages.join('\n')
    assert.match(imageText, /【准星图片】屏幕高度 1080｜放大 2 倍/)
    assert.match(imageText, /<img[^>]+src="data:image\/png;base64,/)
    assert.deepEqual(crosshairRequests.at(-1), {
      path: '/v1/crosshair/code/image',
      params: { code: 'DL.TEST', screen_height: '1080', scale: '2' },
    })

    const previewMessages = await client.receive('crosshair-preview --height 720 --scale 1 dot_size=4 pip_gap=6')
    const previewText = previewMessages.join('\n')
    assert.match(previewText, /【准星预览】屏幕高度 720｜放大 1 倍/)
    assert.match(previewText, /<img[^>]+src="data:image\/png;base64,/)
    assert.deepEqual(crosshairRequests.at(-1), {
      path: '/v1/crosshair/settings/image',
      params: { dot_size: '4', pip_gap: '6', screen_height: '720', scale: '1' },
    })

    await client.shouldReply('crosshair-image --height 100 DL.TEST', /480 到 4320/)
    await client.shouldReply('crosshair-preview --scale 17 dot_size=4', /1 到 16/)
  })

  it('内置准星支持列表、完整分享码和编号引用，并复用本地缓存', async () => {
    const presetClient = app.mock.client('preset-user')
    crosshairRequests.length = 0

    const [list] = await presetClient.receive('crosshair-presets')
    assert.ok(list)
    assert.match(list, /【内置准星】/)
    for (const index of [1, 2, 3, 4]) assert.match(list, new RegExp(`内置准星 ${index}`))

    const detail = (await presetClient.receive('crosshair-presets 1')).join('\n')
    assert.match(detail, /【内置准星 1】/)
    assert.match(detail, /DL\.AQBXrRSyAQLDNAL7AQINAQWik5vGAgIEdHJ1ZQ/)
    assert.match(detail, /gFAgEw/)
    await presetClient.shouldReply('crosshair-presets 9', /未找到内置准星/)

    const requestsBefore = crosshairRequests.length
    await presetClient.shouldReply('crosshair-decode 1', /【准星设置】/)
    assert.equal(crosshairRequests.length, requestsBefore + 1)
    assert.equal(
      crosshairRequests.at(-1)?.params.code?.startsWith('DL.AQBXrRSyAQLDNAL7AQINAQWik5vGAgIEdHJ1ZQ'),
      true,
    )
    await presetClient.shouldReply('crosshair-decode 1', /【准星设置】/)
    assert.equal(crosshairRequests.length, requestsBefore + 1)

    await presetClient.shouldReply('crosshair-image 1', /【准星图片】内置准星 1｜屏幕高度 1080/)
    assert.equal(crosshairRequests.at(-1)?.params.code?.startsWith('DL.AQBXrRSyAQLDNAL7AQINAQWik5vGAgIEdHJ1ZQ'), true)
  })

  it('准星每周调用额度按用户限制且管理员豁免', async () => {
    crosshairRequests.length = 0
    const quotaApp = await startApp({ crosshairWeeklyLimit: 5, roomAdmins: ['quota-admin'] })
    try {
      const user = quotaApp.mock.client('quota-user')
      for (let i = 0; i < 5; i += 1) {
        await user.shouldReply('crosshair-encode dot_size=4', /【准星分享码】/)
      }
      assert.equal(crosshairRequests.length, 1)
      await user.shouldReply('crosshair-encode dot_size=4', /本周准星调用次数已用完（5\/5）[\s\S]*北京时间/)
      await user.shouldReply('crosshair-presets', /【内置准星】/)

      const admin = quotaApp.mock.client('quota-admin')
      for (let i = 0; i < 6; i += 1) {
        await admin.shouldReply('crosshair-encode dot_size=4', /【准星分享码】/)
      }
      assert.equal(crosshairRequests.length, 1)
      const [blocked] = await user.receive('crosshair-decode 1')
      assert.match(blocked, /本周准星调用次数已用完/)
    } finally {
      await quotaApp.stop()
    }
  })

  it('自定义房间支持创建、查询、准备、开始和离开', async () => {
    roomSeq = 0
    roomRequests.length = 0
    const roomClient = app.mock.client('room-user-a')
    const otherClient = app.mock.client('room-user-b')
    const unboundClient = app.mock.client('room-user-c')
    await roomClient.shouldReply('bind 1', /已完成绑定/)
    await otherClient.shouldReply('bind 2', /已完成绑定/)

    await unboundClient.shouldReply('room-create', /请先绑定 Steam 账户/)

    await roomClient.shouldReply(
      'room-create --region 新加坡 --mode street_brawl --min-roster 8 --public --random-lanes',
      /【自定义房间】房间码 CODE1[\s\S]*状态：等待玩家[\s\S]*地区：新加坡（singapore）[\s\S]*模式：街头乱斗（street_brawl）[\s\S]*最低人数：8 人[\s\S]*公开房间：是[\s\S]*随机分路：是[\s\S]*有效期：15 分钟[\s\S]*使用步骤：[\s\S]*开始比赛 CODE1[\s\S]*房间信息 CODE1/,
    )
    assert.equal(roomRequests.length, 1)
    assert.equal(roomRequests[0].method, 'POST')
    assert.equal(roomRequests[0].path, '/v1/matches/custom/create')
    assert.deepEqual(roomRequests[0].body, {
      server_region: 'singapore',
      game_mode: 'street_brawl',
      min_roster_size: 8,
      is_publicly_visible: true,
      randomize_lanes: true,
    })
    const createBody = roomRequests[0].body as Record<string, unknown>
    assert.equal('callback_url' in createBody, false)
    assert.equal('callback_secret' in createBody, false)
    assert.equal('cheats_enabled' in createBody, false)
    assert.equal('disable_auto_ready' in createBody, false)
    const storedRooms = await app.database.get('deadlock_room', { ownerKey: 'mock:room-user-a' })
    assert.equal(storedRooms[0].gameMode, 'street_brawl')
    assert.equal(storedRooms[0].minRosterSize, 8)
    assert.equal(storedRooms[0].isPubliclyVisible, true)
    assert.equal(storedRooms[0].randomizeLanes, true)

    await roomClient.shouldReply(
      'room-info',
      /【自定义房间】房间码 CODE1[\s\S]*状态：等待玩家[\s\S]*地区：新加坡（singapore）[\s\S]*模式：街头乱斗（street_brawl）[\s\S]*最低人数：8 人[\s\S]*公开房间：是[\s\S]*随机分路：是[\s\S]*操作示例：[\s\S]*准备 CODE1[\s\S]*开始比赛 CODE1[\s\S]*关闭房间 CODE1/,
    )
    await roomClient.shouldReply('room-ready', /【自定义房间】已准备[\s\S]*房间码 CODE1/)
    assert.deepEqual(
      { method: roomRequests.at(-1)?.method, path: roomRequests.at(-1)?.path },
      { method: 'POST', path: '/v1/matches/custom/1001/ready' },
    )
    await roomClient.shouldReply('room-unready', /【自定义房间】已取消准备/)
    assert.equal(roomRequests.at(-1)?.path, '/v1/matches/custom/1001/unready')
    await roomClient.shouldReply('room-start', /【自定义房间】已开始比赛[\s\S]*对局 ID：555/)
    assert.equal(roomRequests.some(request => request.path === '/v1/matches/custom/1001/start'), true)
    assert.equal(roomRequests.some(request => request.path === '/v1/matches/custom/1001/match-id'), true)
    await roomClient.shouldReply('room-info', /状态：已开始[\s\S]*对局 ID：555/)

    await otherClient.shouldReply(
      'room-info',
      /当前没有自定义房间记录[\s\S]*创建示例：[\s\S]*创建房间 --region 新加坡 --mode normal --min-roster 8/,
    )
    await otherClient.shouldReply('room-ready CODE1', /未找到当前账号名下的房间/)

    await roomClient.shouldReply('room-leave', /【自定义房间】已离开房间[\s\S]*房间码 CODE1/)
    assert.equal(roomRequests.at(-1)?.path, '/v1/matches/custom/1001/leave')
    await roomClient.shouldReply('room-info', /【我的自定义房间】共 1 个[\s\S]*房间码 CODE1｜已关闭/)
  })

  it('live-url 和 live-publish 支持比赛 ID 与自定义房间', async () => {
    roomSeq = 0
    roomRequests.length = 0
    liveRequests.length = 0
    const liveClient = app.mock.client('live-user')
    await liveClient.shouldReply('bind 1', /已完成绑定/)
    await liveClient.shouldReply('room-create', /房间码 CODE1/)
    await liveClient.shouldReply('room-start', /对局 ID：555/)

    const [byId] = await liveClient.receive('live-url 555')
    assert.match(byId, /【比赛直播】/)
    assert.match(byId, /比赛 ID：555/)
    assert.match(byId, /直播地址：https:\/\/live\.example\/555/)
    assert.match(byId, /大厅 ID：1001/)
    assert.deepEqual(liveRequests.at(-1), { method: 'GET', path: '/v1/matches/555/live/url' })

    const byRoom = (await liveClient.receive('live-url CODE1')).join('\n')
    assert.match(byRoom, /比赛 ID：555/)
    assert.deepEqual(liveRequests.at(-1), { method: 'GET', path: '/v1/matches/555/live/url' })
    const byLatestRoom = (await liveClient.receive('live-url')).join('\n')
    assert.match(byLatestRoom, /直播地址：https:\/\/live\.example\/555/)

    await liveClient.shouldReply('live-url 999', /暂无可用直播地址/)
    await liveClient.shouldReply('live-url 500', /获取比赛直播地址失败/)
    await liveClient.shouldReply('live-url ABC999', /未找到当前账号名下的房间/)

    await liveClient.shouldReply(
      'live-publish https://live.example/555 555',
      /【比赛直播】已上报直播地址[\s\S]*比赛 ID：555[\s\S]*记录保留 1 小时/,
    )
    assert.deepEqual(liveRequests.at(-1), {
      method: 'POST',
      path: '/v1/matches/live/urls',
      body: [{ match_id: 555, broadcast_url: 'https://live.example/555' }],
    })

    await liveClient.shouldReply(
      'live-publish https://live.example/room CODE1',
      /已上报直播地址[\s\S]*大厅 ID：1001/,
    )
    assert.deepEqual(liveRequests.at(-1), {
      method: 'POST',
      path: '/v1/matches/live/urls',
      body: [{ match_id: 555, broadcast_url: 'https://live.example/room', lobby_id: 1001 }],
    })
    const beforeInvalid = liveRequests.length
    await liveClient.shouldReply('live-publish ftp://example.com/live 555', /仅支持 http:\/\/ 或 https:\/\//)
    await liveClient.shouldReply('live-publish not-a-url 555', /直播地址格式无效/)
    assert.equal(liveRequests.length, beforeInvalid)
  })

  it('自定义比赛结束后自动在频道输出结果并 @ 创建者', async () => {
    roomSeq = 0
    roomRequests.length = 0
    liveRequests.length = 0
    match555Finished = false
    const resultApp = await startApp({ roomResultPollInterval: 100 })
    try {
      const groupClient = resultApp.mock.client('result-owner', 'room-result-group')
      const mention = h.at(resultApp.bots[0].selfId).toString()
      await groupClient.shouldReply(`${mention} bind 1`, /已完成绑定/)
      await groupClient.shouldReply(`${mention} room-create`, /房间码 CODE1/)
      await groupClient.shouldReply(`${mention} room-start`, /对局 ID：555/)
      const stored = await resultApp.database.get('deadlock_room', { ownerKey: 'mock:result-owner' })
      assert.equal(stored.length, 1)
      assert.equal(stored[0].channelId, 'room-result-group')
      assert.equal(stored[0].ownerUserId, 'result-owner')
      assert.equal(stored[0].isDirect, false)

      const bot = resultApp.bots[0]
      const originalSend = bot.sendMessage.bind(bot)
      const sent: Array<{ channelId: string; content: string; guildId?: string }> = []
      bot.sendMessage = (async (channelId: string, content: any, guildId?: string, options?: any) => {
        if (channelId === 'room-result-group') {
          sent.push({ channelId, content: h.normalize(content).join(''), guildId })
          return ['mock-result-message']
        }
        return originalSend(channelId, content, guildId, options)
      }) as any

      match555Finished = true
      const deadline = Date.now() + 3000
      while (!sent.length && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      assert.equal(sent.length, 1)
      assert.equal(sent[0].channelId, 'room-result-group')
      assert.match(sent[0].content, /<at id="result-owner"\s*\/?>/)
      assert.match(sent[0].content, /【自定义比赛结果】房间码 CODE1/)
      assert.match(sent[0].content, /对局 ID：555/)
      assert.match(sent[0].content, /获胜队伍：队伍 1/)
      assert.match(sent[0].content, /队伍 1（胜利）：/)
      assert.match(sent[0].content, /测试玩家（SteamID3：1）｜测试英雄｜KDA 5\/4\/2/)
      assert.match(sent[0].content, /空记录玩家（SteamID3：2）｜测试对手｜KDA 8\/2\/5/)

      await new Promise(resolve => setTimeout(resolve, 300))
      assert.equal(sent.length, 1)
      const finishedRows = await resultApp.database.get('deadlock_room', { ownerKey: 'mock:result-owner' })
      assert.equal(finishedRows[0].status, 'finished')

      bot.sendMessage = originalSend
      await groupClient.shouldReply(`${mention} room-info CODE1`, /状态：已结束[\s\S]*对局 ID：555[\s\S]*结果已自动发送/)
    } finally {
      match555Finished = false
      await resultApp.stop()
    }
  })

  it('约战发送未返回消息 ID 时保留待推送状态', async () => {
    roomSeq = 0
    match555Finished = false
    const resultApp = await startApp({ roomResultPollInterval: 100 })
    try {
      const bot = resultApp.bots[0]
      const mention = h.at(bot.selfId).toString()
      const group = resultApp.mock.client('unconfirmed-owner', 'unconfirmed-room-group')
      await group.shouldReply(`${mention} bind 1`, /已完成绑定/)
      await group.shouldReply(`${mention} room-create`, /房间码 CODE1/)
      await group.shouldReply(`${mention} room-start`, /对局 ID：555/)

      let attempted = false
      const originalSend = bot.sendMessage.bind(bot)
      bot.sendMessage = async (...args) => {
        if (args[0] !== 'unconfirmed-room-group') return originalSend(...args)
        attempted = true
        return []
      }
      match555Finished = true
      const deadline = Date.now() + 3000
      while (!attempted && Date.now() < deadline) {
        await new Promise(resolve => setTimeout(resolve, 50))
      }
      assert.equal(attempted, true)
      const [room] = await resultApp.database.get('deadlock_room', { ownerKey: 'mock:unconfirmed-owner' })
      assert.equal(room.status, 'started')
    } finally {
      match555Finished = false
      await resultApp.stop()
    }
  })

  it('自定义房间执行限额、冷却、过期和管理员白名单', async () => {
    roomSeq = 0
    roomRequests.length = 0
    const limitApp = await startApp({
      roomMaxActive: 1,
      roomCreateCooldown: 60000,
      roomAdmins: ['mock:room-admin', 'room-admin-2'],
    })
    try {
      const normal = limitApp.mock.client('limit-user')
      await normal.shouldReply('bind 1', /已完成绑定/)
      await normal.shouldReply('room-create', /房间码 CODE1/)
      await normal.shouldReply('room-create', /已有进行中的自定义房间[\s\S]*CODE1/)
      await normal.shouldReply('room-leave CODE1', /已离开房间/)
      await normal.shouldReply('room-create', /冷却中/)

      const admin = limitApp.mock.client('room-admin')
      await admin.shouldReply('room-create', /房间码 CODE2/)
      await admin.shouldReply('room-create', /房间码 CODE3/)
      const adminInfo = (await admin.receive('room-info')).join('\n')
      assert.match(adminInfo, /【我的自定义房间】共 2 个/)
      assert.match(adminInfo, /CODE2/)
      assert.match(adminInfo, /CODE3/)
      const admin2 = limitApp.mock.client('room-admin-2')
      await admin2.shouldReply('room-create', /房间码 CODE4/)

      const expireUser = limitApp.mock.client('expire-user')
      await expireUser.shouldReply('bind 1', /已完成绑定/)
      await expireUser.shouldReply('room-create', /房间码 CODE5/)
      const rows = await limitApp.database.get('deadlock_room', { ownerKey: 'mock:expire-user' })
      assert.equal(rows.length, 1)
      await limitApp.database.upsert('deadlock_room', [{
        ...rows[0],
        createdAt: new Date(Date.now() - 3600000),
        updatedAt: new Date(Date.now() - 3600000),
        expiresAt: new Date(Date.now() - 60000),
      }])
      await expireUser.shouldReply('room-info', /已过期/)
      await expireUser.shouldReply('room-ready CODE5', /已过期[\s\S]*无法继续操作/)
    } finally {
      await limitApp.stop()
    }
  })
})
