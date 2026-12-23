import { Context, Session } from 'koishi'
import { Config } from './config'
import { formatHelpCategory, findHelpCategory, HELP_CATEGORIES } from './help'
import { splitMessage } from './format'
import { canRespondToCommands } from './prefix'

const HELP_MENU_TIMEOUT = 5 * 60 * 1000

export interface HelpMenuController {
  open(session: Session | undefined): void
  close(session: Session | undefined): void
}

function menuSessionKey(session: Session): string | undefined {
  if (!session.userId) return
  const platform = session.platform || 'unknown'
  const channel = session.channelId || ''
  return `${platform}:${channel}:${session.userId}`
}

export function registerHelpMenu(ctx: Context, config: Config): HelpMenuController {
  const pending = new Map<string, number>()

  function createResponse(session: Session, text: string) {
    return async () => {
      const chunks = splitMessage(text, config.maxMessageLength)
      if (chunks.length <= 1) return chunks[0] ?? ''
      for (const chunk of chunks) await session.sendQueued(chunk)
      return ''
    }
  }

  ctx.on('command/before-execute', (argv) => {
    const key = argv.session ? menuSessionKey(argv.session) : undefined
    if (key) pending.delete(key)
  })

  ctx.before('attach', (session: Session) => {
    if (!canRespondToCommands(session)) return
    const key = menuSessionKey(session)
    if (!key) return
    const expiresAt = pending.get(key)
    if (!expiresAt) return
    if (expiresAt <= Date.now()) {
      pending.delete(key)
      return
    }
    const content = session.stripped?.content?.trim() ?? ''
    if (!content) return
    if (content === '0' || /^(取消|退出|关闭|cancel)$/i.test(content)) {
      pending.delete(key)
      session.response = createResponse(session, '已关闭帮助菜单。')
      return
    }
    const category = findHelpCategory(content)
    if (category) {
      pending.delete(key)
      session.response = createResponse(session, formatHelpCategory(category, config.outputMode !== 'text'))
      return
    }
    if (/^\d+$/.test(content)) {
      session.response = createResponse(
        session,
        `分类序号无效，请回复 1-${HELP_CATEGORIES.length} 或 0 取消。`,
      )
      return
    }
    pending.delete(key)
  })

  ctx.on('dispose', () => pending.clear())

  return {
    open(session) {
      const key = session ? menuSessionKey(session) : undefined
      if (key) pending.set(key, Date.now() + HELP_MENU_TIMEOUT)
    },
    close(session) {
      const key = session ? menuSessionKey(session) : undefined
      if (key) pending.delete(key)
    },
  }
}
