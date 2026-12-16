'use strict'

// Metadata and hit testing only. No event taps, screen images, permission
// requests, window activation, or synthetic system input.
function macHitAPI(koffi) {
  const framework = name => koffi.load('/System/Library/Frameworks/' + name + '.framework/' + name)
  const cg = framework('CoreGraphics')
  const cf = framework('CoreFoundation')
  const ax = framework('ApplicationServices')
  const objc = koffi.load('/usr/lib/libobjc.A.dylib')
  framework('AppKit')
  const ptr = 'void *'
  const point = koffi.struct({ x: 'double', y: 'double' })
  const rect = koffi.struct({ x: 'double', y: 'double', width: 'double', height: 'double' })
  const getClass = objc.func('objc_getClass', ptr, ['str'])
  const sel = objc.func('sel_registerName', ptr, ['str'])
  const message = (result, ...args) => objc.func('objc_msgSend', result, [ptr, ptr, ...args])
  const object = message(ptr)
  const number = message('intptr_t')
  const flag = message('bool')
  const mouse = message(point)
  const atPoint = message('intptr_t', point, 'intptr_t')
  const runningApp = message(ptr, 'int32')
  const string = message('str')
  const nsWindow = getClass('NSWindow')
  const nsEvent = getClass('NSEvent')
  const nsApp = getClass('NSRunningApplication')
  if (!nsWindow || !nsEvent || !nsApp) throw new Error('AppKit 不可用')

  const mainID = cg.func('CGMainDisplayID', 'uint32', [])
  const bounds = cg.func('CGDisplayBounds', rect, ['uint32'])
  const level = cg.func('CGWindowLevelForKey', 'int32', ['int32'])
  const copyInfo = cg.func('CGWindowListCopyWindowInfo', ptr, ['uint32', 'uint32'])
  const pidKey = koffi.decode(cg.symbol('kCGWindowOwnerPID'), ptr)
  const layerKey = koffi.decode(cg.symbol('kCGWindowLayer'), ptr)
  const idKey = koffi.decode(cg.symbol('kCGWindowNumber'), ptr)
  const rectKey = koffi.decode(cg.symbol('kCGWindowBounds'), ptr)
  const decodeRect = cg.func('CGRectMakeWithDictionaryRepresentation', 'bool', [ptr, ptr])
  if (!pidKey || !layerKey || !idKey || !rectKey) throw new Error('无法核对桌面层级')
  const count = cf.func('CFArrayGetCount', 'intptr_t', [ptr])
  const getAt = cf.func('CFArrayGetValueAtIndex', ptr, [ptr, 'intptr_t'])
  const value = cf.func('CFDictionaryGetValue', ptr, [ptr, ptr])
  const read = cf.func('CFNumberGetValue', 'bool', [ptr, 'int32', ptr])
  const release = cf.func('CFRelease', 'void', [ptr])
  const typeID = cf.func('CFGetTypeID', 'uintptr_t', [ptr])
  const stringID = cf.func('CFStringGetTypeID', 'uintptr_t', [])
  const key = cf.func('CFStringCreateWithCString', ptr, [ptr, 'str', 'uint32'])

  const trusted = ax.func('AXIsProcessTrusted', 'bool', [])
  const application = ax.func('AXUIElementCreateApplication', ptr, ['int32'])
  const timeout = ax.func('AXUIElementSetMessagingTimeout', 'int32', [ptr, 'float'])
  const copyElement = ax.func('AXUIElementCopyElementAtPosition', 'int32', [ptr, 'float', 'float', ptr])
  const copyAttribute = ax.func('AXUIElementCopyAttributeValue', 'int32', [ptr, ptr, ptr])
  const valueID = ax.func('AXValueGetTypeID', 'uintptr_t', [])
  const readSize = ax.func('AXValueGetValue', 'bool', [ptr, 'int32', ptr])

  function desktopPID(windowNumber, own, x, y) {
    // AppKit deliberately skips windows that ignore mouse events. Use the
    // ordered Quartz metadata (on-screen below + including the hit window)
    // to verify our actual wallpaper is directly under Finder at this point.
    const list = copyInfo(4 | 8, windowNumber)
    if (!list) return null
    try {
      const length = Number(count(list))
      if (length < 2) return null
      const result = Buffer.alloc(4)
      const get = (info, field) => {
        const n = info && value(info, field)
        return n && read(n, 3, result) ? result.readInt32LE() : null // kCFNumberSInt32Type
      }
      const top = getAt(list, 0)
      if (get(top, idKey) !== windowNumber || get(top, layerKey) !== level(18)) return null
      const pid = get(top, pidKey)
      if (!(pid > 0)) return null
      const app = runningApp(nsApp, sel('runningApplicationWithProcessIdentifier:'), pid)
      const bundle = app && object(app, sel('bundleIdentifier'))
      if (!bundle || string(bundle, sel('UTF8String')) !== 'com.apple.finder') return null
      // Other displays may have desktop windows at the same level. Inspect
      // bounds only, stopping at the first intersecting window.
      const box = Buffer.alloc(32)
      for (let i = 1; i < length; i++) {
        const info = getAt(list, i)
        const bounds = info && value(info, rectKey)
        if (!bounds || !decodeRect(bounds, box)) return null
        const left = box.readDoubleLE(), top = box.readDoubleLE(8)
        const w = box.readDoubleLE(16), h = box.readDoubleLE(24)
        if (![left, top, w, h].every(Number.isFinite) || w < 0 || h < 0) return null
        if (x >= left && x < left + w && y >= top && y < top + h) {
          return get(info, idKey) === own ? pid : null
        }
      }
      return null
    } finally {
      release(list)
    }
  }

  function emptyAt(pid, x, y, screen) {
    // Scope AX to Finder. Do not enumerate icons or read their names or values.
    const owned = []
    function keep(ref) {
      if (ref) owned.push(ref)
      return ref
    }
    function copy(fn, ...args) {
      const out = Buffer.alloc(8)
      return fn(...args, out) === 0 ? keep(out.readBigUInt64LE()) : null
    }
    try {
      const app = keep(application(pid))
      if (!app || timeout(app, .025) !== 0) return false
      const target = copy(copyElement, app, x, y)
      if (!target || timeout(target, .025) !== 0) return false
      const attribute = name => {
        const field = keep(key(null, name, 0x08000100)) // kCFStringEncodingUTF8
        return field && copy(copyAttribute, target, field)
      }
      const role = attribute('AXRole')
      if (!role || typeID(role) !== stringID()) return false
      const kind = string(role, sel('UTF8String'))
      if (!['AXList', 'AXLayoutArea', 'AXScrollArea', 'AXDesktop', 'AXGroup'].includes(kind)) return false
      // Reject individual desktop items even when Finder exposes a generic group.
      const size = attribute('AXSize')
      const bytes = Buffer.alloc(16)
      if (!size || typeID(size) !== valueID() || !readSize(size, 2, bytes)) return false
      const width = bytes.readDoubleLE(), height = bytes.readDoubleLE(8)
      return Number.isFinite(width) && Number.isFinite(height) &&
        width >= screen.width * .8 && height >= screen.height * .8
    } finally {
      while (owned.length) release(owned.pop())
    }
  }

  return {
    trusted, desktopPID, emptyAt,
    main: () => bounds(mainID()),
    mouse: () => mouse(nsEvent, sel('mouseLocation')),
    buttons: () => Number(number(nsEvent, sel('pressedMouseButtons'))),
    at: point => Number(atPoint(nsWindow,
      sel('windowNumberAtPoint:belowWindowWithWindowNumber:'), point, 0)),
    wallpaper(view) {
      const window = object(view, sel('window'))
      if (!window || !flag(window, sel('isOnActiveSpace')) || !flag(window, sel('ignoresMouseEvents'))) return null
      if (Number(number(window, sel('level'))) !== level(2) + 1) return null
      return Number(number(window, sel('windowNumber')))
    },
  }
}

