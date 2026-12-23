import { Context, h, Session } from 'koishi'

function normalizeCommandToken(token: string): string {
  return token.toLocaleLowerCase().replace(/_/g, '-')
}

/**
 * 统一兼容指令前的 "/" 前缀：
 * - 命中已注册命令（含以后新增命令和别名）时，只去掉开头的一个 "/"，其余文本原样交给 Koishi 解析；
 * - 未命中任何命令时，作为未知指令给出明确反馈。
 * 处理集中在 session attach 之前，不逐个命令重复实现。
 */
export function registerSlashPrefixCompatibility(ctx: Context) {
  ctx.before('attach', (session: Session) => {
    const stripped = session.stripped
    const content = stripped?.content
    if (!content || !content.startsWith('/')) return
    const body = content.slice(1)
    if (!body || /^\s/.test(body)) return
    const token = body.split(/\s/, 1)[0]
    if (!token) return

    const command = ctx.$commander.resolve(normalizeCommandToken(token))
    if (command) {
      stripped.content = body
      stripped.prefix = ''
      return
    }

    session.response = async () => `未找到指令“${h.escape(`/${token}`)}”。\n输入 help 查看分类菜单。`
  })
}
