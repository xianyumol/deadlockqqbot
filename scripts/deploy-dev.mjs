#!/usr/bin/env node
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gunzipSync } from 'node:zlib'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageName = 'koishi-plugin-deadlock'
const defaultTarget = join(root, 'koishi_dev_env', 'deadlockbotV1.0')

const usage = `用法：
  npm run deploy:dev
  npm run deploy:dev -- <Koishi目录>
  npm run deploy:dev:start
  node scripts/deploy-dev.mjs [--koishi-dir <Koishi目录>] [--start]

  --koishi-dir <目录>  指定 Koishi 开发环境，默认 ${defaultTarget}
                       （也可设置环境变量 KOISHI_DEV_DIR）
  --preserve-config    要求已有启用的 deadlock 配置，跳过配置文件写入
  --start              部署完成后在前台执行目标的 npm run dev
  --help               显示帮助`

function parseArgs(argv) {
  const options = {
    target: process.env.KOISHI_DEV_DIR ? resolve(process.env.KOISHI_DEV_DIR) : defaultTarget,
    start: false,
    preserveConfig: false,
    help: false,
    positionalTarget: false,
  }
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--help' || arg === '-h') options.help = true
    else if (arg === '--start') options.start = true
    else if (arg === '--preserve-config') options.preserveConfig = true
    else if (arg === '--koishi-dir' || arg === '--target') {
      const value = argv[i + 1]
      if (!value || value.startsWith('--')) throw new Error(`${arg} 后需要提供 Koishi 目录。`)
      options.target = resolve(process.cwd(), value)
      i += 1
    } else if (arg.startsWith('--koishi-dir=') || arg.startsWith('--target=')) {
      const value = arg.slice(arg.indexOf('=') + 1)
      if (!value) throw new Error(`${arg.split('=')[0]} 后需要提供 Koishi 目录。`)
      options.target = resolve(process.cwd(), value)
    } else if (!arg.startsWith('-') && !options.positionalTarget) {
      options.target = resolve(process.cwd(), arg)
      options.positionalTarget = true
    } else {
      throw new Error(`未知参数：${arg}`)
    }
  }
  return options
}

function npmInvocation(args) {
  if (process.env.npm_execpath) {
    return { command: process.execPath, args: [process.env.npm_execpath, ...args], shell: false }
  }
  return {
    command: process.platform === 'win32' ? 'npm.cmd' : 'npm',
    args,
    shell: process.platform === 'win32',
  }
}

function runNpm(args, cwd, { capture = false } = {}) {
  const invocation = npmInvocation(args)
  const result = spawnSync(invocation.command, invocation.args, {
    cwd,
    encoding: 'utf8',
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    shell: invocation.shell,
  })
  if (result.error) throw new Error(`无法执行 npm ${args[0]}：${result.error.message}`)
  if (result.status !== 0) {
    const detail = capture ? `\n${(result.stderr || result.stdout || '').trim()}` : ''
    throw new Error(`npm ${args[0]} 失败（退出码 ${result.status}）${detail}`)
  }
  return result
}