function createMacHit(koffi, host) {
  let api, cache
  try { api = macHitAPI(koffi) } catch { /* The interactive window remains available. */ }
  function ready() {
    try { return Boolean(api && api.trusted()) } catch { return false }
  }
  function hit() {
    const previous = cache
    cache = null
    try {
      if (!ready() || !host || host.isDestroyed() || !host.isVisible()) return null
      const main = api.main()
      const frame = host.getContentBounds()
      if (main.x !== 0 || main.y !== 0 || frame.x !== 0 || frame.y !== 0 ||
          main.width !== frame.width || main.height !== frame.height) return null
      const p = api.mouse()
      const x = Math.floor(p.x), y = Math.floor(main.height - p.y)
      if (!(x >= 0 && y >= 0 && x < main.width && y < main.height)) return null
      const buttons = api.buttons()
      if (buttons !== 0 && buttons !== 1) return null
      const view = host.getNativeWindowHandle().readBigUInt64LE()
      const own = view && api.wallpaper(view)
      if (!(own > 0)) return null
      const top = api.at(p)
      if (!(top > 0) || top === own) return null
      // A stationary pointer can reuse only the Finder/AX result. Recheck
      // the front window each time and never reuse across a button transition.
      const now = performance.now()
      if (previous && now < previous.expires && previous.top === top && previous.own === own &&
          previous.x === p.x && previous.y === p.y && previous.buttons === buttons &&
          previous.width === main.width && previous.height === main.height) {
        cache = previous
        return cache.blank ? { x, y, down: buttons === 1 } : null
      }
      const pid = api.desktopPID(top, own, p.x, main.height - p.y)
      const blank = !!pid && api.emptyAt(pid, p.x, main.height - p.y, main)
      // AX calls can take a moment. Discard a stale sample on any change.
      const end = api.mouse()
      if (end.x !== p.x || end.y !== p.y || api.buttons() !== buttons || api.at(end) !== top) return null
      cache = { x: p.x, y: p.y, buttons, top, own, blank, expires: now + 500, width: main.width, height: main.height }
      return blank ? { x, y, down: buttons === 1 } : null
    } catch { return null }
  }
  hit.ready = ready
  hit.dispose = () => { cache = null; api = undefined }
  return hit
}

module.exports = { createMacHit, macHitAPI }
