import { createHash } from 'node:crypto'
import { Context, h } from 'koishi'
import { DeadlockClient } from './api'
import { Config } from './config'
import { DeadlockStorage } from './database'
import { formatTimestamp, safe, splitMessage } from './format'
import { CensorSession, OUTPUT_CENSOR_NOTICE } from './output-censor'

const CACHE_KEY = 'patch:latest'
const TRANSLATION_RETRY_MS = 30 * 60_000

interface Patch {
  id: string
  revision: string
  publishedAt: number
  source: 'forum' | 'steam'
  title: string
  url: string
  body: string
}

interface CachedPatch extends Patch {
  translatedParts: string[]
  retryAfter: number
  pendingTargets: string[]
}

interface PatchResult {
  patch: CachedPatch
  stale: boolean
}

function plainText(html: string) {
  return h.unescape(html
    .replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '')
    .replace(/<li\b[^>]*>/gi, '\n• ')
    .replace(/<(?:br\b[^>]*|\/(?:p|div|h[1-6]|li|tr|ul|ol)\s*)>/gi, '\n')
    .replace(/<[^>]*>/g, ''))
    .replace(/&nbsp;/gi, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

function latestPatch(feed: unknown[]): Patch | undefined {
  const latest = feed.flatMap(item => {
    if (!item || typeof item !== 'object') return []
    const row = item as { title?: unknown; pub_date?: unknown; link?: unknown; content?: unknown; source?: unknown; guid?: { text?: string } }
    if (typeof row.title !== 'string' || typeof row.pub_date !== 'string' || typeof row.content !== 'string'
      || typeof row.link !== 'string' || (row.source !== 'forum' && row.source !== 'steam')) return []
    const publishedAt = Date.parse(row.pub_date)
    if (!Number.isFinite(publishedAt) || !/^https:\/\//i.test(row.link)) return []
    return [{ row, publishedAt }]
  }).sort((a, b) => b.publishedAt - a.publishedAt)[0]
  if (!latest) return
  const { row, publishedAt } = latest
  const title = plainText(row.title as string)
  const body = plainText(row.content as string)
  const url = row.link as string
  const id = `${row.source}:${row.guid?.text || url}:${publishedAt}`
  const revision = createHash('sha256').update(JSON.stringify([title, body])).digest('hex')
  return { id, revision, publishedAt, source: row.source as Patch['source'], title, url, body }
}

function divide(text: string, max: number): string[] {
  const parts = []
  while (text.length > max) {
    const newline = text.lastIndexOf('\n', max)
    let end = newline > max / 2 ? newline : max
    const last = text.charCodeAt(end - 1)
    if (last >= 0xd800 && last <= 0xdbff) end--
    parts.push(text.slice(0, end).trim())
    text = text.slice(end).trim()
  }
  if (text) parts.push(text)
  return parts
}

function patchPage(result: PatchResult, page: number, notice = false) {
  const { patch, stale } = result
  const original = [patch.title, patch.body].filter(Boolean).join('\n\n')
  const originalParts = divide(original, 6500)
  const translated = patch.translatedParts.length > 0 && patch.translatedParts.length === originalParts.length
  const full = translated ? patch.translatedParts.join('\n\n') : original
  const separator = full.indexOf('\n')
  const title = separator > 0 ? full.slice(0, separator) : patch.title
  const body = separator > 0 ? full.slice(separator + 1).trim() : translated || patch.body ? full : ''
  const pages = divide(body, notice ? 300 : 900)
  if (!pages.length) pages.push('暂无补丁正文。')
  if (page > pages.length) return `本次更新日志共 ${pages.length} 页。请输入 patch 或有效页码。`
  return [
    `【${notice ? 'Deadlock 更新通知' : 'Deadlock 最新更新'}】${safe(title || patch.title)}`,
    `${formatTimestamp(patch.publishedAt / 1000)}｜${patch.source === 'forum' ? '官方论坛' : 'Steam'}｜${translated ? '中文译文' : '英文原文'}`,
    ...(stale ? ['暂时无法确认最新版本，以下为本地缓存。'] : []),
    '',
    safe(pages[page - 1]),
    ...(notice ? ['输入 patch 查看完整更新日志。'] : pages.length > 1
      ? [`第 ${page}/${pages.length} 页${page < pages.length ? `，发送 patch ${page + 1} 查看下一页。` : ''}`]
      : []),
    `原文：${safe(patch.url)}`,
  ].join('\n')
}

export interface PatchFeed {
  query(page: number): Promise<string>
}

export function registerPatchFeed(
  ctx: Context,
  config: Config,
  client: DeadlockClient,
  storage: DeadlockStorage,
  censor?: (session: CensorSession) => void,
): PatchFeed {
  const targets = [...new Set((config.patchPushTargets ?? []).map(entry => entry.trim()))].filter(entry => {
    if (/^[^:\s]+:[^:\s]+:[^:\s]+(?::[^:\s]+)?$/.test(entry)) return true
    if (entry) ctx.logger.warn('有一条格式无效的 Deadlock 补丁推送目标。')
    return false
  })
  const key = config.uapiKey?.trim()
  let pending: Promise<PatchResult | undefined> | undefined
  let disposed = false
  ctx.on('dispose', () => { disposed = true })

  const save = (patch: CachedPatch) => storage.setAsset(CACHE_KEY, patch)

  async function translate(patch: CachedPatch) {
    if (!key || Date.now() < patch.retryAfter) return
    const parts = divide([patch.title, patch.body].filter(Boolean).join('\n\n'), 6500)
    for (let i = patch.translatedParts.length; i < parts.length && !disposed; i++) {
      let output: string | undefined
      try {
        const response = await ctx.http.post<{ data?: { translated_text?: string } }>(
          'https://uapis.cn/api/v1/ai/translate',
          { text: parts[i], preserve_format: true, context: 'entertainment' },
          { params: { target_lang: 'zh' }, headers: { Authorization: `Bearer ${key}` }, timeout: Math.max(config.timeout, 30_000), redirect: 'error' },
        )
        output = response?.data?.translated_text?.trim()
      } catch {
        ctx.logger.warn('Deadlock 补丁翻译失败，稍后重试。')
      }
      if (!output) {
        patch.retryAfter = Date.now() + TRANSLATION_RETRY_MS
        await save(patch)
        return
      }
      patch.translatedParts.push(output)
      patch.retryAfter = 0
      await save(patch)
    }
  }

  async function notify(patch: CachedPatch) {
    const text = patchPage({ patch, stale: false }, 1, true)
    const content = h.unescape(text)
    const check = { content, elements: [{ type: 'text' }] }
    censor?.(check)
    const blocked = check.content !== content
    let image: Buffer | undefined
    if (!blocked && config.outputMode !== 'text') {
      try {
        image = await (await import('./cards')).renderQuery(text)
      } catch {
        ctx.logger.warn('补丁通知图片生成失败，改用文字。')
      }
    }
    for (const entry of [...patch.pendingTargets]) {
      if (disposed) return
      const [platform, selfId, channel, guild] = entry.split(':')
      const bot = ctx.bots.find(bot => bot.platform === platform && bot.selfId === selfId)
      if (!bot) continue
      try {
        let sent = false
        if (image) {
          try {
            sent = Boolean((await bot.sendMessage(channel, h.image(image, 'image/png'), guild))?.length)
          } catch {
            ctx.logger.warn('补丁通知图片发送失败，改用文字。')
          }
        }
        if (!sent) {
          for (const chunk of splitMessage(blocked ? OUTPUT_CENSOR_NOTICE : text, config.maxMessageLength, Infinity)) {
            if (!(await bot.sendMessage(channel, chunk, guild))?.length) throw new Error('未收到消息 ID')
          }
        }
      } catch {
        ctx.logger.warn('Deadlock 更新通知发送失败，下次检查时重试。')
        continue
      }
      patch.pendingTargets = patch.pendingTargets.filter(target => target !== entry)
      await save(patch)
    }
  }

  async function refresh(): Promise<PatchResult | undefined> {
    let patch = (await storage.getAsset<CachedPatch>(CACHE_KEY, Infinity))?.data
    let newest: Patch | undefined
    try {
      newest = latestPatch(await client.getPatches())
    } catch {
      ctx.logger.warn('无法查询 Deadlock 最新更新。')
    }
    if (disposed) return
    if (newest && (!patch || newest.publishedAt > patch.publishedAt
      || (newest.id === patch.id && newest.revision !== patch.revision))) {
      const isNew = patch && newest.id !== patch.id
      patch = {
        ...newest,
        translatedParts: [],
        retryAfter: 0,
        pendingTargets: isNew ? targets : patch?.pendingTargets ?? [],
      }
      await save(patch)
    }
    if (!patch) return
    await translate(patch)
    patch.pendingTargets = patch.pendingTargets.filter(target => targets.includes(target))
    if (patch.pendingTargets.length && !disposed) await notify(patch)
    return { patch, stale: !newest || newest.publishedAt < patch.publishedAt }
  }

  function checkLatest() {
    return pending ??= refresh().finally(() => { pending = undefined })
  }

  if (targets.length) {
    const poll = () => checkLatest().catch(() => ctx.logger.warn('Deadlock 补丁后台检查失败。'))
    ctx.on('ready', () => { void poll() })
    ctx.setInterval(() => { void poll() }, (config.patchPollMinutes ?? 10) * 60_000)
  }

  return {
    async query(page) {
      const result = await checkLatest()
      return result ? patchPage(result, page) : '暂时获取不到 Deadlock 更新日志，请稍后再试。'
    },
  }
}
