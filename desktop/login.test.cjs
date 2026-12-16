'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createLogin } = require('./login.cjs')
const { build } = require('../package.json')

const windows = 'D:\\My Apps\\青禾\\青禾.exe'
const mac = '/Applications/青禾.app/Contents/MacOS/青禾'
const off = { supported: true, enabled: false }
const on = { supported: true, enabled: true }

function fake(platform, state = {}) {
  const calls = []
  const app = {
    isPackaged: true,
    getPath(name) {
      if (name !== 'exe') throw new Error(name)
      return state.path ?? (platform === 'darwin' ? mac : windows)
    },
    getLoginItemSettings(options) {
      calls.push(['read', options])
      if (state.readFailure) throw new Error('denied')
      if (platform === 'darwin') return { openAtLogin: !!state.active, status: state.status }
      return {
        openAtLogin: !!state.active,
        executableWillLaunchAtLogin: !!state.active && !state.disabled,
        launchItems: state.items ?? (state.active ? [{
          scope: 'user', path: app.getPath('exe').toLowerCase(), name: build.appId,
          enabled: !state.disabled, args: [],
        }] : []),
      }
    },
    setLoginItemSettings(options) {
      calls.push(['write', options])
      if (state.writeFailure) throw new Error('denied')
      if (state.ignore) return
      state.active = options.openAtLogin
      if (platform === 'darwin') state.status = state.pending ? 'requires-approval'
        : state.active ? 'enabled' : 'not-registered'
      else state.disabled = !options.enabled
    },
  }
  const writes = () => calls.filter(([action]) => action === 'write').map(([, options]) => options)
  return { login: createLogin(app, platform), calls, app, writes }
}

test('开发环境与非目标平台不读取或写入系统登录项', () => {
  for (const platform of ['win32', 'darwin', 'linux']) {
    const { app, calls } = fake(platform)
    app.isPackaged = platform === 'linux'
    const login = createLogin(app, platform)
    assert.deepEqual(login.status(), { supported: false, enabled: false })
    assert.deepEqual(login.set(true), { supported: false, enabled: false })
    assert.equal(calls.length, 0)
  }
})

test('首次启动默认关闭，读取及无效请求不会更改设置', () => {
  for (const platform of ['win32', 'darwin']) {
    const { login, writes } = fake(platform)
    assert.deepEqual(login.status(), off)
    assert.deepEqual(login.set(false), off)
    assert.deepEqual(login.set('true'), off)
    assert.deepEqual(login.set({ enabled: true }), off)
    assert.deepEqual(writes(), [])
  }
})

test('Windows 使用当前 NSIS 程序路径与固定应用 ID，支持中文和空格，重复调用不重复写', () => {
  const { login, calls, writes } = fake('win32')
  assert.deepEqual(login.set(true), on)
  assert.deepEqual(login.set(true), on)
  assert.deepEqual(login.set(false), off)
  const lookup = { path: '"' + windows + '"', args: [] }
  for (const [action, query] of calls) if (action === 'read') assert.deepEqual(query, lookup)
  assert.deepEqual(writes(), [true, false].map(enabled => ({
    path: windows, args: [], name: build.appId, openAtLogin: enabled, enabled,
  })))
})

test('Windows 读取带空格的完整路径，交给 Electron 写入时不会产生双重引号', () => {
  let command
  const { app, login } = fake('win32')
  app.getLoginItemSettings = ({ path }) => {
    // Electron 42 extracts the executable using CommandLine::FromString.
    // Model only the two cases used by our argument-free NSIS command.
    const [, quoted, bare] = /^(?:"([^"]+)"|(\S+))/.exec(path)
    const exe = quoted || bare
    const matches = command === '"' + exe + '"'
    return {
      openAtLogin: matches, executableWillLaunchAtLogin: matches,
      launchItems: matches ? [{ scope: 'user', name: build.appId, path: exe, args: [], enabled: true }] : [],
    }
  }
  app.setLoginItemSettings = ({ path, openAtLogin }) => {
    // Even a writer that always quotes must produce just one pair of quotes.
    command = openAtLogin ? '"' + path + '"' : undefined
  }
  assert.deepEqual(login.set(true), on)
  assert.equal(command, '"' + windows + '"')
  assert.deepEqual(login.status(), on)
  assert.deepEqual(login.set(false), off)
  assert.equal(command, undefined)
})

test('Windows 任务管理器禁用状态优先于已注册标记，升级后读取不会擅自复原', () => {
  const state = { active: true, disabled: true }
  const { login, writes } = fake('win32', state)
  assert.equal(login.status().enabled, false)
  assert.match(login.status().error, /禁用/)
  assert.deepEqual(writes(), [])
  assert.deepEqual(login.set(true), on)
  state.disabled = true
  assert.equal(login.status().enabled, false)
  assert.deepEqual(login.set(false), off)
  assert.equal(writes().length, 2)
})

test('Windows 不移除其他安装位置、机器级、其他名称或带有附加参数的启动项', () => {
  const base = { scope: 'user', path: windows, name: build.appId, args: [], enabled: true }
  for (const change of [
    { path: 'C:\\Old\\青禾.exe' }, { scope: 'machine' }, { name: 'External' }, { args: ['--other'] },
  ]) {
    const { login, writes } = fake('win32', { items: [{ ...base, ...change }] })
    login.set(false)
    assert.equal(writes().length, 0)
  }
  const next = 'E:\\New Location\\青禾.exe'
  const { login, writes } = fake('win32', { path: next })
  login.set(true)
  assert.equal(writes()[0].path, next)
})

test('macOS 使用主应用服务，保留旧版已开启状态，支持关闭、开启及系统审批', () => {
  const state = { active: true }
  const { login, writes } = fake('darwin', state)
  assert.deepEqual(login.status(), on)
  assert.deepEqual(login.set(false), off)
  state.pending = true
  const waiting = login.set(true)
  assert.equal(waiting.enabled, false)
  assert.match(waiting.error, /允许青禾/)
  assert.deepEqual(login.set(true), waiting)
  state.status = 'enabled'
  assert.deepEqual(login.status(), on)
  assert.deepEqual(writes(), [false, true].map(openAtLogin => ({ type: 'mainAppService', openAtLogin })))
})

test('macOS 临时隔离路径和缺失服务提示移动应用，不注册无效位置', () => {
  for (const state of [{ path: '/private/var/AppTranslocation/xyz/青禾.app' }, { status: 'not-found' }]) {
    const { login, writes } = fake('darwin', state)
    assert.match(login.set(true).error, /应用程序/)
    assert.deepEqual(writes(), [])
  }
})

test('读取失败、写入被拒或系统静默拒绝时，不将用户意图当成系统状态', () => {
  for (const platform of ['win32', 'darwin']) {
    const blocked = fake(platform, { readFailure: true })
    assert.match(blocked.login.status().error, /权限/)
    assert.equal(blocked.login.set(true).enabled, false)
    assert.deepEqual(blocked.writes(), [])
    const denied = fake(platform, { active: true, writeFailure: true }).login.set(false)
    assert.equal(denied.enabled, true)
    assert.match(denied.error, /权限/)
    const refused = fake(platform, { ignore: true }).login.set(true)
    assert.equal(refused.enabled, false)
    assert.match(refused.error, /未应用/)
  }
})
