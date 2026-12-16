// Run after npm run build with: node node_modules/electron/cli.js tests/options-window.cjs
// Exercise the production window, preload and IPC without loading the desktop app.
'use strict'

const { app, BrowserWindow } = require('electron')
const { once } = require('node:events')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join, resolve } = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { pathToFileURL } = require('node:url')
const assert = require('node:assert/strict')
// The Windows build checks the actual payload, before upload. Also usable
// against the working tree without an installer or registration.
const root = process.argv[2]?.endsWith('.asar') ? resolve(process.argv[2]) : join(__dirname, '..')
const { createOptionsWindow } = require(join(root, 'desktop/options-window.cjs'))

app.setPath('userData', mkdtempSync(join(tmpdir(), 'qinghe-options-')))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {}) // Check the final close event before exiting.

async function verify() {
  const state = { windows: true, wallpaper: true, icons: 85, tint: false, login: false, canLogin: true, show: false }
  const writes = []
  let opened = 0, changes = 0
  const options = createOptionsWindow({
    opened() { opened++ },
    read() { return { ...state } },
    set(key, value) {
      writes.push([key, value])
      state[key] = value
      return { ...state }
    },
  }, () => { changes++ })

  options.open()
  const [win] = BrowserWindow.getAllWindows()
  assert.ok(win)
  const page = win.webContents
  await once(page, 'did-finish-load')
  assert.equal(page.getURL(), pathToFileURL(join(root, 'desktop/options.html')).href)
  const evaluate = code => page.executeJavaScript(code)
  async function until(condition, message) {
    for (let i = 0; i < 150; i++) {
      if (await condition()) return
      await delay(40)
    }
    assert.fail(message)
  }
  await until(async () => opened && win.isVisible() && await evaluate(`
    typeof window.require === 'undefined' && typeof window.desktopOptions?.read === 'function'
      && !document.getElementById('icons').disabled && document.getElementById('percent').value === '85%'
  `), 'The local settings page did not receive its initial IPC state')
  assert.deepEqual(writes, [])

  state.show = true
  options.publish()
  await until(() => evaluate("document.getElementById('show').checked"), 'Settings push did not render')
  await evaluate(`{
    const slider = document.getElementById('icons')
    slider.value = '55'
    slider.dispatchEvent(new Event('input'))
    slider.dispatchEvent(new Event('change'))
  }`)
  await until(() => writes.length === 1, 'No settings write received')
  assert.equal(changes, 0, 'Icon changes must not update the wallpaper palette')
  assert.deepEqual(writes, [['icons', 55]])
  assert.equal(await evaluate('window.desktopOptions.read().then(state => state.icons)'), 55)

  const closed = once(win, 'closed')
  await evaluate("setTimeout(() => document.getElementById('done').click(), 0)")
  await closed
  assert.ok(win.isDestroyed())
  assert.deepEqual(writes, [['icons', 55]])
  console.log('Options window passed: local file, sandboxed preload, IPC read/write, publish and close')
}

function fail(error) {
  console.error('::error::' + String(error.stack || error).replace(/[\r\n]+/g, ' '))
  app.exit(1)
}
setTimeout(() => fail(new Error('Settings window timed out')), 25000)
app.whenReady().then(verify).then(() => app.exit(0), fail)
