import { Context, h } from 'koishi'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { Config } from './config'
import { DeadlockStorage } from './database'
import { safe, splitMessage } from './format'
import { CensorSession, maskOutput } from './output-censor'

export interface Delivery {
  sent: string[]
  complete: boolean
}

export function createBroadcast(ctx: Context, config: Config, censor?: (session: CensorSession) => void) {
  let disposed = false
  ctx.on('dispose', () => { disposed = true })

  return async function broadcast(
    text: string, excluded: string[] = [], extra: string[] = [],
    delivery: Delivery = { sent: [], complete: false },
    save?: () => Promise<void>,
  ) {
    text = maskOutput(text, censor)
    const skip = new Set(excluded.map(value => value.trim()))
    const targets = new Map<string, string>()
    let failed = 0
    let sent = 0
    const bots = ctx.bots.filter(bot => bot.platform === 'onebot')
    for (const bot of bots) {
      try {
        let next: string | undefined
        do {
          const page = await bot.getGuildList(next)
          if (!next && !page.data.length && !page.next && bot.isActive === false) throw new Error('机器人离线')
          for (const guild of page.data) {
            if (!/^\d+$/.test(guild.id)) continue
            targets.set(guild.id, `onebot:${bot.selfId}:${guild.id}:${guild.id}`)
          }
          next = page.next
        } while (next && !disposed)
      } catch {
        failed++
        ctx.logger.warn('获取 OneBot 群列表失败，请检查 LLBot 连接。')
      }
    }
    for (const target of extra) {
      const [platform, , channel] = target.split(':')
      if (platform !== 'onebot') targets.set(target, target)
    }
    if (!bots.length && !targets.size) return '未找到 OneBot 机器人。'
    const delivered = new Set(delivery.sent)
    let image: Buffer | undefined
    if (config.outputMode !== 'text' && targets.size && text.startsWith('【')) {
      try {
        image = await (await import('./cards')).renderQuery(text)
      } catch {
        ctx.logger.warn('群发图片生成失败，改用文字。')
      }
    }
    for (const [id, target] of targets) {
      const [platform, selfId, channel, guild] = target.split(':')
      if (skip.has(channel) || skip.has(guild ?? channel) || delivered.has(id)) continue
      if (sent || failed) await delay(1000)
      if (disposed) return '插件已停止。'
      const bot = ctx.bots.find(item => item.platform === platform && item.selfId === selfId)
      if (!bot) {
        failed++
        continue
      }
      try {
        const confirmed = image && await bot.sendMessage(channel, h.image(image, 'image/png'), guild).catch(() => [])
        if (!confirmed?.length) {
          for (const chunk of splitMessage(text, config.maxMessageLength, Infinity)) {
            if (!(await bot.sendMessage(channel, chunk, guild))?.length) throw new Error('缺少发送确认')
          }
        }
      } catch {
        failed++
        ctx.logger.warn('群发消息未获发送确认。')
        continue
      }
      sent++
      delivery.sent.push(id)
      await save?.()
    }
    delivery.complete = failed === 0
    await save?.()
    return `群发完成，已发送 ${sent} 个群，失败 ${failed} 项。`
  }
}

export type Broadcast = ReturnType<typeof createBroadcast>

interface VersionNotice extends Delivery {
  id: string
  text: string
}

type Change = { id: string; title: string; notify?: boolean }

function historyList(): Change[] {
  try {
    const rows = JSON.parse(readFileSync(join(__dirname, 'git-history.json'), 'utf8'))
    return rows.filter((row: Change) => typeof row?.id === 'string' && typeof row.title === 'string')
  } catch {
    return []
  }
}

function announced(commit: Change) {
  return commit.title.trim() && (commit.notify ?? commit.title !== '更新 Deadlock 机器人')
}

export function botUpdates() {
  const rows = historyList().filter(announced).slice(0, 6)
  return ['【查询机器人更新】最近发布的功能与修复',
    ...rows.map(row => safe(row.id.slice(0, 8)) + '   ·   ' + safe(row.title)),
    ...(!rows.length ? ['当前安装包暂无公开的机器人更新记录。'] : []),
    '查看游戏补丁请发送「游戏更新」。'].join('\n')
}

export function registerVersionNotice(ctx: Context, config: Config, storage: DeadlockStorage, send: Broadcast) {
  if (config.botUpdateEnabled === false) return
  const history = historyList()
  const latest = history[0]
  if (!latest) return
  const key = 'bot:git-notice'
  let running = false
  let done = false
  async function check() {
    if (running || done) return
    running = true
    try {
      let notice = (await storage.getAsset<VersionNotice>(key, Infinity))?.data
      if (notice?.id !== latest.id) {
        const previous = history.findIndex(commit => commit.id === notice?.id)
        const changes = history.slice(0, previous > 0 ? previous : 1)
          .filter(announced)
        const text = [`【查询机器人更新】${latest.id.slice(0, 8)}`, ...changes.map(commit => '• ' + safe(commit.title))].join('\n')
        notice = { id: latest.id, text, sent: [], complete: !notice || changes.length === 0 }
        await storage.setAsset(key, notice)
      }
      if (!notice.complete) {
        const result = await send(notice.text, config.botUpdateExcludedGroups, [], notice, () => storage.setAsset(key, notice))
        ctx.logger.info('机器人更新通报：%s', result)
      }
      done = notice.complete
    } catch {
      ctx.logger.warn('机器人更新通报失败，稍后重试。')
    } finally {
      running = false
    }
  }
  ctx.on('ready', () => { void check() })
  ctx.on('bot-status-updated', bot => { if (bot.platform === 'onebot' && bot.isActive) void check() })
  ctx.setInterval(() => { void check() }, 5 * 60_000)
}
