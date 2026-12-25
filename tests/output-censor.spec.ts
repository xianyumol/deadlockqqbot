import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { Context } from '@koishijs/core'
import memory from '@koishijs/plugin-database-memory'
import { HTTP } from '@koishijs/plugin-http'
import mock from '@koishijs/plugin-mock'
import { Config } from '../src/config'
import * as plugin from '../src'
import {
  AhoCorasick,
  collectTrustedLiterals,
  createBeforeSendHandler,
  extractSourceLiterals,
  extractTrustedOutputLiterals,
  formatOutputCensorNotice,
  isPlainTextMessage,
  loadSensitiveWords,
} from '../src/output-censor'

const baseConfig: Config = {
  apiKey: 'test-key',
  baseUrl: 'http://127.0.0.1:1',
  language: 'schinese',
  timeout: 1000,
  defaultMatchCount: 5,
  maxMatchCount: 10,
  assetCacheTtl: 60000,
  maxMessageLength: 400,
}

describe('出站违禁词过滤', () => {
  it('装备名和数值片段免过滤，前后的普通违禁词依旧替换和记录', () => {
    const logs: string[] = []
    const filter = createBeforeSendHandler(new AhoCorasick(['爆发', '秘术爆发', '123', '3,123', '１２３', '违禁词']),
      s => logs.push(s))
    const session = { content: '秘术爆发 3,123 123.5% 012345 １２３ 违禁词 爆发', elements: [{type:'text'}] }
    filter(session)
    assert.equal(session.content, '秘术爆发 3,123 123.5% 012345 １２３ *** **')
    assert.equal(logs.length,1)
  })
  it('AC 自动机单次扫描可命中多词、重叠词并支持替换', () => {
    const automaton = new AhoCorasick(['加群', '代练', '违禁词1', 'ab', 'bc'])
    assert.equal(automaton.contains('欢迎加群一起玩'), true)
    assert.equal(automaton.contains('正常消息'), false)
    assert.equal(automaton.contains(''), false)

    const matches = automaton.findAll('加群代练和abc')
    assert.equal(matches.length, 4)
    assert.equal(matches.some(match => match.word === '加群'), true)
    assert.equal(matches.some(match => match.word === '代练'), true)
    assert.equal(matches.some(match => match.word === 'ab'), true)
    assert.equal(matches.some(match => match.word === 'bc'), true)
    assert.equal(automaton.replace('加群xyz', '*'), '**xyz')
    assert.equal(automaton.replace('加群加群和abc'), '****和***')
    assert.equal(new AhoCorasick(['𠮷字']).replace('𠮷字'), '**')
  })

  it('放行 .com 的命中，保留重叠或同条消息中的其他命中', () => {
    const handler = createBeforeSendHandler(new AhoCorasick(['.com', 'blocked.com', '违禁词']), () => {})
    for (const [input, expected] of [
      ['steamcommunity.com', 'steamcommunity.com'],
      ['blocked.com', '***********'],
      ['example.com 违禁词', 'example.com ***'],
    ]) {
      const session = { content: input, elements: [{ type: 'text' }] }
      handler(session)
      assert.equal(session.content, expected)
    }
  })

  it('before-send 仅替换命中内容，并在日志记录命中词和原始消息', () => {
    const automaton = new AhoCorasick(['加群', '代练'])
    const logs: string[] = []
    const handler = createBeforeSendHandler(automaton, message => logs.push(message))
    const hitNotice = formatOutputCensorNotice(['加群'])
    assert.equal(hitNotice, '[替换] 命中违禁词：加群')
    assert.equal(formatOutputCensorNotice([]), '[替换] 命中违禁词')
    assert.equal(formatOutputCensorNotice(['a', 'b', 'a']), '[替换] 命中违禁词：a、b')
    assert.equal(
      formatOutputCensorNotice(['a', 'b', 'c', 'd', 'e', 'f']),
      '[替换] 命中违禁词：a、b、c、d、e、f',
    )

    const hit = { content: '这里有加群', elements: [{ type: 'text' }] }
    assert.equal(isPlainTextMessage(hit), true)
    assert.equal(handler(hit), undefined)
    assert.equal(hit.content, '这里有**')
    assert.doesNotMatch(hit.content, /加群|代练/)
    assert.deepEqual(logs, [`${hitNotice}。原始消息："这里有加群"`])

    const normal = { content: '正常消息', elements: [{ type: 'text' }] }
    handler(normal)
    assert.equal(normal.content, '正常消息')

    const image = { content: 'img-加群', elements: [{ type: 'text' }, { type: 'img' }] }
    handler(image)
    assert.equal(image.content, 'img-加群')

    const empty = { content: undefined, elements: [] }
    handler(empty)
    assert.equal(empty.content, undefined)
    assert.deepEqual(logs, [`${hitNotice}。原始消息："这里有加群"`])
  })

  it('源码字面量提取支持转义、模板静态片段并跳过注释和正则', () => {
    const source = [
      '// 注释里的"内容"不应提取',
      "const a = '单引号\\n换行'",
      'const b = "双引号\\u52a0"',
      'const c = `模板${flag ? \'条件\' : "否则"}结尾`',
      'const re = /["\']/g',
      "const d = 'ok'",
    ].join('\n')
    const literals = extractSourceLiterals(source)
    for (const expected of ['单引号\n换行', '双引号加', '模板', '条件', '否则', '结尾', 'ok']) {
      assert.equal(literals.includes(expected), true, `缺少字面量：${expected}`)
    }
    assert.equal(literals.includes('注释里的"内容"不应提取'), false)
  })

  it('可信文案提取保留所有代码文字（含 ASCII），并可递归收集目录中的代码字面量', () => {
    const filtered = extractTrustedOutputLiterals(
      "const a = 'text'; const b = '机器人固定输出'; const c = 'hello world'; const d = '加'; const e = 'x'; const f = ' '",
    )
    assert.deepEqual(
      new Set(filtered),
      new Set(['text', '机器人固定输出', 'hello world', '加']),
    )

    const dir = mkdtempSync(join(process.cwd(), '.test-censor-literals-'))
    try {
      mkdirSync(join(dir, 'nested'))
      writeFileSync(
        join(dir, 'sample.js'),
        "exports.a = '机器人静态输出'\nexports.b = '加群'",
        'utf8',
      )
      writeFileSync(join(dir, 'sample.d.ts'), "declare const x: '类型字面量'", 'utf8')
      writeFileSync(join(dir, 'nested', 'nested.ts'), 'export const y = `模板文案`', 'utf8')
      const collected = new Set(collectTrustedLiterals(dir))
      assert.equal(collected.has('机器人静态输出'), true)
      assert.equal(collected.has('加群'), true)
      assert.equal(collected.has('模板文案'), true)
      assert.equal(collected.has('类型字面量'), false)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('白名单优先级：精确与正则整条放行，可信片段完整覆盖才豁免，其余内容继续过滤', () => {
    const automaton = new AhoCorasick(['测试违禁词', '加群'])
    const logs: string[] = []
    const invalid: string[] = []
    const handler = createBeforeSendHandler(automaton, message => logs.push(message), {
      exact: ['这里有测试违禁词'],
      patterns: ['^公告：[\\s\\S]*$', '[invalid'],
      trustedLiterals: ['机器人静态测试违禁词文案'],
      onInvalidPattern: pattern => invalid.push(pattern),
    })
    assert.deepEqual(invalid, ['[invalid'])

    const exact = { content: '这里有测试违禁词', elements: [{ type: 'text' }] }
    handler(exact)
    assert.equal(exact.content, '这里有测试违禁词')

    const pattern = { content: '公告：加群', elements: [{ type: 'text' }] }
    handler(pattern)
    assert.equal(pattern.content, '公告：加群')

    const trusted = { content: '机器人静态测试违禁词文案', elements: [{ type: 'text' }] }
    handler(trusted)
    assert.equal(trusted.content, '机器人静态测试违禁词文案')

    const mixed = { content: '机器人静态测试违禁词文案 加群', elements: [{ type: 'text' }] }
    handler(mixed)
    const mixedNotice = formatOutputCensorNotice(['加群'])
    assert.equal(mixed.content, '机器人静态测试违禁词文案 **')

    const user = { content: '用户输入测试违禁词', elements: [{ type: 'text' }] }
    handler(user)
    const userNotice = formatOutputCensorNotice(['测试违禁词'])
    assert.equal(user.content, '用户输入*****')

    const partial = { content: '这里有测试违禁词 加群', elements: [{ type: 'text' }] }
    handler(partial)
    const partialNotice = formatOutputCensorNotice(['测试违禁词', '加群'])
    assert.equal(partial.content, '这里有***** **')

    assert.equal(logs.length, 3)
    assert.deepEqual(logs, [
      `${mixedNotice}。原始消息："机器人静态测试违禁词文案 加群"`,
      `${userNotice}。原始消息："用户输入测试违禁词"`,
      `${partialNotice}。原始消息："这里有测试违禁词 加群"`,
    ])

    const playerHandler = createBeforeSendHandler(new AhoCorasick(['玩家资料']), () => {}, {
      trustedLiterals: ['【玩家资料】', '玩家'],
    })
    const botText = { content: '【玩家资料】', elements: [{ type: 'text' }] }
    playerHandler(botText)
    assert.equal(botText.content, '【玩家资料】')
    const spoofed = { content: '【玩家资料】玩家资料', elements: [{ type: 'text' }] }
    playerHandler(spoofed)
    assert.equal(spoofed.content, '【玩家资料】****')
    const partialUser = { content: '玩家资料', elements: [{ type: 'text' }] }
    playerHandler(partialUser)
    assert.equal(partialUser.content, '****')
  })

  it('deadlock 插件启动时注册 before-send 并替换命中输出', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(wordFile, JSON.stringify(['测试违禁词', '加群']), 'utf8')
    const app = await startApp(wordFile)
    try {
      const client = app.mock.client('censor-user')
      app.$commander.command('censor-test', '测试出站过滤').action(() => '这里有测试违禁词')
      app.$commander.command('normal-test', '测试正常放行').action(() => '正常回复内容')

      const logs: string[] = []
      const originalLog = console.log
      console.log = (...args: unknown[]) => { logs.push(args.join(' ')) }
      let messages: string[]
      try {
        messages = await client.receive('censor-test')
      } finally {
        console.log = originalLog
      }
      assert.equal(messages.join('\n'), '这里有*****')
      assert.equal(messages.join('\n').includes('测试违禁词'), false)
      assert.deepEqual(logs, [`${formatOutputCensorNotice(['测试违禁词'])}。原始消息："这里有测试违禁词"`])

      const normal = await client.receive('normal-test')
      assert.match(normal.join('\n'), /正常回复内容/)
    } finally {
      await app.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('修复重复和末尾逗号，保留词条内的标点并启用过滤', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-'))
    const wordFile = join(dir, 'synthetic-words.json')
    const first = '测试,"带引号",,词条'
    const second = '第二个测试词'
    writeFileSync(wordFile, `[${JSON.stringify(first)},,\n${JSON.stringify(second)},\n]`, 'utf8')
    let app: Context | undefined
    try {
      let repaired = false
      assert.deepEqual(loadSensitiveWords(wordFile, () => { repaired = true }), [first, second])
      assert.equal(repaired, true)
      const bot = app = await startApp(wordFile)
      const client = bot.mock.client('censor-duplicate-comma-user')
      bot.$commander.command('censor-duplicate-comma-test').action(() => second)
      assert.equal((await client.receive('censor-duplicate-comma-test')).join('\n'), '******')

      writeFileSync(wordFile, `[${JSON.stringify(first)},,42]`, 'utf8')
      assert.throws(() => loadSensitiveWords(wordFile), /^Error: 词库 JSON 格式无效/)
    } finally {
      await app?.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('自动加入代码中编写的静态文案白名单，同时继续过滤用户输入中的违禁词', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-auto-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(wordFile, JSON.stringify(['玩家资料', '加群']), 'utf8')
    const app = await startApp(wordFile)
    try {
      const client = app.mock.client('censor-auto-user')
      app.$commander.command('censor-auto-test [text:text]', '测试自动白名单')
        .action((_, text) => `【玩家资料】${text ?? ''}`)

      const safe = await client.receive('censor-auto-test 正常内容')
      assert.match(safe.join('\n'), /【玩家资料】正常内容/)

      const user = await client.receive('censor-auto-test 玩家资料')
      assert.equal(user.join('\n'), '【玩家资料】****')

      const banned = await client.receive('censor-auto-test 加群')
      assert.equal(banned.join('\n'), '【玩家资料】**')
    } finally {
      await app.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('help 2 中的代码文案全部命中自动白名单，且不会因尖括号被解析出额外标签', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-help-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(
      wordFile,
      JSON.stringify(['bi', 'live-publish', '直播地址', '直播', '玩家', '比赛', 'player']),
      'utf8',
    )
    const app = await startApp(wordFile, { outputMode: 'text' })
    try {
      const client = app.mock.client('censor-help-user')
      const messages = await client.receive('help 2')
      const text = messages.join('\n')
      assert.match(text, /【玩家段位信息和比赛查询】/)
      assert.match(text, /上报直播 直播地址 \[比赛ID或房间码\] +\/ +live-publish/)
      assert.doesNotMatch(text, /<\/直播地址>|命中违禁词/)
      for (const message of messages) {
        assert.doesNotMatch(message, /^\[过滤\]/)
      }

      const accountHelp = (await client.receive('help 1')).join('\n')
      assert.match(accountHelp, /【账户与绑定】[\s\S]*绑定 \[玩家\] +\/ +bind[\s\S]*unbind — 解除当前 Steam 账户绑定/)
      assert.doesNotMatch(accountHelp, /命中违禁词/)
    } finally {
      await app.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('配置白名单支持精确和正则整条放行，并可关闭自动白名单', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-config-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(wordFile, JSON.stringify(['玩家资料', '加群']), 'utf8')
    const app = await startApp(wordFile, {
      outputCensorWhitelist: ['整条精确放行加群'],
      outputCensorWhitelistPatterns: ['^公告：[\\s\\S]*$', '[invalid'],
    })
    const disabledApp = await startApp(wordFile, { outputCensorAutoWhitelist: false })
    try {
      const client = app.mock.client('censor-config-user')
      app.$commander.command('censor-config-test [text:text]', '测试配置白名单')
        .action((_, text) => text ?? '')

      const exact = await client.receive('censor-config-test 整条精确放行加群')
      assert.match(exact.join('\n'), /整条精确放行加群/)

      const pattern = await client.receive('censor-config-test 公告：加群')
      assert.match(pattern.join('\n'), /公告：加群/)

      const blocked = await client.receive('censor-config-test 其他加群')
      assert.equal(blocked.join('\n'), '其他**')

      const autoDisabled = disabledApp.mock.client('censor-auto-disabled-user')
      disabledApp.$commander.command('censor-auto-disabled-test', '测试关闭自动白名单')
        .action(() => '【玩家资料】')
      const disabled = await autoDisabled.receive('censor-auto-disabled-test')
      assert.equal(disabled.join('\n'), '【****】')
    } finally {
      await app.stop()
      await disabledApp.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('outputCensorShowMatches 为 false 时控制台也只记录通用提示', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-generic-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(wordFile, JSON.stringify(['加群']), 'utf8')
    const app = await startApp(wordFile, { outputCensorShowMatches: false })
    try {
      const client = app.mock.client('censor-generic-user')
      app.$commander.command('censor-generic-test', '测试通用过滤提示').action(() => '这里有加群')
      const logs: string[] = []
      const originalLog = console.log
      console.log = (...args: unknown[]) => { logs.push(args.join(' ')) }
      try {
        const messages = await client.receive('censor-generic-test')
        assert.equal(messages.join('\n'), '这里有**')
        assert.deepEqual(logs, ['[替换] 命中违禁词'])
      } finally {
        console.log = originalLog
      }
    } finally {
      await app.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('outputCensorEnabled 为 false 时关闭检测，即使词库文件存在也不过滤', async () => {
    const dir = mkdtempSync(join(process.cwd(), '.test-output-censor-switch-'))
    const wordFile = join(dir, 'synthetic-words.json')
    writeFileSync(wordFile, JSON.stringify(['加群']), 'utf8')
    const app = await startApp(wordFile, { outputCensorEnabled: false })
    try {
      const client = app.mock.client('censor-switch-user')
      app.$commander.command('censor-switch-test', '测试检测开关').action(() => '这里有加群')
      const messages = await client.receive('censor-switch-test')
      assert.match(messages.join('\n'), /这里有加群/)
    } finally {
      await app.stop()
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('outputCensorWordFile 为空时禁用过滤且不影响启动', async () => {
    const app = await startApp('')
    try {
      const client = app.mock.client('censor-disabled-user')
      app.$commander.command('censor-disabled-test', '测试禁用').action(() => '这里有测试违禁词')
      const messages = await client.receive('censor-disabled-test')
      assert.match(messages.join('\n'), /这里有测试违禁词/)
    } finally {
      await app.stop()
    }
  })
})

async function startApp(wordFile: string, overrides: Partial<Config> = {}) {
  const app = new Context()
  app.plugin(mock as any)
  app.plugin(memory as any)
  app.plugin(HTTP as any)
  app.plugin(plugin, {
    ...baseConfig,
    outputCensorWordFile: wordFile,
    ...overrides,
  })
  await app.start()
  return app
}
