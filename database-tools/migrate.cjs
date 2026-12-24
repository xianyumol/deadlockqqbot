'use strict'

const { DatabaseSync, backup } = require('node:sqlite')
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')

// Pinned to the 13 Koishi 4.18 / Deadlock tables. Never infer unknown fields.
const schemas = {
  user: 'id:bigserial name flag:bigint authority:int locales:list permissions:list createdAt:time usage:json timers:json password config:json',
  binding: 'aid:bigint bid:bigint pid platform',
  channel: 'id platform flag:bigint assignee guildId locales:list permissions:list createdAt:time',
  'analytics.message': 'date:int hour:int type:63 selfId:63 platform:63 count:int',
  'analytics.command': 'date:int hour:int name:63 selfId:63 userId:int channelId:63 platform:63 count:int',
  deadlock_asset: 'key:100 data:json updatedAt:time',
  deadlock_match: 'matchId:32 data:json updatedAt:time',
  deadlock_snapshot: 'key data:json updatedAt:time attemptedAt:time refreshDate:10 status:16 lastError',
  deadlock_binding: 'key accountId:int updatedAt:time',
  deadlock_room: 'id ownerKey lobbyId:128 partyCode:64 status:16 matchId:32 region:64 createdAt:time updatedAt:time expiresAt:time platform:32 selfId:128 channelId:128 guildId:128 ownerUserId:128 isDirect:bool gameMode:32 minRosterSize:int isPubliclyVisible:bool randomizeLanes:bool',
  deadlock_crosshair: 'key data:json updatedAt:time',
  deadlock_crosshair_usage: 'key count:int weekKey:16 updatedAt:time',
  token: 'inc:serial id:int type token expiredAt:bigint createdAt:time lastUsedAt:time userAgent address',
}
const types = { time: 'timestamptz', json: 'jsonb', list: 'text[]', bool: 'boolean' }
const ident = name => '"' + name + '"'
const tableName = name => 'public.' + ident(name)
function check(ok, message) {
  if (!ok) throw new Error(message)
}

function layout(db, name) {
  const info = db.prepare('PRAGMA table_info(' + ident(name) + ')').all()
  const fields = schemas[name].split(' ').map(spec => {
    const [key, kind = '255'] = spec.split(':')
    const col = info.find(c => c.name === key)
    const isText = /^\d+$/.test(kind) || ['json', 'list'].includes(kind)
    check(col?.type === (isText ? 'TEXT' : 'INTEGER'), name + '.' + key + ' 字段不匹配')
    const type = /^\d+$/.test(kind) ? 'varchar(' + kind + ')' : types[kind] || kind
    const def = { '0': '0', "''": kind === 'list' ? "'{}'" : "''", "'{}'": "'{}'" }[col.dflt_value]
    check(col.dflt_value == null || def, name + ' 默认值不匹配')
    return { key, kind, type, ddl: ident(key) + ' ' + type + (def ? ' DEFAULT ' + def : '') }
  })
  check(fields.length === info.length, name + ' 存在未识别的字段')
  const pk = info.filter(c => c.pk).sort((a,b) => a.pk - b.pk).map(c => ident(c.name))
  check(pk.length, name + ' 缺少主键')
  const ddl = fields.map(f => f.ddl)
  ddl.push('PRIMARY KEY (' + pk.join(',') + ')')
  if (name === 'token') ddl.push('UNIQUE ("token")')
  return { fields, create: 'CREATE TABLE ' + tableName(name) + ' (' + ddl.join(',') + ')' }
}

// Keep JSON as text through transport: PostgreSQL parses it without JS number rounding.
function sourceQuery(fields) {
  const cols = fields.map(({key}) => ident(key) + ' text').join(',')
  const values = fields.map(({key, kind, type}) => {
    const col = ident(key)
    if (kind === 'list') return `string_to_array(coalesce(${col}, ''), ',')`
    if (kind === 'time') return `to_timestamp(${col}::numeric / 1000)`
    if (kind === 'bool') return `${col}::boolean`
    if (kind === 'serial' || kind === 'bigserial') return col + '::bigint'
    // Do not cast to varchar(n) explicitly: PostgreSQL would truncate long strings.
    return /^\d+$/.test(kind) ? col : col + '::' + type
  })
  return `SELECT ${values.join(',')} FROM jsonb_to_recordset($1::text::jsonb) AS r(${cols})`
}

