'use strict'

const fs = require('node:fs')
const { join, resolve } = require('node:path')
const { homedir } = require('node:os')
const { createRequire } = require('node:module')
const { DatabaseSync } = require('node:sqlite')
const { isDeepStrictEqual } = require('node:util')
const { createHash } = require('node:crypto')
const { serialize } = require('node:v8')

function check(ok, message) {
  if (!ok) throw new Error(message)
}

function candidate(original, password, yaml, database = 'deadlockbot') {
  check(password && !/[\r\n]|\$\{\{/.test(password), '密码格式不能安全写入此配置')
  const lines = original.split('\n')
  function locate(pattern) {
    const matches = lines.map((s,i) => pattern.test(s) ? i : -1).filter(i => i >= 0)
    check(matches.length === 1, '数据库配置结构与预期不同，停止生成')
    return matches[0]
  }
  const pg = locate(/^ *~database-postgres(?::[\w-]+)?:\s*$/)
  const sqlite = locate(/^ *database-sqlite(?::[\w-]+)?:\s*$/)
  const indent = lines[pg].match(/^ */)[0]
  check(!lines.some(s => /^ *database-(postgres|mysql|mongo):/.test(s)), '检测到其他活动数据库')
  const options = { host:'127.0.0.1', port:5432, user:'deadlockbot', password, database }
  const settings = new Set()
  for (let i=pg+1; i<lines.length; i++) {
    const line = lines[i]
    if (/^\s*(?:#.*)?$/.test(line)) continue
    if (!line.startsWith(indent + ' ')) break
    const match = line.match(/^( +)(\w+):/)
    check(match && Object.hasOwn(options,match[2]) && !settings.has(match[2]), '数据库存在额外设置，请人工确认')
    const key = match[2]
    settings.add(key)
    lines[i] = match[0] + ' ' + JSON.stringify(options[key]) + (line.endsWith('\r') ? '\r' : '')
  }
  check(settings.size === 5, 'PostgreSQL 配置不完整')
  const pgKey = lines[pg].trim().slice(0,-1)
  const sqliteKey = lines[sqlite].trim().slice(0,-1)
  lines[pg] = lines[pg].replace('~database-postgres', 'database-postgres')
  lines[sqlite] = lines[sqlite].replace('database-sqlite', '~database-sqlite')
  const output = lines.join('\n')
  let before, after
  try { before = yaml.load(original); after = yaml.load(output) }
  catch { throw new Error('配置语法检查失败，未输出配置') }
  let changed = 0
  function update(group) {
    for (const [key, child] of Object.entries(group)) {
      if (/^group(:|$)/.test(key) && child) update(child)
    }
    if (!Object.hasOwn(group, pgKey) || !Object.hasOwn(group, sqliteKey)) return
    group[pgKey.slice(1)] = options
    group['~' + sqliteKey] = group[sqliteKey]
    delete group[pgKey]
    delete group[sqliteKey]
    changed++
  }
  update(before.plugins)
  check(changed === 1 && isDeepStrictEqual(before, after), '未通过配置差异检查')
  return output
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function fileState(file) {
  // SHM is transient. SQLite reconstructs it from the WAL in the private copy.
  return ['', '-wal', '-journal'].map(suffix => {
    if (suffix && !fs.existsSync(file + suffix)) return null
    return digest(fs.readFileSync(file + suffix))
  })
}

const statFields = ['date','hour','type','selfId','platform','count']
const statKey = row => JSON.stringify(statFields.slice(0,5).map(k => row[k]))

function compareTables(before, current, audit) {
  const list = db => db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name")
    .all().map(row => row.name).filter(name => !name.startsWith('sqlite_') || name === 'sqlite_sequence')
  const names = list(before)
  check(names.length === 14 && names.includes('sqlite_sequence') && names.every(n => /^[\w.]+$/.test(n))
    && isDeepStrictEqual(names, list(current)), '表清单与导入备份不一致，停止生成')
  let changed = false
  for (const name of names) {
    const columns = db => db.prepare('PRAGMA table_info("' + name + '")').all()
    const fields = columns(before)
    check(isDeepStrictEqual(fields, columns(current)), name + ' 表结构有变化，停止生成')
    const keys = name === 'sqlite_sequence' ? ['name'] :
      fields.filter(f => f.pk).sort((a,b) => a.pk - b.pk).map(f => f.name)
    check(keys.length, name + ' 缺少主键')
    if (audit && name === 'analytics.message') {
      check(isDeepStrictEqual(keys, statFields.slice(0,5)) &&
        isDeepStrictEqual(fields.map(f => f.name).sort(), [...statFields].sort()), '统计表字段与预期不符')
      const read = db => db.prepare('SELECT * FROM "analytics.message" NOT INDEXED').all()
      const rows = read(before)
      const baseline = new Map(rows.map(r => [statKey(r), r.count]))
      const now = read(current)
      const seen = new Set(now.map(statKey))
      check(baseline.size === rows.length && seen.size === now.length &&
        seen.size === baseline.size && now.every(r => baseline.has(statKey(r))), '消息统计有新增、删除或重复主键，停止同步')
      const differences = now.filter(r => baseline.get(statKey(r)) !== r.count)
      check(differences.length <= 1, '消息统计有多行变化，停止同步')
      audit.baseline = baseline
      audit.row = differences[0]
      if (audit.row) {
        const old = baseline.get(statKey(audit.row))
        const next = audit.row.count
        console.log('消息统计仅一行变化，导入时', old, '当前 SQLite', next)
        check(Number.isInteger(old) && old >= 0 && Number.isInteger(next) && next > old &&
          next <= 2147483647, '计数未正常增加，停止同步')
      }
      continue
    }
    function scan(db, visit) {
      // Bypass the known broken analytics index. Do not log keys or row values.
      const stmt = db.prepare('SELECT * FROM "' + name + '" NOT INDEXED')
      stmt.setReadBigInts(true)
      const seen = new Set()
      for (const row of stmt.iterate()) {
        const key = digest(serialize(keys.map(k => row[k])))
        check(!seen.has(key), name + ' 存在重复主键，停止生成')
        seen.add(key)
        visit(key, digest(serialize(row)))
      }
    }
    const old = new Map()
    scan(before, (key, value) => old.set(key, value))
    let added = 0, updated = 0
    scan(current, (key, value) => {
      if (!old.has(key)) added++
      else if (old.get(key) !== value) updated++
      old.delete(key)
    })
    if (added || updated || old.size) {
      changed = true
      console.log(name, '新增', added, '修改', updated, '删除', old.size)
    }
  }
  check(!changed, 'SQLite 与导入备份存在实际数据差异，请保留两边数据，不要切换或重复导入。')
  console.log(audit?.row ? '其余数据及自增序列一致。' : 'SQLite 与导入备份的 13 张表及自增序列内容一致。')
}

function verifySource(live, snapshot, base, audit) {
  const state = fileState(live)
  const sidecars = ['-wal','-journal','-shm'].filter(s => fs.existsSync(live+s))
  console.log('SQLite 辅助文件：', sidecars.join(', ') || '无')
  const unchanged = () => check(isDeepStrictEqual(state, fileState(live)),
    '核对期间 SQLite 发生变化，请确认 Koishi 和自动重启任务均已停止。')
  // Never let SQLite open the original files for recovery or create shared memory there.
  const scratch = fs.mkdtempSync(join(base, 'check-'))
  const copy = join(scratch, 'check.db')
  try {
    for (const [i, suffix] of ['', '-wal', '-journal'].entries()) {
      if (state[i] === null) continue
      fs.copyFileSync(live + suffix, copy + suffix, fs.constants.COPYFILE_EXCL)
      check(digest(fs.readFileSync(copy + suffix)) === state[i], '复制期间 SQLite 有写入，请停止机器人后重试')
    }
    unchanged()
    const current = new DatabaseSync(copy)
    try {
      current.exec('PRAGMA query_only=ON')
      const before = new DatabaseSync(snapshot, {readOnly:true})
      try { compareTables(before, current, audit) } finally { before.close() }
    } finally { current.close() }
    unchanged()
    return unchanged
  } finally {
    for (const suffix of ['', '-wal', '-journal', '-shm']) fs.rmSync(copy + suffix, {force:true})
    fs.rmdirSync(scratch)
  }
}

async function syncStat(sql, audit, guard, confirm) {
  const { baseline, row } = audit
  check(baseline, '缺少消息统计表')
  const key = row && statKey(row)
  const old = baseline.get(key)
  async function inspect(tx) {
    const rows = await tx`SELECT date,hour,type,"selfId",platform,count FROM public."analytics.message"`
    check(rows.length === baseline.size, 'PostgreSQL 消息统计行数发生变化')
    let needsUpdate = false
    for (const item of rows) {
      const id = statKey(item)
      if (id === key && item.count === row.count) continue
      check(baseline.has(id) && item.count === baseline.get(id), 'PostgreSQL 消息统计另有变化，拒绝覆盖')
      if (id === key) needsUpdate = true
    }
    return needsUpdate
  }
  if (!await inspect(sql)) return console.log('PostgreSQL 消息统计已与 SQLite 一致，无需写入。')
  check(await confirm(old, row.count), '已取消，未同步')
  await sql.begin(async tx => {
    await tx`SET LOCAL lock_timeout = '3s'`
    await tx`LOCK TABLE public."analytics.message" IN SHARE ROW EXCLUSIVE MODE`
    check(await inspect(tx), '计数已变化，请重新核对')
    guard()
    const updated = await tx`UPDATE public."analytics.message" SET count=${row.count}
      WHERE date=${row.date} AND hour=${row.hour} AND type=${row.type}
        AND "selfId"=${row.selfId} AND platform=${row.platform} AND count=${old}
      RETURNING count`
    check(updated.length === 1 && updated[0].count === row.count && !await inspect(tx), '同步校验失败，已回滚')
    guard()
  })
  console.log('已同步并核对 1 条消息统计。')
}

async function verifyData(sql, db) {
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    .map(r => r.name).filter(n => !n.startsWith('sqlite_'))
  check(tables.length === 13 && tables.every(n => /^[\w.]+$/.test(n)), '备份中的表结构不匹配')
  await sql.begin('read only', async tx => {
    for (const name of tables) {
      const n = db.prepare('SELECT count(*) n FROM "' + name + '" NOT INDEXED').get().n
      const [row] = await tx.unsafe('SELECT count(*) AS n, count(_pg_mtime) AS updated FROM public."' + name + '"')
      check(Number(row.n) === n, name + ' 行数不一致，停止生成')
      console.log(name, n, '行')
    }
  })
}

async function main() {
  const root = resolve(__dirname, '..', 'koishi_dev_env', 'deadlockbotV1.0')
  const fromHost = createRequire(join(root,'package.json'))
  const yaml = fromHost('js-yaml')
  const fromPlugin = createRequire(fromHost.resolve('@koishijs/plugin-database-postgres'))
  const postgres = fromPlugin('postgres')
  const base = join(homedir(),'DeadlockDatabaseBackups')
  const last = fs.readdirSync(base).filter(n => /^backup-\d+-[\w-]+$/.test(n)).sort().pop()
  check(last, '找不到正式导入备份')
  const dir = join(base,last)
  console.log('核对正式导入备份：', last)
  const original = fs.readFileSync(join(root,'koishi.yml'),'utf8')
  check(original === fs.readFileSync(join(dir,'koishi.yml'),'utf8'), '导入后配置发生变化，请核对')
  const live = join(root,'data','koishi.db')
  const repaired = join(dir, 'migration-copy.db')
  const snapshot = fs.existsSync(repaired) ? repaired : join(dir,'koishi.db')
  const audit = {}
  const unchanged = verifySource(live, snapshot, base, audit)
  const guard = () => {
    unchanged()
    check(original === fs.readFileSync(join(root,'koishi.yml'),'utf8'), '核对期间配置发生变化，停止生成')
  }
  const password = await require('./password.cjs')()
  const output = candidate(original, password, yaml)
  const db = new DatabaseSync(snapshot, {readOnly:true})
  const sql = postgres({host:'127.0.0.1',port:5432,username:'deadlockbot',database:'deadlockbot',password,max:1,connect_timeout:8,ssl:false})
  try {
    await verifyData(sql,db)
    await syncStat(sql, audit, guard, (old, next) => {
      check(process.argv[2] === '--sync-stat', '需单独确认同步，请运行 sync-stat.cmd。只读预览未写入。')
      console.log('仅将 PostgreSQL 一条消息统计由', old, '改为', next, '。按 Y 确认，N 取消。')
      return require('node:child_process').spawnSync('choice.exe', ['/C','YN'], {stdio:'inherit'}).status === 1
    })
  }
  finally { db.close(); await sql.end({timeout:3}) }
  guard()
  const dest = fs.mkdtempSync(join(base, 'postgres-config-'))
  fs.writeFileSync(join(dest,'koishi.yml'), output, {flag:'wx'})
  console.log('13 张表行数一致，配置差异检查通过。未修改运行配置。')
  console.log('新配置所在文件夹（含密码，请勿上传）：', dest)
}

module.exports = { candidate, verifyData, verifySource, syncStat }
if (require.main === module) main().catch(error => {
  console.error('检查停止，未切换数据库。',error.code || error.message)
  process.exitCode = 1
})
