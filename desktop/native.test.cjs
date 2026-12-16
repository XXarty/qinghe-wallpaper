'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { attachWindows, attachMac, windowsAPI, macAPI } = require('./native.cjs')

// On the target OS verify the real dynamic symbols, without modifying the
// runner's desktop or requiring an interactive Explorer / Finder session.
if (process.platform === 'win32') {
  test('Windows 可加载系统桌面接口', () => {
    const api = windowsAPI(require('koffi'))
    assert.ok(Number.isInteger(api.metric(0)))
  })
}

if (process.platform === 'darwin') {
  test('macOS 可加载 Objective-C 接口并查询系统桌面层级', () => {
    const api = macAPI(require('koffi'))
    assert.ok(api.targetLevel < 0)
    assert.ok(api.sel('window'))
  })
}

// Model the two Explorer layouts. Real handles are opaque and 64-bit.
const shell = 1n, icons = 2n, front = 3n, back = 4n, app = 5n
function explorer({ raised = false, missing = false, foreign = false, deny = false } = {}) {
  const calls = []
  let parent
  const screen = { width: 2560, height: 1440, x: 1920, y: 0 }
  const border = { left: 0, top: 0, right: 0, bottom: 0 }
  let rect
  return {
    calls, screen, border,
    find(root, after, name) {
      if (!root && name === 'Progman') return shell
      if (name === 'SHELLDLL_DefView' && root === (raised ? shell : front)) return icons
      if (name !== 'WorkerW') return null
      if (raised) return root === shell ? back : null
      if (root) return null
      if (!after) return front
      if (after === front && !missing) return back
      return null
    },
    send: (...args) => calls.push(['send', ...args]),
    pid(handle, output) {
      output.writeUInt32LE(foreign && handle === back ? 333 : 222)
      return 99
    },
    style: () => 0,
    setStyle: (...args) => calls.push(['style', ...args]),
    alpha: (...args) => calls.push(['alpha', ...args]),
    adopt(handle, target) {
      assert.equal(handle, app)
      if (!deny) parent = target
    },
    parent: () => parent,
    metric: key => key ? 1440 : 2560,
    attribute(handle, code, value, length) {
      assert.equal(handle,app)
      assert.equal(code,34)
      assert.equal(value.readUInt32LE(),0xfffffffe)
      assert.equal(length,4)
      return -2147024809 // Windows 10
    },
    monitorAt(point, fallback) {
      assert.deepEqual(point, { x: 0, y: 0 })
      assert.equal(fallback, 1)
      return 17n
    },
    monitorInfo(monitor, info) {
      assert.equal(monitor, 17n)
      assert.equal(info.readUInt32LE(), 40)
      info.writeInt32LE(screen.width, 12)
      info.writeInt32LE(screen.height, 16)
      // Simulate space reserved for a taskbar and a docked toolbar.
      info.writeInt32LE(60, 20)
      info.writeInt32LE(screen.width, 28)
      info.writeInt32LE(screen.height - 48, 32)
      return 1
    },
    clientPoint(handle, point) {
      assert.ok(handle === parent || handle === app)
      const dx = handle === parent ? screen.x : -(rect.x + border.left)
      const dy = handle === parent ? screen.y : -(rect.y + border.top)
      point.writeInt32LE(point.readInt32LE() + dx)
      point.writeInt32LE(point.readInt32LE(4) + dy, 4)
      return 1
    },
    clientRect(handle, output) {
      assert.equal(handle, app)
      output.writeInt32LE(rect.w - border.left - border.right, 8)
      output.writeInt32LE(rect.h - border.top - border.bottom, 12)
      return 1
    },
    windowRect(handle, output) {
      assert.equal(handle, app)
      output.writeInt32LE(rect.x)
      output.writeInt32LE(rect.y, 4)
      output.writeInt32LE(rect.x + rect.w, 8)
      output.writeInt32LE(rect.y + rect.h, 12)
      return 1
    },
    move(handle, after, x, y, w, h, flags) {
      calls.push(['move', handle, after, x, y, w, h, flags])
      rect = { x: x - screen.x, y: y - screen.y, w, h }
      return 1
    },
  }
}

test('Windows 经典桌面使用图标后的 WorkerW，支持主屏左侧有副屏', () => {
  const api = explorer()
  const desktop = attachWindows(api, app)
  desktop.layout()
  assert.equal(api.parent(), back)
  assert.deepEqual(api.calls.at(-1).slice(0, 7), ['move', app, null, 1920, 0, 2560, 1440])
  assert.ok(desktop.connected())
  api.adopt(app, null)
  assert.equal(desktop.connected(), false)
  assert.throws(desktop.layout, /无法调整/)
})

