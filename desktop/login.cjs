'use strict'

const { win32 } = require('node:path')
const APP_ID = 'com.xxarty.qinghe'
const unavailable = { supported: false, enabled: false }

function windowsItem(app) {
  const exe = app.getPath('exe')
  if (!win32.isAbsolute(exe) || !/\.exe$/i.test(exe) || exe.includes('"')) throw new Error('invalid exe')
  // In Electron 42 the launchItems reader parses path as a command line.
  // Quote that lookup so spaces survive. The writer adds its own quotes.
  const options = { path: exe, args: [] }
  const settings = app.getLoginItemSettings({ ...options, path: '"' + exe + '"' })
  const items = settings.launchItems ?? []
  const current = items.filter(item => typeof item.path === 'string' &&
    win32.normalize(item.path).toLowerCase() === win32.normalize(exe).toLowerCase())
  const own = current.find(item => item.scope === 'user' && item.name.toLowerCase() === APP_ID)
  if (own && (!Array.isArray(own.args) || own.args.length)) {
    return { blocked: true, enabled: !!own.enabled, error: '青禾登录项带有其他参数，请在 Windows 的“启动应用”中检查。' }
  }
  // openAtLogin only checks the command line. Task Manager can leave that
  // command registered but mark it disabled for the current user.
  const registered = !!own || settings.openAtLogin === true
  const enabled = own ? own.enabled === true : registered && settings.executableWillLaunchAtLogin !== false
  const other = current.some(item => item !== own && item.enabled)
  return {
    options: { ...options, name: APP_ID }, registered, enabled: enabled || other,
    blocked: !registered && other,
    error: !registered && other ? '另有启动项指向青禾，请在 Windows 的“启动应用”中管理。'
      : registered && !enabled ? 'Windows 已禁用青禾的启动项。' : undefined,
  }
}

function macItem(app) {
  const options = { type: 'mainAppService' }
  const settings = app.getLoginItemSettings(options)
  if (settings.status === 'requires-approval') {
    return { options, enabled: false, registered: true, error: '请在系统设置的“登录项”中允许青禾。' }
  }
  if (settings.status === 'not-found') {
    return { blocked: true, enabled: false, error: '系统找不到青禾，请将它移入“应用程序”并重新打开。' }
  }
  // Older macOS releases and items registered via the legacy API omit status.
  const enabled = settings.status === 'enabled' || (!settings.status && settings.openAtLogin === true)
  return { options, registered: enabled, enabled }
}

// The OS is authoritative. Reading on start, refresh or upgrade never registers
// a login item. Only a deliberate UI toggle may change the current user's item.
function createLogin(app, platform = process.platform) {
  const supported = app.isPackaged === true && (platform === 'darwin' || platform === 'win32')
  const read = () => platform === 'darwin' ? macItem(app) : windowsItem(app)
  const result = (item, error = item.error) => ({
    supported: true, enabled: item.enabled, ...(error ? { error } : {}),
  })
  function status() {
    if (!supported) return unavailable
    try { return result(read()) } catch {
      return result({ enabled: false }, '无法读取系统登录项，请检查系统权限。')
    }
  }
  function set(enabled) {
    if (!supported) return unavailable
    if (typeof enabled !== 'boolean') return status()
    let before
    try {
      before = read()
      if (before.blocked || (before.enabled === enabled && before.registered === enabled)) return result(before)
      if (platform === 'darwin' && enabled && before.registered) return result(before)
      if (platform === 'darwin' && enabled && app.getPath('exe').includes('/AppTranslocation/')) {
        return result(before, '请先将青禾移入“应用程序”文件夹并重新打开。')
      }
      app.setLoginItemSettings({
        ...before.options, openAtLogin: enabled,
        ...(platform === 'win32' ? { enabled } : {}),
      })
      // Electron's setter is void and the OS may silently refuse the request.
      const after = read()
      if (after.enabled !== enabled || after.registered !== enabled) {
        return result(after, after.error || '系统未应用更改，请检查登录项设置。')
      }
      return result(after)
    } catch {
      return result(before ?? { enabled: false }, '无法更改登录项，请检查系统权限。')
    }
  }
  return { status, set }
}

module.exports = { createLogin }
