'use strict'

// Repair an interrupted 0.6 installation only. Never create a layered icon window.
const LAYERED = 0x80000
const COLORKEY = 1
const ALPHA = 2
const styleIndex = -20 // GWL_EXSTYLE
const validPercent = p => Number.isInteger(p) && p >= 10 && p <= 100
const validLayer = v => v && [COLORKEY, ALPHA, COLORKEY | ALPHA].includes(v.flags)
  && Number.isInteger(v.alpha) && v.alpha >= 0 && v.alpha <= 255
  && Number.isInteger(v.key) && v.key >= 0 && v.key <= 0xffffffff

function sameLayer(a, b) {
  if (!a || !b) return a === b
  return a.flags === b.flags && (!(a.flags & ALPHA) || a.alpha === b.alpha)
    && (!(a.flags & COLORKEY) || a.key === b.key)
}

function opacity(original, percent) {
  if (percent === 100) return original
  const base = original && (original.flags & ALPHA) ? original.alpha : 255
  return {
    key: original?.key ?? 0,
    flags: (original?.flags ?? 0) | ALPHA,
    alpha: Math.max(1, Math.round(base * percent / 100)),
  }
}

function conflict() {
  return Object.assign(new Error('桌面图标状态已由系统或其他应用改变，已保留当前设置。'), { conflict: true })
}

