import { Context } from 'koishi'
import { MatchMetadata } from './types'

export interface AssetRecord {
  key: string
  data: any
  updatedAt: Date
}

export interface MatchRecord {
  matchId: string
  data: MatchMetadata
  updatedAt: Date
}

export interface SnapshotRecord {
  key: string
  data: any
  updatedAt: Date
  attemptedAt: Date
  refreshDate: string
  status: string
  lastError: string
}

export interface BindingRecord {
  key: string
  accountId: number
  updatedAt: Date
}

export interface RoomRecord {
  id: string
  ownerKey: string
  lobbyId: string
  partyCode: string
  status: string
  matchId: string
  region: string
  gameMode?: string
  minRosterSize?: number
  isPubliclyVisible?: boolean
  randomizeLanes?: boolean
  createdAt: Date
  updatedAt: Date
  expiresAt: Date
  platform?: string
  selfId?: string
  channelId?: string
  guildId?: string
  ownerUserId?: string
  isDirect?: boolean
}

export interface CrosshairCacheRecord {
  key: string
  data: any
  updatedAt: Date
}

export interface CrosshairUsageRecord {
  key: string
  count: number
  weekKey: string
  updatedAt: Date
}

declare module 'koishi' {
  interface Tables {
    deadlock_asset: AssetRecord
    deadlock_match: MatchRecord
    deadlock_snapshot: SnapshotRecord
    deadlock_binding: BindingRecord
    deadlock_room: RoomRecord
    deadlock_crosshair: CrosshairCacheRecord
    deadlock_crosshair_usage: CrosshairUsageRecord
  }
}

export class DeadlockStorage {
  constructor(private ctx: Context) {}

  setup() {
    this.ctx.model.extend('deadlock_asset', {
      key: { type: 'string', length: 100 },
      data: 'json',
      updatedAt: 'timestamp',
    }, { primary: 'key' })

    this.ctx.model.extend('deadlock_match', {
      matchId: { type: 'string', length: 32 },
      data: 'json',
      updatedAt: 'timestamp',
    }, { primary: 'matchId' })

    this.ctx.model.extend('deadlock_snapshot', {
      key: { type: 'string', length: 255 },
      data: 'json',
      updatedAt: 'timestamp',
      attemptedAt: 'timestamp',
      refreshDate: { type: 'string', length: 10 },
      status: { type: 'string', length: 16 },
      lastError: { type: 'string', length: 255 },
    }, { primary: 'key' })

    this.ctx.model.extend('deadlock_binding', {
      key: { type: 'string', length: 255 },
      accountId: 'unsigned',
      updatedAt: 'timestamp',
    }, { primary: 'key' })

    this.ctx.model.extend('deadlock_room', {
      id: { type: 'string', length: 255 },
      ownerKey: { type: 'string', length: 255 },
      lobbyId: { type: 'string', length: 128 },
      partyCode: { type: 'string', length: 64 },
      status: { type: 'string', length: 16 },
      matchId: { type: 'string', length: 32 },
      region: { type: 'string', length: 64 },
      gameMode: { type: 'string', length: 32 },
      minRosterSize: 'unsigned',
      isPubliclyVisible: 'boolean',
      randomizeLanes: 'boolean',
      createdAt: 'timestamp',
      updatedAt: 'timestamp',
      expiresAt: 'timestamp',
      platform: { type: 'string', length: 32 },
      selfId: { type: 'string', length: 128 },
      channelId: { type: 'string', length: 128 },
      guildId: { type: 'string', length: 128 },
      ownerUserId: { type: 'string', length: 128 },
      isDirect: 'boolean',
    }, { primary: 'id' })

    this.ctx.model.extend('deadlock_crosshair', {
      key: { type: 'string', length: 255 },
      data: 'json',
      updatedAt: 'timestamp',
    }, { primary: 'key' })

    this.ctx.model.extend('deadlock_crosshair_usage', {
      key: { type: 'string', length: 255 },
      count: 'unsigned',
      weekKey: { type: 'string', length: 16 },
      updatedAt: 'timestamp',
    }, { primary: 'key' })
  }

