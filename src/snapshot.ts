import { DeadlockStorage, SnapshotRecord } from './database'

export interface SnapshotResult<T> {
  data: T
  updatedAt: Date
  stale: boolean
}

interface Logger {
  warn(error: unknown, message: string): void
}

const dateFormatter = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'Asia/Shanghai',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
})

export function shanghaiDateKey(date: Date = new Date()): string {
  const parts = dateFormatter.formatToParts(date)
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find(part => part.type === type)?.value ?? ''
  return `${pick('year')}-${pick('month')}-${pick('day')}`
}

function formatUtcDateKey(date: Date): string {
  return [
    date.getUTCFullYear(),
    String(date.getUTCMonth() + 1).padStart(2, '0'),
    String(date.getUTCDate()).padStart(2, '0'),
  ].join('-')
}

export function shanghaiWeekKey(date: Date = new Date()): string {
  const [year, month, day] = shanghaiDateKey(date).split('-').map(Number)
  const localDate = new Date(Date.UTC(year, month - 1, day))
  const weekday = localDate.getUTCDay()
  const daysSinceMonday = (weekday + 6) % 7
  const monday = new Date(localDate.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000)
  return formatUtcDateKey(monday)
}

export function nextShanghaiWeekKey(weekKey: string): string {
  const [year, month, day] = weekKey.split('-').map(Number)
  return formatUtcDateKey(new Date(Date.UTC(year, month - 1, day + 7)))
}

export function formatShanghaiDateTime(value: Date | number): string {
  return dateFormatter.format(value)
}

export class SnapshotUnavailableError extends Error {
  constructor(message = '数据暂不可用，请稍后重试。') {
    super(message)
    this.name = 'SnapshotUnavailableError'
  }
}

export class SnapshotCache {
  private nextQueryCleanup = 0
  private memoryStore = new Map<string, { value: unknown; expiresAt: number }>()
  private memoryPending = new Map<string, Promise<unknown>>()
  private snapshotPending = new Map<string, Promise<SnapshotResult<unknown>>>()

  constructor(
    private storage: DeadlockStorage,
    private logger: Logger,
    private now: () => number = Date.now,
  ) {}

  dispose() {
    this.memoryStore.clear()
    this.memoryPending.clear()
    this.snapshotPending.clear()
  }

  private hasData(record: SnapshotRecord | undefined): record is SnapshotRecord & { data: any; updatedAt: Date } {
    return Boolean(record && record.data !== null && record.data !== undefined &&
      record.updatedAt instanceof Date && record.updatedAt.getTime() > 0)
  }

  private async readRecord(key: string): Promise<SnapshotRecord | undefined> {
    try {
      return await this.storage.getSnapshot(key)
    } catch (error) {
      this.logger.warn(error, `读取 Deadlock 快照失败：${key}`)
      return
    }
  }

  private async saveSuccess(key: string, data: unknown, now: Date) {
    try {
      await this.storage.saveSnapshot(key, data, shanghaiDateKey(now), now)
    } catch (error) {
      this.logger.warn(error, `写入 Deadlock 快照失败：${key}`)
    }
  }

  private async saveFailure(key: string, message: string, now: Date) {
    try {
      await this.storage.markSnapshotFailure(key, shanghaiDateKey(now), message, now)
    } catch (error) {
      this.logger.warn(error, `记录 Deadlock 刷新失败状态时出错：${key}`)
    }
  }

  private runSnapshot<T>(key: string, task: () => Promise<SnapshotResult<T>>): Promise<SnapshotResult<T>> {
    const pending = this.snapshotPending.get(key)
    if (pending) return pending as Promise<SnapshotResult<T>>
    const promise = task().finally(() => this.snapshotPending.delete(key))
    this.snapshotPending.set(key, promise as Promise<SnapshotResult<unknown>>)
    return promise
  }

