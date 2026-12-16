'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createIconBounds } = require('./icon-bounds.cjs')

if (process.platform === 'win32') {
  test('Windows 可加载图标位置接口，不枚举真实桌面', () => {
    assert.equal(typeof createIconBounds(require('koffi')), 'function')
  })
}

const shell = 10n, worker = 12n, view = 13n, list = 14n
const root = 20n, dispatch = 21n, item = 22n
const size = { width: 1920, height: 1080 }
const iid = 'e03687613d3ccf11810c00aa00389b71'

// A fake COM implementation with non-consecutive IDs and a child IDispatch.
// Any unexpected symbol or method (including item content) fails the test.
function fixture(options = {}) {
  const s = {
    host: shell, list, pid: 123, born: 987654321n, name: 'C:\\Windows\\explorer.exe',
    visible: 1, hung: 0, mode: 1, client: 0, childWindow: list, childStatus: 0,
    items: [[3, 42], [9, dispatch], [3, 78]],
    coords: { 42: [80, 210, 78, 91], 0: [155, 210, 60, 91], 78: [256, 40, 90, 87] },
    procs: 0, entered: 0, left: 0, releases: [], clears: [], measures: [], clients: 0,
    ...options,
  }
  const api = {
    GetShellWindow: () => shell,
    FindWindowExW(parent, after, name) {
      if (name === 'Progman') return shell
      if (!parent && name === 'WorkerW' && !after) return worker
      if (parent === s.host && name === 'SHELLDLL_DefView') return view
      if (parent === view && name === 'SysListView32') return s.list
      return null
    },
    GetWindowThreadProcessId(hwnd, out) {
      out.writeUInt32LE(hwnd === s.foreign ? 555 : s.pid)
      return 6
    },
    IsWindowVisible: () => s.visible,
    IsHungAppWindow: () => s.hung,
    OpenProcess(flags, inherit, pid) {
      assert.deepEqual([flags, inherit, pid], [0x1000, 0, s.pid])
      s.procs++
      return 8n
    },
    CloseHandle() { s.procs--; return 1 },
    GetSystemWindowsDirectoryW(buf) { return buf.write('C:\\Windows', 'utf16le') / 2 },
    QueryFullProcessImageNameW(proc, flags, buf, len) {
      len.writeUInt32LE(buf.write(s.name, 'utf16le') / 2)
      return 1
    },
    GetProcessTimes(proc, buf) { buf.writeBigUInt64LE(s.born); return 1 },
    CoInitializeEx(_, mode) {
      if (mode === 2 && s.mta) return -2147417850
      if (s.mode === 0 || s.mode === 1) s.entered++
      return s.mode
    },
    CoUninitialize() { s.left++ },
    AccessibleObjectFromWindow(hwnd, id, riid, out) {
      assert.deepEqual([hwnd, id, riid.toString('hex')], [list, 0xfffffffc, iid])
      s.clients++
      out.writeBigUInt64LE(root)
      return s.client
    },
    AccessibleChildren(obj, start, count, items, out) {
      assert.deepEqual([obj, start, count], [root, 0, s.items.length])
      s.items.forEach(([tag, id], n) => {
        items.writeUInt16LE(tag, n * 24)
        if (tag === 9) items.writeBigUInt64LE(id, n * 24 + 8)
        else items.writeInt32LE(id, n * 24 + 8)
      })
      out.writeInt32LE(s.obtained ?? count)
      return s.childStatus
    },
    WindowFromAccessibleObject(obj, out) {
      assert.equal(obj, item)
      out.writeBigUInt64LE(s.childWindow)
      return 0
    },
    VariantClear(value) { s.clears.push(value.readUInt16LE()); return 0 },
  }
  const koffi = {
    load: () => ({ func: name => {
      assert.equal(typeof api[name], 'function', name)
      return api[name]
    } }),
    sizeof: spec => spec === 'void *' ? 8 : 24,
    struct: spec => spec,
    proto: (_, args) => args,
    decode(base, offset) {
      if (offset === 'void *') return { obj: base }
      return { obj: base.obj, method: offset / 8 }
    },
    call({ obj, method }, args, self, a, b, c, d, arg) {
      assert.equal(self, obj)
      if (method === 2) { s.releases.push(self); return 1 }
      if (method === 8 && self === root) {
        a.writeInt32LE(s.count ?? s.items.length)
        return 0
      }
      if (method === 0 && self === dispatch) {
        assert.equal(a.toString('hex'), iid)
        b.writeBigUInt64LE(item)
        return s.queryStatus ?? 0
      }
      assert.equal(method, 22)
      assert.equal(args[5].child, 'int32') // VARIANT by value
      assert.equal(arg.vt, 3)
      assert.equal(self, arg.child === 0 ? item : root)
      s.measures.push(arg.child)
      s.onMeasure?.()
      const result = [a, b, c, d]
      result.forEach((buf, n) => buf.writeInt32LE(s.coords[arg.child][n]))
      return s.locationStatus ?? 0
    },
  }
  return { s, read: createIconBounds(koffi) }
}

