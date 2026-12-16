'use strict'

// Query the client object of the *verified desktop list*, never an arbitrary
// object under the cursor. No window messages carrying pointers, input hooks,
// accessibility names, or retained COM interfaces are needed.
function desktopBackgroundTest(koffi) {
  const oleacc = koffi.load('oleacc.dll')
  const ole32 = koffi.load('ole32.dll')
  const automation = koffi.load('oleaut32.dll')
  const ptr = 'void *'
  const initialize = ole32.func('CoInitializeEx', 'int32', [ptr, 'uint32'])
  const uninitialize = ole32.func('CoUninitialize', 'void', [])
  const getObject = oleacc.func('AccessibleObjectFromWindow', 'int32', [ptr, 'uint32', ptr, ptr])
  const clear = automation.func('VariantClear', 'int32', [ptr])
  const iidAccessible = Buffer.from('e03687613d3ccf11810c00aa00389b71', 'hex')
  const OBJID_CLIENT = 0xfffffffc
  const VT_I4 = 3
  const CHILDID_SELF = 0
  const release = koffi.proto('uint32', [ptr])
  const hitTest = koffi.proto('int32', [ptr, 'int32', 'int32', ptr])

  return (list, point) => {
    // Electron normally has an STA. Balance both S_OK and S_FALSE. A host
    // already using the MTA can call the same interfaces in its own apartment.
    let hr = initialize(null, 2)
    if (hr === -2147417850) hr = initialize(null, 0) // RPC_E_CHANGED_MODE
    if (hr !== 0 && hr !== 1) return false
    try {
      const output = Buffer.alloc(8)
      if (getObject(list, OBJID_CLIENT, iidAccessible, output) !== 0) return false
      const obj = output.readBigUInt64LE()
      if (!obj) return false
      // IAccessible inherits IUnknown and IDispatch. Slots 2 and 24 are
      // IUnknown::Release and IAccessible::accHitTest in the Windows SDK.
      const table = koffi.decode(obj, ptr)
      if (!table) return false
      const free = koffi.decode(table, 2 * 8, ptr)
      if (!free) return false
      try {
        const test = koffi.decode(table, 24 * 8, ptr)
        if (!test) return false
        const child = Buffer.alloc(24) // zeroed 64-bit VARIANT, initially VT_EMPTY
        try {
          const status = koffi.call(test, hitTest, obj, point.x, point.y, child)
          // Icon IDs, child dispatch objects, and ambiguous results all fail closed.
          return status === 0 && child.readUInt16LE() === VT_I4 && child.readInt32LE(8) === CHILDID_SELF
        } finally {
          clear(child)
        }
      } finally {
        koffi.call(free, release, obj)
      }
    } finally {
      uninitialize()
    }
  }
}

function createWinHit(koffi) {
  if (koffi.sizeof('void *') !== 8) throw new Error('桌面交互需要 64 位 Windows')
  const user32 = koffi.load('user32.dll')
  const ptr = 'void *'
  const POINT = koffi.struct({ x: 'int32', y: 'int32' })
  const fn = (name, ret, ...args) => user32.func(name, ret, args)
  const cursor = fn('GetPhysicalCursorPos', 'int32', ptr)
  const targetAt = fn('WindowFromPhysicalPoint', ptr, POINT)
  const metric = fn('GetSystemMetrics', 'int32', 'int32')
  const shellWindow = fn('GetShellWindow', ptr)
  const ancestor = fn('GetAncestor', ptr, ptr, 'uint32')
  const find = fn('FindWindowExW', ptr, ptr, ptr, 'str16', 'str16')
  const pid = fn('GetWindowThreadProcessId', 'uint32', ptr, ptr)
  const visible = fn('IsWindowVisible', 'int32', ptr)
  const enabled = fn('IsWindowEnabled', 'int32', ptr)
  const hung = fn('IsHungAppWindow', 'int32', ptr)
  const state = fn('GetAsyncKeyState', 'int16', 'int32')
  const background = desktopBackgroundTest(koffi)
  const GA_PARENT = 1
  const VK_LBUTTON = 1

  function owner(hwnd) {
    const id = Buffer.alloc(4)
    return pid(hwnd, id) ? id.readUInt32LE() : 0
  }

  function desktopList(point) {
    const list = targetAt(point)
    const view = list && ancestor(list, GA_PARENT)
    const host = view && ancestor(view, GA_PARENT)
    if (!host) return null
    const shell = shellWindow()
    if (!shell || shell !== find(null, null, 'Progman', null)) return null
    if (host !== shell) {
      // The classic Explorer shell uses a top-level WorkerW, while the
      // raised desktop hosts SHELLDLL_DefView under Progman itself.
      let worker = null
      for (let i = 0; i < 32; i++) {
        worker = find(null, worker, 'WorkerW', null)
        if (!worker || worker === host) break
      }
      if (worker !== host) return null
    }
    if (find(host, null, 'SHELLDLL_DefView', null) !== view
      || find(view, null, 'SysListView32', null) !== list) return null
    const explorer = owner(shell)
    if (!explorer || owner(host) !== explorer || owner(view) !== explorer || owner(list) !== explorer) return null
    return visible(list) && enabled(list) && !hung(list) ? list : null
  }

  // Keep just one desktop sample, never a trail. Window ownership is checked
  // on every call, even when the cursor is stationary. A button transition
  // always requires a fresh accessibility hit before it can be reported.
  let cached = null
  const leftDown = () => Boolean(state(VK_LBUTTON) & 0x8000)
  function hit() {
    const last = cached
    cached = null
    try {
      const coords = Buffer.alloc(8)
      // The wallpaper host and Electron's main process are DPI aware. The
      // physical bounds of the primary display begin at screen (0, 0).
      if (!cursor(coords)) return null
      const x = coords.readInt32LE(), y = coords.readInt32LE(4)
      if (x < 0 || y < 0 || x >= metric(0) || y >= metric(1)) return null
      // Swapped buttons make physical left a context click. Leave it alone.
      if (metric(23)) return null // SM_SWAPBUTTON
      const point = { x, y }
      const list = desktopList(point)
      if (!list) return null
      const now = performance.now()
      if (last && last.list === list && last.x === x && last.y === y && now - last.time < 500) {
        if (last.down === null || last.down === leftDown()) {
          cached = last
          return last.down === null ? null : { x, y, down: last.down }
        }
      }
      if (!background(list, point)) {
        cached = { list, x, y, time: now, down: null }
        return null
      }
      // An accessibility call can take time. Reject movement or a window
      // covering the desktop before sampling the physical left button.
      if (!cursor(coords) || x !== coords.readInt32LE() || y !== coords.readInt32LE(4)
        || targetAt(point) !== list) return null
      const down = leftDown()
      cached = { list, x, y, time: now, down }
      return { x, y, down }
    } catch {
      return null
    }
  }
  hit.ready = () => !metric(23)
  return hit
}

module.exports = { createWinHit }