function windows(koffi) {
  if (koffi.sizeof('void *') !== 8) throw new Error('图标透明度需要 64 位 Windows。')
  const u = koffi.load('user32.dll'), k = koffi.load('kernel32.dll')
  const ptr = 'void *', int = 'int32', uint = 'uint32'
  const shellWindow = u.func('GetShellWindow', ptr, [])
  const find = u.func('FindWindowExW', ptr, [ptr, ptr, 'str16', 'str16'])
  const thread = u.func('GetWindowThreadProcessId', uint, [ptr, ptr])
  const info = u.func('GetWindowInfo', int, [ptr, ptr])
  const hung = u.func('IsHungAppWindow', int, [ptr])
  const setStyle = u.func('SetWindowLongW', int, [ptr, int, int])
  const readAlpha = u.func('GetLayeredWindowAttributes', int, [ptr, ptr, ptr, ptr])
  const writeAlpha = u.func('SetLayeredWindowAttributes', int, [ptr, uint, 'uint8', uint])
  const repaint = u.func('RedrawWindow', int, [ptr, ptr, ptr, uint])
  const open = k.func('OpenProcess', ptr, [uint, int, uint])
  const close = k.func('CloseHandle', int, [ptr])
  const directory = k.func('GetSystemWindowsDirectoryW', uint, [ptr, uint])
  const image = k.func('QueryFullProcessImageNameW', int, [ptr, uint, ptr, ptr])
  const times = k.func('GetProcessTimes', int, [ptr, ptr, ptr, ptr, ptr])

  function owner(hwnd) {
    const pid = Buffer.alloc(4)
    const tid = hwnd && thread(hwnd, pid)
    return tid ? { tid, pid: pid.readUInt32LE() } : null
  }

  // Check only the shell process. A creation time disambiguates recycled
  // PIDs and HWNDs across Explorer restarts. Never open process memory.
  function explorerStamp(pid) {
    const process = open(0x1000, 0, pid) // PROCESS_QUERY_LIMITED_INFORMATION
    if (!process) return null
    try {
      const path = Buffer.alloc(2048), count = Buffer.alloc(4)
      const n = directory(path, path.length / 2)
      if (!n || n >= path.length / 2) return null
      const expected = path.toString('utf16le', 0, 2 * n).toLowerCase() + '\\explorer.exe'
      count.writeUInt32LE(path.length / 2)
      if (!image(process, 0, path, count)) return null
      if (path.toString('utf16le', 0, count.readUInt32LE() * 2).toLowerCase() !== expected) return null
      const born = Buffer.alloc(8)
      if (!times(process, born, Buffer.alloc(8), Buffer.alloc(8), Buffer.alloc(8))) return null
      return born.readBigUInt64LE()
    } finally {
      close(process)
    }
  }

  function locate() {
    const shell = shellWindow()
    if (!shell || shell !== find(null, null, 'Progman', null)) return null
    const pid = owner(shell)?.pid
    const stamp = pid && explorerStamp(pid)
    if (!stamp) return null
    let host = shell
    const seen = new Set()
    while (host && !seen.has(host)) {
      seen.add(host)
      const view = find(host, null, 'SHELLDLL_DefView', null)
      if (view && owner(host)?.pid === pid && owner(view)?.pid === pid) {
        const list = find(view, null, 'SysListView32', null)
        const id = owner(list)
        if (id?.pid !== pid || hung(list)) return null
        return { list, id: [pid, stamp, shell, view, list, id.tid].join(':') }
      }
      host = find(null, host === shell ? null : host, 'WorkerW', null)
    }
    return null
  }

  function style(list) {
    // WINDOWINFO.dwExStyle is a DWORD, even on 64-bit systems. GetWindowInfo
    // distinguishes a legitimate zero style from an inaccessible window.
    const buffer = Buffer.alloc(60)
    buffer.writeUInt32LE(buffer.length)
    if (!info(list, buffer)) throw new Error('无法读取桌面图标的窗口状态。')
    return buffer.readInt32LE(40)
  }

  function layer(list) {
    const key = Buffer.alloc(4), alpha = Buffer.alloc(1), flags = Buffer.alloc(4)
    if (!readAlpha(list, key, alpha, flags)) return undefined
    return { key: key.readUInt32LE(), alpha: alpha[0], flags: flags.readUInt32LE() }
  }

  function inspect(expectedId) {
    const target = locate()
    if (!target) throw new Error('暂时无法确认 Windows 桌面图标，请稍后重试。')
    if (expectedId && target.id !== expectedId) throw conflict()
    const ex = style(target.list)
    const attrs = ex & LAYERED ? layer(target.list) : null
    // A per-pixel layered window (UpdateLayeredWindow) cannot be backed up
    // with GetLayeredWindowAttributes. Never overwrite such a surface.
    if (attrs !== null && !validLayer(attrs)) throw new Error('无法备份现有图标透明效果，已保留原状。')
    return { ...target, ex, attrs }
  }

  return (record) => {
    const { id, original, percent, previous } = record
    const { list, ex, attrs } = inspect(id)
    if (sameLayer(attrs, original)) return
    if (!sameLayer(attrs, opacity(original, percent))
        && !(previous && sameLayer(attrs, opacity(original, previous)))) throw conflict()
    if (!original) {
      setStyle(list, styleIndex, ex & ~LAYERED)
      repaint(list, null, null, 0x405)
    } else {
      writeAlpha(list, original.key, original.alpha, original.flags)
    }
    if (!sameLayer(inspect(id).attrs, original)) throw new Error('无法还原旧版透明度，请重启青禾。')
  }
}

function recoverLegacy(koffi, persist, record) {
  if (record == null) return { ok:true }
  try {
    if (record.version !== 1 || typeof record.id !== 'string' || !/^\d{1,20}(?::\d{1,20}){5}$/.test(record.id)
      || !validPercent(record.percent) || record.percent === 100
      || (record.previous !== undefined && (!validPercent(record.previous) || record.previous === 100))
      || (record.original !== null && (!validLayer(record.original)
        || ((record.original.flags & ALPHA) && !record.original.alpha)))) throw conflict()
    windows(koffi)(record)
    persist(null)
    return { ok:true }
  } catch (error) {
    if (error.conflict) {
      try { persist(null) } catch { /* No longer ours to restore. */ }
    }
    return { ok:false, conflict:!!error.conflict, error:error.message }
  }
}
module.exports = { recoverLegacy }
