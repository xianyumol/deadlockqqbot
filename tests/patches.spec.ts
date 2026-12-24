import assert from 'node:assert/strict'
import type { Context, Session } from 'koishi'
import type { DeadlockClient } from '../src/api'
import type { Config } from '../src/config'
import type { DeadlockStorage } from '../src/database'
import { registerAutoAccept } from '../src/auto-accept'
import { registerPatchFeed } from '../src/patches'
import { AhoCorasick, createBeforeSendHandler } from '../src/output-censor'

describe('Deadlock 补丁和请求处理', () => {
  it('每次查询检查版本，缓存译文，按目标推送一次且重启后不重复', async () => {
    let cached: unknown
    const storage = {
      getAsset: async () => cached ? { data: structuredClone(cached) } : undefined,
      setAsset: async (_key: string, data: unknown) => { cached = structuredClone(data) },
    } as unknown as DeadlockStorage
    let checks = 0
    let translations = 0
    let offline = false
    let date = '2026-12-20T09:00:00Z'
    const sent: Array<{ channel: string; content: string }> = []
    const ctx = {
      logger: { warn() {} },
      on() {},
      setInterval() {},
      bots: [{
        platform: 'onebot',
        selfId: '100',
        async getGuildList() { return { data: [{ id: '200' }, { id: '201' }, { id: '200' }] } },
        async sendMessage(channel: string, content: string) {
          sent.push({ channel, content })
          return ['message-id']
        },
      }],
      http: {
        async post(url: string, body: { text: string }, options: { params: unknown; headers: unknown }) {
          translations++
          assert.equal(url, 'https://uapis.cn/api/v1/ai/translate')
          assert.deepEqual(options.params, { target_lang: 'zh' })
          assert.deepEqual(options.headers, { Authorization: 'Bearer test-key' })
          assert.equal(body.text, 'Test Patch\n\nFixed bugs')
          return { data: { translated_text: '测试补丁\n\n修复了一些问题' } }
        },
      },
    } as unknown as Context
    const client = {
      async getPatches() {
        checks++
        if (offline) throw new Error('API offline')
        return [{
          pub_date: date,
          source: 'steam',
          guid: { text: date },
          title: 'Test Patch',
          content: '<p>Fixed bugs</p>',
          link: 'https://store.steampowered.com/test-patch',
        }]
      },
    } as unknown as DeadlockClient
    const config = {
      uapiKey: 'test-key', timeout: 1000, outputMode: 'text', maxMessageLength: 400,
      patchExcludedGroups: ['201'],
    } as Config
    const logs: string[] = []
    const censor = createBeforeSendHandler(new AhoCorasick(['一些']), message => logs.push(message))
    const feed = registerPatchFeed(ctx, config, client, storage, censor)
    assert.match(await feed.query(1), /中文译文[\s\S]+修复了一些问题/)
    assert.match(await feed.query(1), /测试补丁/)
    assert.equal(checks, 2)
    assert.equal(translations, 1)
    assert.equal(sent.length, 0)

    date = '2026-12-21T09:00:00Z'
    await Promise.all([feed.query(1), feed.query(1)])
    assert.equal(checks, 3)
    assert.equal(translations, 2)
    assert.equal(sent.length, 1)
    assert.equal(sent[0].channel, '200')
    assert.match(sent[0].content, /更新通知[\s\S]+修复了\*\*问题/)
    assert.doesNotMatch(sent[0].content, /一些/)
    assert.match(logs[0], /命中违禁词：一些/)

    offline = true
    const restarted = registerPatchFeed(ctx, config, client, storage)
    assert.match(await restarted.query(1), /本地缓存[\s\S]+修复了一些问题/)
    assert.equal(translations, 2)
    assert.equal(sent.length, 1)
  })

  it('自动接受开关分别控制好友申请和邀请机器人入群', async () => {
    const listeners = new Map<string, (session: Session) => Promise<void>>()
    const ctx = { on: (event: string, listener: (session: Session) => Promise<void>) => listeners.set(event, listener),
      logger: { info() {}, warn() {} } } as unknown as Context
    const approvals: unknown[][] = []
    const session = { messageId: 'request-id', bot: {
      handleFriendRequest: async (...args: unknown[]) => { approvals.push(['friend', ...args]) },
      handleGuildRequest: async (...args: unknown[]) => { approvals.push(['group', ...args]) },
    } } as unknown as Session
    registerAutoAccept(ctx, { autoAcceptFriends: true } as Config)
    assert.deepEqual([...listeners.keys()].filter(key => key !== 'ready'), ['friend-request'])
    await listeners.get('friend-request')!(session)
    await listeners.get('friend-request')!({
      ...session, messageId: undefined,
      onebot: { post_type: 'request', request_type: 'friend', flag: 'onebot-flag' },
    } as unknown as Session)
    listeners.clear()
    registerAutoAccept(ctx, { autoAcceptGroupInvites: true } as Config)
    assert.deepEqual([...listeners.keys()].filter(key => key !== 'ready'), ['guild-request'])
    await listeners.get('guild-request')!(session)
    assert.deepEqual(approvals, [['friend', 'request-id', true], ['friend', 'onebot-flag', true], ['group', 'request-id', true]])
  })
})
