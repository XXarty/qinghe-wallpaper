'use strict'

// Legacy Windows taskbars only. A supported OS version alone does not imply
// that Explorer exposes a readable accent policy, or even draws the bar itself.
function windowsTaskbar(koffi) {
  if (koffi.sizeof('void *') !== 8) return null
  const user = koffi.load('user32.dll')
  const kernel = koffi.load('kernel32.dll')
  const ptr = 'void *', uint = 'uint32', bool = 'int32'
  const find = user.func('FindWindowExW', ptr, [ptr, ptr, 'str16', 'str16'])
  const shell = user.func('GetShellWindow', ptr, [])
  const pid = user.func('GetWindowThreadProcessId', uint, [ptr, ptr])
  const monitor = user.func('MonitorFromWindow', ptr, [ptr, uint])
  const info = user.func('GetMonitorInfoW', bool, [ptr, ptr])
  const settings = user.func('SystemParametersInfoW', bool, [uint, uint, ptr, uint])
  const read = user.func('GetWindowCompositionAttribute', bool, [ptr, ptr])
  const write = user.func('SetWindowCompositionAttribute', bool, [ptr, ptr])
  const open = kernel.func('OpenProcess', ptr, [uint, bool, uint])
  const close = kernel.func('CloseHandle', bool, [ptr])
  const path = kernel.func('QueryFullProcessImageNameW', bool, [ptr, uint, ptr, ptr])
  const directory = kernel.func('GetSystemWindowsDirectoryW', uint, [ptr, uint])
  const times = kernel.func('GetProcessTimes', bool, [ptr, ptr, ptr, ptr, ptr])

  // A PID and HWND can both be reused. Include Explorer's creation time in
  // the saved identity, and check its system path with limited query access.
  function explorer(id) {
    const proc = open(0x1000, 0, id) // PROCESS_QUERY_LIMITED_INFORMATION
    if (!proc) return null
    try {
      const system = Buffer.alloc(1024), image = Buffer.alloc(1024)
      const count = directory(system, 512)
      const size = Buffer.alloc(4)
      size.writeUInt32LE(512)
      if (!count || count >= 512 || !path(proc, 0, image, size)) return null
      const expected = system.toString('utf16le', 0, count * 2) + '\\explorer.exe'
      const running = image.toString('utf16le', 0, size.readUInt32LE() * 2)
      if (expected.toLowerCase() !== running.toLowerCase()) return null
      const created = Buffer.alloc(8)
      if (!times(proc, created, Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8))) return null
      return created.readBigUInt64LE()
    } finally {
      close(proc)
    }
  }

  function target() {
    const desktop = shell()
    if (!desktop || desktop !== find(null, null, 'Progman', null)) return null
    const hwnd = find(null, null, 'Shell_TrayWnd', null)
    if (!hwnd || find(null, hwnd, 'Shell_TrayWnd', null)) return null
    // Windows 11 XAML can ignore the HWND accent policy. Leave its surface alone.
    if (find(hwnd, null, 'Windows.UI.Composition.DesktopWindowContentBridge', null)) return null
    const screen = monitor(hwnd, 0) // MONITOR_DEFAULTTONULL
    const details = Buffer.alloc(40)
    details.writeUInt32LE(details.length)
    if (!screen || !info(screen, details) || !(details.readUInt32LE(36) & 1)) return null
    const owner = Buffer.alloc(4), task = Buffer.alloc(4)
    const tid = pid(hwnd, task)
    if (!tid || !pid(desktop, owner) || !owner.readUInt32LE() || !task.equals(owner)) return null
    const created = explorer(owner.readUInt32LE())
    if (!created) return null
    return { hwnd, key: [desktop, hwnd, owner.readUInt32LE(), tid, created].join(':') }
  }

  function attribute(fn, hwnd, bytes) {
    // WINDOWCOMPOSITIONATTRIBDATA, x64/arm64. ACCENT_POLICY consists of
    // four DWORDs. Keep the buffer pinned through this synchronous call.
    const data = Buffer.alloc(24)
    data.writeUInt32LE(19) // WCA_ACCENT_POLICY
    data.writeBigUInt64LE(koffi.address(bytes), 8)
    data.writeBigUInt64LE(16n, 16)
    return Boolean(fn(hwnd, data)) && data.readBigUInt64LE(16) === 16n && bytes.length === 16
  }

  // Reject no-op getters, short output and policies changing while read.
  function policy(hwnd) {
    const a = Buffer.alloc(16, 0xa5), b = Buffer.alloc(16, 0x5a)
    if (!attribute(read, hwnd, a) || !attribute(read, hwnd, b) || !a.equals(b)) return null
    return a.toString('hex')
  }

  return {
    allowed() {
      const hc = Buffer.alloc(16)
      hc.writeUInt32LE(16)
      return settings(0x42, 16, hc, 0) && !(hc.readUInt32LE(4) & 1) // SPI_GETHIGHCONTRAST
    },
    inspect() {
      const bar = target()
      const color = bar && policy(bar.hwnd)
      return color ? { key: bar.key, policy: color } : null
    },
    set(key, value, expected) {
      const bar = target()
      return bar?.key === key && policy(bar.hwnd) === expected &&
        attribute(write, bar.hwnd, Buffer.from(value, 'hex'))
    },
  }
}

