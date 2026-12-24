import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { Context } from 'koishi'
import { DeadlockApiError, DeadlockClient, UserInputError, parseAccountId } from '../src/api'
import { Config } from '../src/config'
import { DeadlockStorage } from '../src/database'
import { Hero, MatchMetadata } from '../src/types'
import { replayMessage } from '../src/replay'
import { christmasReport } from '../src/christmas'

const config: Config = {
  apiKey: 'unit-test-key',
  baseUrl: 'https://api.deadlock-api.test',
  language: 'schinese',
  timeout: 1000,
  defaultMatchCount: 5,
  maxMatchCount: 10,
  assetCacheTtl: 60000,
  maxMessageLength: 400,
}

type Handler = (path: string, params?: Record<string, unknown>, body?: unknown, options?: Record<string, unknown>) => unknown

function createContext(handler: Handler) {
  const assets = new Map<string, { key: string; data: unknown; updatedAt: Date }>()
  const matches = new Map<string, { matchId: string; data: MatchMetadata; updatedAt: Date }>()
  const snapshots = new Map<string, Record<string, any>>()
  const bindings = new Map<string, Record<string, any>>()
  const rooms = new Map<string, Record<string, any>>()
  const crosshair = new Map<string, Record<string, any>>()
  const crosshairUsage = new Map<string, Record<string, any>>()
  const requests: Array<{
    method: string
    path: string
    params?: Record<string, unknown>
    body?: unknown
    options?: Record<string, unknown>
  }> = []
  let httpOptions: Record<string, unknown> = {}

  const ctx = {
    http: {
      extend(options: Record<string, unknown>) {
        httpOptions = options
        return {
          async get(path: string, options: { params?: Record<string, unknown> } = {}) {
            requests.push({ method: 'GET', path, params: options.params, options })
            return handler(path, options.params, undefined, options)
          },
          async post(path: string, body?: unknown) {
            requests.push({ method: 'POST', path, body })
            return handler(path, undefined, body)
          },
        }
      },
    },
    model: { extend() {} },
    database: {
      async get(table: string, query: string[] | Record<string, unknown>) {
        if (table === 'deadlock_asset') {
          return (query as string[]).map(key => assets.get(key)).filter(Boolean)
        }
        if (table === 'deadlock_snapshot') {
          return (query as string[]).map(key => snapshots.get(key)).filter(Boolean)
        }
        if (table === 'deadlock_binding') {
          return (query as string[]).map(key => bindings.get(key)).filter(Boolean)
        }
        if (table === 'deadlock_room') {
          if (Array.isArray(query)) return query.map(id => rooms.get(id)).filter(Boolean)
          return [...rooms.values()].filter(row =>
            Object.entries(query).every(([key, value]) => row[key] === value),
          )
        }
        if (table === 'deadlock_crosshair') {
          return (query as string[]).map(key => crosshair.get(key)).filter(Boolean)
        }
        if (table === 'deadlock_crosshair_usage') {
          return (query as string[]).map(key => crosshairUsage.get(key)).filter(Boolean)
        }
        if (table === 'deadlock_match') return (query as string[]).map(id => matches.get(id)).filter(Boolean)
        return (query as string[]).map(key => matches.get(key)).filter(Boolean)
      },
      async upsert(table: string, rows: Array<Record<string, any>>) {
        for (const row of rows) {
          if (table === 'deadlock_asset') assets.set(row.key, row as never)
          else if (table === 'deadlock_snapshot') snapshots.set(row.key, row)
          else if (table === 'deadlock_binding') bindings.set(row.key, row)
          else if (table === 'deadlock_room') rooms.set(row.id, row)
          else if (table === 'deadlock_crosshair') crosshair.set(row.key, row)
          else if (table === 'deadlock_crosshair_usage') crosshairUsage.set(row.key, row)
          else matches.set(row.matchId, row as never)
        }
      },
      async remove(table: string, keys: string[]) {
        if (table === 'deadlock_binding') {
          for (const key of keys) bindings.delete(key)
        }
      },
    },
    logger: { debug() {}, info() {}, warn() {} },
  } as unknown as Context

  return {
    ctx,
    assets,
    matches,
    snapshots,
    bindings,
    rooms,
    crosshair,
    crosshairUsage,
    requests,
    httpOptions: () => httpOptions,
  }
}