async function copyTable(db, tx, name, verifyOnly = false) {
  const table = tableName(name)
  const { fields, create } = layout(db, name)
  if (!verifyOnly) await tx.unsafe(create)
  const source = sourceQuery(fields)
  const statement = db.prepare('SELECT * FROM ' + ident(name) + ' NOT INDEXED')
  statement.setReadBigInts(true)
  let batch = [], bytes = 0, count = 0
  async function flush() {
    if (!batch.length) return
    const payload = '[' + batch.join(',') + ']'
    const target = verifyOnly
      ? 'SELECT ' + fields.map(f => ident(f.key)).join(',') + ' FROM ' + table
      : 'INSERT INTO ' + table + ' SELECT * FROM src RETURNING *'
    const [result] = await tx.unsafe(`WITH src AS (${source}),
      actual AS (${target})
      SELECT count(*) AS mismatches FROM (SELECT * FROM src EXCEPT ALL SELECT * FROM actual) d`, [payload])
    check(Number(result.mismatches) === 0, name + ' 数据校验失败')
    count += batch.length
    batch = []
    bytes = 0
  }
  for (const row of statement.iterate()) {
    const line = JSON.stringify(row, (_, v) => typeof v === 'bigint' ? String(v) : v)
    bytes += Buffer.byteLength(line)
    batch.push(line)
    if (bytes >= 1024 * 1024 || batch.length >= 300) await flush()
  }
  await flush()
  const [actual] = await tx.unsafe('SELECT count(*) AS n FROM ' + table)
  check(Number(actual.n) === count, name + ' 行数校验失败')
  if (verifyOnly) return
  const serial = fields.find(f => f.kind.endsWith('serial'))
  if (serial) {
    const seq = db.prepare('SELECT CAST(seq AS TEXT) AS n FROM sqlite_sequence WHERE name=?').get(name)?.n || '0'
    const col = ident(serial.key)
    await tx.unsafe(`SELECT setval(pg_get_serial_sequence($1, $2), greatest(n,1), n>0)
      FROM (SELECT greatest(coalesce(max(${col}),0),$3::bigint) AS n FROM ${table}) a`, [table, serial.key, seq])
  }
  // Minato PostgreSQL 2.7 uses this internal column for upsert tracking.
  await tx.unsafe('ALTER TABLE ' + table + ' ADD COLUMN _pg_mtime BIGINT')
  console.log(name, count, '行已校验')
}

function integrityIssues(db) {
  const rows = db.prepare('PRAGMA integrity_check(100)').all().map(row => String(Object.values(row)[0]))
  if (rows.length === 1 && rows[0] === 'ok') return []
  check(rows.length, 'SQLite 未返回完整性检查结果')
  return rows
}

// Force rowid scans: the index under investigation cannot be trusted for verification.
function fingerprints(db) {
  const { serialize } = require('node:v8')
  const result = new Map()
  for (const name of [...Object.keys(schemas), 'sqlite_sequence']) {
    const digest = crypto.createHash('sha256')
    const stmt = db.prepare('SELECT rowid AS __rid, * FROM ' + ident(name) + ' NOT INDEXED ORDER BY rowid')
    stmt.setReadBigInts(true)
    for (const row of stmt.iterate()) digest.update(serialize(row))
    result.set(name, digest.digest('hex'))
  }
  return result
}

