'use strict'

function readPassword() {
  const input = process.stdin
  if (!input.isTTY) throw Error('请在交互式控制台中运行')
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

module.exports = readPassword
