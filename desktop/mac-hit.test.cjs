'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createMacHit, macHitAPI } = require('./mac-hit.cjs')

if (process.platform === 'darwin') {
  test('macOS 加载指针命中符号，不访问指针、窗口或辅助功能权限', () => {
    const api = macHitAPI(require('koffi'))
    for (const fn of ['trusted', 'desktopPID', 'emptyAt', 'main', 'mouse', 'buttons', 'at', 'wallpaper']) {
      assert.equal(typeof api[fn], 'function')
    }
  })
}

// Stand-ins for the dynamic symbols let CI exercise bounds, native ownership,
// release paths and races without moving a real pointer or asking for access.
function desktop(state = {}) {
  const s = {
    trusted: true, visible: true, space: true, ignore: true, level: -99, top: 40, below: 30,
    layer: -80, bundle: 'com.apple.finder', role: 'AXList', width: 1440, height: 900,
    p: { x: 350.75, y: 700.5 }, buttons: 0, queries: 0, samples: 0, ...state,
  }
  const screen = { x: 0, y: 0, width: 1440, height: 900 }
  const view = Buffer.alloc(8)
  view.writeBigUInt64LE(88n)
  const host = {
    isVisible: () => s.visible, isDestroyed: () => s.destroyed, getNativeWindowHandle: () => view,
    getContentBounds: () => s.frame ?? screen,
  }
  const owned = new Set()
  function keep(ref) { owned.add(ref); return ref }
  function output(out, ref) { out.writeBigUInt64LE(keep(ref)); return 0 }
  const symbols = {
    objc_getClass: x => x,
    sel_registerName: x => x,
    objc_msgSend(target, name, p) {
      switch (name) {
        case 'mouseLocation': s.samples++; return { ...s.p }
        case 'pressedMouseButtons': return s.buttons
        case 'window': return target === 88n && 89n
        case 'isOnActiveSpace': return s.space
        case 'ignoresMouseEvents': return s.ignore
        case 'level': return s.level
        case 'windowNumber': return 30
        case 'windowNumberAtPoint:belowWindowWithWindowNumber:': return s.top
        case 'runningApplicationWithProcessIdentifier:': return p === 100 && 75n
        case 'bundleIdentifier': return 76n
        case 'UTF8String': return target === 76n ? s.bundle : s.role
        default: throw new Error(name)
      }
    },
    CGMainDisplayID: () => 1,
    CGDisplayBounds: () => screen,
    CGWindowLevelForKey: k => ({ 2: -100, 18: -80 })[k],
    CGWindowListCopyWindowInfo: (option, id) => option === 12 && id === s.top ? keep(1n) : null,
    CFArrayGetCount: () => 3,
    CFArrayGetValueAtIndex: (_, index) => index + 1,
    CFDictionaryGetValue: (index, key) => ({ index, key }),
    CGRectMakeWithDictionaryRepresentation({ index }, out) {
      out.writeDoubleLE(index === 2 ? -1440 : 0)
      out.writeDoubleLE(0, 8)
      out.writeDoubleLE(1440, 16)
      out.writeDoubleLE(900, 24)
      return !s.missingBounds
    },
    CFNumberGetValue({ index, key }, type, out) {
      const id = [null, s.top, 1001, s.below][index]
      out.writeInt32LE(key === 'kCGWindowNumber' ? id : key === 'kCGWindowLayer' ? s.layer : 100)
      return type === 3
    },
    CFRelease(ref) { owned.delete(ref) },
    CFGetTypeID: ref => ref === 6n ? 100 : 101,
    CFStringGetTypeID: () => 100,
    CFStringCreateWithCString: (_, key) => keep(key),
    AXIsProcessTrusted: () => s.trusted,
    AXUIElementCreateApplication: pid => pid === 100 ? keep(3n) : null,
    AXUIElementSetMessagingTimeout: () => s.timeout ?? 0,
    AXUIElementCopyElementAtPosition(_, x, y, out) {
      s.queries++
      s.position = { x, y }
      s.change?.(s)
      return s.failure || output(out, 4n)
    },
    AXUIElementCopyAttributeValue: (_, key, out) => output(out, key === 'AXRole' ? 6n : 7n),
    AXValueGetTypeID: () => 101,
    AXValueGetValue(_, type, out) {
      out.writeDoubleLE(s.width)
      out.writeDoubleLE(s.height, 8)
      return type === 2
    },
  }
  const koffi = {
    load: () => ({ func: name => symbols[name], symbol: name => name }),
    struct: fields => fields, decode: address => address,
  }
  const hit = createMacHit(koffi, host)
  return { hit, s, owned }
}