  async getAsset<T>(key: string, ttl: number): Promise<{ data: T; expiresAt: number } | undefined> {
    const [row] = await this.ctx.database.get('deadlock_asset', [key])
    if (!row) return
    const expiresAt = row.updatedAt.getTime() + ttl
    if (expiresAt <= Date.now()) return
    return { data: row.data as T, expiresAt }
  }

  async setAsset(key: string, data: unknown) {
    await this.ctx.database.upsert('deadlock_asset', [{
      key,
      data,
      updatedAt: new Date(),
    }])
  }

  async getMatch(matchId: string): Promise<MatchMetadata | undefined> {
    const [row] = await this.ctx.database.get('deadlock_match', [matchId])
    return row?.data
  }

  async setMatch(matchId: string, data: MatchMetadata) {
    await this.ctx.database.upsert('deadlock_match', [{
      matchId,
      data,
      updatedAt: new Date(),
    }])
  }

  async getSnapshot(key: string): Promise<SnapshotRecord | undefined> {
    const [row] = await this.ctx.database.get('deadlock_snapshot', [key])
    return row
  }

  async removeOldQuerySnapshots(before: Date) {
    await this.ctx.database.remove('deadlock_snapshot', {
      key: /^query:/,
      updatedAt: { $lt: before },
    })
  }

  async saveSnapshot(key: string, data: unknown, refreshDate: string, now = new Date()) {
    await this.ctx.database.upsert('deadlock_snapshot', [{
      key,
      data,
      updatedAt: now,
      attemptedAt: now,
      refreshDate,
      status: 'ok',
      lastError: '',
    }])
  }

  async markSnapshotFailure(key: string, refreshDate: string, message: string, now = new Date()) {
    const [row] = await this.ctx.database.get('deadlock_snapshot', [key])
    await this.ctx.database.upsert('deadlock_snapshot', [{
      key,
      data: row?.data ?? null,
      updatedAt: row?.updatedAt ?? new Date(0),
      attemptedAt: now,
      refreshDate,
      status: 'error',
      lastError: message.slice(0, 255),
    }])
  }

  async getBinding(key: string): Promise<BindingRecord | undefined> {
    const [row] = await this.ctx.database.get('deadlock_binding', [key])
    return row
  }

  async setBinding(key: string, accountId: number, now = new Date()) {
    await this.ctx.database.upsert('deadlock_binding', [{
      key,
      accountId,
      updatedAt: now,
    }])
  }

  async removeBinding(key: string) {
    await this.ctx.database.remove('deadlock_binding', [key])
  }

  async listRooms(ownerKey: string): Promise<RoomRecord[]> {
    const rows = await this.ctx.database.get('deadlock_room', { ownerKey })
    return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  }

  async listRoomsByStatus(status: string): Promise<RoomRecord[]> {
    const rows = await this.ctx.database.get('deadlock_room', { status })
    return [...rows].sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
  }

  async getRoom(id: string): Promise<RoomRecord | undefined> {
    const [row] = await this.ctx.database.get('deadlock_room', [id])
    return row
  }

  async saveRoom(room: RoomRecord) {
    await this.ctx.database.upsert('deadlock_room', [room])
  }

  async getCrosshairCache(key: string): Promise<CrosshairCacheRecord | undefined> {
    const [row] = await this.ctx.database.get('deadlock_crosshair', [key])
    return row
  }

  async setCrosshairCache(key: string, data: unknown, now = new Date()) {
    await this.ctx.database.upsert('deadlock_crosshair', [{
      key,
      data,
      updatedAt: now,
    }])
  }

  private usageKey(userKey: string, weekKey: string): string {
    return `${userKey}:${weekKey}`
  }

  async getCrosshairUsage(userKey: string, weekKey: string): Promise<CrosshairUsageRecord | undefined> {
    const [row] = await this.ctx.database.get('deadlock_crosshair_usage', [this.usageKey(userKey, weekKey)])
    return row
  }

  async incrementCrosshairUsage(userKey: string, weekKey: string, now = new Date()): Promise<number> {
    const key = this.usageKey(userKey, weekKey)
    const [row] = await this.ctx.database.get('deadlock_crosshair_usage', [key])
    const count = (row?.count ?? 0) + 1
    await this.ctx.database.upsert('deadlock_crosshair_usage', [{
      key,
      count,
      weekKey,
      updatedAt: now,
    }])
    return count
  }
}
