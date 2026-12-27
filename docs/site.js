'use strict'

const commands = [
  ['玩家', '查询 纽约的阿紫本人', 'Steam 资料、段位、胜率、常用英雄与最近排位'],
  ['玩家', '批量查询 1780991392,1780991393', '一次查询多名玩家的段位'],
  ['玩家', '战绩 76561199741257120', '近期比赛与排位变化'],
  ['玩家', '近期状态 76561199741257120', '近期胜率、连胜连败与发挥趋势'],
  ['玩家', '实力对比 1780991392 1780991393', '两名玩家的段位、胜率和近期表现'],
  ['玩家', '队友 76561199741257120', '常组队玩家'],
  ['比赛', '比赛 158875533', '双方战绩、英雄技能和终局装备'],
  ['比赛', '比赛分析 158875533', '经济曲线、伤害占比与个人贡献'],
  ['比赛', '回放 158875533', 'Demo 下载链接'],
  ['比赛', '创建房间', '自定义约战，比赛结束后自动推送结果'],
  ['攻略', '推荐出装 阿紫', '热门完整出装、实战购买统计与技能加点'],
  ['攻略', '英雄分析 阿紫', '英雄胜率、出场率、对位与装备'],
  ['攻略', '道具详情 秘术爆发', '装备价格、属性和升级路线'],
  ['攻略', '版本强度', '英雄胜率排名与版本趋势'],
  ['攻略', '圣诞物品', '分类查看圣诞活动装备'],
  ['工具', '绑定 76561199741257120', '绑定 Steam 账号（请换成自己的 ID）'],
  ['工具', '准星图片 1', '预览内置准星'],
  ['工具', '游戏更新', '中文游戏补丁日志'],
  ['工具', '查询机器人更新', '机器人版本更新记录'],
  ['工具', '我是管理员吗', '查询自己的机器人管理员身份'],
  ['工具', '机器人介绍', '查看功能简介'],
  ['工具', '帮助', '查看完整指令菜单'],
]

const rows = document.getElementById('command-rows')
const search = document.getElementById('command-search')
const filters = [...document.querySelectorAll('.filter')]
let category = '全部'

function renderCommands() {
  const keyword = search.value.trim().toLocaleLowerCase()
  rows.replaceChildren()
  for (const [group, command, description] of commands) {
    if (category !== '全部' && category !== group) continue
    if (keyword && ![group, command, description].join(' ').toLocaleLowerCase().includes(keyword)) continue
    const row = document.createElement('div')
    row.className = 'command-row'
    const code = document.createElement('code')
    code.textContent = command
    const desc = document.createElement('span')
    desc.className = 'description'
    desc.textContent = description
    const copy = document.createElement('button')
    copy.type = 'button'
    copy.className = 'text-button'
    copy.dataset.copy = command
    copy.textContent = '复制'
    copy.setAttribute('aria-label', '复制 ' + command)
    row.append(code, desc, copy)
    rows.append(row)
  }
  if (!rows.childElementCount) {
    const empty = document.createElement('p')
    empty.className = 'empty'
    empty.textContent = '未找到相关指令'
    rows.append(empty)
  }
}
filters.forEach(button => button.addEventListener('click', () => {
  category = button.dataset.category
  filters.forEach(filter => {
    const active = filter === button
    filter.classList.toggle('active', active)
    filter.setAttribute('aria-pressed', String(active))
  })
  renderCommands()
}))
search.addEventListener('input', renderCommands)
renderCommands()

const toast = document.getElementById('toast')
let toastTimer
function showToast(message) {
  clearTimeout(toastTimer)
  toast.textContent = message
  toast.classList.add('visible')
  toastTimer = setTimeout(() => toast.classList.remove('visible'), 1800)
}

async function copyText(text) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text)
      return true
    }
  } catch {
    // Fall back for local previews and browsers without clipboard permissions.
  }
  const field = document.createElement('textarea')
  field.value = text
  field.style.cssText = 'position:fixed;left:-9999px;top:0'
  document.body.append(field)
  field.select()
  let copied = false
  try { copied = document.execCommand('copy') } catch { /* browser does not support copying */ }
  field.remove()
  return copied
}
document.addEventListener('click', async event => {
  const button = event.target.closest('[data-copy]')
  if (!button) return
  showToast(await copyText(button.dataset.copy) ? '已复制' : '复制失败，请手动选择文字')
})

const dialog = document.getElementById('image-dialog')
const dialogImage = document.getElementById('dialog-image')
const dialogTitle = document.getElementById('image-title')
const original = document.getElementById('original-image')
document.querySelectorAll('[data-preview]').forEach(button => {
  button.addEventListener('click', () => {
    dialogTitle.textContent = button.dataset.title
    dialogImage.alt = button.dataset.title
    dialogImage.src = button.dataset.preview
    original.href = button.dataset.preview
    dialog.showModal()
    dialog.querySelector('.dialog-scroll').scrollTop = 0
  })
})
document.getElementById('close-dialog').addEventListener('click', () => dialog.close())
dialog.addEventListener('click', event => { if (event.target === dialog) dialog.close() })

// Resolve the repository automatically when the site is hosted as a GitHub project page.
if (location.hostname.endsWith('.github.io')) {
  const owner = location.hostname.slice(0, -'.github.io'.length)
  const repo = location.pathname.split('/').filter(Boolean)[0] || owner + '.github.io'
  document.querySelectorAll('[data-source]').forEach(link => {
    link.href = 'https://github.com/' + encodeURIComponent(owner) + '/' + encodeURIComponent(repo)
  })
}
