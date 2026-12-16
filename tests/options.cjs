// Optional Playwright check: CHROMIUM_PATH=/usr/bin/chromium node tests/options.cjs
// The mock preload never touches the OS, login items or desktop settings.
'use strict'

const assert = require('node:assert/strict')
const { once } = require('node:events')
const { readFileSync } = require('node:fs')
const { createServer } = require('node:http')
const { join } = require('node:path')
const { chromium } = require('playwright')

function optionsServer() {
  // Vite copies public/ unchanged. Serve only the production URLs, even
  // before the first build, without exposing the rest of the checkout.
  const file = (path, type) => ({ data: readFileSync(join(__dirname, '..', path)), type })
  const routes = new Map([
    ['/desktop/options.html', file('desktop/options.html', 'text/html; charset=utf-8')],
    ['/desktop/options.js', file('desktop/options.js', 'text/javascript')],
    ['/desktop/options.css', file('desktop/options.css', 'text/css')],
    ['/dist/fonts/qinghe.woff', file('public/fonts/qinghe.woff', 'font/woff')],
    ['/dist/art/bank.webp', file('public/art/bank.webp', 'image/webp')],
  ])
  return createServer((req, res) => {
    const route = routes.get(req.url)
    if (!route) return res.writeHead(req.url === '/favicon.ico' ? 204 : 404).end()
    res.writeHead(200, { 'Content-Type': route.type }).end(route.data)
  })
}

function mockPreload() {
  const state = {
    windows: true, wallpaper: true, icons: 100, tint: false, login: false, canLogin: true, show: false,
    iconNote: '', tintNote: '', loginNote: '', error: '',
  }
  let notify
  const mock = window.mock = {
    state,
    calls: [],
    push(patch) {
      Object.assign(state, patch)
      notify({ ...state })
    },
  }
  window.desktopOptions = {
    read: async () => ({ ...state }),
    onChange(fn) {
      notify = fn
      return () => { notify = undefined }
    },
    async set(key, value) {
      mock.calls.push([key, value])
      if (mock.hold) await new Promise(resolve => { mock.resume = resolve })
      if (mock.reject) throw new Error('Simulated native write failure')
      mock.push(key === 'reset' ? { icons: 100, tint: false } : { [key]: value })
      return { ...state }
    },
    close() { mock.calls.push(['close']) },
  }
}

async function exercise(page, url) {
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  await page.addInitScript(mockPreload)
  await page.goto(url)
  const calls = () => page.evaluate(() => window.mock.calls)
  const input = key => page.locator('#' + key)
  const update = patch => page.evaluate(data => window.mock.push(data), patch)
  const fits = () => page.locator('main').evaluate(el =>
    el.scrollHeight <= el.clientHeight && document.body.scrollWidth <= innerWidth)
  await input('icons').waitFor()
  assert(await fits())
  assert.equal(await input('login').isChecked(), false)
  assert.equal(await input('show').isChecked(), false)

  // Opening the dialog, system updates and untrusted DOM events must not
  // opt the user into launching at login.
  await page.evaluate(() => {
    const login = document.getElementById('login')
    login.checked = true
    login.dispatchEvent(new Event('change'))
    window.mock.push({ show: true })
    window.mock.push({ show: false })
  })
  assert.equal(await input('login').isChecked(), false)
  assert.deepEqual(await calls(), [])

  const bar = await input('icons').boundingBox()
  const y = bar.y + bar.height / 2
  await page.mouse.move(bar.x + bar.width - 8, y)
  await page.mouse.down()
  await page.mouse.move(bar.x + bar.width * .4, y, { steps: 4 })
  const opacity = Number(await input('icons').inputValue())
  assert(10 <= opacity && opacity < 100 && opacity % 5 === 0)
  assert.equal(await input('percent').textContent(), opacity + '%')
  await page.mouse.up()
  await page.waitForFunction(value => window.mock.state.icons === value, opacity)
  await input('restore-icons').click()
  await page.waitForFunction(() => window.mock.state.icons === 100)

  const count = (await calls()).length
  await page.evaluate(() => {
    const range = document.getElementById('icons')
    for (const value of [80, 70, 40, 35, 50]) {
      range.value = String(value)
      range.dispatchEvent(new Event('input'))
    }
    window.mock.push({ icons: 80 }) // older system snapshot during a drag
  })
  assert.equal(await input('percent').textContent(), '50%')
  await page.waitForFunction(() => window.mock.state.icons === 50)
  assert.deepEqual((await calls()).slice(count), [['icons', 50]])

  for (const key of ['tint', 'login', 'show']) await page.locator('label[for=' + key + ']').click()
  assert.deepEqual((await calls()).slice(-3), [['tint', true], ['login', true], ['show', true]])
  await input('reset').click()
  assert.deepEqual((await calls()).at(-1), ['reset', true])
  assert.equal(await input('icons').inputValue(), '100')
  assert.equal(await input('tint').isChecked(), false)
  assert.equal(await input('login').isChecked(), true)
  assert.equal(await input('show').isChecked(), true)

  await update({ canLogin: false, iconNote: '图标已由系统调整。', tintNote: '任务栏不可用。', loginNote: '请检查登录项。' })
  assert.equal(await input('login').isDisabled(), true)
  for (const id of ['icon-note', 'tint-note', 'login-note']) assert(await input(id).isVisible())
  await update({ windows: false, canLogin: true, loginNote: '' })
  await page.setViewportSize({ width: 388, height: 330 })
  assert(await fits())
  for (const id of ['icons', 'tint', 'reset']) assert.equal(await input(id).isVisible(), false)
  await page.evaluate(() => { window.mock.reject = true })
  await input('login').click()
  await input('error').waitFor()
  assert.equal(await input('login').isChecked(), true)
  assert.match(await input('error').textContent(), /未能保存/)
  await input('retry').click()
  await input('error').waitFor({ state: 'hidden' })

  await page.evaluate(() => { window.mock.reject = false })
  await update({ windows: true })
  await page.setViewportSize({ width: 388, height: 260 })
  assert.equal(await fits(), false)
  await page.locator('label[for=show]').click()
  assert.equal(await input('show').isChecked(), false)

  // Hold the native reply. Escape must flush the keyboard edit and wait
  // for acknowledgement before asking the main process to close.
  await page.evaluate(() => { window.mock.hold = true })
  await input('icons').focus()
  await page.keyboard.down('ArrowLeft')
  await page.keyboard.press('Escape')
  await page.keyboard.up('ArrowLeft')
  await page.waitForFunction(() => typeof window.mock.resume === 'function')
  assert.deepEqual((await calls()).at(-1), ['icons', 95])
  await page.evaluate(() => window.mock.resume())
  await page.waitForFunction(() => window.mock.calls.at(-1)[0] === 'close')
  assert.deepEqual((await calls()).slice(-2), [['icons', 95], ['close']])
  assert.deepEqual(errors, [])
}

async function run() {
  const server = optionsServer()
  let browser
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
    const page = await browser.newPage({ viewport: { width: 388, height: 500 }, locale: 'zh-CN' })
    await exercise(page, 'http://127.0.0.1:' + server.address().port + '/desktop/options.html')
    console.log('设置弹窗模拟测试通过，已验证防抖、桌面恢复、登录项、平台差异、写入失败和关闭时同步。')
  } finally {
    server.close()
    await browser?.close()
  }
}

run().catch(error => { console.error(error); process.exitCode = 1 })
