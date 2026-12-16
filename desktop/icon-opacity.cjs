'use strict'

// Changes only the alpha of Explorer's desktop icon list. An opacity of 100
// means releasing our change, including when another app originally dimmed it.
const LAYERED = 0x80000
const TRANSPARENT = 0x20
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

  function apply(id, from, to) {
    // Re-resolve handles after persistence. A saved HWND is never a write target.
    const { list, ex, attrs } = inspect(id)
    if (!sameLayer(attrs, from)) throw conflict()
    if (sameLayer(from, to)) return
    if (!to) {
      setStyle(list, styleIndex, ex & ~LAYERED)
      repaint(list, null, null, 0x405) // INVALIDATE | ERASE | FRAME
    } else {
      if (!from) {
        // WS_EX_TRANSPARENT + WS_EX_LAYERED can unintentionally pass mouse
        // clicks through the icon list. Don't combine those flags ourselves.
        if (ex & TRANSPARENT) throw new Error('现有桌面窗口样式不支持安全调整透明度。')
        setStyle(list, styleIndex, ex | LAYERED)
        if (style(list) !== (ex | LAYERED)) throw new Error('Windows 未能启用图标透明效果。')
      }
      let applied = false
      try {
        applied = Boolean(writeAlpha(list, to.key, to.alpha, to.flags))
        if (!applied) throw new Error('Windows 未能应用图标透明度。')
      } finally {
        // Roll back a newly added style only while it still has no attributes
        // and neither the shell nor its style changed during this operation.
        if (!applied && !from && locate()?.id === id && style(list) === (ex | LAYERED) && !layer(list)) {
          setStyle(list, styleIndex, ex)
          repaint(list, null, null, 0x405)
        }
      }
    }
    if (!sameLayer(inspect(id).attrs, to)) throw new Error('未能确认图标透明度，请重试。')
  }
  return { inspect, apply }
}

function createIconOpacity(koffi, persist) {
  const api = windows(koffi)
  let active = null
  const success = () => ({ ok: true, percent: active?.percent ?? 100 })
  function save(record) {
    try {
      const result = persist(record && structuredClone(record))
      if (result === false || typeof result?.then === 'function') throw new Error()
    } catch {
      throw new Error('无法保存图标恢复记录，请检查应用数据目录。')
    }
  }
  function failed(err) {
    if (err.conflict) {
      // Forget obsolete ownership. A later exit must not undo a newer change.
      active = null
      try { save(null) } catch { /* Still require identity and state checks on restart. */ }
    }
    return { ok: false, percent: active?.percent ?? 100, error: err.message, conflict: Boolean(err.conflict) }
  }
  function restore() {
    if (!active) return success()
    try {
      const { id, original, percent, previous } = active
      const { attrs } = api.inspect(id)
      if (!sameLayer(attrs, original)) {
        if (!sameLayer(attrs, opacity(original, percent))
          && !(previous && sameLayer(attrs, opacity(original, previous)))) throw conflict()
        api.apply(id, attrs, original)
      }
      active = null
      save(null)
      return success()
    } catch (err) { return failed(err) }
  }
  function set(percent) {
    if (!validPercent(percent)) return failed(new Error('图标不透明度应为 10 到 100 的整数。'))
    if (percent === 100) return restore()
    try {
      const { id, attrs } = api.inspect(active?.id)
      const original = active ? active.original : attrs
      if (active && !sameLayer(attrs, opacity(original, active.percent))) throw conflict()
      if (active?.percent === percent) return success()
      if (original && (original.flags & ALPHA) && !original.alpha) {
        throw new Error('桌面图标当前不可见，已保留原状。')
      }
      const next = { version: 1, id, original, percent }
      // During a slider update a crash may leave either value installed.
      // Once verified, retire the temporary previous value from the journal.
      const pending = active ? { ...next, previous: active.percent } : next
      save(pending)
      try {
        api.apply(id, attrs, opacity(original, percent))
        if (active) save(next)
        active = next
      } catch (err) {
        if (!err.conflict) {
          // Keep the earlier value if an update failed. If the readback is
          // unavailable, retain the journal so restore() can safely retry.
          const old = active
          active = pending
          const state = api.inspect(id)
          if (sameLayer(state.attrs, opacity(original, percent))) api.apply(id, state.attrs, attrs)
          else if (!sameLayer(state.attrs, attrs)) throw conflict()
          active = old
          save(old)
        }
        throw err
      }
      return success()
    } catch (err) { return failed(err) }
  }
  function recover(record) {
    if (active) return failed(new Error('当前已在管理图标透明度。'))
    if (record == null) return success()
    if (record.version !== 1 || typeof record.id !== 'string' || !/^\d{1,20}(?::\d{1,20}){5}$/.test(record.id)
      || !validPercent(record.percent) || record.percent === 100
      || (record.previous !== undefined && (!validPercent(record.previous) || record.previous === 100))
      || (record.original !== null && (!validLayer(record.original)
        || ((record.original.flags & ALPHA) && !record.original.alpha)))) {
      return failed(conflict())
    }
    active = structuredClone(record)
    return restore()
  }
  return { set, restore, recover }
}

module.exports = { createIconOpacity }
