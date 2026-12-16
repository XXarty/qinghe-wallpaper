'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { createIconOpacity } = require('./icon-opacity.cjs')

// Load symbols only. CI must never alter a real user's icons.
if (process.platform === 'win32') {
  test('Windows 图标透明度接口可载入，默认 100% 不需访问桌面', () => {
    const icons = createIconOpacity(require('koffi'), () => assert.fail())
    assert.deepEqual(icons.set(100), { ok: true, percent: 100 })
  })
}

const shell = 0x100000001n, worker = 0x100000002n, view = 0x100000003n, list = 0x100000004n
const plain = 0x40000, layered = 0x80000
const alpha = (value, key = 0, flags = 2) => ({ key, flags, alpha: value })

function fixture(options = {}) {
  const state = {
    pid: 19, created: 133484429153146786n, image: 'C:\\Windows\\explorer.exe',
    style: plain, attrs: null, list, host: worker, record: null, open: 0, written: [],
    ...options,
  }
  const api = {
    GetShellWindow: () => shell,
    FindWindowExW(root, after, name) {
      if (name === 'Progman') return shell
      if (name === 'WorkerW') return !after ? worker : null
      if (root === state.host && name === 'SHELLDLL_DefView') return view
      if (root === view && name === 'SysListView32') return state.list
      return null
    },
    GetWindowThreadProcessId(hwnd, result) {
      result.writeUInt32LE(hwnd === state.foreign ? 8 : state.pid)
      return 20
    },
    IsHungAppWindow: () => Number(!!state.hung),
    GetWindowInfo(hwnd, result) {
      if (state.readFail || hwnd !== state.list || result.readUInt32LE() !== 60) return 0
      result.writeInt32LE(state.style, 40)
      return 1
    },
    SetWindowLongW(hwnd, field, style) {
      state.written.push(['style', hwnd, field, style])
      if (state.denyStyle) return 0
      const old = state.style
      state.style = style
      if (!(style & layered)) state.attrs = null
      return old
    },
    GetLayeredWindowAttributes(hwnd, key, value, flags) {
      if (!state.attrs || state.unreadable) return 0
      key.writeUInt32LE(state.attrs.key)
      value[0] = state.attrs.alpha
      flags.writeUInt32LE(state.attrs.flags)
      return 1
    },
    SetLayeredWindowAttributes(hwnd, key, value, flags) {
      state.written.push(['alpha', hwnd, value])
      if (state.throwAlpha) throw new Error('写入失败')
      if (state.denyAlpha) return 0
      state.attrs = alpha(value, key, flags)
      return 1
    },
    RedrawWindow(hwnd) { state.written.push(['paint', hwnd]); return 1 },
    OpenProcess(access, inherit, pid) {
      if (state.denyProcess || access !== 0x1000 || inherit || pid !== state.pid) return null
      state.open++
      return 32n
    },
    CloseHandle() { state.open--; return 1 },
    GetSystemWindowsDirectoryW(buffer) { return buffer.write('C:\\Windows', 'utf16le') / 2 },
    QueryFullProcessImageNameW(proc, flags, path, count) {
      count.writeUInt32LE(path.write(state.image, 'utf16le') / 2)
      return 1
    },
    GetProcessTimes(proc, born) { born.writeBigUInt64LE(state.created); return 1 },
  }
  const koffi = {
    sizeof: () => 8,
    load: () => ({ func(name) {
      assert.equal(typeof api[name], 'function', name)
      return api[name]
    } }),
  }
  function persist(record) {
    if (state.noBackup) return false
    state.record = JSON.parse(JSON.stringify(record))
    state.onSave?.(record)
  }
  const instance = () => createIconOpacity(koffi, persist)
  return { state, instance, icons: instance() }
}

test('100% 不修改桌面，拒绝越界及非整数；仅 64 位可启用', () => {
  const { state, icons } = fixture()
  assert.equal(icons.set(100).ok, true)
  for (const value of [0, -1, 9, 101, 40.5, '50', null, NaN]) assert.equal(icons.set(value).ok, false)
  assert.equal(icons.restore().ok, true)
  assert.deepEqual(state.written, [])
  assert.throws(() => createIconOpacity({ sizeof: () => 4 }), /64/)
})

test('传统和新版桌面仅修改 SysListView32，先备份，退出仅移除自加标志', () => {
  for (const host of [worker, shell]) {
    const { state, icons } = fixture({ host })
    state.onSave = record => {
      assert.ok(record)
      assert.equal(state.written.length, 0)
      state.onSave = null
    }
    assert.deepEqual(icons.set(50), { ok: true, percent: 50 })
    assert.ok(state.record)
    assert.equal(state.style, plain | layered)
    assert.deepEqual(state.attrs, alpha(128))
    assert.ok(icons.set(10).ok)
    assert.equal(state.attrs.alpha, 26)
    state.style |= 0x80
    assert.ok(icons.set(100).ok)
    assert.equal(state.style, plain | 0x80)
    assert.equal(state.attrs, null)
    assert.equal(state.record, null)
    assert.ok(state.written.every(entry => entry[1] === list))
    assert.equal(state.open, 0)
  }
})

