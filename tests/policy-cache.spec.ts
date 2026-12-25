import assert from 'node:assert/strict'
import { DeadlockStorage, SnapshotRecord } from '../src/database'
import { ENDPOINTS, buildEndpointPath, resolveEndpoint } from '../src/policy'
import { SnapshotCache, SnapshotUnavailableError, nextShanghaiWeekKey, shanghaiDateKey, shanghaiWeekKey } from '../src/snapshot'

class FakeStorage {
  records = new Map<string, SnapshotRecord>()

  async getSnapshot(key: string) {
    return this.records.get(key)
  }

  async saveSnapshot(key: string, data: unknown, refreshDate: string, now = new Date()) {
    this.records.set(key, {
      key, data, updatedAt: now, attemptedAt: now, refreshDate, status: 'ok', lastError: '',
    })
  }

  async markSnapshotFailure(key: string, refreshDate: string, message: string, now = new Date()) {
    const previous = this.records.get(key)
    this.records.set(key, {
      key,
      data: previous?.data ?? null,
      updatedAt: previous?.updatedAt ?? new Date(0),
      attemptedAt: now,
      refreshDate,
      status: 'error',
      lastError: message.slice(0, 255),
    })
  }
}

const logger = { warn() {} }

describe('接口策略与快照缓存', () => {
  it('白名单只包含批准接口且仅自定义房间和直播上报允许 POST', () => {
    const ids = Object.keys(ENDPOINTS).sort()
    assert.equal(ids.length, 46)
    assert.equal(ENDPOINTS.Q1.path, '/v2/patches')
    assert.deepEqual(ids, [
      'A12', 'A21', 'A25', 'A26', 'A30', 'A31', 'A32', 'A4', 'A6', 'A9', 'B2', 'B3', 'B4', 'E1', 'E2', 'G6', 'G8', 'H1',
      'K1', 'K2', 'K3', 'K4', 'L2', 'M1', 'M3', 'N4', 'N7', 'N8', 'N9',
      'O1', 'O2', 'O3', 'O4', 'O5', 'O6', 'Q1',
      'R1', 'R10', 'R11', 'R2', 'R6', 'R7', 'R8', 'R9', 'S1', 'S2',
    ])
    const postIds = ['N4', 'O1', 'O2', 'O3', 'O4', 'O5']
    for (const endpoint of Object.values(ENDPOINTS)) {
      assert.equal(endpoint.method, postIds.includes(endpoint.id) ? 'POST' : 'GET')
      assert.doesNotMatch(endpoint.path, /\/raw$/)
      assert.ok(!endpoint.path.includes('/sql'))
      assert.ok(!endpoint.path.startsWith('/v1/patches'))
      assert.ok(!endpoint.path.includes('/matches/demo'))
      assert.ok(!endpoint.path.includes('/patron'))
      assert.ok(!endpoint.path.includes('/feedback'))
      if (endpoint.path.includes('/salts')) assert.equal(endpoint.path, '/v1/matches/{match_id}/salts')
    }
    assert.throws(() => resolveEndpoint('H7'), /未在开放策略中登记/)
    assert.throws(() => resolveEndpoint('N2'), /未在开放策略中登记/)
    assert.equal(resolveEndpoint('N4').method, 'POST')
    assert.equal(buildEndpointPath('M3', { region: 'Asia', hero_id: 1 }), '/v1/leaderboard/Asia/1')
    assert.equal(buildEndpointPath('N8', { match_id: '123' }), '/v1/matches/123/metadata')
    assert.equal(buildEndpointPath('N4'), '/v1/matches/live/urls')
    assert.equal(buildEndpointPath('N7', { match_id: '555' }), '/v1/matches/555/live/url')
    assert.equal(buildEndpointPath('R10', { account_id: 123 }), '/v1/players/123/rank/image')
    assert.equal(buildEndpointPath('R11'), '/v1/players/rank/image')
    assert.equal(buildEndpointPath('O1'), '/v1/matches/custom/create')
    assert.equal(buildEndpointPath('O2', { lobby_id: '1001' }), '/v1/matches/custom/1001/leave')
    assert.equal(buildEndpointPath('O6', { party_id: '1001' }), '/v1/matches/custom/1001/match-id')
    assert.equal(buildEndpointPath('K1'), '/v1/crosshair/code/image')
  })

  it('自然日按 Asia/Shanghai 计算', () => {
    assert.equal(shanghaiDateKey(new Date('2026-12-20T15:59:59Z')), '2026-12-20')
    assert.equal(shanghaiDateKey(new Date('2026-12-20T16:00:00Z')), '2026-12-21')
  })

  it('自然周按北京时间周一计算且可计算下周重置日期', () => {
    assert.equal(shanghaiWeekKey(new Date('2026-12-20T15:59:59Z')), '2026-12-14')
    assert.equal(shanghaiWeekKey(new Date('2026-12-20T16:00:00Z')), '2026-12-21')
    assert.equal(shanghaiWeekKey(new Date('2026-12-21T03:00:00Z')), '2026-12-21')
    assert.equal(nextShanghaiWeekKey('2026-12-21'), '2026-12-28')
    assert.equal(nextShanghaiWeekKey('2026-12-28'), '2027-01-04')
  })

  it('每日快照同日只刷新一次，跨日后才再次刷新', async () => {
    let current = Date.parse('2026-12-20T02:00:00Z')
    const storage = new FakeStorage()
    const cache = new SnapshotCache(storage as unknown as DeadlockStorage, logger, () => current)
    let calls = 0
    const loader = async () => ({ value: ++calls })

    const first = await cache.daily('leaderboard:Asia', loader)
    const second = await cache.daily('leaderboard:Asia', loader)
    assert.equal(calls, 1)
    assert.deepEqual(first.data, { value: 1 })
    assert.deepEqual(second.data, { value: 1 })
    assert.equal(second.stale, false)

    current += 24 * 60 * 60 * 1000
    const third = await cache.daily('leaderboard:Asia', loader)
    assert.equal(calls, 2)
    assert.deepEqual(third.data, { value: 2 })
  })

  it('每日刷新失败回退旧快照，当天不重复请求', async () => {
    let current = Date.parse('2026-12-20T02:00:00Z')
    const storage = new FakeStorage()
    const cache = new SnapshotCache(storage as unknown as DeadlockStorage, logger, () => current)
    let attempts = 0
    const success = async () => {
      attempts += 1
      return { value: 1 }
    }
    const old = await cache.daily('leaderboard:Asia', success)
    assert.equal(attempts, 1)

    current += 24 * 60 * 60 * 1000
    const failure = async () => {
      attempts += 1
      throw new Error('API 暂不可用')
    }
    const stale = await cache.daily('leaderboard:Asia', failure)
    assert.equal(attempts, 2)
    assert.equal(stale.stale, true)
    assert.deepEqual(stale.data, { value: 1 })
    assert.equal(stale.updatedAt.getTime(), old.updatedAt.getTime())

    const again = await cache.daily('leaderboard:Asia', failure)
    assert.equal(attempts, 2)
    assert.equal(again.stale, true)
    assert.deepEqual(again.data, { value: 1 })
  })

  it('首次刷新失败后记录当日错误，同一天不再请求', async () => {
    let current = Date.parse('2026-12-20T02:00:00Z')
    const storage = new FakeStorage()
    const cache = new SnapshotCache(storage as unknown as DeadlockStorage, logger, () => current)
    let attempts = 0
    const loader = async () => {
      attempts += 1
      throw new Error('上游失败')
    }
    await assert.rejects(cache.daily('leaderboard:Europe', loader), /上游失败/)
    await assert.rejects(cache.daily('leaderboard:Europe', loader), SnapshotUnavailableError)
    assert.equal(attempts, 1)
    assert.equal(storage.records.get('leaderboard:Europe')?.status, 'error')
  })

  it('同一快照键的并发请求只触发一次刷新', async () => {
    let resolveLoader!: (value: { value: number }) => void
    let attempts = 0
    const storage = new FakeStorage()
    const cache = new SnapshotCache(storage as unknown as DeadlockStorage, logger)
    const loader = () => {
      attempts += 1
      return new Promise<{ value: number }>(resolve => { resolveLoader = resolve })
    }
    const first = cache.daily('leaderboard:Asia', loader)
    await new Promise(resolve => setImmediate(resolve))
    const second = cache.daily('leaderboard:Asia', loader)
    await new Promise(resolve => setImmediate(resolve))
    resolveLoader({ value: 7 })
    const results = await Promise.all([first, second])
    assert.equal(attempts, 1)
    assert.deepEqual(results[0].data, { value: 7 })
    assert.deepEqual(results[1].data, { value: 7 })
  })

  it('R1 一小时内复用，过期刷新失败回退旧值且短时冷却', async () => {
    const hour = 60 * 60 * 1000
    const day = 24 * hour
    let current = Date.parse('2026-12-20T02:00:00Z')
    const storage = new FakeStorage()
    const cache = new SnapshotCache(storage as unknown as DeadlockStorage, logger, () => current)
    let attempts = 0
    const success = async () => {
      attempts += 1
      return [{ account_id: 1, hero_id: 1 }]
    }
    const first = await cache.ttl('hero-stats:1', hour, day, success)
    assert.equal(first.stale, false)
    assert.equal(attempts, 1)

    current += 30 * 60 * 1000
    const cached = await cache.ttl('hero-stats:1', hour, day, success)
    assert.equal(attempts, 1)
    assert.equal(cached.stale, false)

    current += 31 * 60 * 1000
    const failure = async () => {
      attempts += 1
      throw new Error('刷新失败')
    }
    const stale = await cache.ttl('hero-stats:1', hour, day, failure)
    assert.equal(attempts, 2)
    assert.equal(stale.stale, true)
    assert.deepEqual(stale.data, first.data)

    const cooled = await cache.ttl('hero-stats:1', hour, day, failure)
    assert.equal(attempts, 2)
    assert.equal(cooled.stale, true)
  })

  it('内存缓存遵守 TTL 并合并相同键的并发请求', async () => {
    let current = 1000
    const cache = new SnapshotCache(new FakeStorage() as unknown as DeadlockStorage, logger, () => current)
    let calls = 0
    const loader = async () => {
      calls += 1
      return calls
    }
    assert.equal(await cache.memory('search:a', 1000, loader), 1)
    assert.equal(await cache.memory('search:a', 1000, loader), 1)
    current += 1000
    assert.equal(await cache.memory('search:a', 1000, loader), 2)

    let resolveLoader!: (value: string) => void
    let pendingCalls = 0
    const pendingLoader = () => {
      pendingCalls += 1
      return new Promise<string>(resolve => { resolveLoader = resolve })
    }
    const first = cache.memory('profiles:1', 1000, pendingLoader)
    await new Promise(resolve => setImmediate(resolve))
    const second = cache.memory('profiles:1', 1000, pendingLoader)
    resolveLoader('ok')
    assert.deepEqual(await Promise.all([first, second]), ['ok', 'ok'])
    assert.equal(pendingCalls, 1)
  })
})
