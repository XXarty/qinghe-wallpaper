'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createTaskbarColor, windowsTaskbar } = require('./taskbar-color.cjs')

const day = [0x9d, 0xb7, 0xbb]
const night = [0x33, 0x48, 0x76]
const tinted = '02000000020000009db7bbdc00000000'
const original = '03000000000000000000000000000000'
const tray = 234n, desktop = 112n, monitor = 458n
function fixture(options = {}) {
  let buf
  const env = {
    desktop, tray, started: 451n, explorer: 'C:\\Windows\\explorer.exe', owner: 912, primary: true,
    settings: 1, hc: 0, proc: 899n, bytes: 16, policy: original, snapshots: [], writes: [],
    refs: 0, reads: 0, ...options,
  }
  const funcs = {
    FindWindowExW(parent, previous, name) {
      if (!parent && name === 'Progman') return desktop
      if (!parent && name === 'Shell_TrayWnd') return previous ? (env.duplicate || null) : env.tray
      if (parent === env.tray && name.includes('ContentBridge')) return env.xaml || null
      return null
    },
    GetShellWindow: () => env.desktop,
    GetWindowThreadProcessId(hwnd, id) {
      id.writeUInt32LE(hwnd === desktop ? 912 : env.owner)
      return hwnd === desktop ? 31 : 178
    },
    MonitorFromWindow: hwnd => hwnd === env.tray ? monitor : null,
    GetMonitorInfoW(hwnd, dest) {
      dest.writeUInt32LE(+env.primary, 36)
      return +(hwnd === monitor)
    },
    SystemParametersInfoW(key, len, dest) {
      dest.writeUInt32LE(env.hc, 4)
      return env.settings
    },
    OpenProcess(mask, inherit, id) {
      env.access = [mask, inherit, id]
      if (env.proc) env.refs++
      return env.proc
    },
    CloseHandle() { env.refs-- },
    GetSystemWindowsDirectoryW(out) {
      const dir = 'C:\\Windows'
      out.write(dir, 'utf16le')
      return dir.length
    },
    QueryFullProcessImageNameW(handle, flags, out, count) {
      out.write(env.explorer, 'utf16le')
      count.writeUInt32LE(env.explorer.length)
      return 1
    },
    GetProcessTimes(handle, out) {
      out.writeBigUInt64LE(env.started)
      return 1
    },
    GetWindowCompositionAttribute(hwnd, data) {
      env.reads++
      if (env.unreadable) return 0
      if (env.throwOnRead) throw new Error('getter unavailable')
      if (data.readUInt32LE() !== 19 || data.readBigUInt64LE(16) !== 16n) return 0
      Buffer.from(env.policy, 'hex').copy(buf, 0, 0, env.bytes)
      if (env.unstable && env.reads % 2) buf[0] ^= 3
      return 1
    },
    SetWindowCompositionAttribute(hwnd, data) {
      env.writes.push([hwnd, data.readUInt32LE(), buf.toString('hex')])
      if (env.refuse) return 0
      env.policy = buf.toString('hex')
      env.afterWrite?.()
      return 1
    },
  }
  const api = windowsTaskbar({
    sizeof: () => 8,
    address(bytes) { buf = bytes; return 0xabcdn },
    load: () => ({ func(name) { assert.ok(funcs[name], name); return funcs[name] } }),
  })
  function make() {
    return createTaskbarColor(record => {
      if (env.diskFull) throw new Error('disk full')
      env.snapshots.push(JSON.parse(JSON.stringify(record)))
      env.afterSave?.(record)
    }, api)
  }
  return { env, make, bar: make() }
}

test('主屏任务栏按颜色更新两次，保存原始值，重复颜色不重写，退出可恢复', () => {
  const { bar, env } = fixture()
  assert.equal(bar.apply(day), true)
  assert.equal(bar.apply(day), true)
  assert.equal(bar.apply(night), true)
  assert.equal(env.snapshots[0].before, original)
  assert.equal(env.snapshots.at(-1).before, original)
  assert.equal(bar.restore(), true)
  assert.equal(bar.restore(), true)
  assert.deepEqual(env.writes, [
    [tray, 19, tinted], [tray, 19, '0200000002000000334876dc00000000'], [tray, 19, original],
  ])
  assert.equal(env.snapshots.at(-1), null)
  assert.equal(env.refs, 0)
  assert.deepEqual(env.access, [0x1000, 0, 912])
})