function prepareSnapshot(snapshot) {
  const db = new DatabaseSync(snapshot, { readOnly: true })
  try {
    const issues = integrityIssues(db)
    if (!issues.length) return snapshot
    const indexes = new Set()
    const known = new Set(db.prepare("SELECT name, tbl_name FROM sqlite_master WHERE type='index' AND sql IS NULL")
      .all().filter(row => Object.hasOwn(schemas, row.tbl_name) &&
        row.name.startsWith('sqlite_autoindex_' + row.tbl_name + '_') && /^\w[\w.]*$/.test(row.name)).map(row => row.name))
    let unsupported = issues.length >= 100
    console.log('快照完整性检查发现', issues.length, '条异常（最多列出 5 条）')
    for (const [i, message] of issues.entries()) {
      const match = /^(?:wrong # of entries in index|row \d+ missing from index) (sqlite_autoindex_[\w.]+)$/.exec(message)
      if (match && known.has(match[1])) indexes.add(match[1])
      else unsupported = true
      if (i < 5) console.log(message.replace(/[\r\n]+/g, ' ').slice(0, 200))
    }
    check(!unsupported && indexes.size, '异常超出自动修复范围，未导入。请保留原库及快照。')
    const before = fingerprints(db)
    const work = path.join(path.dirname(snapshot), 'migration-copy.db')
    check(!['-wal','-journal','-shm'].some(s => fs.existsSync(snapshot+s)), '快照包含辅助文件，停止复制')
    fs.copyFileSync(snapshot, work, fs.constants.COPYFILE_EXCL)
    const copy = new DatabaseSync(work)
    try {
      copy.exec('BEGIN IMMEDIATE')
      for (const index of indexes) {
        console.log('仅在迁移副本上重建索引：', index)
        copy.exec('REINDEX main.' + ident(index))
      }
      check(!integrityIssues(copy).length, '重建后检查未通过，停止导入')
      const after = fingerprints(copy)
      for (const [table, digest] of before) check(after.get(table) === digest, table + ' 内容变化，停止导入')
      copy.exec('COMMIT')
    } finally { copy.close() }
    console.log('副本完整性检查通过，13 张表和自增序列的逐行校验值均未变化。')
    return work
  } finally { db.close() }
}

async function verifyImported(db, sql) {
  await sql.begin('isolation level repeatable read read only', async tx => {
    for (const name of Object.keys(schemas)) await copyTable(db, tx, name, true)
  })
}

async function transfer(db, sql, rehearsal, beforeCommit, target = 'deadlockbot') {
  check(!integrityIssues(db).length, 'SQLite 完整性检查未通过')
  const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()
    .map(r => r.name).filter(name => !name.startsWith('sqlite_')).sort()
  check(tables.join('|') === Object.keys(schemas).sort().join('|'), '表清单已变化，请重新核对模型')
  const rollback = new Error('rehearsal')
  try {
    await sql.begin(async tx => {
      const [state] = await tx`SELECT current_user AS role, current_database() AS db,
        pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname=current_database()`
      check(['deadlockbot','deadlockbot_v2'].includes(target) && state.db === target &&
        state.role === 'deadlockbot' && state.owner === 'deadlockbot', '目标库或所有者不符')
      await tx`SELECT pg_advisory_xact_lock(47501021)`
      const occupied = await tx`SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace LIMIT 1`
      check(!occupied.length, '目标库 public 已有对象，拒绝覆盖')
      for (const name of tables) await copyTable(db, tx, name)
      if (rehearsal) throw rollback
      await beforeCommit()
    })
  } catch (error) {
    if (error !== rollback) throw error
    const rows = await sql`SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace LIMIT 1`
    check(!rows.length, '演练后目标库不是空库，请检查')
  }
}

function readPassword() {
  const input = process.stdin
  check(input.isTTY, '请在交互式控制台中运行')
  process.stdout.write('请输入 deadlockbot 专用密码（输入不显示，回车确认）：')
  require('node:readline').emitKeypressEvents(input)
  input.setRawMode(true)
  input.resume()
  return new Promise((resolve, reject) => {
    let password = ''
    function onKey(value, key) {
      if (key?.name === 'return' || key?.name === 'enter' || key?.ctrl && key.name === 'c') {
        input.removeListener('keypress', onKey)
        input.setRawMode(false)
        input.pause()
        console.log()
        if (!password || key?.ctrl) reject(new Error('已取消'))
        else resolve(password)
      } else if (key?.name === 'backspace') {
        password = Array.from(password).slice(0, -1).join('')
      } else if (value && !key?.ctrl && !key?.meta) password += value
    }
    input.on('keypress', onKey)
  })
}

function hash(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')
}

async function main(mode) {
  const postgres = require('postgres')
  check(mode === 'rehearse' || mode === 'import', '请使用配套 cmd')
  const rehearsal = mode === 'rehearse'
  const root = path.resolve(__dirname, '..', 'koishi_dev_env', 'deadlockbotV1.0')
  const file = path.join(root, 'data', 'koishi.db')
  const config = path.join(root, 'koishi.yml')
  check(fs.existsSync(file) && fs.existsSync(config), '请把 database-tools 文件夹放在 deadlocknew 中')
  check(!process.env.KOISHI_DEV_DIR || path.resolve(process.env.KOISHI_DEV_DIR) === root, '检测到自定义运行目录，请核对路径')
  const yml = fs.readFileSync(config, 'utf8')
  check(/^\s*database-sqlite(?::[^\s:]+)?:\s*[\r\n]+\s+path:\s*['"]?data[\\/]koishi\.db['"]?\s*$/m.test(yml)
    && !/^\s*database-postgres(?:[:\w-]*):/m.test(yml), '与预期 SQLite 配置不一致')
  const base = path.join(os.homedir(), 'DeadlockDatabaseBackups')
  const marker = path.join(base, 'rehearsal.json')
  const stamp = JSON.stringify({ file, version: hash(__filename) })
  if (!rehearsal) check(fs.existsSync(marker) && fs.readFileSync(marker, 'utf8') === stamp, '请先运行 02 演练')
  const password = await readPassword()
  const sql = postgres({host:'127.0.0.1', port:5432, username:'deadlockbot', database:'deadlockbot',
    password, max:1, connect_timeout:8, ssl:false })
  try {
    await sql`SELECT 1`
    fs.mkdirSync(base, { recursive: true })
    const dir = fs.mkdtempSync(path.join(base, (rehearsal ? 'preview-' : 'backup-') + Date.now() + '-'))
    console.log('备份目录（含隐私信息，请勿上传）：', dir)
    const snapshot = path.join(dir, 'koishi.db')
    const checkStopped = () => {
      check(!['-wal','-journal','-shm'].some(s => fs.existsSync(file+s)), '检测到数据库辅助文件，请确认 Koishi 已正常关闭，不要手动删除文件')
    }
    if (!rehearsal) {
      checkStopped()
      for (const name of ['koishi.yml','package.json','package-lock.json','.env']) {
        const src = path.join(root,name)
        if (fs.existsSync(src)) fs.copyFileSync(src, path.join(dir,name), fs.constants.COPYFILE_EXCL)
      }
      fs.copyFileSync(file, snapshot, fs.constants.COPYFILE_EXCL)
    } else {
      const live = new DatabaseSync(file, {readOnly:true})
      try {
        if (backup) await backup(live, snapshot)
        else live.prepare('VACUUM INTO ?').run(snapshot)
      } finally { live.close() }
    }
    const verifyStopped = () => {
      checkStopped()
      check(hash(file) === hash(snapshot) && hash(config) === hash(path.join(dir,'koishi.yml')), '导入期间源文件发生变化，已停止')
    }
    if (!rehearsal) verifyStopped()
    const db = new DatabaseSync(prepareSnapshot(snapshot), {readOnly:true})
    try { await transfer(db, sql, rehearsal, verifyStopped) } finally { db.close() }
    if (rehearsal) {
      fs.writeFileSync(marker,stamp)
      console.log('演练成功。已回滚并确认目标库为空，机器人仍在使用 SQLite。')
    } else {
      console.log('正式导入成功。尚未切换 Koishi，请勿使用旧配置恢复服务。')
    }
  } finally { await sql.end({timeout:3}) }
}

module.exports = { transfer, prepareSnapshot, verifyImported }
if (require.main === module) main(process.argv[2]).catch(error => {
  if (error.code === 'ERR_SQLITE_ERROR') {
    console.error('SQLite 停止，未继续导入：', error.errcode, error.errstr || error.message)
    process.exitCode = 1
    return
  }
  const known = { '28P01':'专用账号密码错误', '3D000':'找不到目标库', ECONNREFUSED:'连接被拒绝', '22003':'数值超出目标字段范围', '22001':'文本超出目标字段长度' }
  console.error('停止：',error.code ? (known[error.code] || '请记录错误代码') + ' (' + error.code + ')' : error.message)
  process.exitCode = 1
})

