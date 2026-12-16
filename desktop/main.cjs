'use strict'

const {
  app, BaseWindow, WebContentsView, Tray, Menu, nativeImage, globalShortcut,
  ipcMain, Notification, screen, powerMonitor, dialog,
} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { mount } = require('./native.cjs')

const mac = process.platform === 'darwin'
const supported = mac || process.platform === 'win32'
const shortcut = 'CommandOrControl+Shift+Space'
const index = path.join(__dirname, '../dist/index.html')
const icon = path.join(__dirname, '../dist/art/tray.png')
const backgroundColor = '#182821'
const modes = ['window', 'wallpaper']

let controller, scene, viewParent, tray, wallpaper, overlay, savedMode
let error, healthCheck, resizeTimer
let shortcutActive = false
let quitting = false
const powerPauses = new Set()

function status() {
  return {
    platform: process.platform, supported, error,
    mode: wallpaper && !overlay ? 'wallpaper' : 'window',
    interactive: Boolean(overlay),
  }
}

function remember(mode) {
  try {
    fs.writeFileSync(savedMode, mode)
  } catch (err) {
    console.warn('无法保存桌面模式', err.message)
  }
}

function updateTray() {
  if (!tray) return
  const keys = shortcutActive ? (mac ? '    ⇧⌘空格' : '    Ctrl+Shift+空格') : ''
  const action = overlay ? '返回壁纸' : wallpaper ? '桌面交互' : '设为桌面壁纸'
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: action + keys, click: toggle },
    { label: '打开普通窗口', click: () => changeMode('window') },
    { label: '全屏切换', enabled: !wallpaper, click: fullscreen },
    { type: 'separator' },
    { label: '退出青禾', click: () => app.quit() },
  ]))
}

function resizeView(host) {
  if (viewParent !== host || host.isDestroyed()) return
  const { width, height } = host.getContentBounds()
  scene.setBounds({ x: 0, y: 0, width, height })
}

function moveScene(host) {
  if (viewParent !== host) {
    if (viewParent && !viewParent.isDestroyed()) viewParent.contentView.removeChildView(scene)
    viewParent = null
    host.contentView.addChildView(scene)
    viewParent = host
  }
  resizeView(host)
}

function syncPower() {
  if (quitting || !viewParent || viewParent.isDestroyed()) return
  const paused = powerPauses.size > 0 || viewParent.isMinimized()
  // Explorer's transparent icon window can otherwise cause Chromium to
  // classify the wallpaper as fully occluded and freeze its animation.
  scene.webContents.setBackgroundThrottling(paused || viewParent !== wallpaper?.host)
  scene.setVisible(!paused)
}

function powerChanged(cause, paused) {
  if (paused) powerPauses.add(cause)
  else powerPauses.delete(cause)
  syncPower()
  if (!paused) refreshDesktop()
}

function releaseOverlay() {
  const previous = overlay
  overlay = null
  if (!previous || previous.isDestroyed()) return
  if (mac && previous.isSimpleFullScreen()) previous.setSimpleFullScreen(false)
  previous.destroy()
}

function releaseWallpaper() {
  clearInterval(healthCheck)
  clearTimeout(resizeTimer)
  releaseOverlay()
  const previous = wallpaper
  wallpaper = null
  if (previous && !previous.host.isDestroyed()) previous.host.destroy()
}

function showController() {
  moveScene(controller)
  releaseWallpaper()
  if (controller.isMinimized()) controller.restore()
  controller.show()
  controller.focus()
  scene.webContents.focus()
}

function showOverlay() {
  if (!wallpaper || overlay) return
  const host = new BaseWindow({
    ...screen.getPrimaryDisplay().bounds, title: '青禾', icon, show: false,
    frame: false, hasShadow: false, enableLargerThanScreen: true, backgroundColor,
  })
  overlay = host
  host.on('resize', () => resizeView(host))
  const dismiss = () => setImmediate(() => {
    if (overlay === host && !quitting) changeMode('wallpaper')
  })
  host.on('close', event => {
    if (!quitting && overlay === host) {
      event.preventDefault()
      dismiss()
    }
  })
  host.on('minimize', dismiss)
  moveScene(host)
  host.show()
  if (mac) host.setSimpleFullScreen(true)
  host.focus()
  scene.webContents.focus()
  wallpaper.host.hide()
}

