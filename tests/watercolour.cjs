// Optional end-to-end test. Run after npm run build. Chromium uses a fresh
// profile, independent of the player's desktop and browser saves.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')

async function exercise(page, origin) {
  const errors = []
  const assets = new Set()
  page.on('pageerror', error => errors.push(String(error)))
  page.on('response', response => {
    if (response.status() >= 400) errors.push(response.status() + ' ' + response.url())
    assets.add(new URL(response.url()).pathname)
  })
  const first = Date.parse('2026-06-12T10:20:00+08:00')
  await page.clock.setFixedTime(new Date(first))
  await page.addInitScript(() => {
    if (!localStorage.getItem('qinghe.v1')) {
      localStorage.setItem('qinghe.v1', JSON.stringify({ mode: 'model', view: 'rear', sea: true }))
    }
  })
  await page.goto(origin)
  const click = name => page.getByRole('button', { name, exact: true }).click()
  const point = (x, y) => page.mouse.click(x, y)
  const read = () => page.evaluate(() => JSON.parse(localStorage.getItem('qinghe.v1')))
  const close = () => page.keyboard.press('Escape')
  const dialog = name => page.getByRole('dialog', { name }).waitFor()
  const waitForSave = fn => page.waitForFunction(fn, undefined, { timeout: 10000 })
  await click('开始计时')
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).timer.until)
  assert.equal((await read()).timer.until, first + 25 * 60_000)
  assert(assets.has('/art/bank.webp'))
  assert(!assets.has('/art/lane.webp'))
  assert(![...assets].some(url => url.includes('/scene-')))
  await point(1030, 397)
  await dialog('番茄钟')
  await close()
  await point(511, 298)
  await page.getByRole('status').filter({ hasText: '小鸭' }).waitFor()
  await click('设置')
  assert.equal(await page.getByText(/后窗|远眺|换一扇窗|前窗河街/).count(), 0)
  await close()
  await page.keyboard.press('h')
  await page.locator('footer').waitFor({ state: 'hidden' })
  await point(620, 430)
  await click('去田园')
  await click('逛河街')
  await click('包子铺')
  await page.getByRole('status').filter({ hasText: '包子' }).waitFor()
  await click('听一曲茶乐')
  await click('随身听')
  await click('全部静音')
  await close()
  await click('回菜圃')

  // Use positions inside the painted polygons to catch hit area regressions.
  const plots = [
    [440,290], [552,290], [655,290], [762,290],
    [396,355], [529,355], [678,355], [795,355],
    [347,483], [514,483], [670,483], [841,483],
  ]
  await point(...plots[0])
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).farm.seeds.ruby === 1)
  for (const [i, position] of plots.entries()) {
    if ((await read()).farm.plots[i]) continue
    await point(...position)
    await dialog('种子袋 · ' + String(i + 1).padStart(2, '0'))
    await page.getByRole('dialog').getByRole('button', { name: /^番茄/ }).click()
    await page.getByRole('dialog').waitFor({ state: 'hidden' })
    await point(...position)
    await page.waitForFunction(index =>
      JSON.parse(localStorage.getItem('qinghe.v1')).farm.plots[index]?.watered, i)
    assert.equal((await read()).farm.plots[i].crop, 'tomato')
  }
  await page.reload()
  await page.getByRole('button', { name: '谷仓' }).waitFor()
  assert.equal((await read()).timer.until, first + 25 * 60_000)
  await page.clock.setFixedTime(new Date(first + 24 * 3_600_000))
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).timer.phase === 'short')
  assert.equal((await read()).timer.done, 1)
  await point(...plots[11])
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).farm.giants.tomato === 1)
  const end = await read()
  assert([6,7,10,11].every(i => end.farm.plots[i] === null))
  await page.getByText('回书房', {exact:true}).click()
  await click('设置')
  assert.equal(await page.getByRole('switch', {name: '立体互动'}).count(), 0)
  assert.equal(await page.locator('canvas').count(), 0)
  assert.equal('mode' in (await read()), false)
  assert.equal(await page.locator('time').textContent(), '10:20:00')
  const showClock = page.getByRole('switch', { name: '显示实时时钟' })
  await showClock.click()
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).clock === false)
  assert.equal(await page.locator('time').count(), 0)
  await page.reload()
  await click('设置')
  assert.equal(await page.locator('time').count(), 0)
  await showClock.click()
  await page.locator('time').waitFor()
  assert.deepEqual(errors, [])
}

async function test() {
  const { preview } = await import('vite')
  const server = await preview({ preview: {host:'127.0.0.1',port:0,open:false} })
  let browser
  try {
    browser = await chromium.launch({
      executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--disable-webgl']
    })
    const page = await browser.newPage({
      viewport: { width:1200, height:675 }, locale:'zh-CN', timezoneId:'Asia/Shanghai'
    })
    await exercise(page, server.resolvedUrls.local[0])
    console.log('水彩场景、旧存档、番茄钟、河街、播种浇水、一天成熟、杂交与硕大采收均通过。')
  } finally {
    await browser?.close()
    await server.close()
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
