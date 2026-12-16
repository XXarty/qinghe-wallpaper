'use strict'

const {
  app, BaseWindow, WebContentsView, Tray, Menu, nativeImage, globalShortcut,
  ipcMain, Notification, screen, powerMonitor, dialog, shell, nativeTheme,
} = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { pathToFileURL } = require('node:url')
const { mount } = require('./native.cjs')
const { wallpaperOptions, sceneBounds } = require('./layout.cjs')
const { desktopInput, insets } = require('./pointer.cjs')
const { createAppearance, storage } = require('./appearance.cjs')
const { createLogin } = require('./login.cjs')
const { createOptionsWindow } = require('./options-window.cjs')

const mac = process.platform === 'darwin'
const supported = mac || process.platform === 'win32'
const shortcut = 'CommandOrControl+Shift+Space'
const index = path.join(__dirname, '../dist/index.html')
const icon = path.join(__dirname, '../dist/art/tray.png')
const backgroundColor = '#182821'
const modes = ['window', 'wallpaper']

let controller, scene, viewParent, tray, wallpaper, savedMode
let error, healthCheck, resizeTimer, appearance, optionsWindow, updateWindow
let shortcutActive = false
let quitting = false
const powerPauses = new Set()

function status() {
  return {
    platform: process.platform, supported, error,
    mode: wallpaper ? 'wallpaper' : 'window',
    direct: Boolean(wallpaper?.input?.ready),
    color: appearance?.color() ?? null,
    insets: wallpaper ? insets(wallpaper.display) : undefined,
  }
}

function remember(mode) {
  try {
    fs.writeFileSync(savedMode, mode)
  } catch (err) {
    console.warn('无法保存桌面模式', err.message)
  }
}

function sendColor() {
  if (!quitting && scene && !scene.webContents.isDestroyed()) {
    scene.webContents.send('qinghe:color', appearance?.color() ?? null)
  }
}

function notifyStatus() {
  if (!quitting && scene && !scene.webContents.isDestroyed()) {
    scene.webContents.send('qinghe:changed',status())
    optionsWindow?.publish()
    updateTray()
  }
}

function updateTray() {
  if (!tray) return
  const keys = shortcutActive ? (mac ? '    ⇧⌘空格' : '    Ctrl+Shift+空格') : ''
  const options = [
    { label: (wallpaper ? '取消壁纸并打开窗口' : '设为桌面壁纸') + keys, click: toggle },
    { label: '全屏切换', enabled: !wallpaper, click: fullscreen },
  ]
  if (wallpaper) {
    const direct = Boolean(wallpaper.input?.ready)
    options.push({ label: direct ? '已启用桌面空白处点击检测' :
      (mac ? '桌面点击需辅助功能权限，可改用窗口' : '桌面点击不可用，请改用窗口'), enabled: false })
  }
  if (optionsWindow) options.push({ label:'桌面与启动…', click: () => optionsWindow.open() })
  if (updateWindow) options.push({ label:'版本更新…', click: () => updateWindow.open() })
  if (app.isPackaged) {
    options.push({ type:'separator' })
    options.push({ label: mac ? '在访达中显示青禾' : '打开系统卸载页面…', click: () => {
      if (mac) shell.showItemInFolder(path.resolve(path.dirname(app.getPath('exe')), '../..'))
      else void shell.openExternal('ms-settings:appsfeatures').catch(() =>
        dialog.showMessageBox({message:'请在系统设置的“已安装的应用”中找到青禾并卸载。'}))
    } })
  }
  options.push({ type:'separator' }, { label: '退出青禾', click: () => app.quit() })
  tray.setContextMenu(Menu.buildFromTemplate(options))
}

function resizeView(host) {
  if (quitting || viewParent !== host || host.isDestroyed()) return
  const next = sceneBounds(host, wallpaper)
  const current = scene.getBounds()
  if (current.x || current.y || current.width !== next.width || current.height !== next.height) {
    scene.setBounds(next)
  }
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
  wallpaper?.input?.pause(paused)
  appearance?.pauseIcons(paused)
}

function powerChanged(cause, paused) {
  if (paused) powerPauses.add(cause)
  else powerPauses.delete(cause)
  syncPower()
  if (!paused) {
    refreshDesktop()
    if (!quitting && scene && !scene.webContents.isDestroyed()) scene.webContents.send('qinghe:resume')
  }
}