test('仅返回主屏空白处的左上角点坐标和左键状态，释放所有临时引用', () => {
  const { hit, s, owned } = desktop()
  assert.equal(hit.ready(), true)
  assert.deepEqual(hit(), { x: 350, y: 199, down: false })
  assert.deepEqual(s.position, { x: 350.75, y: 199.5 })
  s.buttons = 1
  assert.deepEqual(hit(), { x: 350, y: 199, down: true })
  s.buttons = 0
  assert.equal(hit().down, false)
  assert.equal(s.queries, 3)
  assert.equal(owned.size, 0)
  hit.dispose()
  assert.equal(hit.ready(), false)
  assert.equal(hit(), null)
})

test('权限缺失、系统符号不可用或授权撤销时不采样', () => {
  const unavailable = createMacHit({ load() { throw new Error('missing') } })
  assert.equal(unavailable.ready(), false)
  assert.equal(unavailable(), null)
  const { hit, s } = desktop({ trusted: false })
  assert.equal(hit.ready(), false)
  assert.equal(hit(), null)
  assert.equal(s.samples, 0)
  s.trusted = true
  assert.ok(hit())
  s.trusted = false
  assert.equal(hit(), null)
  assert.equal(s.queries, 1)
})

test('副屏、其他应用、普通 Finder 窗口、壁纸隐藏和右键均不发起 AX 查询', () => {
  for (const state of [
    { p: { x: -1, y: 300 } }, { p: { x: 1440, y: 30 } }, { p: { x: 20, y: 901 } },
    { p: { x: NaN, y: 300 } }, { frame: { x: 10, y: 0, width: 1440, height: 900 } },
    { visible: false }, { space: false }, { ignore: false }, { level: 0 }, { destroyed: true },
    { top: 30 }, { top: -1 }, { missingBounds: true }, { below: 55 }, { bundle: 'com.apple.other' }, { layer: 0 },
    { buttons: 2 }, { buttons: 3 },
  ]) {
    const { hit, s, owned } = desktop(state)
    assert.equal(hit(), null, JSON.stringify(state))
    assert.equal(s.queries, 0)
    assert.equal(owned.size, 0)
  }
})

test('拒绝桌面图标、文本、局部容器、AX 错误与查询期间发生变化的输入', () => {
  for (const state of [
    { role: 'AXImage' }, { role: 'AXStaticText' }, { role: 'AXButton' },
    { role: 'AXGroup', width: 100 }, { height: NaN }, { failure: -25205 },
    { timeout: -25202 }, { change: s => s.p.x++ }, { change: s => s.buttons++ },
    { change: s => s.top++ }, { change: () => { throw new Error('Finder unavailable') } },
  ]) {
    const { hit, owned } = desktop(state)
    assert.equal(hit(), null)
    assert.equal(owned.size, 0)
  }
})

test('静止复用 500 毫秒，移动、按钮或窗口切换即时重新确认', t => {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const { hit, s } = desktop()
  assert.ok(hit())
  now += 499
  assert.ok(hit())
  assert.equal(s.queries, 1)
  now++
  assert.ok(hit())
  assert.equal(s.queries, 2)
  s.p.x += .1
  assert.ok(hit())
  assert.equal(s.queries, 3)
  s.role = 'AXImage'
  s.buttons = 1
  assert.equal(hit(), null)
  assert.equal(hit(), null)
  assert.equal(s.queries, 4)
  s.role = 'AXList'
  s.buttons = 0
  assert.ok(hit())
  s.top = 99
  s.below = 88
  assert.equal(hit(), null)
  s.top = 40
  s.below = 30
  assert.ok(hit())
  assert.equal(s.queries, 6)
})