test('兼容两种 Explorer 层级与两种 MSAA 子项，位置和 COM 引用均正确', () => {
  for (const host of [shell, worker]) {
    const { read, s } = fixture({ host, mta: host === worker })
    assert.equal(read.connected({ view, list }), false)
    assert.deepEqual(read(size), { view, list, rects: [
      { x: 80, y: 210, width: 78, height: 91 },
      { x: 155, y: 210, width: 60, height: 91 },
      { x: 256, y: 40, width: 90, height: 87 },
    ] })
    assert.deepEqual(s.measures, [42, 0, 78])
    assert.deepEqual(s.clears, [9])
    assert.deepEqual(s.releases, [item, root])
    assert.equal(s.entered, 1)
    assert.equal(s.left, 1)
    assert.equal(s.procs, 0)
    assert.ok(read.connected({ view, list }))
    assert.equal(read.connected({ view: worker, list }), false)
    s.born++
    assert.equal(read.connected({ view, list }), false)
    s.born--
    s.list = 90n
    assert.equal(read.connected({ view, list }), false)
    assert.equal(s.clients, 1)
  }
})

test('空列表和其他显示器的图标无需绘制，跨屏图标取主屏内的部分', () => {
  assert.deepEqual(fixture({ items: [] }).read(size).rects, [])
  const { read } = fixture({ coords: {
    42: [-25, -10, 85, 90], 0: [1910, 1050, 90, 90], 78: [2000, 100, 30, 55],
  } })
  assert.deepEqual(read(size).rects, [
    { x: 0, y: 0, width: 60, height: 80 },
    { x: 1910, y: 1050, width: 10, height: 30 },
  ])
})

test('身份、窗口或屏幕参数无效时不访问辅助对象', () => {
  assert.throws(() => createIconBounds({ sizeof: () => 4 }), /图标位置/)
  for (const options of [
    { name: 'D:\\other\\explorer.exe' }, { foreign: worker, host: worker },
    { foreign: view }, { foreign: list }, { list: null }, { visible: 0 }, { hung: 1 },
  ]) {
    const { read, s } = fixture(options)
    assert.throws(() => read(size), /图标位置/)
    assert.equal(s.clients, 0)
    assert.equal(s.procs, 0)
  }
  const { read, s } = fixture()
  for (const width of [0, -5, Infinity, 0.5, '1024', 999999]) {
    assert.throws(() => read({ ...size, width }), /图标位置/)
  }
  assert.equal(s.clients, 0)
})

test('拒绝非图标区域、过多子项、父窗口尺寸及过大总覆盖面积', () => {
  for (const options of [
    { count: 513 }, { count: -1 }, { items: [[3, 0]] }, { items: [[3, -4]] },
    { items: [[8, 5]] }, { obtained: 2 }, { childStatus: 1 }, { locationStatus: 1 },
    { coords: { 42: [0, 0, 1920, 1080] } }, { coords: { 42: [0, 0, 0, 90] } },
    { coords: { 42: [0, 0, 520, 440] } }, { coords: { 42: [2147483647, 0, 32, 32] } },
    { items: Array.from({ length: 110 }, () => [3, 42]), coords: { 42: [0, 0, 100, 100] } },
  ]) {
    const { read, s } = fixture(options)
    assert.throws(() => read(size), /图标位置/)
    assert.ok(s.releases.includes(root))
    assert.equal(s.left, 1)
    assert.equal(read.connected({ view, list }), false)
  }
})

test('COM 异常、跨进程失败或枚举期间更换桌面时释放所有已获取引用', () => {
  for (const [options, released] of [
    [{ childWindow: shell }, [item, root]],
    [{ childStatus: -1 }, [root]],
    [{ queryStatus: -1 }, [root]],
    [{ onMeasure() { throw new Error('RPC failure') } }, [root]],
    ...[{ pid: 455 }, { born: 1987654321n }, { list: 999n }, { count: 4 }].map(change =>
      [{ onMeasure() { Object.assign(this, change) } }, [item, root]]),
  ]) {
    const { read, s } = fixture(options)
    assert.throws(() => read(size), /图标位置/)
    assert.deepEqual(s.clears, [9])
    assert.deepEqual(s.releases, released)
    assert.equal(s.left, 1)
    assert.equal(s.procs, 0)
  }
  for (const options of [{ mode: -1 }, { client: -1 }]) {
    const { read, s } = fixture(options)
    assert.throws(() => read(size), /图标位置/)
    assert.equal(s.left, s.entered)
    assert.deepEqual(s.releases, [])
  }
})
