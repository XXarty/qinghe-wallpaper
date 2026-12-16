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
    // The location prompt is simulated. No real coordinates are requested.
    window.locationRequests = 0
    Object.defineProperty(navigator, 'geolocation', { value: {
      getCurrentPosition(_success, deny) { window.locationRequests++; deny({ code: 1 }) },
    } })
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
  // Click the painted book. A whole work stays open until the reader closes it.
  await point(600, 420)
  await dialog('诗词')
  const poem = page.getByRole('dialog', { name: '诗词' })
  const heading = () => poem.getByRole('heading').textContent()
  assert.equal(await heading(), '题破山寺后禅院')
  assert.equal(await poem.locator('.poem-byline').textContent(), '唐 · 常建')
  assert.equal(await poem.locator('p').textContent(),
    '清晨入古寺，初日照高林。\n曲径通幽处，禅房花木深。\n山光悦鸟性，潭影空人心。\n万籁此都寂，但余钟磬音。')
  await click('下一首')
  assert.equal(await heading(), '临江仙·夜归临皋')
  assert.equal(await poem.locator('.poem-byline').textContent(), '宋 · 苏轼')
  assert.equal((await poem.locator('p').allTextContents()).length, 2)
  assert.match(await poem.locator('p').last().textContent(), /小舟从此逝，江海寄余生。$/)
  await click('上一首')
  assert.equal(await heading(), '题破山寺后禅院')
  await click('关闭')
  await click('读一首诗')
  assert.equal(await heading(), '临江仙·夜归临皋')
  await close()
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

  // Shanghai is at dusk while the same instant is still day in Urumqi.
  await page.clock.setFixedTime(new Date('2026-06-13T19:00:00+08:00'))
  await page.evaluate(() => window.dispatchEvent(new Event('focus')))
  await page.getByRole('dialog', { name:'设置' }).getByRole('button', { name:/所在地与日照/ }).click()
  await dialog('所在地与日照')
  assert.equal(await page.evaluate(() => window.locationRequests), 0)
  await click('使用当前位置')
  await page.getByRole('alert').filter({ hasText: '未获定位许可' }).waitFor()
  assert.equal(await page.evaluate(() => window.locationRequests), 1)
  await click('上海')
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).place?.name === '上海')
  const events = () => page.locator('.sun-events time').allTextContents()
  const shanghai = await events()
  assert.match(shanghai[0], /^04:(48|49|50)$/)
  assert.match(shanghai[1], /^(18:5[89]|19:00)$/)
  await click('输入经纬度')
  await page.getByLabel('纬度', { exact:true }).fill('43.8258')
  await page.getByLabel('经度', { exact:true }).fill('87.6201')
  await click('应用坐标')
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).place?.name === '自定坐标')
  assert.deepEqual((await read()).place, { name:'自定坐标', lat:43.83, lon:87.62 })
  assert.match((await events())[1], /^21:5[234]$/)
  assert.equal(await page.locator('.scene-light').count(), 0)
  await click('上海')
  await waitForSave(() => JSON.parse(localStorage.getItem('qinghe.v1')).place?.name === '上海')
  await page.reload()
  await page.getByTitle('查看所在地与日照').click()
  await dialog('所在地与日照')
  assert.deepEqual(await events(), shanghai)
  assert.equal(await page.evaluate(() => window.locationRequests), 0)
  await close()

  async function checkLayers(scene) {
    const layer = page.locator('.scene-light')
    await layer.locator('mask image[href="./art/' + scene + '.webp"]').waitFor({ state:'attached' })
    const intensity = selector => layer.locator(selector).evaluate(el => Number(getComputedStyle(el).opacity))
    const sky = await intensity('[data-light="sky"] > path:first-child')
    const roof = await intensity('[data-light="buildings"]')
    const river = await intensity('[data-light="river"] > path:first-child')
    assert(1 > sky && sky > river && river > roof && roof > 0, scene + ' ' + JSON.stringify({sky,river,roof}))
    assert(await intensity('[data-light="lamps"]') > 0)
    return sky
  }
  const sky = await checkLayers('bank')
  const room = () => page.locator('.painting').evaluate(el => Number(el.style.getPropertyValue('--room-light')))
  const lit = await room()
  await click('熄灯')
  assert(await room() < lit)
  assert.equal(await checkLayers('bank'), sky)
  await click('去田园')
  await checkLayers('garden')
  await click('逛河街')
  await checkLayers('lane')
  await page.getByTitle('查看所在地与日照').click()
  await click('清除位置')
  await waitForSave(() => !JSON.parse(localStorage.getItem('qinghe.v1')).place)
  await page.getByText('使用默认时段').waitFor()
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
    console.log('水彩场景、完整诗词、地点与分层光照、旧存档、番茄钟、河街、播种浇水、一天成熟、杂交与硕大采收均通过。')
  } finally {
    await browser?.close()
    await server.close()
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
