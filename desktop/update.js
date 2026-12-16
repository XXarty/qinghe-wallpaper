'use strict'

const api = window.updates
const byId = id => document.getElementById(id)
const primary = byId('primary')
const back = byId('back')
const progress = document.querySelector('progress')
const close = () => api ? api.close() : window.close()
let revision = 0

function button(element, text, command) {
  element.hidden = !text
  if (element.textContent !== text) element.textContent = text
  element.disabled = !command
  element.onclick = event => {
    // A double-click on "check" must not also start a download or install.
    if (!event.isTrusted || event.detail > 1 || element.disabled) return
    if (command === 'close') close()
    else void request(command === 'refresh' ? undefined : command)
  }
}

function render(state) {
  const { phase, mode, current, version, message, size, percent, packaged, windows } = state
  const engine = mode === 'engine' && windows
  const name = engine ? 'Wallpaper Engine 壁纸包' : '青禾独立版'
  const release = version ? ' ' + version : ''
  const amount = size > 0 ? '（' + (size / 1e6).toFixed(1) + ' MB）' : ''
  const busy = phase === 'downloading'
  document.querySelector('main').classList.toggle('error', phase === 'error')
  byId('current').textContent = current ? '当前版本 ' + current : ''
  byId('message').hidden = !message
  byId('message').textContent = message || ''
  byId('transfer').hidden = phase !== 'checking' && !busy
  const known = busy && Number.isFinite(percent)
  if (known) progress.value = Math.max(0, Math.min(100, percent))
  else progress.removeAttribute('value')
  byId('percent').hidden = !known
  byId('percent').textContent = known ? Math.floor(progress.value) + '%' : ''
  progress.setAttribute('aria-label', busy ? '下载进度' : '检查进度')

  function show(title, detail, label, action, secondary = '', alternative) {
    if (byId('status').textContent !== title) byId('status').textContent = title
    if (byId('detail').textContent !== detail) byId('detail').textContent = detail
    button(primary, label, action)
    button(back, secondary, alternative)
  }
  if (!packaged) {
    show('开发版本', '请在已安装的青禾独立版中检查更新。', '完成', 'close')
    return
  }
  switch (phase) {
    case 'idle':
    case 'current':
      show(phase === 'current' ? '已是最新版本' : '检查新版本',
        windows ? '点击后才会联网检查。青禾独立版和 Wallpaper Engine 本地壁纸包可分别更新，保留本机存档。'
          : '点击后才会联网检查。更新青禾会保留本机存档。',
        phase === 'current' ? '再次检查' : '检查应用更新', 'check', windows ? '检查壁纸包' : '', 'engine')
      break
    case 'checking':
      show('正在检查更新…', name, '正在检查…')
      break
    case 'available':
      show(engine ? '壁纸包可下载' : '发现新版本', name + release + amount,
        engine ? '下载壁纸包' : '下载更新', 'download', '返回', 'cancel')
      break
    case 'downloading':
      show('正在下载…', name + release + amount, '下载中…', null, '取消下载', 'cancel')
      break
    case 'ready':
      show(name + release + ' 已就绪',
        engine ? '选择已导入的青禾壁纸包文件夹，再确认更新。'
          : windows ? '安装时青禾会退出，完成后重新启动。你的田地和专注记录会保留。'
            : '部分版本需在访达中确认替换。系统安全检查仍然生效。更新后保留本机存档。',
        engine ? '选择文件夹' : windows ? '安装并重启' : '继续安装', 'install', '返回', 'cancel')
      break
    case 'installing':
      show(engine ? '正在更新壁纸包…' : '正在安装更新…', name + release, '请稍候…')
      break
    case 'done':
      // An app installer has only been handed off. Finder may still need the
      // user to replace the bundle. Only an in-place wallpaper update is done.
      show(engine ? '更新完成' : windows ? '安装程序已启动' : '新版已准备好',
        name + release, '完成', 'close', '返回', 'cancel')
      break
    case 'error':
      show('更新未完成', message ? '' : '请稍后再试。', '重新检查', engine ? 'engine' : 'check', '返回', 'cancel')
      break
  }
}

// A pushed progress or cancellation event supersedes an older IPC reply.
async function request(command) {
  const start = ++revision
  primary.disabled = back.disabled = true
  try {
    const result = command ? await api.send(command) : await api.read()
    if (start === revision) render(result)
  } catch {
    if (start !== revision) return
    byId('status').textContent = '未能读取更新状态'
    byId('detail').textContent = '请刷新后再试。'
    byId('transfer').hidden = byId('message').hidden = true
    button(primary, '刷新', 'refresh')
    button(back, '', null)
  }
}

byId('close').onclick = close
window.addEventListener('keydown', event => {
  if (event.repeat && event.key === 'Enter') event.preventDefault()
  if (event.key === 'Escape' || ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'w')) {
    event.preventDefault()
    close()
  }
})
if (api) {
  const unsubscribe = api.onChange(state => {
    revision++
    render(state)
  })
  window.addEventListener('pagehide', unsubscribe, { once: true })
}
void request()
