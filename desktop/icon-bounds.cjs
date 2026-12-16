'use strict'

// Read only the geometry of Explorer's desktop list. Never query names,
// images, selection or other item data. No window styles are changed here.
const unavailable = '无法安全确认桌面图标位置，已保留原有显示效果。'
function check(ok) {
  if (!ok) throw new Error(unavailable)
}

// AccLocation returns physical screen coordinates. Clip each icon to the
// primary display. Reject broad results (such as the list itself) even if
// they would become small after clipping. Bound the combined area as well.
function region(width, height) {
  const rects = []
  let area = 0
  function add(x, y, w, h) {
    check(Math.abs(x) <= 65536 && Math.abs(y) <= 65536)
    check(w > 0 && h > 0 && w <= 640 && h <= 640)
    const left = Math.max(0, x), right = Math.min(width, x + w)
    const top = Math.max(0, y), bottom = Math.min(height, y + h)
    if (right <= left || bottom <= top) return
    check(w * 2 <= width && h * 2 <= height && w * h * 10 <= width * height)
    area += (right - left) * (bottom - top)
    check(area * 2 <= width * height)
    rects.push({ x: left, y: top, width: right - left, height: bottom - top })
  }
  return { rects, add }
}

function desktop(koffi) {
  const user = koffi.load('user32.dll'), kernel = koffi.load('kernel32.dll')
  const p = 'void *', i = 'int32', u = 'uint32'
  const shellWindow = user.func('GetShellWindow', p, [])
  const find = user.func('FindWindowExW', p, [p, p, 'str16', 'str16'])
  const thread = user.func('GetWindowThreadProcessId', u, [p, p])
  const visible = user.func('IsWindowVisible', i, [p])
  const hung = user.func('IsHungAppWindow', i, [p])
  const open = kernel.func('OpenProcess', p, [u, i, u])
  const close = kernel.func('CloseHandle', i, [p])
  const directory = kernel.func('GetSystemWindowsDirectoryW', u, [p, u])
  const image = kernel.func('QueryFullProcessImageNameW', i, [p, u, p, p])
  const times = kernel.func('GetProcessTimes', i, [p, p, p, p, p])

  function explorer(pid, checkPath = true) {
    const proc = open(0x1000, 0, pid) // PROCESS_QUERY_LIMITED_INFORMATION
    check(proc)
    try {
      if (checkPath) {
        const path = Buffer.alloc(2048), size = Buffer.alloc(4)
        const n = directory(path, 1024)
        check(n && n < 1024)
        const expected = path.toString('utf16le', 0, 2 * n).toLowerCase() + '\\explorer.exe'
        size.writeUInt32LE(1024)
        check(image(proc, 0, path, size))
        check(path.toString('utf16le', 0, size.readUInt32LE() * 2).toLowerCase() === expected)
      }
      const born = Buffer.alloc(8)
      check(times(proc, born, Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8)))
      const stamp = born.readBigUInt64LE()
      check(stamp)
      return stamp
    } finally {
      close(proc)
    }
  }

  function locate() {
    const shell = shellWindow()
    check(shell && shell === find(null, null, 'Progman', null))
    const owner = Buffer.alloc(4)
    check(thread(shell, owner))
    const pid = owner.readUInt32LE()
    check(pid)
    const owned = hwnd => hwnd && thread(hwnd, owner) && owner.readUInt32LE() === pid
    // Raised desktop under Progman, or a top-level classic WorkerW.
    let host = shell
    for (let n = 0; host && n < 33; n++) {
      const view = find(host, null, 'SHELLDLL_DefView', null)
      if (view) {
        check(owned(host) && owned(view))
        const list = find(view, null, 'SysListView32', null)
        check(owned(list) && visible(list) && !hung(list))
        return { shell, pid, host, view, list }
      }
      host = find(null, host === shell ? null : host, 'WorkerW', null)
    }
    throw new Error(unavailable)
  }
  return { locate, explorer }
}

