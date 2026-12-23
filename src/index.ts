import { Context } from 'koishi'
import { DeadlockClient } from './api'
import { Config } from './config'
import { DeadlockStorage } from './database'
import { registerCommands } from './commands'
import { registerHelpMenu } from './help-menu'
import { registerOutputCensor } from './output-censor'
import { registerSlashPrefixCompatibility } from './prefix'
import { registerRoomResultPoller } from './room-results'
import { registerAutoAccept } from './auto-accept'
import { registerPatchFeed } from './patches'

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
  registerCommands(ctx, config, client, storage, helpMenu, censor, patches)
  registerRoomResultPoller(ctx, config, client, storage)
  ctx.on('dispose', () => client.dispose())
}
