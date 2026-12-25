import { Context, h, Session } from 'koishi'
import { HELP_ENTRIES } from './help'

// Match the longest Chinese alias that accepts arguments.
const joinedAliases = HELP_ENTRIES
  .filter(entry => entry.signature.includes(' '))
  .flatMap(entry => entry.lookup.filter(alias => /\p{Script=Han}/u.test(alias)))
  .sort((a, b) => b.length - a.length)

function normalizeCommandToken(token: string): string {
  return token.toLocaleLowerCase().replace(/_/g, '-')
}

export function canRespondToCommands(session: Session): boolean {
  return session.isDirect || Boolean(session.stripped.atSelf && session.elements?.some(
    element => element.type === 'at' && element.attrs.id === session.selfId,
  ))
}

/**
 * 统一兼容指令前的 "/" 前缀：
 * - 命中已注册命令（含以后新增命令和别名）时，只去掉开头的一个 "/"，其余文本原样交给 Koishi 解析；
 * - 未命中任何命令时，作为未知指令给出明确反馈。
 * 处理集中在 session attach 之前，不逐个命令重复实现。
 */
export function registerSlashPrefixCompatibility(ctx: Context) {
  ctx.on('attach', (session) => {
    if (canRespondToCommands(session)) return
    session.argv = undefined
    // Koishi also uses these flags to decide whether to suggest commands.
    session.stripped.appel = false
    session.stripped.prefix = ''
  })

  ctx.before('command/execute', ({ session }) => {
    if (session && !canRespondToCommands(session)) return ''
  })

  ctx.before('attach', (session: Session) => {
    const stripped = session.stripped
    if (!canRespondToCommands(session)) return
    stripped.prefix ??= ''
    // The core parser otherwise ignores messages that mention someone else.
    if (session.isDirect && stripped.hasAt) stripped.appel = true
    const content = stripped?.content
    if (!content) return
    const slash = content.startsWith('/')
    const body = slash ? content.slice(1) : content
    if (!body || /^\s/.test(body)) return
    const token = body.split(/\s/, 1)[0]
    if (!token) return

    const command = ctx.$commander.resolve(normalizeCommandToken(token))
    if (command) {
      if (slash) {
        stripped.content = body
        stripped.prefix = ''
      }
      return
    }

    // An exact alias (including commands without arguments) always wins.
    const alias = joinedAliases.find(name => token.startsWith(name) && token.length > name.length
      && ctx.$commander.resolve(name))
    if (alias) {
      stripped.content = alias + ' ' + body.slice(alias.length)
      stripped.prefix = ''
      return
    }
    if (!slash) return

    session.response = async () => `未找到指令“${h.escape(`/${token}`)}”。\n输入 帮助 查看分类菜单。`
  })
}
