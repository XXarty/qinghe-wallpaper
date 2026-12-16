// The panel opens local files, and a mock preload supplies every update state.
// No update service, installer, wallpaper folder or system setting is touched.
'use strict'

const assert = require('node:assert/strict')
const { join } = require('node:path')
const { chromium } = require('playwright')

function mockPreload() {
  let notify
  const state = { windows: true, packaged: true, current: '0.7.0', mode: 'app', phase: 'idle' }
  const mock = window.mock = {
    calls: [],
    push(patch) {
      Object.assign(state, patch)
      notify({ ...state })
    },
  }
  window.updates = {
    read: async () => ({ ...state }),
    onChange(fn) { notify = fn; return () => { notify = undefined } },
    close() { mock.calls.push('close') },
    async send(command) {
      mock.calls.push(command)
      if (mock.reject) throw new Error('Simulated IPC failure')
      if (command === 'engine' || command === 'check') {
        state.mode = command === 'engine' ? 'engine' : 'app'
        state.message = ''
      }
      state.phase = {
        engine: 'checking', check: 'checking', cancel: 'idle',
        download: 'downloading', install: 'installing',
      }[command]
      const reply = { ...state }
      if (mock.hold) await new Promise(resolve => { mock.resume = resolve })
      return reply
    },
  }
}

async function exercise(page) {
  const errors = []
  const files = {
    '/desktop/update.html': 'desktop/update.html',
    '/desktop/update.js': 'desktop/update.js',
    '/desktop/update.css': 'desktop/update.css',
    '/desktop/options.css': 'desktop/options.css',
    '/dist/fonts/qinghe.woff': 'public/fonts/qinghe.woff',
    '/dist/art/bank.webp': 'public/art/bank.webp',
  }
  const origin = 'http://127.0.0.1:43172'
  await page.route('**/*', route => {
    const url = new URL(route.request().url())
    const file = url.origin === origin && files[url.pathname]
    if (file) return route.fulfill({ path: join(__dirname, '..', file) })
    errors.push('Unexpected request to ' + url.origin)
    return route.abort()
  })
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => { if (message.type() === 'error') errors.push(message.text()) })
  page.setDefaultTimeout(5000)
  await page.addInitScript(mockPreload)
  await page.goto(origin + '/desktop/update.html')
  const calls = () => page.evaluate(() => window.mock.calls)
  const push = patch => page.evaluate(value => window.mock.push(value), patch)
  const button = name => page.getByRole('button', { name, exact: true })
  const click = name => button(name).click()
  const fits = () => page.locator('main').evaluate(main =>
    main.scrollHeight <= main.clientHeight && document.body.scrollWidth <= innerWidth)

  await button('检查壁纸包').waitFor()
  await page.getByText('当前版本 0.7.0').waitFor()
  await page.getByText(/GitHub Releases/).waitFor()
  assert(await fits())
  await page.locator('#primary').evaluate(el => el.click())
  assert.deepEqual(await calls(), [])

  await click('检查应用更新')
  assert(await button('正在检查…').isDisabled())
  await push({ phase: 'available', version: '0.8.0', size: 121500000 })
  await page.getByText(/0.8.0（121.5 MB）/).waitFor()
  assert.deepEqual(await calls(), ['check'])
  await click('下载更新')
  const progress = page.getByRole('progressbar')
  assert.equal(await progress.getAttribute('value'), null)
  await push({ phase: 'downloading', percent: 45.75 })
  await page.getByText('45%').waitFor()
  assert.equal(await progress.getAttribute('value'), '45.75')
  await click('取消下载')
  assert.deepEqual(await calls(), ['check', 'download', 'cancel'])

  // A late check reply must not take the UI back to the checking phase.
  await page.evaluate(() => { window.mock.hold = true })
  await click('检查应用更新')
  await push({ phase: 'available' })
  await page.evaluate(() => { window.mock.hold = false; window.mock.resume() })
  await click('下载更新')
  await push({ phase: 'ready' })
  assert.equal((await calls()).at(-1), 'download')
  assert(await fits())
  await click('安装并重启')
  assert.deepEqual((await calls()).slice(-3), ['check', 'download', 'install'])
  await push({ phase: 'done' })
  await page.getByText('安装程序已启动').waitFor()
  await click('返回')

  // An up-to-date app can still fetch the current local wallpaper project.
  await push({ phase: 'current' })
  await page.getByText('已是最新版本').waitFor()
  await click('检查壁纸包')
  await push({ phase: 'available', version: '0.7.0', size: 4600000 })
  await click('下载壁纸包')
  await push({ phase: 'ready' })
  assert.equal((await calls()).at(-1), 'download')
  await click('选择文件夹')
  assert.deepEqual((await calls()).slice(-3), ['engine', 'download', 'install'])
  const message = '<img src="https://example.invalid"> 下载失败'
  await push({ phase: 'error', message })
  assert.equal(await page.locator('#message').textContent(), message)
  assert.equal(await page.locator('img').count(), 0)
  await click('重新检查')
  assert.equal((await calls()).at(-1), 'engine')

  await push({ windows: false, mode: 'app', phase: 'idle' })
  assert.equal(await button('检查壁纸包').count(), 0)
  await push({ phase: 'ready' })
  await page.getByText(/访达中确认替换/).waitFor()
  await click('继续安装')
  await push({ phase: 'done', message: '请在访达中确认替换。' })
  await page.getByText('新版已准备好').waitFor()
  await page.getByText('请在访达中确认替换。').waitFor()
  await push({ phase: 'done', message: '' })
  await page.getByText('新版已准备好').waitFor()
  assert.equal(await page.getByText('更新完成').count(), 0)
  await click('返回')
  await page.evaluate(() => { window.mock.reject = true })
  await click('检查应用更新')
  await click('刷新')
  assert.equal((await calls()).at(-1), 'check')
  await button('检查应用更新').waitFor()

  await page.setViewportSize({ width: 320, height: 260 })
  await push({ phase: 'error', message: '网络连接失败。'.repeat(20) })
  assert.equal(await fits(), false)
  const retry = await button('重新检查').boundingBox()
  assert(retry.y + retry.height <= 260 && retry.x + retry.width <= 320)
  await push({ packaged: false, phase: 'idle', message: '' })
  assert.equal(await button('检查应用更新').count(), 0)
  await page.keyboard.press('Escape')
  assert.equal((await calls()).at(-1), 'close')
  assert.deepEqual(errors, [])
}

async function run() {
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined })
  try {
    await exercise(await browser.newPage({ viewport: { width: 404, height: 440 }, locale: 'zh-CN' }))
    console.log('版本更新面板通过检查、下载进度、取消、安装确认、壁纸包、失败重试和小屏测试。')
  } finally {
    await browser.close()
  }
}
run().catch(error => { console.error(error); process.exitCode = 1 })
