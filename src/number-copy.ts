import type { Context, Session } from 'koishi'
import { canRespondToCommands } from './prefix'

const ttl = 5 * 60_000
export const copyHint = '5 分钟内回复编号即可复制 · 群聊请先 @机器人'

// Use strings throughout. SteamID64 exceeds Number.MAX_SAFE_INTEGER and a code may start with zero.
export class CopyList {
  readonly values: string[] = []

  mark(value: string | number | undefined) {
    const digits = String(value ?? '')
    if (!/^\d{1,32}$/.test(digits)) return ''
    const existing = this.values.indexOf(digits)
    const n = existing < 0 ? this.values.push(digits) : existing + 1
    return '〔' + n + '〕'
  }

  // Only label identifiers. Leave dates, scores, examples, URLs and KDA values intact.
  annotate(content: string, hint = true) {
    const admins = content.startsWith('【机器人管理员】')
    const lines = content.split('\n').map(line => {
      if (!line.trim() || /^(示例|用法|创建示例|使用步骤|查属性|查询整套)/.test(line)) return line
      const candidates = /SteamID3（候选：([\d、]+)）/.exec(line)
      if (candidates) return line.replace(candidates[0], 'SteamID3（候选：' +
        candidates[1].split('、').map(id => this.mark(id)+id).join('、') + '）')
      const accounts = [...line.matchAll(/SteamID(?:3|64)[：: ]+(\d+)/gi)]
      if (accounts.length > 1) {
        return line.replace(/SteamID(?:3|64)[：: ]+(\d+)/gi, (field,id) => this.mark(id) + field)
      }
      const account = accounts[0]
      const match = /(?:【比赛(?:详情|分析|回放)】|最近(?:排位|比赛)：|^\d+\. |^比赛 |^)#(\d+)/.exec(line)
      const other = /(?:(?:比赛|对局|大厅)\s*ID[：: ]+|构筑 #|房间码\s+|用户标识：(?:[\w-]+:)?|QQ(?:号)?[：: ]+)(\d+)(?![\w-])/i.exec(line)
      const profile = /steamcommunity\.com\/profiles\/(\d{17})\b/i.exec(line)
      const admin = admins && /^(?:[\w-]+:)?(\d+)$/.exec(line)
      const value = account?.[1] ?? match?.[1] ?? other?.[1] ?? profile?.[1] ?? (admin && admin[1])
      if (!value) return line
      const marker = this.mark(value)
      if (line.startsWith('【')) return line + ' ' + marker
      // Keep the original numbering if it already indexes the same value.
      if (line.startsWith((this.values.indexOf(value) + 1) + '. ')) return line
      return marker + line
    })
    if (hint && this.values.length) lines.push(copyHint)
    return lines.join('\n')
  }
}

type Address = { platform: string; selfId: string; channelId?: string; userId?: string }
export function conversationKey(s: Address) {
  return JSON.stringify([s.platform,s.selfId,s.channelId,s.userId])
}

export function registerNumberCopy(ctx: Context) {
  const active = new Map<string,{ until: number; values: string[] }>()
  ctx.setInterval(() => {
    for (const [key,entry] of active) if (entry.until <= Date.now()) active.delete(key)
  },60000)
  ctx.before('command/execute', ({ session }) => {
    if (session && canRespondToCommands(session)) active.delete(conversationKey(session))
  })
  ctx.before('attach', (session: Session) => {
    if (!canRespondToCommands(session)) return
    const input = session.stripped.content.trim()
    if (!/^[1-9]\d{0,2}$/.test(input)) return
    const key = conversationKey(session)
    const entry = active.get(key)
    if (!entry) return
    if (Date.now() >= entry.until) {
      active.delete(key)
      return
    }
    const value = entry.values[Number(input)-1]
    if (value) session.response = async () => value
  })

  function save(address: Address, list: CopyList) {
    if (address.userId && list.values.length)
      active.set(conversationKey(address),{ until: Date.now()+ttl, values: list.values.slice() })
  }
  function text(session: Session | undefined, content: string) {
    if (!session || !content) return content
    const list = new CopyList()
    const result = list.annotate(content)
    save(session,list)
    return result
  }
  return { save, text }
}
export type NumberCopy = ReturnType<typeof registerNumberCopy>