function positions(koffi) {
  const ole = koffi.load('ole32.dll'), acc = koffi.load('oleacc.dll')
  const p = 'void *', i = 'int32'
  const init = ole.func('CoInitializeEx', i, [p, 'uint32'])
  const uninit = ole.func('CoUninitialize', 'void', [])
  const client = acc.func('AccessibleObjectFromWindow', i, [p, 'uint32', p, p])
  const children = acc.func('AccessibleChildren', i, [p, i, i, p, p])
  const windowOf = acc.func('WindowFromAccessibleObject', i, [p, p])
  const clear = koffi.load('oleaut32.dll').func('VariantClear', i, [p])
  const iid = Buffer.from('e03687613d3ccf11810c00aa00389b71', 'hex')
  const VT_I4 = 3, VT_DISPATCH = 9, CHILDID_SELF = 0
  // 64-bit VARIANT by value. The first word is VARTYPE plus zeroed
  // reserved fields. The union begins at byte 8 and occupies 16 bytes.
  const variant = koffi.struct({ vt: 'uint64', child: i, pad: 'uint32', tail: 'uint64' })
  check(koffi.sizeof(variant) === 24)
  const release = koffi.proto('uint32', [p])
  const query = koffi.proto(i, [p, p, p])
  const getCount = koffi.proto(i, [p, p])
  const location = koffi.proto(i, [p, p, p, p, p, variant])

  // IUnknown slots 0/2, IAccessible slots 8/22. All returned references
  // live only for this synchronous enumeration in the calling apartment.
  function slot(table, index) {
    check(table)
    const method = koffi.decode(table, index * 8, p)
    check(method)
    return method
  }
  function using(obj, fn) {
    check(obj)
    const table = koffi.decode(obj, p)
    const free = slot(table, 2)
    try { return fn(obj, table) }
    finally { koffi.call(free, release, obj) }
  }

  return (list, add) => {
    const out = Buffer.alloc(8)
    const coords = Array.from({ length: 4 }, () => Buffer.alloc(4))
    function measure(obj, method, child) {
      const arg = { vt: VT_I4, child, pad: 0, tail: 0 }
      check(koffi.call(method, location, obj, ...coords, arg) === 0)
      add(...coords.map(value => value.readInt32LE()))
    }
    function dispatched(dispatch) {
      check(dispatch)
      const qi = slot(koffi.decode(dispatch, p), 0)
      check(koffi.call(qi, query, dispatch, iid, out.fill(0)) === 0)
      using(out.readBigUInt64LE(), (item, table) => {
        check(windowOf(item, out.fill(0)) === 0 && out.readBigUInt64LE() === list)
        measure(item, slot(table, 22), CHILDID_SELF)
      })
    }
    function enumerate(obj, table) {
      const counter = slot(table, 8), method = slot(table, 22)
      check(koffi.call(counter, getCount, obj, out) === 0)
      const count = out.readInt32LE()
      check(count >= 0 && count <= 512)
      if (!count) return
      const items = Buffer.alloc(count * 24)
      try {
        // Child IDs need not be contiguous. Use only direct children.
        check(children(obj, 0, count, items, out.fill(0)) === 0 && out.readInt32LE() === count)
        for (let at = 0; at < items.length; at += 24) {
          const vt = items.readUInt16LE(at)
          if (vt === VT_DISPATCH) dispatched(items.readBigUInt64LE(at + 8))
          else {
            const id = items.readInt32LE(at + 8)
            check(vt === VT_I4 && id > 0)
            measure(obj, method, id)
          }
        }
        check(koffi.call(counter, getCount, obj, out) === 0 && out.readInt32LE() === count)
      } finally {
        // A partial enumeration may still have delivered owned IDispatch
        // references. VT_I4 and VT_EMPTY contain no resources.
        for (let at = 0; at < items.length; at += 24) {
          const vt = items.readUInt16LE(at)
          if (vt && vt !== VT_I4) clear(items.subarray(at, at + 24))
        }
      }
    }
    let hr = init(null, 2)
    if (hr === -2147417850) hr = init(null, 0) // RPC_E_CHANGED_MODE
    check(hr === 0 || hr === 1)
    try {
      check(client(list, 0xfffffffc, iid, out) === 0) // OBJID_CLIENT
      using(out.readBigUInt64LE(), enumerate)
    } finally {
      uninit()
    }
  }
}

function createIconBounds(koffi) {
  let api, collect
  try {
    check(koffi.sizeof('void *') === 8)
    api = desktop(koffi)
    collect = positions(koffi)
  } catch { throw new Error(unavailable) }
  const { locate, explorer } = api
  let last
  function valid(snapshot) {
    const current = locate()
    return current.shell === snapshot.shell && current.host === snapshot.host &&
      current.view === snapshot.view && current.list === snapshot.list && current.pid === snapshot.pid &&
      explorer(current.pid, false) === snapshot.born
  }
  function read(size) {
    last = null
    try {
      const { width, height } = size
      check([width, height].every(n => Number.isInteger(n) && n > 0 && n <= 65536))
      const target = locate()
      target.born = explorer(target.pid)
      const { rects, add } = region(width, height)
      collect(target.list, add)
      check(valid(target))
      last = target
      return { view: target.view, list: target.list, rects }
    } catch {
      throw new Error(unavailable)
    }
  }
  read.connected = target => {
    try {
      return !!last && target?.view === last.view && target.list === last.list && valid(last)
    } catch { return false }
  }
  return read
}

module.exports = { createIconBounds }
