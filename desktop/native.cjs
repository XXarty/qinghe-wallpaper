'use strict'

// All native calls are main-process only. The host is disposable: never change
// the frame, styles, or parent of the user's ordinary application window.
function handleOf(win) {
  const handle = win.getNativeWindowHandle()
  if (handle.length !== 8) throw new Error('需要 64 位桌面系统')
  return handle.readBigUInt64LE()
}

function windowsAPI(koffi) {
  const user32 = koffi.load('user32.dll')
  const ptr = 'void *'
  const fn = (name, ret, ...args) => user32.func(name, ret, args)
  return {
    find: fn('FindWindowExW', ptr, ptr, ptr, 'str16', 'str16'),
    pid: fn('GetWindowThreadProcessId', 'uint32', ptr, ptr),
    send: fn('SendMessageTimeoutW', 'intptr_t', ptr, 'uint32', 'uintptr_t',
      'intptr_t', 'uint32', 'uint32', ptr),
    parent: fn('GetParent', ptr, ptr),
    adopt: fn('SetParent', ptr, ptr, ptr),
    style: fn('GetWindowLongW', 'int32', ptr, 'int32'),
    setStyle: fn('SetWindowLongW', 'int32', ptr, 'int32', 'int32'),
    alpha: fn('SetLayeredWindowAttributes', 'int32', ptr, 'uint32', 'uint8', 'uint32'),
    clientPoint: fn('ScreenToClient', 'int32', ptr, ptr),
    metric: fn('GetSystemMetrics', 'int32', 'int32'),
    move: fn('SetWindowPos', 'int32', ptr, ptr, 'int32', 'int32', 'int32', 'int32', 'uint32'),
  }
}

function processOf(api, hwnd) {
  const id = Buffer.alloc(4)
  return api.pid(hwnd, id) ? id.readUInt32LE() : 0
}

function desktopLayer(api) {
  const find = (parent, name, after = null) => api.find(parent, after, name, null)
  const shell = find(null, 'Progman')
  const pid = shell && processOf(api, shell)
  if (!pid) throw new Error('未找到 Windows 资源管理器桌面')
  const owned = hwnd => hwnd && processOf(api, hwnd) === pid

  function locate() {
    const icons = find(shell, 'SHELLDLL_DefView')
    // Win 11's raised desktop puts icons and background under Progman.
    // Insert only our window between the two. Do not move Explorer's HWNDs.
    if (owned(icons) && owned(find(shell, 'WorkerW'))) {
      return { parent: shell, after: icons }
    }
    // On classic Explorer the second WorkerW is behind the icon window.
    let host = icons ? shell : find(null, 'WorkerW')
    const seen = new Set()
    while (host && !seen.has(host)) {
      seen.add(host)
      const next = find(null, 'WorkerW', host)
      if (owned(host) && find(host, 'SHELLDLL_DefView') && owned(next)
          && !find(next, 'SHELLDLL_DefView')) {
        return { parent: next, after: null }
      }
      host = next
    }
    return null
  }

  let layer = locate()
  if (!layer) {
    // Ask Explorer to create its normal wallpaper surface. Bound the wait
    // and fail closed if this Windows build uses an unknown shell hierarchy.
    for (const flag of [0, 1]) api.send(shell, 0x052c, 0x0d, flag, 0x02, 500, null)
    layer = locate()
  }
  if (!layer) throw new Error('未找到 Windows 壁纸层，请在资源管理器就绪后重试')
  return layer
}

function attachWindows(api, hwnd) {
  const { parent, after } = desktopLayer(api)
  const GWL_STYLE = -16
  const GWL_EXSTYLE = -20
  const WS_CHILD = 0x40000000
  const WS_POPUP_AND_FRAME = 0x80cf0000
  const WS_EX_LAYERED = 0x80000
  const WS_EX_TRANSPARENT = 0x20
  api.setStyle(hwnd, GWL_STYLE, (api.style(hwnd, GWL_STYLE) & ~WS_POPUP_AND_FRAME) | WS_CHILD)
  if (after) {
    // Raised desktop requires a composited, click-through child.
    api.setStyle(hwnd, GWL_EXSTYLE, api.style(hwnd, GWL_EXSTYLE) | WS_EX_LAYERED | WS_EX_TRANSPARENT)
    if (!api.alpha(hwnd, 0, 255, 2)) throw new Error('无法设置 Windows 桌面合成层')
  }
  api.adopt(hwnd, parent)
  const connected = () => api.parent(hwnd) === parent
  if (!connected()) throw new Error('Windows 拒绝挂载壁纸，请检查显示缩放与桌面权限')

  function layout() {
    // Screen (0,0) is the primary monitor. The shell may span displays to
    // its left or above. These APIs use physical pixels in a DPI-aware app.
    const point = Buffer.alloc(8)
    const ok = connected() && api.clientPoint(parent, point)
      && api.move(hwnd, after, point.readInt32LE(), point.readInt32LE(4),
        api.metric(0), api.metric(1), 0x0010 | 0x0020) // NOACTIVATE | FRAMECHANGED
    if (!ok) throw new Error('无法调整 Windows 桌面壁纸的位置')
  }
  return { layout, connected }
}

function macAPI(koffi) {
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  const cg = koffi.load('/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics')
  const ptr = 'void *'
  const sel = objc.func('sel_registerName', ptr, ['str'])
  const message = (result, ...args) => objc.func('objc_msgSend', result, [ptr, ptr, ...args])
  // Query CGWindowLevelForKey instead of relying on hardcoded level values.
  // The Finder desktop icons are above this level, the system wallpaper below.
  const levelForKey = cg.func('CGWindowLevelForKey', 'int32', ['int32'])
  const desktop = levelForKey(2) // kCGDesktopWindowLevelKey
  const icons = levelForKey(18) // kCGDesktopIconWindowLevelKey
  if (desktop + 1 >= icons || icons >= 0) throw new Error('无法确认 macOS 桌面层级')
  const rect = koffi.struct({ x: 'double', y: 'double', width: 'double', height: 'double' })
  return {
    sel, targetLevel: desktop + 1, getWindow: message(ptr),
    setLevel: message('void', 'intptr_t'), level: message('intptr_t'),
    setFrame: message('void', rect, 'bool'),
  }
}

function attachMac(koffi, view) {
  const { sel, targetLevel, getWindow, setLevel, level, setFrame } = macAPI(koffi)
  const window = getWindow(view, sel('window')) // Electron returns NSView*, not NSWindow*.
  if (!window) throw new Error('未找到 macOS 桌面窗口')
  function layout({ width, height }) {
    // Cocoa uses points with the origin at the lower-left of the main display.
    setFrame(window, sel('setFrame:display:'), { x: 0, y: 0, width, height }, true)
    setLevel(window, sel('setLevel:'), targetLevel)
    if (Number(level(window, sel('level'))) !== targetLevel) {
      throw new Error('macOS 未能将壁纸置于桌面图标下方')
    }
  }
  return { layout }
}

function mount(win) {
  const koffi = require('koffi')
  const handle = handleOf(win)
  if (process.platform === 'win32') return attachWindows(windowsAPI(koffi), handle)
  if (process.platform === 'darwin') return attachMac(koffi, handle)
  throw new Error('此系统仅支持窗口模式')
}

module.exports = { mount, attachWindows, attachMac, windowsAPI, macAPI }
