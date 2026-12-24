'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const { join } = path
const plugins = [
  ['@koishijs/plugin-database-postgres', '2.7.0'],
  ['koishi-plugin-request-assistant', '1.0.0'],
]

function verify(directory, name, expected) {
  const manifest = JSON.parse(fs.readFileSync(join(directory, 'package.json'), 'utf8'))
  if (manifest.name !== name || manifest.version !== expected) {
    throw Error(name + ' 版本不符，未覆盖已安装的插件。')
  }
  const plugin = require(directory)
  if (name === plugins[0][0] ? typeof plugin.default !== 'function' :
    plugin.name !== 'request-assistant' || typeof plugin.apply !== 'function') {
    throw Error(name + ' 入口验证失败')
  }
}

function install(root, payload) {
  const modules = join(root, 'node_modules')
  const fromKoishi = createRequire(join(root, 'package.json'))
  if (!fs.existsSync(join(root, 'koishi.yml')) || !fs.existsSync(join(modules, 'koishi', 'package.json'))) {
    throw Error('找不到现有 Koishi 环境，请将 koishi-addons 整个目录放到 deadlocknew 下。')
  }
  const pending = []
  const installed = []
  for (const [name, version] of plugins) {
    const dest = join(modules, name)
    if (fs.existsSync(dest)) {
      verify(dest, name, version)
      console.log(name, version, '已存在，保持原样')
    } else {
      const src = join(payload, name)
      if (!fs.existsSync(join(src, 'package.json'))) throw Error('离线包缺少 ' + name)
      pending.push({ src, dest, name, version })
    }
  }
  const stage = fs.mkdtempSync(join(modules, '.deadlock-addons-'))
  try {
    for (const { src, name, version } of pending) {
      const temp = join(stage, name)
      fs.cpSync(src, temp, { recursive: true, force: false, errorOnExist: true })
      verify(temp, name, version)
    }
    for (const { dest, name } of pending) {
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      if (fs.existsSync(dest)) throw Error(name + ' 已被其他程序安装，停止。')
      fs.renameSync(join(stage, name), dest)
      installed.push({ dest, name })
    }
    for (const [name, version] of plugins) {
      const dest = join(modules, name)
      if (fromKoishi.resolve(name) !== require.resolve(dest)) throw Error(name + ' 加载路径异常')
      verify(dest, name, version)
      console.log('加载验证通过', name, version)
    }
  } catch (error) {
    for (const { dest, name } of installed.reverse()) fs.renameSync(dest, join(stage, name))
    throw error
  } finally {
    fs.rmSync(stage, { recursive: true, force: true })
  }
  console.log('安装完成。未启动机器人，未修改 Koishi 配置、数据库或依赖清单。')
}

module.exports = install
if (require.main === module) {
  try {
    install(path.resolve(__dirname, '..', 'koishi_dev_env', 'deadlockbotV1.0'), join(__dirname, 'payload'))
  } catch (error) {
    console.error('安装停止：', error.message)
    process.exitCode = 1
  }
}