test('拒绝非 Explorer、非主屏、XAML、高对比度和不稳定的合成策略', () => {
  for (const options of [
    { tray: null }, { desktop: 99n }, { duplicate: 71n }, { xaml: 7n }, { owner: 92 },
    { primary: false }, { proc: null }, { explorer: 'D:\\Other\\explorer.exe' }, { started: 0n },
    { settings: 0 }, { hc: 1 }, { unreadable: true }, { throwOnRead: true },
    { bytes: 0 }, { bytes: 12 }, { unstable: true }, { policy: tinted }, { policy: 'ff'.repeat(16) },
  ]) {
    const { bar, env } = fixture(options)
    assert.equal(bar.apply(day), false)
    assert.equal(env.refs, 0)
    assert.deepEqual(env.writes, [])
    assert.deepEqual(env.snapshots, [])
  }
})

test('首次写入前快照必须成功落盘，磁盘异常和无效颜色均不触碰任务栏', () => {
  const { bar, env } = fixture({ diskFull: true })
  for (const rgb of [null, [2, 4], [3, -1, 8], [10, 11, 256], ['1', 0, 0], [1, NaN, 3]]) {
    assert.equal(bar.apply(rgb), false)
  }
  assert.throws(() => bar.apply(day), /disk full/)
  assert.equal(env.writes.length, 0)
  assert.equal(createTaskbarColor(null).apply(day), false)
})

test('快照写入期间或之后系统主题变化时让出控制，不还原第三方设置', () => {
  const alternate = '00'.repeat(16)
  const first = fixture()
  first.env.afterSave = () => { first.env.policy = alternate }
  assert.equal(first.bar.apply(day), false)
  assert.equal(first.env.writes.length, 0)
  const { bar, env } = fixture()
  assert.equal(bar.apply(day), true)
  env.policy = alternate
  assert.equal(bar.apply(night), false)
  assert.equal(bar.apply(day), false)
  assert.equal(bar.restore(), true)
  assert.equal(env.policy, alternate)
  assert.equal(env.writes.length, 1)
})

test('崩溃后仅恢复同一进程、窗口和仍匹配的颜色，拒绝伪造或过期快照', () => {
  const { bar, make, env } = fixture()
  assert.equal(bar.apply(day), true)
  const record = env.snapshots[0]
  for (const patch of [{ before: tinted }, { key: 42 }, { color: original }, { previous: '00' }]) {
    assert.equal(make().recover({ ...record, ...patch }), false)
  }
  env.started++
  assert.equal(make().recover(record), false)
  env.started--
  env.tray++
  assert.equal(make().recover(record), false)
  env.tray--
  env.policy = '04' + '00'.repeat(15)
  assert.equal(make().recover(record), false)
  env.policy = tinted
  assert.equal(env.writes.length, 1)
  assert.equal(make().recover(record), true)
  assert.equal(env.policy, original)
  assert.equal(env.writes.length, 2)
  assert.equal(env.snapshots.at(-1), null)
})

test('更新窗口中崩溃，两种可能的在用颜色都能恢复', () => {
  for (const beforeWrite of [true, false]) {
    const { bar, make, env } = fixture()
    bar.apply(day)
    bar.apply(night)
    const pending = env.snapshots[1]
    if (beforeWrite) env.policy = tinted
    assert.equal(make().recover(pending), true)
    assert.equal(env.policy, original)
  }
})

test('写入未生效不报告成功，恢复期间暂不可读会保留快照直到可验证', () => {
  const denied = fixture({ refuse: true })
  assert.equal(denied.bar.apply(day), false)
  assert.equal(denied.env.policy, original)
  const { bar, env } = fixture()
  env.afterWrite = () => { env.unreadable = true }
  assert.equal(bar.apply(day), false)
  assert.equal(bar.restore(), false)
  assert.ok(env.snapshots.at(-1))
  env.afterWrite = null
  env.unreadable = false
  assert.equal(bar.restore(), true)
  assert.equal(env.policy, original)
  assert.equal(env.snapshots.at(-1), null)
})