describe('Deadlock API', () => {
  it('物品按 API 数据刷新并复用缓存，缺少翻译才使用本地图鉴', async () => {
    let now = Date.now()
    const harness = createContext((path, params) => {
      assert.equal(path, '/v1/assets/items/by-type/upgrade')
      assert.equal(params?.language, 'schinese')
      return [{
        type: 'upgrade', id: 382309054, name: '测试拉炮', item_slot_type: 'spirit',
        image: 'https://assets-bucket.deadlock-api.com/items/seasonal/christmas/cracker.png',
        item_tier: 3, is_active_item: true, cost: 3200,
      }, { type: 'upgrade', id: 1998374645, name: 'upgrade_x', item_slot_type: 'spirit', item_tier: 1 }]
    })
    const client = new DeadlockClient(harness.ctx, config, { now: () => now })
    const items = await client.getItems()
    assert.equal(items.gear[1998374645].name, '秘术爆发')
    assert.ok(items.gear[382309054].tile != null)
    const result = christmasReport('元灵 主动 3200', items)
    assert.ok(typeof result !== 'string' && result.text.includes('测试拉炮'))
    now += 120000
    await client.getItems()
    assert.equal(harness.requests.length, 1)
    now += 3600000
    await client.getItems()
    assert.equal(harness.requests.length, 2)
  })

  it('回放仅检查对应比赛的 Valve 下载地址，区分失效、成功和请求超时', async () => {
    const record = { match_id: 99, demo_url: 'http://replay185.valve.net/1422450/99_123.dem.bz2' }
    const success = await replayMessage('99', record, async (url, init) => {
      assert.equal(url, record.demo_url)
      assert.equal(init?.method, 'HEAD')
      assert.equal(init?.redirect, 'manual')
      return new Response(null, { status: 200 })
    })
    assert.ok(success.endsWith(record.demo_url) && !success.includes('无法验证'))
    assert.match(await replayMessage('99', record, async () => new Response(null, { status: 404 })), /已失效/)
    assert.match(await replayMessage('99', record, async () => { throw Error('timeout') }), /无法验证/)
    assert.match(await replayMessage('98', record), /不符/)
    assert.match(await replayMessage('99', { ...record, demo_url: 'https://example.com/a' }), /异常/)
  })

  it('转换 SteamID3、SteamID64、SteamID3 括号格式和 Steam 社区个人资料链接', () => {
    assert.equal(parseAccountId('123'), 123)
    assert.equal(parseAccountId('[U:1:123]'), 123)
    assert.equal(parseAccountId((76561197960265728n + 123n).toString()), 123)
    assert.equal(parseAccountId('https://steamcommunity.com/profiles/76561199865911192/'), Number(76561199865911192n - 76561197960265728n))
    const profileId = 76561197960265728n + 123n
    assert.equal(parseAccountId(`https://steamcommunity.com/profiles/${profileId}/`), 123)
    assert.equal(parseAccountId(`http://www.steamcommunity.com/profiles/${profileId}`), 123)
    assert.equal(parseAccountId(`steamcommunity.com/profiles/${profileId}/home/?xml=1`), 123)
    assert.equal(parseAccountId('https://steamcommunity.com/id/custom-name/'), undefined)
    assert.equal(parseAccountId('玩家昵称'), undefined)
    assert.throws(() => parseAccountId('999999999999999999999'), UserInputError)
  })

  it('使用独立的 UApi 凭据请求 SteamID64，头像下载不携带凭据并共享缓存', async () => {
    const harness = createContext(() => { throw new Error('不应调用 Deadlock API') })
    const baseDir = mkdtempSync(join(tmpdir(), 'deadlock-avatar-test-'))
    Object.assign(harness.ctx, { baseDir })
    const avatar = 'https://avatars.steamstatic.com/' + 'a'.repeat(40) + '_full.jpg'
    const jpeg = Buffer.alloc(48)
    jpeg.writeUInt16BE(0xffd8, 0)
    jpeg.writeUInt16BE(0xffd9, jpeg.length - 2)
    const requests: { url: string; params?: any; headers?: any }[] = []
    let offline = false
    harness.ctx.http.get = (async (url: string, options: any) => {
      requests.push({ url, ...options })
      if (offline) throw new Error('UApi 临时不可用')
      if (url === avatar) return Uint8Array.from(jpeg).buffer
      if (options.params.steamid.endsWith('30')) return { avatarfull: 'https://example.org/untrusted.jpg' }
      return { avatarfull: avatar }
    }) as typeof harness.ctx.http.get
    const disabled = new DeadlockClient(harness.ctx, config)
    const client = new DeadlockClient(harness.ctx, { ...config, uapiKey: 'avatar-key' })
    try {
      assert.equal(await disabled.getSteamAvatar(1), undefined)
      const [first, second] = await Promise.all([client.getSteamAvatar(1), client.getSteamAvatar(1)])
      assert.deepEqual(first, jpeg)
      assert.deepEqual(second, first)
      assert.equal(requests.length, 2)
      assert.equal(requests[0].url, 'https://uapis.cn/api/v1/game/steam/summary')
      assert.deepEqual(requests[0].params, { steamid: '76561197960265729' })
      assert.deepEqual(requests[0].headers, { Authorization: 'Bearer avatar-key' })
      assert.equal(requests[1].headers, undefined)
      assert.equal(await client.getSteamAvatar(2), undefined)
      assert.equal(requests.length, 3)
      const filename = join(baseDir, 'data', 'deadlock-cache', 'steam-avatars', '76561197960265729.jpg')
      assert.deepEqual(readFileSync(filename), jpeg)

      const restarted = new DeadlockClient(harness.ctx, config)
      assert.deepEqual(await restarted.getSteamAvatar(1), jpeg)
      assert.equal(requests.length, 3)
      restarted.dispose()

      const expired = new Date(Date.now() - 31 * 24 * 60 * 60 * 1000)
      utimesSync(filename, expired, expired)
      offline = true
      const refresh = new DeadlockClient(harness.ctx, { ...config, uapiKey: 'avatar-key' })
      assert.deepEqual(await refresh.getSteamAvatar(1), jpeg)
      assert.deepEqual(await refresh.getSteamAvatar(1), jpeg)
      assert.equal(requests.length, 4)
      refresh.dispose()
    } finally {
      disabled.dispose()
      client.dispose()
      rmSync(baseDir, { recursive: true, force: true })
    }
  })

  it('通过 X-API-KEY 发送密钥并构造段位请求', async () => {
    const harness = createContext(path => path.endsWith('/rank') ? { rank: 6, subrank: 2, badge: 62 } : [])
    const client = new DeadlockClient(harness.ctx, config)
    assert.deepEqual(await client.getRank(123), { rank: 6, subrank: 2, badge: 62 })
    assert.deepEqual((harness.httpOptions().headers as Record<string, string>)['X-API-KEY'], 'unit-test-key')
    assert.equal(harness.requests[0].path, '/v1/players/123/rank')
  })

  it('英雄资产在内存及数据库命中时不重复请求', async () => {
    const heroes: Hero[] = [{ id: 1, name: '测试英雄', class_name: 'hero_test' }]
    let calls = 0
    const harness = createContext(() => {
      calls += 1
      return heroes
    })
    const first = new DeadlockClient(harness.ctx, config)
    await first.getHeroes()
    await first.getHeroes()
    assert.equal(calls, 1)
    assert.equal(harness.assets.has('heroes:schinese'), true)

    const second = new DeadlockClient(harness.ctx, config)
    assert.deepEqual(await second.getHeroes(), heroes)
    assert.equal(calls, 1)
  })

  it('数据库资产命中时沿用原绝对过期时间', async () => {
    const heroes: Hero[] = [{ id: 2, name: '缓存英雄', class_name: 'hero_cached' }]
    const updatedAt = new Date(Date.now() - 30000)
    const harness = createContext(() => {
      throw new Error('未过期的缓存不应请求 API')
    })
    harness.assets.set('heroes:schinese', { key: 'heroes:schinese', data: heroes, updatedAt })
    const client = new DeadlockClient(harness.ctx, config)
    assert.deepEqual(await client.getHeroes(), heroes)
    assert.equal((client as any).heroes.expiresAt, updatedAt.getTime() + config.assetCacheTtl)
    assert.equal(harness.requests.length, 0)
  })

  it('数据库资产过期后重新请求 API', async () => {
    const fresh: Hero[] = [{ id: 3, name: '新英雄', class_name: 'hero_fresh' }]
    let calls = 0
    const harness = createContext(() => {
      calls += 1
      return fresh
    })
    harness.assets.set('heroes:schinese', {
      key: 'heroes:schinese',
      data: [{ id: 2, name: '旧英雄', class_name: 'hero_old' }],
      updatedAt: new Date(Date.now() - 70000),
    })
    assert.deepEqual(await new DeadlockClient(harness.ctx, config).getHeroes(), fresh)
    assert.equal(calls, 1)
  })

  it('完整比赛元数据写入数据库后可跨插件实例复用', async () => {
    let calls = 0
    const metadata: MatchMetadata = { match_info: { match_id: 99, players: [{ account_id: 1 }] } }
    const harness = createContext(() => {
      calls += 1
      return metadata
    })
    await new DeadlockClient(harness.ctx, config).getMatchMetadata('99')
    assert.deepEqual(await new DeadlockClient(harness.ctx, config).getMatchMetadata('99'), metadata)
    assert.equal(calls, 1)
  })

  it('不完整的比赛元数据不会被永久缓存', async () => {
    let calls = 0
    const metadata: MatchMetadata = { match_info: { match_id: 99, players: [] } }
    const harness = createContext(() => {
      calls += 1
      return metadata
    })
    await new DeadlockClient(harness.ctx, config).getMatchMetadata('99')
    await new DeadlockClient(harness.ctx, config).getMatchMetadata('99')
    assert.equal(calls, 2)
    assert.equal(harness.matches.size, 0)
  })

  it('将 429 和 Retry-After 转成简洁错误', async () => {
    const harness = createContext(() => {
      throw { response: { status: 429, headers: { get: (name: string) => name === 'retry-after' ? '7' : null } } }
    })
    const client = new DeadlockClient(harness.ctx, config)
    await assert.rejects(client.getRank(1), (error: unknown) => {
      assert.ok(error instanceof DeadlockApiError)
      assert.match(error.message, /7 秒/)
      return true
    })
  })

  it('昵称重名时返回候选而不是任意选择', async () => {
    const profiles = [
      { account_id: 1, personaname: '同名' },
      { account_id: 2, personaname: '同名' },
    ]
    const harness = createContext(() => profiles)
    const result = await new DeadlockClient(harness.ctx, config).resolvePlayer('同名')
    assert.equal(result.status, 'ambiguous')
    if (result.status === 'ambiguous') assert.equal(result.candidates.length, 2)
  })

  it('请求层拒绝未在开放策略中登记的接口', async () => {
    const harness = createContext(() => [])
    const client = new DeadlockClient(harness.ctx, config)
    await assert.rejects((client as any).request('X1'), /未在开放策略中登记/)
    await assert.rejects((client as any).request('H7'), /未在开放策略中登记/)
    await assert.rejects((client as any).request('N2'), /未在开放策略中登记/)
    assert.equal(harness.requests.length, 0)
  })

  it('R2 批量段位合并并发、缓存结果并限制最多 5 人', async () => {
    const rows = [
      { account_id: 2, rank: 6, subrank: 1, badge: 61 },
      { account_id: 1, rank: 5, subrank: 3, badge: 53 },
    ]
    const harness = createContext(() => rows)
    const client = new DeadlockClient(harness.ctx, config)
    const [first, second] = await Promise.all([client.getRanksBatch([2, 1]), client.getRanksBatch([1, 2])])
    assert.equal(harness.requests.length, 1)
    assert.equal(harness.requests[0].path, '/v1/players/rank')
    assert.deepEqual(harness.requests[0].params, { account_ids: '1,2' })
    assert.equal(first[0].account_id, 2)
    assert.equal(second[1].account_id, 1)
    await assert.rejects(client.getRanksBatch([1, 2, 3, 4, 5, 6]), UserInputError)
  })

  it('R1 英雄统计写入数据库快照并带更新时间', async () => {
    const stats = [{ account_id: 1, hero_id: 1, matches_played: 10, wins: 5, kills: 30, deaths: 10, assists: 20 }]
    let calls = 0
    const harness = createContext(() => {
      calls += 1
      return stats
    })
    const first = new DeadlockClient(harness.ctx, config)
    const result = await first.getHeroStats(1)
    const again = await first.getHeroStats(1)
    assert.equal(calls, 1)
    assert.equal(result.stale, false)
    assert.ok(result.updatedAt instanceof Date)
    assert.deepEqual(again.data, stats)
    assert.equal(harness.snapshots.has('hero-stats:1'), true)

    const second = new DeadlockClient(harness.ctx, config)
    assert.deepEqual((await second.getHeroStats(1)).data, stats)
    assert.equal(calls, 1)
  })

  it('排行榜首次请求后写入每日快照，插件重启同日仍读数据库', async () => {
    const leaderboard = { entries: [{ rank: 1, account_name: '玩家', top_hero_ids: [1], possible_account_ids: [1] }] }
    let calls = 0
    const harness = createContext(() => {
      calls += 1
      return leaderboard
    })
    const first = new DeadlockClient(harness.ctx, config)
    const result = await first.getLeaderboard('Asia')
    await first.getLeaderboard('Asia')
    assert.equal(calls, 1)
    assert.equal(result.stale, false)
    assert.deepEqual(result.data, leaderboard)
    assert.equal(harness.requests[0].path, '/v1/leaderboard/Asia')
    assert.equal(harness.snapshots.has('leaderboard:Asia'), true)

    const second = new DeadlockClient(harness.ctx, config)
    const cached = await second.getLeaderboard('Asia')
    assert.equal(calls, 1)
    assert.equal(cached.stale, false)
    assert.deepEqual(cached.data, leaderboard)
  })

  it('动态查询重启后复用落库缓存，过期后合并刷新请求', async () => {
    let calls = 0
    const harness = createContext(path => {
      calls += 1
      if (path.endsWith('/match-history')) return []
      return [{ account_id: 1, personaname: '玩家', realname: '私人资料' }]
    })
    let now = Date.now()
    const first = new DeadlockClient(harness.ctx, config, { now: () => now })
    await first.getRank(1)
    await first.getRanksBatch([1, 2])
    await first.getMatchHistory(1)
    await first.getMatchHistory(1)
    await first.getProfiles([1])
    await first.getProfiles([1])
    await first.searchPlayers('player')
    await first.searchPlayers('player')
    assert.equal(calls, 5)
    first.dispose()

    const second = new DeadlockClient(harness.ctx, config, { now: () => now })
    await second.getRank(1)
    await second.getRanksBatch([2, 1])
    await second.getMatchHistory(1)
    await second.getProfiles([1])
    await second.searchPlayers('player')
    assert.equal(calls, 5)
    assert.equal(harness.snapshots.size, 5)
    for (const snapshot of harness.snapshots.values()) {
      if (/^query:(profiles|search):/.test(snapshot.key)) {
        assert.equal('realname' in snapshot.data[0], false)
      }
    }

    now += 60_000
    await Promise.all([second.getMatchHistory(1), second.getMatchHistory(1)])
    await second.getProfiles([1])
    assert.equal(calls, 6)
    second.dispose()
  })

  it('准星接口构造正确参数并校验 PNG 图片', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    let decodeParams: Record<string, unknown> | undefined
    let encodeParams: Record<string, unknown> | undefined
    let imageParams: Record<string, unknown> | undefined
    let settingsImageParams: Record<string, unknown> | undefined
    const harness = createContext((path, params) => {
      if (path === '/v1/crosshair/code/settings') {
        decodeParams = params
        return { color_r: 255, color_g: 0, color_b: 0, dot_size: 4 }
      }
      if (path === '/v1/crosshair/settings/code') {
        encodeParams = params
        return { code: 'DL.TEST' }
      }
      if (path === '/v1/crosshair/code/image') {
        imageParams = params
        return png
      }
      if (path === '/v1/crosshair/settings/image') {
        settingsImageParams = params
        return png
      }
      return {}
    })
    const client = new DeadlockClient(harness.ctx, config)
    const settings = await client.decodeCrosshairCode('DL.CODE')
    assert.equal(settings.dot_size, 4)
    assert.deepEqual(decodeParams, { code: 'DL.CODE' })

    const code = await client.encodeCrosshairSettings({ dot_size: 4, themed: true, color_r: 255 })
    assert.equal(code, 'DL.TEST')
    assert.deepEqual(encodeParams, { dot_size: 4, themed: true, color_r: 255 })

    const image = await client.getCrosshairImage('DL.CODE', { screenHeight: 1440, scale: 4 })
    assert.equal(Buffer.compare(image, png), 0)
    assert.deepEqual(imageParams, { code: 'DL.CODE', screen_height: 1440, scale: 4 })
    assert.equal(harness.requests[2].options?.responseType, 'arraybuffer')

    const preview = await client.getCrosshairSettingsImage({ dot_size: 6 }, { scale: 2 })
    assert.equal(Buffer.compare(preview, png), 0)
    assert.deepEqual(settingsImageParams, { dot_size: 6, screen_height: 1080, scale: 2 })
  })

  it('准星接口映射 400 错误并拒绝非 PNG 数据', async () => {
    const badCode = createContext(() => {
      throw { response: { status: 400 } }
    })
    await assert.rejects(new DeadlockClient(badCode.ctx, config).decodeCrosshairCode('BAD'), UserInputError)
    await assert.rejects(new DeadlockClient(badCode.ctx, config).getCrosshairImage('BAD'), /准星码无效/)

    const notPng = createContext(() => Buffer.from('not png data'))
    await assert.rejects(new DeadlockClient(notPng.ctx, config).getCrosshairImage('DL.CODE'), /无效的图片数据/)
  })

  it('准星结果写入本地缓存后相同请求不再访问 API', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3])
    const harness = createContext(path => {
      if (path === '/v1/crosshair/code/settings') return { color_r: 1, dot_size: 4 }
      if (path === '/v1/crosshair/settings/code') return { code: 'DL.CACHED' }
      if (path === '/v1/crosshair/code/image' || path === '/v1/crosshair/settings/image') return png
      return {}
    })
    const client = new DeadlockClient(harness.ctx, config)

    const firstSettings = await client.decodeCrosshairCode('DL.CODE')
    const secondSettings = await client.decodeCrosshairCode('DL.CODE')
    assert.deepEqual(secondSettings, firstSettings)
    assert.equal(harness.requests.filter(request => request.path === '/v1/crosshair/code/settings').length, 1)

    const firstCode = await client.encodeCrosshairSettings({ dot_size: 4, color_r: 255 })
    const secondCode = await client.encodeCrosshairSettings({ color_r: 255, dot_size: 4 })
    assert.equal(firstCode, 'DL.CACHED')
    assert.equal(secondCode, 'DL.CACHED')
    assert.equal(harness.requests.filter(request => request.path === '/v1/crosshair/settings/code').length, 1)

    const firstImage = await client.getCrosshairImage('DL.CODE', { screenHeight: 1080, scale: 2 })
    const secondImage = await client.getCrosshairImage('DL.CODE', { screenHeight: 1080, scale: 2 })
    assert.equal(Buffer.compare(firstImage, png), 0)
    assert.equal(Buffer.compare(secondImage, png), 0)
    assert.equal(harness.requests.filter(request => request.path === '/v1/crosshair/code/image').length, 1)
    await client.getCrosshairImage('DL.CODE', { screenHeight: 720, scale: 2 })
    assert.equal(harness.requests.filter(request => request.path === '/v1/crosshair/code/image').length, 2)

    await client.getCrosshairSettingsImage({ dot_size: 4 })
    await client.getCrosshairSettingsImage({ dot_size: 4 })
    assert.equal(harness.requests.filter(request => request.path === '/v1/crosshair/settings/image').length, 1)
    assert.equal(harness.crosshair.size, 5)
  })

  it('自定义房间客户端只发送白名单字段并构造房间接口', async () => {
    const harness = createContext((path) => {
      if (path === '/v1/matches/custom/create') {
        return { party_id: '1001', party_code: 'ABC123', callback_secret: 'must-not-leak' }
      }
      if (path.endsWith('/match-id')) return { match_id: 555 }
      return {}
    })
    const client = new DeadlockClient(harness.ctx, config)
    const created = await client.createCustomRoom({
      server_region: 'singapore',
      game_mode: 'normal',
      min_roster_size: 8,
      is_publicly_visible: true,
      randomize_lanes: true,
    })
    assert.deepEqual(created, { party_id: '1001', party_code: 'ABC123' })
    assert.equal(harness.requests[0].method, 'POST')
    assert.equal(harness.requests[0].path, '/v1/matches/custom/create')
    assert.deepEqual(harness.requests[0].body, {
      server_region: 'singapore',
      game_mode: 'normal',
      min_roster_size: 8,
      is_publicly_visible: true,
      randomize_lanes: true,
    })
    assert.equal('callback_url' in (harness.requests[0].body as Record<string, unknown>), false)
    assert.equal('cheats_enabled' in (harness.requests[0].body as Record<string, unknown>), false)

    await client.readyCustomRoom('1001')
    await client.unreadyCustomRoom('1001')
    await client.startCustomRoom('1001')
    await client.leaveCustomRoom('1001')
    assert.equal(await client.getCustomMatchId('1001'), 555)
    assert.deepEqual(
      harness.requests.slice(1).map(request => [request.method, request.path]),
      [
        ['POST', '/v1/matches/custom/1001/ready'],
        ['POST', '/v1/matches/custom/1001/unready'],
        ['POST', '/v1/matches/custom/1001/start'],
        ['POST', '/v1/matches/custom/1001/leave'],
        ['GET', '/v1/matches/custom/1001/match-id'],
      ],
    )
  })

  it('自定义房间接口映射 400、500 和限流错误', async () => {
    const badRequest = createContext(() => {
      throw { response: { status: 400 } }
    })
    await assert.rejects(
      new DeadlockClient(badRequest.ctx, config).readyCustomRoom('1001'),
      (error: unknown) => error instanceof UserInputError && /参数无效或房间已失效/.test(error.message),
    )
    const serverError = createContext(() => {
      throw { response: { status: 500 } }
    })
    await assert.rejects(
      new DeadlockClient(serverError.ctx, config).createCustomRoom({}),
      (error: unknown) => error instanceof DeadlockApiError && /创建失败/.test(error.message),
    )
    const limited = createContext(() => {
      throw { response: { status: 429, headers: { get: (name: string) => name === 'retry-after' ? '9' : null } } }
    })
    await assert.rejects(
      new DeadlockClient(limited.ctx, config).startCustomRoom('1001'),
      (error: unknown) => error instanceof DeadlockApiError && /9 秒/.test(error.message),
    )
  })

  it('直播地址接口通过 N4 上报数组并支持 N7 查询', async () => {
    const harness = createContext((path) => {
      if (path === '/v1/matches/live/urls') return undefined
      if (path === '/v1/matches/555/live/url') {
        return { broadcast_url: 'https://live.example/555', lobby_id: 1001 }
      }
      return {}
    })
    const client = new DeadlockClient(harness.ctx, config)
    await client.ingestLiveUrls([
      { match_id: 555, broadcast_url: 'https://live.example/555', lobby_id: 1001 },
      { match_id: 556, broadcast_url: 'https://live.example/556' },
    ])
    assert.equal(harness.requests[0].method, 'POST')
    assert.equal(harness.requests[0].path, '/v1/matches/live/urls')
    assert.deepEqual(harness.requests[0].body, [
      { match_id: 555, broadcast_url: 'https://live.example/555', lobby_id: 1001 },
      { match_id: 556, broadcast_url: 'https://live.example/556' },
    ])

    const live = await client.getLiveUrl('555')
    assert.deepEqual(live, { broadcast_url: 'https://live.example/555', lobby_id: 1001 })
    assert.equal(harness.requests[1].method, 'GET')
    assert.equal(harness.requests[1].path, '/v1/matches/555/live/url')

    await assert.rejects(client.getLiveUrl('invalid'), UserInputError)
    await assert.rejects(client.ingestLiveUrls([]), UserInputError)
    await assert.rejects(client.ingestLiveUrls([{ match_id: 0, broadcast_url: 'https://live.example/x' }]), UserInputError)
  })

  it('直播接口映射 400、404 和 500 错误', async () => {
    const badRequest = createContext(() => {
      throw { response: { status: 400 } }
    })
    await assert.rejects(
      new DeadlockClient(badRequest.ctx, config).ingestLiveUrls([{ match_id: 555, broadcast_url: 'https://live.example/555' }]),
      (error: unknown) => error instanceof UserInputError && /直播地址或比赛 ID 无效/.test(error.message),
    )
    await assert.rejects(
      new DeadlockClient(badRequest.ctx, config).getLiveUrl('555'),
      (error: unknown) => error instanceof UserInputError && /比赛 ID 无效/.test(error.message),
    )
    const notFound = createContext(() => {
      throw { response: { status: 404 } }
    })
    await assert.rejects(
      new DeadlockClient(notFound.ctx, config).getLiveUrl('555'),
      (error: unknown) => error instanceof UserInputError && /暂无可用直播地址/.test(error.message),
    )
    const serverError = createContext(() => {
      throw { response: { status: 500 } }
    })
    await assert.rejects(
      new DeadlockClient(serverError.ctx, config).getLiveUrl('555'),
      (error: unknown) => error instanceof DeadlockApiError && /获取比赛直播地址失败/.test(error.message),
    )
    await assert.rejects(
      new DeadlockClient(serverError.ctx, config).ingestLiveUrls([{ match_id: 555, broadcast_url: 'https://live.example/555' }]),
      (error: unknown) => error instanceof DeadlockApiError && /上报直播地址失败/.test(error.message),
    )
  })

  it('段位图片接口 R10/R11 请求二进制、校验 PNG 并缓存', async () => {
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 5, 6, 7])
    const harness = createContext((path) => {
      if (path === '/v1/players/1/rank/image') return png
      if (path === '/v1/players/rank/image') return png
      return {}
    })
    const client = new DeadlockClient(harness.ctx, config)
    const single = await client.getRankImage(1)
    assert.equal(Buffer.compare(single, png), 0)
    assert.equal(harness.requests[0].method, 'GET')
    assert.equal(harness.requests[0].path, '/v1/players/1/rank/image')
    assert.equal(harness.requests[0].options?.responseType, 'arraybuffer')
    await client.getRankImage(1)
    assert.equal(harness.requests.length, 1)

    const average = await client.getRankAverageImage([2, 1, 2])
    assert.equal(Buffer.compare(average, png), 0)
    assert.equal(harness.requests[1].path, '/v1/players/rank/image')
    assert.deepEqual(harness.requests[1].params, { account_ids: '1,2' })
    await client.getRankAverageImage([1, 2])
    assert.equal(harness.requests.length, 2)

    await assert.rejects(client.getRankAverageImage([]), UserInputError)
    await assert.rejects(client.getRankAverageImage([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13]), /最多查询 12 名玩家/)
  })

  it('段位图片接口映射 400、403、404、500 并拒绝非 PNG 数据', async () => {
    const cases: Array<[number, RegExp]> = [
      [400, /账号 ID 无效/],
      [403, /受保护/],
      [404, /暂无可用图片/],
      [500, /段位图片生成失败/],
    ]
    for (const [status, pattern] of cases) {
      const harness = createContext(() => {
        throw { response: { status } }
      })
      await assert.rejects(
        new DeadlockClient(harness.ctx, config).getRankImage(1),
        (error: unknown) => error instanceof Error && pattern.test(error.message),
      )
    }
    const notPng = createContext(() => Buffer.from('not png data'))
    await assert.rejects(new DeadlockClient(notPng.ctx, config).getRankImage(1), /无效的图片数据/)
    await assert.rejects(new DeadlockClient(notPng.ctx, config).getRankAverageImage([1, 2]), /无效的图片数据/)
  })

  it('绑定和房间存储按用户隔离', async () => {
    const harness = createContext(() => [])
    const storage = new DeadlockStorage(harness.ctx)
    storage.setup()
    await storage.setBinding('mock:a', 1)
    await storage.setBinding('mock:b', 2)
    assert.equal((await storage.getBinding('mock:a'))?.accountId, 1)
    assert.equal((await storage.getBinding('mock:b'))?.accountId, 2)
    await storage.removeBinding('mock:a')
    assert.equal(await storage.getBinding('mock:a'), undefined)

    const now = new Date()
    const common = {
      lobbyId: '1001', partyCode: 'ABC123', status: 'open', matchId: '', region: 'singapore',
      createdAt: now, updatedAt: now, expiresAt: new Date(now.getTime() + 15 * 60 * 1000),
    }
    await storage.saveRoom({ id: 'mock:a:1001', ownerKey: 'mock:a', ...common })
    await storage.saveRoom({
      id: 'mock:b:1002', ownerKey: 'mock:b', ...common,
      lobbyId: '1002', partyCode: 'XYZ789',
    })
    const aRooms = await storage.listRooms('mock:a')
    assert.equal(aRooms.length, 1)
    assert.equal(aRooms[0].partyCode, 'ABC123')
    assert.equal((await storage.getRoom('mock:a:1001'))?.lobbyId, '1001')
    assert.equal((await storage.listRooms('mock:b'))[0].partyCode, 'XYZ789')
  })
})
