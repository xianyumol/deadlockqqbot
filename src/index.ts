import { Context } from 'koishi'
import { DeadlockClient } from './api'
import { Config } from './config'
import { DeadlockStorage } from './database'
import { registerCommands } from './commands'
import { registerHelpMenu } from './help-menu'
import { registerOutputCensor } from './output-censor'
import { registerSlashPrefixCompatibility } from './prefix'
import { registerNumberCopy } from './number-copy'
import { registerRoomResultPoller } from './room-results'
import { registerAutoAccept } from './auto-accept'
import { registerPatchFeed } from './patches'
import { createBroadcast, registerVersionNotice } from './broadcast'

export const name = 'deadlock'
export const inject = ['http', 'database']

export { Config } from './config'
export * from './types'

export function apply(ctx: Context, config: Config) {
  const censor = registerOutputCensor(ctx, config)
  registerSlashPrefixCompatibility(ctx)
  const helpMenu = registerHelpMenu(ctx, config, censor)
  const storage = new DeadlockStorage(ctx)
  storage.setup()
  const client = new DeadlockClient(ctx, config, { storage })
  registerAutoAccept(ctx, config)
  const patches = registerPatchFeed(ctx, config, client, storage, censor)
  const broadcast = createBroadcast(ctx, config, censor)
  registerVersionNotice(ctx, config, storage, broadcast)
  const copies = registerNumberCopy(ctx)
  registerCommands(ctx, config, client, storage, copies, helpMenu, censor, patches, broadcast)
  registerRoomResultPoller(ctx, config, client, storage, copies)
  ctx.on('dispose', () => client.dispose())
}
