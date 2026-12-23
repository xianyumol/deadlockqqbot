import { Context, Session } from 'koishi'
import { Config } from './config'

export function registerAutoAccept(ctx: Context, config: Config) {
  async function approve(session: Session, method: 'handleFriendRequest' | 'handleGuildRequest', label: string) {
    const raw = (session as Session & {
      onebot?: { post_type?: string; request_type?: string; sub_type?: string; flag?: unknown }
    }).onebot
    const isFriend = method === 'handleFriendRequest'
    const matchesRaw = raw?.post_type === 'request' && (isFriend
      ? raw.request_type === 'friend'
      : raw.request_type === 'group' && raw.sub_type === 'invite')
    const flag = matchesRaw ? raw.flag : undefined
    const id = typeof flag === 'string' || typeof flag === 'number' ? String(flag) : session.messageId
    const adapter = session.bot.constructor.name
    ctx.logger.info('收到%s，平台=%s，适配器=%s。', label, session.platform, adapter)
    if (!id) {
      ctx.logger.warn('%s缺少审批请求 ID，无法自动接受。', label)
      return
    }
    try {
      if (typeof session.bot[method] !== 'function') {
        ctx.logger.warn('适配器 %s 未实现%s审批接口。', adapter, label)
        return
      }
      await session.bot[method](id, true)
      ctx.logger.info('已自动接受%s。', label)
    } catch (error) {
      const failure = error as { retcode?: unknown; code?: unknown; status?: unknown } | undefined
      const code = [failure?.retcode, failure?.code, failure?.status].find(value =>
        typeof value === 'number' || (typeof value === 'string' && /^[A-Z0-9_-]{1,32}$/i.test(value)))
      ctx.logger.warn('自动接受%s失败，适配器=%s，错误码=%s。', label, adapter, code ?? '未知')
    }
  }

  const friends = config.autoAcceptFriends === true
  const groups = config.autoAcceptGroupInvites === true
  ctx.on('ready', () => {
    ctx.logger.info('自动接受好友申请=%s，自动接受群聊邀请=%s。', friends ? '开启' : '关闭', groups ? '开启' : '关闭')
    if ((friends || groups) && ctx.bots.some(bot => bot.platform === 'qq' && bot.constructor.name === 'QQBot')) {
      ctx.logger.warn('官方 QQ 适配器只上报添加完成事件，不提供普通 QQ 好友申请或群聊邀请的审批事件。')
    }
  })

  if (friends) {
    ctx.on('friend-request', session => approve(session, 'handleFriendRequest', '好友申请'))
  }
  if (groups) {
    ctx.on('guild-request', session => approve(session, 'handleGuildRequest', '群聊邀请'))
  }
}