function recover(message) {
  if (quitting || !wallpaper) return
  changeMode('window', message)
}

function showWallpaper() {
  if (!supported) throw new Error('当前系统仅支持交互窗口')
  if (!tray && !shortcutActive) throw new Error('托盘和快捷键均不可用，已保留交互窗口')
  const bounds = screen.getPrimaryDisplay().bounds
  if (wallpaper) {
    const { host, native } = wallpaper
    moveScene(host)
    host.showInactive()
    native.layout(bounds)
    resizeView(host)
    releaseOverlay()
    return
  }
  const host = new BaseWindow({
    ...bounds, ...(mac ? { type: 'desktop' } : {}),
    title: '青禾', show: false, frame: false, hasShadow: false, skipTaskbar: true,
    focusable: false, fullscreenable: false, enableLargerThanScreen: true, backgroundColor,
  })
  wallpaper = { host }
  host.setIgnoreMouseEvents(true)
  if (mac) host.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
  const native = mount(host)
  wallpaper.native = native
  native.layout(bounds)
  // One live view, transferred intact. Audio, timers and unsaved edits never
  // have to be coordinated across a second copy of the renderer.
  moveScene(host)
  host.on('resize', () => resizeView(host))
  host.on('closed', () => {
    if (wallpaper?.host === host) recover('系统关闭了桌面层，已返回交互窗口')
  })
  host.showInactive()
  native.layout(bounds)
  resizeView(host)
  controller.hide()
  if (native.connected) {
    healthCheck = setInterval(() => {
      if (!native.connected()) recover('桌面连接已断开，请重新设置壁纸')
    }, 5000)
  }
}

function changeMode(mode, reason) {
  if (quitting || !scene || controller.isDestroyed()) return status()
  error = reason
  try {
    if (mode === 'wallpaper') showWallpaper()
    else if (mode === 'interactive') showOverlay()
    else showController()
  } catch (err) {
    console.warn('无法切换桌面模式', err)
    error = /[\u4e00-\u9fff]/.test(err.message) ? err.message : '桌面组件无法加载，已返回交互窗口'
    showController()
  }
  syncPower()
  const current = status()
  remember(wallpaper ? 'wallpaper' : 'window')
  updateTray()
  scene.webContents.send('qinghe:changed', current)
  return current
}

function toggle() {
  changeMode(wallpaper && !overlay ? 'interactive' : 'wallpaper')
}

function fullscreen() {
  if (!wallpaper && !controller.isDestroyed()) controller.setFullScreen(!controller.isFullScreen())
}

function refreshDesktop() {
  if (!wallpaper) return
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    if (!wallpaper || quitting) return
    try {
      const bounds = screen.getPrimaryDisplay().bounds
      wallpaper.native.layout(bounds)
      if (overlay && !mac) overlay.setBounds(bounds)
      resizeView(viewParent)
    } catch {
      recover('显示器配置已改变，请重新设置壁纸')
    }
  }, 300)
}

function setupTray() {
  if (!supported) return
  try {
    shortcutActive = globalShortcut.register(shortcut, toggle)
  } catch (err) {
    console.warn('无法注册快捷键', err.message)
  }
  try {
    const image = nativeImage.createFromPath(icon)
    if (image.isEmpty()) throw new Error('缺少托盘图标')
    tray = new Tray(image.resize({ width: mac ? 18 : 24 }))
    tray.setToolTip('青禾')
    if (!mac) tray.on('click', toggle)
    updateTray()
  } catch (err) {
    console.warn('无法创建托盘菜单', err.message)
  }
}

