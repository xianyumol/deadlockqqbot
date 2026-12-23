import { Context, h, Session } from 'koishi'
import { Config } from './config'
import { formatHelpCategory, findHelpCategory, HELP_CATEGORIES } from './help'
import { splitMessage } from './format'
import { canRespondToCommands } from './prefix'
import { CensorSession, OUTPUT_CENSOR_NOTICE } from './output-censor'

const HELP_MENU_TIMEOUT = 5 * 60 * 1000

export interface HelpMenuController {
  open(session: Session | undefined): void
  close(session: Session | undefined): void
  reply(session: Session | undefined, text: string): Promise<string>
}

function menuSessionKey(session: Session): string | undefined {
  if (!session.userId) return
  const platform = session.platform || 'unknown'
  const channel = session.channelId || ''
  return `${platform}:${channel}:${session.userId}`
}

export function registerHelpMenu(
  ctx: Context,
  config: Config,
  censor?: (session: CensorSession) => void,
): HelpMenuController {
  const pending = new Map<string, number>()

  async function reply(session: Session | undefined, text: string) {
    if (!session) return text
    if (config.outputMode !== 'text' && text.startsWith('【')) {
      const content = h.unescape(text)
      const check = { content, elements: [{ type: 'text' }] }
      censor?.(check)
      if (check.content !== content) return OUTPUT_CENSOR_NOTICE
      try {
        const { renderHelp } = await import('./cards')
        const png = await renderHelp(content)
        const ids = await session.send(h.image(png, 'image/png'))
        if (ids?.length) return ''
        ctx.logger.warn('帮助图片未收到发送确认，已回退到文字。')
      } catch {
        ctx.logger.warn('帮助图片生成或发送失败，已回退到文字。')
      }
    }
    const chunks = splitMessage(text, config.maxMessageLength, Infinity)
    if (chunks.length <= 1) return chunks[0] ?? ''
    for (const chunk of chunks) await session.sendQueued(chunk)
    return ''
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
      session.response = () => reply(session, '已关闭帮助菜单。')
      return
    }
    const category = findHelpCategory(content)
    if (category) {
      pending.delete(key)
      session.response = () => reply(session, formatHelpCategory(category, config.outputMode !== 'text'))
      return
    }
    if (/^\d+$/.test(content)) {
      session.response = () => reply(
        session,
        `分类序号无效，请回复 1-${HELP_CATEGORIES.length} 或 0 取消。`,
      )
      return
    }
    pending.delete(key)
  })

  ctx.on('dispose', () => pending.clear())

  return {
    reply,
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