  async daily<T>(key: string, loader: () => Promise<T>): Promise<SnapshotResult<T>> {
    const nowMs = this.now()
    const today = shanghaiDateKey(new Date(nowMs))
    const previous = await this.readRecord(key)

    if (previous?.refreshDate === today) {
      if (this.hasData(previous)) {
        return { data: previous.data as T, updatedAt: previous.updatedAt, stale: previous.status !== 'ok' }
      }
      throw new SnapshotUnavailableError((previous as SnapshotRecord | undefined)?.lastError || undefined)
    }

    return this.runSnapshot(key, async () => {
      try {
        const data = await loader()
        const completedAt = new Date(this.now())
        await this.saveSuccess(key, data, completedAt)
        return { data, updatedAt: completedAt, stale: false }
      } catch (error) {
        const completedAt = new Date(this.now())
        const message = error instanceof Error ? error.message : String(error)
        await this.saveFailure(key, message, completedAt)
        if (this.hasData(previous)) {
          return { data: previous.data as T, updatedAt: previous.updatedAt, stale: true }
        }
        throw error
      }
    })
  }

  async ttl<T>(key: string, ttlMs: number, staleMs: number, loader: () => Promise<T>): Promise<SnapshotResult<T>> {
    const nowMs = this.now()
    const previous = await this.readRecord(key)

    if (this.hasData(previous) && nowMs - previous.updatedAt.getTime() < ttlMs) {
      return { data: previous.data as T, updatedAt: previous.updatedAt, stale: false }
    }

    const failureCooldown = Math.min(ttlMs, 5 * 60 * 1000)
    if (previous?.status === 'error' && nowMs - previous.attemptedAt.getTime() < failureCooldown) {
      if (this.hasData(previous) && nowMs - previous.updatedAt.getTime() <= staleMs) {
        return { data: previous.data as T, updatedAt: previous.updatedAt, stale: true }
      }
      throw new SnapshotUnavailableError((previous as SnapshotRecord | undefined)?.lastError || undefined)
    }

    return this.runSnapshot(key, async () => {
      try {
        const data = await loader()
        const completedAt = new Date(this.now())
        await this.saveSuccess(key, data, completedAt)
        return { data, updatedAt: completedAt, stale: false }
      } catch (error) {
        const completedAt = new Date(this.now())
        const message = error instanceof Error ? error.message : String(error)
        await this.saveFailure(key, message, completedAt)
        if (this.hasData(previous) && completedAt.getTime() - previous.updatedAt.getTime() <= staleMs) {
          return { data: previous.data as T, updatedAt: previous.updatedAt, stale: true }
        }
        throw error
      }
    })
  }

  async memory<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const cached = this.memoryStore.get(key)
    if (cached && cached.expiresAt > this.now()) return cached.value as T
    this.memoryStore.delete(key)

    const pending = this.memoryPending.get(key)
    if (pending) return pending as Promise<T>

    const promise = (async () => {
      const value = await loader()
      if (ttlMs > 0 && (!Buffer.isBuffer(value) || value.length <= 256 * 1024)) {
        if (this.memoryStore.size >= 64) {
          const oldest = this.memoryStore.keys().next().value
          if (oldest !== undefined) this.memoryStore.delete(oldest)
        }
        this.memoryStore.set(key, { value, expiresAt: this.now() + ttlMs })
      }
      return value
    })().finally(() => this.memoryPending.delete(key))
    this.memoryPending.set(key, promise as Promise<unknown>)
    return promise
  }

  async query<T>(key: string, ttlMs: number, loader: () => Promise<T>): Promise<T> {
    const cacheKey = `query:${key}`
    return this.memory(cacheKey, 0, async () => {
      const now = this.now()
      const cached = await this.readRecord(cacheKey)
      if (this.hasData(cached) && now - cached.updatedAt.getTime() < ttlMs) return cached.data as T

      const data = await loader()
      await this.saveSuccess(cacheKey, data, new Date(this.now()))
      if (now >= this.nextQueryCleanup) {
        const day = 24 * 60 * 60 * 1000
        this.nextQueryCleanup = now + day
        try {
          await this.storage.removeOldQuerySnapshots(new Date(now - 7 * day))
        } catch (error) {
          this.logger.warn(error, '清理过期查询缓存失败')
        }
      }
      return data
    })
  }
}
