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
  return {
    calls,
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
    clientPoint(handle, point) {
      assert.equal(handle, parent)
      point.writeInt32LE(1920)
      return 1
    },
    move: (...args) => calls.push(['move', ...args]),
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