test('Windows 新版桌面仅将应用插入到图标之后，不移动系统窗口', () => {
  const api = explorer({ raised: true })
  attachWindows(api, app).layout()
  assert.equal(api.parent(), shell)
  assert.ok(api.calls.some(([name]) => name === 'alpha'))
  assert.ok(api.calls.every(([, target]) => target === app))
  assert.equal(api.calls.at(-1)[2], icons)
})

test('Windows 使用全屏物理尺寸并向外取整为 DIP，任务栏和小数缩放不留白', () => {
  const api = explorer()
  const desktop = attachWindows(api, app)
  for (const [width, height, scaleFactor, dips] of [
    [1920, 1080, 1, [1920, 1080]],
    [1920, 1080, 1.25, [1536, 864]],
    [1366, 768, 1.25, [1093, 615]],
    [2560, 1440, 1.5, [1707, 960]],
    [3440, 1440, 1.5, [2294, 960]],
    [3840, 2160, 2, [1920, 1080]],
  ]) {
    Object.assign(api.screen, { width, height })
    desktop.layout()
    assert.deepEqual(api.calls.at(-1).slice(5, 7), [width, height])
    const size = desktop.contentSize({ scaleFactor })
    assert.deepEqual(size, { width: dips[0], height: dips[1] })
    assert.ok(size.width * scaleFactor >= width && (size.width - 1) * scaleFactor < width)
    assert.ok(size.height * scaleFactor >= height && (size.height - 1) * scaleFactor < height)
  }
})

test('Windows 切换主屏或旋转后重新读取桌面原点和屏幕尺寸', () => {
  const api = explorer({ raised: true })
  const desktop = attachWindows(api, app)
  desktop.layout()
  Object.assign(api.screen, { x: 0, y: 1440, width: 1080, height: 1920 })
  desktop.layout()
  assert.deepEqual(api.calls.at(-1).slice(2, 7), [icons, 0, 1440, 1080, 1920])
  assert.deepEqual(desktop.contentSize({ scaleFactor: 1.5 }), { width: 720, height: 1280 })
  assert.equal(api.calls.filter(([name]) => name === 'move').length, 2)
})

test('Windows 仅补偿实际测得的不对称边框，连续刷新不累加偏移', () => {
  const api = explorer()
  Object.assign(api.border, { left: 4, top: 2, right: 3, bottom: 1 })
  const desktop = attachWindows(api, app)
  for (let i = 0; i < 2; i++) {
    desktop.layout()
    assert.deepEqual(api.calls.at(-1).slice(3, 7), [1916, -2, 2567, 1443])
    assert.deepEqual(desktop.contentSize({ scaleFactor: 1.25 }), { width: 2048, height: 1152 })
  }
})

test('Windows 显示器信息短暂不可用时沿用系统主屏度量', () => {
  const api = explorer()
  api.monitorInfo = () => 0
  const desktop = attachWindows(api, app)
  desktop.layout()
  assert.deepEqual(api.calls.at(-1).slice(3, 7), [1920, 0, 2560, 1440])
  assert.equal(desktop.contentSize({ scaleFactor: 0 }), undefined)
})

test('未知桌面层、其他进程的 WorkerW 或 Windows 拒绝挂载时退出壁纸模式', () => {
  for (const option of [{ missing: true }, { foreign: true }]) {
    const api = explorer(option)
    assert.throws(() => attachWindows(api, app), /未找到/)
    assert.equal(api.calls.filter(([name]) => name === 'send').length, 2)
    assert.ok(!api.parent())
  }
  assert.throws(() => attachWindows(explorer({ deny: true }), app), /拒绝/)
})

test('macOS 查询 NSWindow 并将桌面层放在背景和图标之间', () => {
  const view = 123n, window = 456n
  let frame, level
  const objc = (target, method, value) => {
    if (method === 'window') {
      assert.equal(target, view)
      return window
    }
    assert.equal(target, window)
    if (method === 'setFrame:display:') frame = value
    if (method === 'setLevel:') level = value
    if (method === 'level') return level
  }
  const api = {
    struct: fields => fields,
    load: () => ({ func: name => ({
      sel_registerName: name => name,
      objc_msgSend: objc,
      CGWindowLevelForKey: key => ({ 2: -100, 18: -80 })[key],
    })[name] }),
  }
  const desktop = attachMac(api, view)
  desktop.layout({ width: 1728, height: 1117 })
  assert.equal(level, -99)
  assert.deepEqual(frame, { x: 0, y: 0, width: 1728, height: 1117 })
})