function nativeAdapter() {
  if (process.platform !== 'win32') return null
  try { return windowsTaskbar(require('koffi')) } catch { return null }
}

// Leave third-party tints, nonstandard flags and unknown states untouched.
// Accept plain, blur and acrylic shell defaults only when no tint is specified.
const original = /^0[034]0{7}[02]0{22}$/
const applied = /^0200000002000000[\da-f]{6}dc00000000$/
function valid(record) {
  return record && record.version === 1 && typeof record.key === 'string'
    && /^\d{1,20}(:\d{1,20}){4}$/.test(record.key)
    && typeof record.before === 'string' && original.test(record.before)
    && typeof record.color === 'string' && applied.test(record.color)
    && (record.previous === null || (typeof record.previous === 'string' && applied.test(record.previous)))
}

// persist() must replace the journal synchronously or throw. Keep the previous
// color during a transition, including the crash window before the native call.
function createTaskbarColor(persist, api = nativeAdapter()) {
  let saved = null, blocked = false
  function save(record) {
    const result = persist(record && { ...record })
    if (result === false || result?.then) throw new Error('任务栏快照需要同步保存')
    saved = record
  }
  function inspect() {
    try { return api?.inspect() } catch { return null }
  }
  function set(live, color) {
    try { api.set(live.key, color, live.policy) } catch { /* Only verified readback counts. */ }
    return inspect()
  }
  function relinquish() {
    blocked = true
    save(null)
    return false
  }
  function restore() {
    if (!saved) return true
    const live = inspect()
    if (!live) return false
    if (live.key !== saved.key) return relinquish()
    if (live.policy !== saved.before) {
      if (live.policy !== saved.color && live.policy !== saved.previous) return relinquish()
      const result = set(live, saved.before)
      if (result?.key !== saved.key || result.policy !== saved.before) return false
    }
    save(null)
    return true
  }
  function recover(record) {
    if (!record) return true
    if (saved || !valid(record) || typeof persist !== 'function') return false
    saved = { ...record }
    return restore()
  }
  function apply(rgb) {
    if (blocked || !api || typeof persist !== 'function' || !Array.isArray(rgb)
        || rgb.length !== 3 || !Array.from(rgb).every(n => Number.isInteger(n) && n >= 0 && n <= 255)) return false
    let allowed
    try { allowed = api.allowed() } catch { allowed = false }
    if (!allowed) {
      restore()
      return false
    }
    const live = inspect()
    if (!live) return false
    if (saved) {
      if (saved.previous !== null) return false // incomplete commit: restore only
      if (live.key !== saved.key || live.policy !== saved.color) return relinquish()
    } else if (!original.test(live.policy)) return false

    // ACCENT_ENABLE_TRANSPARENTGRADIENT, use supplied tint, AABBGGRR.
    const color = Buffer.from([2, 0, 0, 0, 2, 0, 0, 0, ...rgb, 220, 0, 0, 0, 0]).toString('hex')
    if (saved?.color === color) return true
    const record = { version: 1, key: live.key, before: saved?.before ?? live.policy, color,
      previous: saved?.color ?? null }
    save(record)
    // Disk I/O may have taken time. Never overwrite a concurrent theme change.
    const fresh = inspect()
    if (!fresh) return false
    if (fresh.key !== live.key || fresh.policy !== live.policy) return relinquish()
    const result = set(live, color)
    if (!result) return false
    if (result.key !== live.key) return relinquish()
    if (result.policy !== color) {
      if (result.policy === record.previous) save({ ...record, color: record.previous, previous: null })
      else return relinquish()
      return false
    }
    if (record.previous !== null) save({ ...record, previous: null })
    return true
  }
  return { apply, restore, recover }
}

module.exports = { createTaskbarColor, windowsTaskbar }