function setupRenderer(contents) {
  const url = pathToFileURL(index).href
  const trusted = event => event.sender === contents && event.senderFrame === contents.mainFrame
    && event.senderFrame.url.split('#')[0] === url
  contents.setWindowOpenHandler(() => ({ action: 'deny' }))
  contents.on('will-navigate', event => event.preventDefault())
  contents.on('will-attach-webview', event => event.preventDefault())
  contents.session.on('will-download', event => event.preventDefault())
  const permit = (wc, permission) => wc === contents && permission === 'fullscreen'
  contents.session.setPermissionCheckHandler(permit)
  contents.session.setPermissionRequestHandler((wc, permission, respond) => respond(permit(wc, permission)))
  contents.on('before-input-event', (event, key) => {
    if (key.type !== 'keyDown' || key.isAutoRepeat) return
    if (overlay && key.key === 'Escape') {
      event.preventDefault()
      changeMode('wallpaper')
    } else if (!mac && key.key === 'F11') {
      event.preventDefault()
      fullscreen()
    }
  })

  ipcMain.handle('qinghe:status', event => trusted(event) ? status() : null)
  ipcMain.handle('qinghe:mode', (event, mode) => {
    if (!trusted(event) || !modes.includes(mode)) throw new Error('无效的桌面操作')
    return changeMode(mode)
  })
  let lastNotification = 0
  ipcMain.on('qinghe:notify', (event, title, body) => {
    if (!trusted(event) || typeof title !== 'string' || typeof body !== 'string') return
    if (!Notification.isSupported() || Date.now() - lastNotification < 3000) return
    lastNotification = Date.now()
    const note = new Notification({ title: title.slice(0, 64), body: body.slice(0, 320), silent: true })
    note.on('click', () => changeMode('window'))
    note.show()
  })
}

async function start() {
  if (process.platform === 'win32') app.setAppUserModelId('com.xxarty.qinghe')
  savedMode = path.join(app.getPath('userData'), 'desktop-mode')
  let initial = 'window'
  if (supported) {
    try {
      if (fs.readFileSync(savedMode, 'utf8') === 'wallpaper') initial = 'wallpaper'
    } catch { /* New profile or unavailable preferences. */ }
  }

  const { width, height } = screen.getPrimaryDisplay().workAreaSize
  Menu.setApplicationMenu(mac ? Menu.buildFromTemplate([
    { role: 'appMenu' }, { role: 'editMenu' },
    { label: '显示', submenu: [
      { label: '全屏切换', accelerator: 'Control+Command+F', click: fullscreen },
      { label: '切换桌面模式', click: toggle },
    ] },
  ]) : null)
  controller = new BaseWindow({
    title: '青禾', icon, show: false, center: true, backgroundColor,
    width: Math.round(width * 0.9), height: Math.round(height * 0.9),
    minWidth: Math.min(760, width), minHeight: Math.min(500, height),
  })
  scene = new WebContentsView({ webPreferences: {
    preload: path.join(__dirname, 'preload.cjs'),
    sandbox: true, contextIsolation: true, nodeIntegration: false,
    devTools: !app.isPackaged,
  } })
  moveScene(controller)
  controller.on('resize', () => resizeView(controller))
  controller.on('minimize', syncPower)
  controller.on('restore', syncPower)
  controller.on('closed', () => { if (!quitting) app.quit() })
  setupRenderer(scene.webContents)
  await scene.webContents.loadFile(index)
  setupTray()
  changeMode(initial)
  app.on('second-instance', () => changeMode('window'))
  app.on('activate', () => { if (wallpaper && !overlay) changeMode('window') })
  screen.on('display-added', refreshDesktop)
  screen.on('display-removed', refreshDesktop)
  screen.on('display-metrics-changed', refreshDesktop)
  powerMonitor.on('lock-screen', () => powerChanged('lock', true))
  powerMonitor.on('unlock-screen', () => powerChanged('lock', false))
  powerMonitor.on('suspend', () => powerChanged('sleep', true))
  powerMonitor.on('resume', () => powerChanged('sleep', false))
}

if (!app.requestSingleInstanceLock()) {
  app.quit()
} else {
  app.on('before-quit', () => {
    quitting = true
    globalShortcut.unregisterAll()
    tray?.destroy()
    if (viewParent && !viewParent.isDestroyed()) viewParent.contentView.removeChildView(scene)
    releaseWallpaper()
    // A BaseWindow does not own the lifetime of a WebContentsView.
    if (scene && !scene.webContents.isDestroyed()) scene.webContents.close()
  })
  app.whenReady().then(start).catch(err => {
    dialog.showErrorBox('青禾无法启动', err.message)
    app.quit()
  })
}