function releaseWallpaper() {
  appearance?.mode(false)
  clearInterval(healthCheck)
  clearTimeout(resizeTimer)
  wallpaper?.input?.stop()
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

function recover(message) {
  if (quitting || !wallpaper) return
  changeMode('window', message)
}

function showWallpaper() {
  if (!supported) throw new Error('当前系统仅支持交互窗口')
  if (!tray && !shortcutActive) throw new Error('托盘和快捷键均不可用，已保留交互窗口')
  if (wallpaper) return
  const display = screen.getPrimaryDisplay()
  const host = new BaseWindow({
    ...wallpaperOptions(display, mac), title:'青禾', backgroundColor,
  })
  wallpaper = { host, display }
  host.setIgnoreMouseEvents(true)
  if (mac) host.setVisibleOnAllWorkspaces(true, { skipTransformProcessType: true })
  const native = mount(host)
  wallpaper.native = native
  native.layout(display.bounds)
  // One live view, transferred intact. Audio, timers and unsaved edits never
  // have to be coordinated across a second copy of the renderer.
  moveScene(host)
  host.on('resize', () => resizeView(host))
  // The WebContentsView can finish layout after the native window resizes.
  host.contentView.on('bounds-changed', () => resizeView(host))
  host.on('closed', () => {
    if (wallpaper?.host === host) recover('系统关闭了桌面层，已返回交互窗口')
  })
  host.showInactive()
  native.layout(display.bounds)
  resizeView(host)
  controller.hide()
  try {
    wallpaper.input = desktopInput(host, display, event => {
      if (!quitting && wallpaper?.host === host && !scene.webContents.isDestroyed()) {
        scene.webContents.send('qinghe:pointer',event)
      }
    }, notifyStatus)
  } catch (err) {
    console.warn('无法检查桌面空白区域，可用托盘切回窗口',err.message)
  }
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
    else showController()
  } catch (err) {
    console.warn('无法切换桌面模式', err)
    error = /[\u4e00-\u9fff]/.test(err.message) ? err.message : '桌面组件无法加载，已返回交互窗口'
    showController()
  }
  if (wallpaper) appearance?.mode(true)
  syncPower()
  const current = status()
  remember(wallpaper ? 'wallpaper' : 'window')
  updateTray()
  scene.webContents.send('qinghe:changed', current)
  optionsWindow?.publish()
  return current
}

function toggle() {
  changeMode(wallpaper ? 'window' : 'wallpaper')
}

function fullscreen() {
  if (!wallpaper && !controller.isDestroyed()) controller.setFullScreen(!controller.isFullScreen())
}

function refreshDesktop() {
  if (!wallpaper) return
  wallpaper.input?.pause(true)
  clearTimeout(resizeTimer)
  resizeTimer = setTimeout(() => {
    if (!wallpaper || quitting) return
    try {
      const display = screen.getPrimaryDisplay()
      wallpaper.display = display
      wallpaper.native.layout(display.bounds)
      wallpaper.input?.resize(display)
      resizeView(wallpaper.host)
      appearance?.refreshIcons()
      syncPower()
      notifyStatus()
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
    if (!mac && key.key === 'F11') {
      event.preventDefault()
      fullscreen()
    }
  })

  ipcMain.handle('qinghe:status', event => trusted(event) ? status() : null)
  ipcMain.handle('qinghe:mode', (event, mode) => {
    if (!trusted(event) || !modes.includes(mode)) throw new Error('无效的桌面操作')
    return changeMode(mode)
  })
  ipcMain.on('qinghe:options', event => {
    if (trusted(event)) optionsWindow?.open()
  })
  ipcMain.on('qinghe:updates', event => {
    if (trusted(event)) updateWindow?.open()
  })
  ipcMain.handle('qinghe:locate', async event => {
    if (!trusted(event) || !supported) return {error:'请手动选择地点。'}
    try {
      return await (mac ? require('./location-mac.cjs').locateMac() : require('./location.cjs').locateWindows())
    } catch (err) {
      return {error:/[\u4e00-\u9fff]/.test(err.message) ? err.message : '定位不可用，请手动选择地点。'}
    }
  })
  ipcMain.on('qinghe:refresh-icons',(event,rects)=>{
    if (!trusted(event) || mac || !wallpaper || !Array.isArray(rects) || rects.length>24) return
    if (rects.every(b=>b && [b.x,b.y,b.width,b.height].every(Number.isFinite))) appearance.refreshIcons(rects)
  })
  ipcMain.on('qinghe:palette', (event, field, level) => {
    if (trusted(event) && appearance?.scene(field,level)) {
      sendColor()
      optionsWindow?.publish()
    }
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
  let initial = supported ? 'wallpaper' : 'window'
  if (supported) {
    appearance = createAppearance({
      store: storage(app.getPath('userData')), login: createLogin(app), windows: !mac,
      makeIcons: (persist,fail) => require('./icon-opacity.cjs').nativeIcons(require('koffi'),persist,
        () => wallpaper && !quitting && ({
          ...wallpaper.native.pixelSize(), scale:wallpaper.display.scaleFactor,
          contents:scene.webContents, size:scene.getBounds(),
        }),
        note=>{fail(note); optionsWindow?.publish()}),
      makeTint: require('./taskbar-color.cjs').createTaskbarColor,
      theme: () => ({ dark: nativeTheme.shouldUseDarkColors, contrast: nativeTheme.shouldUseHighContrastColors }),
    })
    optionsWindow = createOptionsWindow(appearance, sendColor)
    updateWindow = require('./update-window.cjs').createUpdateWindow()
    if (!mac) nativeTheme.on('updated', () => {
      if (!wallpaper || quitting) return
      appearance.retint()
      sendColor()
      optionsWindow.publish()
    })
    try {
      if (fs.readFileSync(savedMode, 'utf8') === 'window') initial = 'window'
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
  controller.on('session-end', () => appearance?.mode(false))
  scene.webContents.on('render-process-gone', () => { if (!quitting) app.quit() })
  setupRenderer(scene.webContents)
  await scene.webContents.loadFile(index)
  setupTray()
  changeMode(initial)
  if (app.isPackaged && appearance?.shouldOpen()) optionsWindow.open()
  app.on('second-instance', () => changeMode('window'))
  app.on('activate', () => { if (wallpaper) changeMode('window') })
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
