'use strict'
const fs = require('node:fs')
const { join, resolve } = require('node:path')
const { homedir } = require('node:os')
const { createRequire } = require('node:module')
const { spawnSync } = require('node:child_process')
const { DatabaseSync } = require('node:sqlite')
const { prepareSnapshot, transfer, verifyImported } = require('./migrate.cjs')
const { candidate } = require('./preview-postgres.cjs')

const target = 'deadlockbot_v2'
function check(ok, message) {
  if (!ok) throw new Error(message)
}

async function finish({root, base, connect, createDatabase, password, yaml}) {
  const last = fs.readdirSync(base).filter(n => /^backup-\d+-[\w-]+$/.test(n)).sort().pop()
  check(last, '没有找到第一次正式导入的备份')
  const previous = join(base,last)
  const file = join(root,'data','koishi.db')
  const config = join(root,'koishi.yml')
  const original = fs.readFileSync(config,'utf8')
  check(original === fs.readFileSync(join(previous,'koishi.yml'),'utf8'), '原配置已有变化，请先核对')
  check(/^ *database-sqlite(?::[\w-]+)?:\s*[\r\n]+ +path:\s*['"]?data[\\/]koishi\.db['"]?\s*$/m.test(original), '当前 SQLite 路径未识别')
  const output = candidate(original, password, yaml, target)
  const folder = fs.mkdtempSync(join(base,'stopped-' + Date.now() + '-'))
  console.log('停机备份目录（请勿上传）：', folder)
  const snapshot = join(folder,'koishi.db')
  const guard = () => {
    check(!['-wal','-journal','-shm'].some(s => fs.existsSync(file+s)), '发现 SQLite 辅助文件，请确认机器人已完全停止。不要删除辅助文件。')
    check(original === fs.readFileSync(config,'utf8') && fs.readFileSync(file).equals(fs.readFileSync(snapshot)),
      '源数据或配置已变化，请保持机器人停止')
  }
  fs.copyFileSync(file,snapshot,fs.constants.COPYFILE_EXCL)
  fs.copyFileSync(config,join(folder,'koishi.yml'),fs.constants.COPYFILE_EXCL)
  guard()
  const latest = new DatabaseSync(prepareSnapshot(snapshot), {readOnly:true})
  try {
    const repaired = join(previous,'migration-copy.db')
    const baseline = new DatabaseSync(fs.existsSync(repaired) ? repaired : join(previous,'koishi.db'), {readOnly:true})
    const old = connect('deadlockbot')
    let exists
    try {
      console.log('正在只读核对首次导入库与当时的备份……')
      await verifyImported(baseline,old)
      const rows = await old.unsafe("SELECT pg_get_userbyid(datdba) AS owner FROM pg_database WHERE datname='deadlockbot_v2'")
      exists = rows.length > 0
      check(!exists || rows[0].owner === 'deadlockbot', '同名库的所有者不符，停止')
    } finally {
      baseline.close()
      await old.end({timeout:3})
    }
    guard()
    if (!exists) await createDatabase()
    const dest = connect(target)
    try {
      const objects = await dest.unsafe("SELECT 1 FROM pg_class WHERE relnamespace='public'::regnamespace LIMIT 1")
      if (objects.length) {
        console.log('目标库已有对象，不写入，仅检查是否与本次快照一致。')
      } else {
        console.log('向空库 deadlockbot_v2 导入停机快照……')
        await transfer(latest,dest,false,guard,target)
      }
      console.log('正在只读复核新库的 13 张表……')
      await verifyImported(latest,dest)
    } finally { await dest.end({timeout:3}) }
    guard()
    const outputDir = join(folder,'postgres-config')
    fs.mkdirSync(outputDir)
    fs.writeFileSync(join(outputDir,'koishi.yml'),output,{flag:'wx'})
    console.log('新库校验成功，尚未切换运行配置。请仅使用下面子目录内的 koishi.yml：')
    console.log(outputDir)
    return outputDir
  } finally { latest.close() }
}

async function main() {
  const root = resolve(__dirname,'..','koishi_dev_env','deadlockbotV1.0')
  const fromHost = createRequire(join(root,'package.json'))
  const yaml = fromHost('js-yaml')
  const postgres = createRequire(fromHost.resolve('@koishijs/plugin-database-postgres'))('postgres')
  const password = await require('./password.cjs')()
  const connect = database => postgres({ host:'127.0.0.1',port:5432,database,username:'deadlockbot',
    password,max:1,connect_timeout:8,ssl:false })
  const createDatabase = () => {
    console.log('现在请输入 postgres 管理员密码，仅用于建立独立数据库。')
    const result = spawnSync('C:\\Program Files\\PostgreSQL\\19\\bin\\psql.exe', [
      '-X','-W','-h','127.0.0.1','-p','5432','-U','postgres','-d','postgres','-v','ON_ERROR_STOP=1',
      '-c',"CREATE DATABASE deadlockbot_v2 OWNER deadlockbot ENCODING 'UTF8' TEMPLATE template0",
      '-c','REVOKE CONNECT ON DATABASE deadlockbot_v2 FROM PUBLIC',
      '-c','GRANT CONNECT ON DATABASE deadlockbot_v2 TO deadlockbot',
    ],{stdio:'inherit'})
    check(result.status === 0,'创建新库失败，未覆盖原库')
  }
  await finish({root,base:join(homedir(),'DeadlockDatabaseBackups'),connect,createDatabase,password,yaml})
}

module.exports = finish
if (require.main === module) main().catch(error => {
  console.error('未切换配置。',error.code || error.message)
  process.exitCode = 1
})