test('保留原有色键、透明度和 layered 状态，多次调节以初始值为基准', () => {
  for (const original of [alpha(188), alpha(190, 0x12ef57, 3), alpha(0, 0x24ff12, 1)]) {
    const { state, icons } = fixture({ style: plain | layered, attrs: original })
    assert.ok(icons.set(30).ok)
    assert.ok(icons.set(50).ok)
    assert.deepEqual(state.attrs, alpha(original.flags === 1 ? 128 : original.alpha / 2,
      original.key, original.flags | 2))
    assert.ok(icons.restore().ok)
    assert.deepEqual(state.attrs, original)
    assert.ok(state.written.every(entry => entry[0] === 'alpha'))
  }
})

test('非系统 shell、不同进程、不可备份或可能穿透点击的图标层保持原状', () => {
  for (const opts of [
    { image: 'D:\\Apps\\explorer.exe' }, { foreign: list }, { foreign: worker },
    { foreign: view }, { list: null }, { denyProcess: true }, { hung: true },
    { noBackup: true }, { readFail: true }, { style: layered, attrs: null },
    { style: layered, attrs: alpha(0) }, { style: layered, attrs: alpha(240, 0, 4) },
    { style: plain | 0x20 },
  ]) {
    const { state, icons } = fixture(opts)
    assert.equal(icons.set(45).ok, false)
    assert.equal(state.written.length, 0)
    assert.equal(state.open, 0)
  }
})

test('写入失败回退到先前状态，撤销失败则保留快照供后续重试', () => {
  for (const opts of [{ denyStyle: true }, { denyAlpha: true }, { throwAlpha: true }]) {
    const { state, icons } = fixture(opts)
    assert.equal(icons.set(35).ok, false)
    assert.equal(state.style, plain)
    assert.equal(state.record, null)
  }
  const { state, icons } = fixture()
  assert.ok(icons.set(75).ok)
  state.denyAlpha = true
  assert.equal(icons.set(50).ok, false)
  assert.equal(state.attrs.alpha, 191)
  assert.equal(state.record.percent, 75)
  state.denyStyle = true
  assert.equal(icons.restore().ok, false)
  assert.ok(state.record)
  state.denyStyle = false
  assert.ok(icons.restore().ok)
  assert.equal(state.record, null)
})

test('图标被其他程序修改时，更新、撤销和下次启动均不覆盖新透明度', () => {
  for (const operation of ['set', 'restore', 'recover']) {
    const { state, icons, instance } = fixture()
    assert.ok(icons.set(40).ok)
    state.attrs = alpha(91)
    const n = state.written.length
    const result = operation === 'recover' ? instance().recover(state.record) : icons[operation](68)
    assert.equal(result.conflict, true)
    assert.equal(state.written.length, n)
    assert.equal(state.attrs.alpha, 91)
    assert.equal(state.record, null)
  }
})

test('启动恢复要求窗口、进程创建时间及期望图层完全匹配', () => {
  for (const change of [{ created: 133484429153146787n }, { pid: 21 }, { list: 80n }]) {
    const { state, icons, instance } = fixture()
    assert.ok(icons.set(60).ok)
    Object.assign(state, change)
    const n = state.written.length
    assert.equal(instance().recover(state.record).conflict, true)
    assert.equal(state.written.length, n)
  }
  const { state, icons, instance } = fixture()
  assert.ok(icons.set(60).ok)
  assert.ok(instance().recover(state.record).ok)
  assert.equal(state.style, plain)
  assert.equal(state.record, null)
})

test('更新中断的恢复记录兼容前一状态和新状态，提交后只认新状态', () => {
  const { state, icons, instance } = fixture()
  assert.ok(icons.set(60).ok)
  let transition
  state.onSave = record => { if (record?.previous) transition = record }
  assert.ok(icons.set(30).ok)
  assert.equal(state.record.previous, undefined)
  state.attrs = alpha(153)
  assert.ok(instance().recover(transition).ok)
  assert.equal(state.style, plain)
})

test('保存期间出现外部更改时不再写入，畸形恢复记录不能提供目标句柄', () => {
  const { state, icons, instance } = fixture()
  state.onSave = record => {
    if (record) { state.style |= layered; state.attrs = alpha(90) }
  }
  assert.equal(icons.set(50).conflict, true)
  assert.deepEqual(state.written, [])
  assert.equal(instance().recover({ id: '8888', percent: 0, version: 1 }).ok, false)
  assert.deepEqual(state.written, [])
})
