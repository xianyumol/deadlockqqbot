import { Context, Session } from 'koishi'
import { Config } from './config'

export function registerAutoAccept(ctx: Context, config: Config) {
  async function approve(session: Session, method: 'handleFriendRequest' | 'handleGuildRequest', label: string) {
    if (!session.messageId) {
      ctx.logger.warn('%s缺少请求 ID，无法自动接受。', label)
      return
    }
    try {
      await session.bot[method](session.messageId, true)
      ctx.logger.info('已自动接受%s。', label)
    } catch {
      ctx.logger.warn('自动接受%s失败，请检查适配器是否支持此操作。', label)
    }
  }

  if (config.autoAcceptFriends) {
    ctx.on('friend-request', session => approve(session, 'handleFriendRequest', '好友申请'))
  }
  if (config.autoAcceptGroupInvites) {
    ctx.on('guild-request', session => approve(session, 'handleGuildRequest', '群聊邀请'))
  }
}
