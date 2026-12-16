'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createWinHit } = require('./win-hit.cjs')

// Loading the ABI is safe on unattended runners. Do not poll a real cursor.
if (process.platform === 'win32') {
  test('Windows 原生桌面命中测试接口可加载', () => {
    assert.equal(typeof createWinHit(require('koffi')), 'function')
  })
}

const shell = 10n, worker = 12n, view = 20n, list = 30n, other = 70n
const accessible = 100n, vtable = 101n, free = 102n, testAt = 103n

function fixture(options = {}) {
  const env = {
    x: 51, y: 99, target: list, host: shell, pid: 510,
    visible: 1, enabled: 1, hung: 0, swapped: 0,
    variant: 3, child: 0, status: 0, objectStatus: 0, button: 0,
    tests: 0, initialized: 0, released: 0, cleared: 0, samples: 0,
    ...options,
  }
  const api = {
    GetPhysicalCursorPos(point) {
      point.writeInt32LE(env.x)
      point.writeInt32LE(env.y, 4)
      return 1
    },
    GetSystemMetrics: id => ({ 0: 1920, 1: 1080, 23: env.swapped })[id],
    GetShellWindow: () => shell,
    WindowFromPhysicalPoint: () => env.target,
    GetAncestor: hwnd => hwnd === list ? view : hwnd === view ? env.host : null,
    FindWindowExW(parent, after, name) {
      if (!parent && name === 'Progman') return shell
      if (!parent && name === 'WorkerW') return after ? null : worker
      if (parent === env.host && name === 'SHELLDLL_DefView') return view
      if (parent === view && name === 'SysListView32') return list
      return null
    },
    GetWindowThreadProcessId(hwnd, out) {
      out.writeUInt32LE(hwnd === list ? env.pid : 510)
      return 1
    },
    IsWindowVisible: () => env.visible,
    IsWindowEnabled: () => env.enabled,
    IsHungAppWindow: () => env.hung,
    GetAsyncKeyState(key) {
      env.samples++
      env.key = key
      return env.button
    },
    CoInitializeEx() { env.initialized++; return 1 },
    CoUninitialize() { env.initialized-- },
    AccessibleObjectFromWindow(hwnd, id, iid, out) {
      env.request = [hwnd, id, iid.toString('hex')]
      out.writeBigUInt64LE(accessible)
      return env.objectStatus
    },
    VariantClear() { env.cleared++; return 0 },
  }
  const koffi = {
    load: () => ({ func: name => {
      assert.equal(typeof api[name], 'function', name)
      return api[name]
    } }),
    sizeof: () => 8,
    struct: spec => spec,
    proto: (result, args) => ({ result, args }),
    decode(base, offset) {
      if (base === accessible) return vtable
      if (base === vtable && offset === 16) return free
      if (base === vtable && offset === 192) return testAt
      throw new Error('未知的 COM 方法')
    },
    call(method, type, self, x, y, result) {
      if (method === free && self === accessible) return ++env.released
      if (method !== testAt || self !== accessible) throw new Error('对象不可用')
      env.tests++
      env.point = [x, y]
      env.onHit?.()
      result.writeUInt16LE(env.variant)
      result.writeInt32LE(env.child, 8)
      return env.status
    },
  }
  return { env, hit: createWinHit(koffi) }
}

test('仅在两种 Explorer 桌面空白处返回主屏物理坐标和左键高位', () => {
  for (const host of [shell, worker]) {
    const { env, hit } = fixture({ host, button: 1 })
    assert.deepEqual(hit(), { x: 51, y: 99, down: false })
    assert.deepEqual(env.request, [list, 0xfffffffc, 'e03687613d3ccf11810c00aa00389b71'])
    assert.deepEqual(env.point, [51, 99])
    assert.equal(env.key, 1)
    env.button = -32768
    assert.deepEqual(hit(), { x: 51, y: 99, down: true })
    assert.equal(env.tests, 2)
    assert.equal(env.released, 2)
    assert.equal(env.cleared, 2)
    assert.equal(env.initialized, 0)
  }
})

test('其他窗口、非主屏、异常 shell 和左右键互换不查询辅助对象或按钮', () => {
  for (const options of [
    { x: -1 }, { y: -1 }, { x: 1920 }, { y: 1080 },
    { target: null }, { target: other }, { host: other }, { pid: 777 },
    { visible: 0 }, { enabled: 0 }, { hung: 1 }, { swapped: 1 },
  ]) {
    const { env, hit } = fixture(options)
    assert.equal(hit(), null)
    assert.equal(env.request, undefined)
    assert.equal(env.samples, 0)
  }
})

test('桌面图标、子对象、模糊结果和跨进程异常均拒绝命中并释放 COM', () => {
  for (const options of [
    { child: 7 }, { variant: 9 }, { variant: 0 }, { status: 1 }, { status: -1 },
    { onHit() { throw new Error('Explorer 已重启') } },
  ]) {
    const { env, hit } = fixture(options)
    assert.equal(hit(), null)
    assert.equal(env.samples, 0)
    assert.equal(env.released, 1)
    assert.equal(env.cleared, 1)
    assert.equal(env.initialized, 0)
  }
  const { env, hit } = fixture({ objectStatus: -1 })
  assert.equal(hit(), null)
  assert.equal(env.initialized, 0)
  assert.equal(env.released, 0)
})

test('辅助对象查询期间鼠标移动或桌面被覆盖则丢弃结果', () => {
  for (const change of [{ x: 52 }, { y: 100 }, { target: other }]) {
    const { env, hit } = fixture()
    env.onHit = () => Object.assign(env, change)
    assert.equal(hit(), null)
    assert.equal(env.samples, 0)
  }
})

test('静止时仅每半秒复核一次，移动、离开或按下与松开都要求新命中', t => {
  let now = 100
  t.mock.method(performance, 'now', () => now)
  const { env, hit } = fixture()
  for (let i = 0; i < 15; i++) {
    assert.equal(hit().down, false)
    now += 32
  }
  assert.equal(env.tests, 1)
  now += 20
  hit()
  assert.equal(env.tests, 2)
  env.x++
  hit()
  assert.equal(env.tests, 3)
  env.button = -32768
  assert.equal(hit().down, true)
  assert.equal(env.tests, 4)
  env.button = 0
  env.child = 2
  assert.equal(hit(), null)
  assert.equal(env.tests, 5)
  const samples = env.samples
  assert.equal(hit(), null)
  assert.equal(env.samples, samples)
  env.target = other
  assert.equal(hit(), null)
  env.target = list
  env.child = 0
  assert.equal(hit().down, false)
  assert.equal(env.tests, 6)
  env.child = 9
  env.button = -32768
  assert.equal(hit(), null)
  assert.equal(env.tests, 7)
})

test('左右键交换后停用桌面点击检测，恢复后重新启用', () => {
  const { env, hit } = fixture()
  assert.equal(hit.ready(),true)
  env.swapped = 1
  assert.equal(hit.ready(),false)
  assert.equal(hit(),null)
  env.swapped = 0
  assert.equal(hit.ready(),true)
})
