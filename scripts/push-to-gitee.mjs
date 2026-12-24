import { spawnSync } from 'node:child_process'
import { dirname, resolve } from 'node:path'
import { createInterface } from 'node:readline/promises'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const destination = 'https://gitee.com/xianyumol/deadlockbot.git'
const upstream = 'origin/main'
const projectPaths = ['.', ':(exclude).vscode/', ':(exclude)a.txt']

function git(args, { interactive = false } = {}) {
  const result = spawnSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: interactive ? 'inherit' : ['ignore', 'pipe', 'pipe'],
  })
  if (result.error?.code === 'ENOENT') throw new Error('找不到 Git，请先安装 Git for Windows。')
  if (result.error) throw result.error
  if (result.status !== 0) {
    throw new Error(result.stderr?.trim() || `git ${args[0]} 执行失败。`)
  }
  return result.stdout ?? ''
}

function ensurePublishable(files) {
  const blocked = files.split('\0').filter(file =>
    /^koishi_dev_env\//i.test(file) ||
    /^sensitive_texts\/.*\.(?:txt|json)$/i.test(file) ||
    /(?:^|\/)(?:koishi\.yml|\.env(?:\.[^/]*)?|sensitive-words(?:\.backup)?\.json)$/i.test(file) ||
    /\.(?:db|sqlite3?)(?:-(?:wal|shm|journal))?$/i.test(file),
  )
  if (blocked.length) {
    throw new Error(`发现不应上传的文件，已停止。\n${[...new Set(blocked)].join('\n')}`)
  }
}

async function main() {
  if (git(['branch', '--show-current']).trim() !== 'main') {
    throw new Error('请在 main 分支运行此脚本。')
  }
  if (git(['remote', 'get-url', '--push', 'origin']).trim() !== destination) {
    throw new Error(`当前 origin 的推送地址与项目仓库不一致。\n预期地址：${destination}`)
  }

  ensurePublishable(git(['diff', '--cached', '--name-only', '-z']))
  ensurePublishable(git(['log', '--format=', '--name-only', '-z', '-m', `${upstream}..HEAD`]))
  git(['add', '-A', '--', ...projectPaths])
  ensurePublishable(git(['diff', '--cached', '--name-only', '-z']))

  const staged = git(['-c', 'core.quotePath=false', 'diff', '--cached', '--name-status']).trim()
  const ahead = git(['log', '--oneline', `${upstream}..HEAD`]).trim()
  if (!staged && !ahead) {
    console.log('没有需要提交或推送的更新。')
    return
  }
  if (staged) console.log(`本次待提交的文件\n${staged}\n`)
  if (ahead) console.log(`本地待推送的提交\n${ahead}\n`)

  const prompt = createInterface({ input: process.stdin, output: process.stdout })
  let message
  try {
    const answer = (await prompt.question('确认推送到 Gitee？输入 Y 继续，直接回车取消：')).trim()
    if (answer.toLowerCase() !== 'y') {
      console.log('已取消，暂存内容保留。')
      return
    }
    if (staged) {
      message = (await prompt.question('输入要群发的更新说明，直接回车静默更新：')).trim()
    }
  } finally {
    prompt.close()
  }

  if (staged) {
    let author = []
    try {
      git(['var', 'GIT_AUTHOR_IDENT'])
      git(['var', 'GIT_COMMITTER_IDENT'])
    } catch {
      author = ['-c', 'user.name=xianyumol', '-c', 'user.email=deadlockbot@example.invalid']
    }
    git([...author, 'commit', '-m', message || '更新 Deadlock 机器人',
      '-m', `Deadlock-Notify: ${message ? 'yes' : 'no'}`], { interactive: true })
  }
  git(['push', 'origin', 'main'], { interactive: true })
  console.log('已推送到 Gitee。服务器可运行 update-server.cmd 获取更新。')
}

try {
  await main()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