function validateTarget(target) {
  const required = ['koishi.yml', 'package.json', join('node_modules', 'koishi')]
  for (const entry of required) {
    if (!existsSync(join(target, entry))) {
      throw new Error(`目标不是可用的 Koishi 项目，缺少：${join(target, entry)}`)
    }
  }
  const yamlPath = join(target, 'koishi.yml')
  const content = readFileSync(yamlPath, 'utf8')
  if (!/^\uFEFF?plugins:\s*(?:#.*)?$/m.test(content)) {
    throw new Error(`无法在 ${yamlPath} 中找到顶层 plugins 配置。`)
  }
  if (!/^\s+http(?::[^\s:]+)?\s*:/m.test(content)) {
    throw new Error('开发环境未启用 HTTP 服务，请先在 koishi.yml 中启用 http 插件。')
  }
  if (!/^\s+database-(?:sqlite|postgres|mysql|mongo)(?::[^\s:]+)?\s*:/m.test(content)) {
    throw new Error('开发环境未启用受支持的数据库服务，请先启用 SQLite 或 PostgreSQL 等 database 插件。')
  }
  if (/^\s+help(?::[^\s:]+)?\s*:/m.test(content)) {
    throw new Error('开发环境启用了 Koishi 内置 help 插件，会与本插件的自定义 help 指令冲突。请给该配置键添加 ~ 前缀禁用后重试。')
  }
  return content
}

function envFileHasValue(filePath, name) {
  if (!existsSync(filePath)) return false
  for (const line of readFileSync(filePath, 'utf8').split(/\r?\n/)) {
    const match = line.match(/^\s*(?:export\s+)?([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/)
    if (match?.[1] !== name) continue
    let value = match[2].trim()
    if (value.length >= 2 && ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'")))) {
      value = value.slice(1, -1)
    }
    return value.trim().length > 0
  }
  return false
}

function addDeadlockConfig(content, includeApiKey) {
  if (/^  ~?(?:deadlock|koishi-plugin-deadlock)(?::[^\s:]+)?\s*:/m.test(content)) {
    return { content, changed: false, existing: true }
  }

  const bom = content.startsWith('\uFEFF') ? '\uFEFF' : ''
  const body = bom ? content.slice(1) : content
  const eol = body.includes('\r\n') ? '\r\n' : '\n'
  const lines = body.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()

  const pluginsIndex = lines.findIndex(line => /^plugins:\s*(?:#.*)?$/.test(line))
  if (pluginsIndex < 0) throw new Error('koishi.yml 缺少顶层 plugins 配置。')

  let insertAt = lines.length
  for (let i = pluginsIndex + 1; i < lines.length; i += 1) {
    if (/^\S/.test(lines[i]) && !/^#/.test(lines[i])) {
      insertAt = i
      break
    }
  }

  const block = ['  deadlock:']
  if (includeApiKey) block.push('    apiKey: ${{ env.DEADLOCK_API_KEY }}')
  block.push(
    '    baseUrl: https://api.deadlock-api.com',
    '    language: schinese',
    '    timeout: 10000',
    '    defaultMatchCount: 5',
    '    maxMatchCount: 10',
    '    assetCacheTtl: 86400000',
    '    maxMessageLength: 400',
  )

  if (insertAt > 0 && lines[insertAt - 1].trim() !== '') {
    if (insertAt === lines.length) {
      lines.push('')
    } else {
      lines.splice(insertAt, 0, '')
      insertAt += 1
    }
  }
  lines.splice(insertAt, 0, ...block)
  return { content: `${bom}${lines.join(eol)}${eol}`, changed: true, existing: false }
}

function parsePackedFilename(result) {
  let data
  try {
    data = JSON.parse((result.stdout || '').trim())
  } catch {
    throw new Error('无法解析 npm pack 的输出。')
  }
  const filename = Array.isArray(data) ? data[0]?.filename : data?.filename
  if (!filename) throw new Error('npm pack 未返回 tarball 文件名。')
  return filename
}

function readTarString(buffer, start, length) {
  const slice = buffer.subarray(start, start + length)
  const end = slice.indexOf(0)
  return slice.subarray(0, end === -1 ? slice.length : end).toString('utf8')
}

function parsePaxPath(text) {
  let path
  for (const line of text.split('\n')) {
    const match = line.match(/^\d+ path=(.*)$/)
    if (match) path = match[1]
  }
  return path
}

function extractTarGz(tarball, dest) {
  const archive = gunzipSync(readFileSync(tarball))
  let offset = 0
  let pendingName

  while (offset + 512 <= archive.length) {
    const header = archive.subarray(offset, offset + 512)
    if (header.every(byte => byte === 0)) break

    const rawName = readTarString(header, 0, 100)
    const prefix = readTarString(header, 345, 155)
    const sizeText = readTarString(header, 124, 12).trim()
    const size = sizeText ? parseInt(sizeText, 8) : 0
    const type = String.fromCharCode(header[156] || 48)
    if (!Number.isFinite(size) || size < 0) throw new Error('tarball 文件头无效。')

    const dataStart = offset + 512
    const dataEnd = dataStart + size
    if (dataEnd > archive.length) throw new Error('tarball 数据不完整。')
    const data = archive.subarray(dataStart, dataEnd)
    offset = dataStart + Math.ceil(size / 512) * 512

    if (type === 'x' || type === 'g') {
      if (type === 'x') pendingName = parsePaxPath(data.toString('utf8'))
      continue
    }
    if (type === 'L') {
      pendingName = data.toString('utf8').replace(/\0+$/, '')
      continue
    }

    let entryName = pendingName ?? (prefix ? `${prefix}/${rawName}` : rawName)
    pendingName = undefined
    entryName = entryName.replace(/\\/g, '/').replace(/^package\//, '').replace(/^\.\//, '')
    if (!entryName) continue

    const target = resolve(dest, entryName)
    const rel = relative(dest, target)
    if (!rel || rel.startsWith('..') || rel.includes(':')) {
      throw new Error(`tarball 包含不安全路径：${entryName}`)
    }

    if (type === '5') {
      mkdirSync(target, { recursive: true })
      continue
    }
    if (type !== '0' && type !== '\0') continue

    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, data)
  }
}

function installTarball(target, tarball) {
  const modules = join(target, 'node_modules')
  const installed = join(modules, packageName)
  const backup = join(modules, `.${packageName}.backup-${process.pid}`)
  let moved = false

  if (existsSync(installed)) {
    try {
      rmSync(backup, { recursive: true, force: true })
      renameSync(installed, backup)
      moved = true
    } catch (error) {
      throw new Error(`无法替换已安装的插件，请先停止开发机器人后重试：${error.message}`)
    }
  }

  try {
    rmSync(installed, { recursive: true, force: true })
    mkdirSync(installed, { recursive: true })
    extractTarGz(tarball, installed)
    // The installed plugin is outside the source checkout on the server.
    const history = spawnSync('git', ['log', '-50', '--format=%H%x09%(trailers:key=Deadlock-Notify,valueonly,separator=%x2C)%x09%s'], { cwd: root, encoding: 'utf8' })
    if (history.status === 0 && history.stdout.trim()) {
      const commits = history.stdout.trimEnd().split(/\r?\n/).map(line => {
        const [id, marker, ...parts] = line.split('\t')
        const title = parts.join(' ').trim()
        const notify = marker ? marker === 'yes' : title !== '更新 Deadlock 机器人'
        return { id, title, notify }
      })
      writeFileSync(join(installed, 'lib', 'git-history.json'), JSON.stringify(commits))
    } else {
      console.warn('未读取到 Git 提交记录，本次部署跳过机器人更新通报。')
    }
    // Offline installs also need the canvas module and this machine's native binary.
    const canvas = join(root, 'node_modules', '@napi-rs', 'canvas')
    if (existsSync(canvas)) {
      const { optionalDependencies } = JSON.parse(readFileSync(join(canvas, 'package.json'), 'utf8'))
      for (const name of ['@napi-rs/canvas', ...Object.keys(optionalDependencies)]) {
        const source = join(root, 'node_modules', name)
        if (existsSync(source)) cpSync(source, join(installed, 'node_modules', name), { recursive: true })
      }
    }
  } catch (error) {
    rmSync(installed, { recursive: true, force: true })
    if (moved) renameSync(backup, installed)
    throw new Error(`离线解包安装失败：${error.message}`)
  }

  rmSync(backup, { recursive: true, force: true })
  return installed
}

function startDev(target) {
  const invocation = npmInvocation(['run', 'dev'])
  const result = spawnSync(invocation.command, invocation.args, {
    cwd: target,
    stdio: 'inherit',
    shell: invocation.shell,
    env: process.env,
  })
  if (result.error) throw new Error(`无法启动开发机器人：${result.error.message}`)
  if (result.signal) process.exitCode = 1
  else if (result.status) process.exitCode = result.status
}

function main() {
  const options = parseArgs(process.argv.slice(2))
  if (options.help) {
    console.log(usage)
    return
  }

  const target = options.target
  console.log(`部署目标：${target}`)
  console.log('请确保开发机器人已停止；重新部署后需要重启才能加载新代码。')
  const yamlPath = join(target, 'koishi.yml')
  const yamlContent = validateTarget(target)
  if (options.preserveConfig && !/^  (?:deadlock|koishi-plugin-deadlock)(?::[^\s:]+)?\s*:/m.test(yamlContent)) {
    throw new Error('保护配置模式要求 koishi.yml 的 plugins 下已启用 deadlock，已停止部署。')
  }

  runNpm(['run', 'build'], root)

  const packDir = mkdtempSync(join(tmpdir(), 'koishi-plugin-deadlock-'))
  let installed
  try {
    const packResult = runNpm(['pack', '--json', '--pack-destination', packDir], root, { capture: true })
    const tarball = join(packDir, parsePackedFilename(packResult))
    installed = installTarball(target, tarball)
    if (!existsSync(join(installed, 'lib', 'index.js'))) {
      throw new Error('安装后的插件缺少 lib/index.js，请检查构建产物。')
    }
  } finally {
    rmSync(packDir, { recursive: true, force: true })
  }

  const envPath = join(target, '.env')
  const hasApiKey = envFileHasValue(envPath, 'DEADLOCK_API_KEY') ||
    Boolean(process.env.DEADLOCK_API_KEY?.trim())
  if (options.preserveConfig) {
    console.log(`已跳过配置文件写入：${yamlPath}`)
  } else {
    const updated = addDeadlockConfig(yamlContent, hasApiKey)
    if (updated.changed) {
      writeFileSync(yamlPath, updated.content, 'utf8')
      console.log(`已向 ${yamlPath} 追加 deadlock 插件配置。`)
    } else {
      console.log(`检测到已有 deadlock 配置，保持不变：${yamlPath}`)
    }
  }

  console.log(`已安装 ${packageName} 到 ${installed}`)
  if (!hasApiKey) {
    console.log('提示：未检测到非空的 DEADLOCK_API_KEY，当前使用空 Key。')
    console.log('请在开发环境 .env 中添加该变量，并在 deadlock 配置的 apiKey 字段填写 ${{ env.DEADLOCK_API_KEY }}。')
  }
  else if (!envFileHasValue(envPath, 'DEADLOCK_API_KEY')) {
    console.log('提示：DEADLOCK_API_KEY 仅存在于当前进程环境，使用独立终端启动时也需要设置该变量。')
  }

  if (options.start) {
    console.log(`正在启动开发机器人：${target}`)
    startDev(target)
  } else {
    console.log(`请重启开发机器人：在 ${target} 运行 npm run dev`)
    console.log('也可以执行 npm run deploy:dev:start 一键部署并启动。')
  }
}

try {
  main()
} catch (error) {
  console.error(`部署失败：${error instanceof Error ? error.message : String(error)}`)
  process.exitCode = 1
}
