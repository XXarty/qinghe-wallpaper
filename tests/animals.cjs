// Run after npm run wallpaper. Drive the shared low-frequency clock without
// waiting for a real swim cycle, or controlling the computer's desktop.
const assert = require('node:assert/strict')
const { chromium } = require('playwright')

async function exercise(page, url) {
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('requestfailed', r => errors.push(r.url()))
  page.setDefaultTimeout(8000)
  await page.clock.install({ time: new Date('2026-06-21T10:00:00+08:00') })
  await page.clock.pauseAt(new Date('2026-06-21T10:00:30+08:00'))
  await page.goto(url)
  const button = name => page.getByRole('button', { name, exact:true })
  const ducks = button('逗逗小鸭')
  const cat = page.locator('.napping-cat')
  const feedback = text => page.getByRole('status').filter({ hasText:text }).waitFor()
  const tick = ms => page.clock.fastForward(ms)
  await ducks.waitFor()
  await cat.waitFor()

  // Hit-test the two painted birds, not just the button's centre. Its
  // perspective-projected bounds change with both the route and the viewport.
  const birds = () => ducks.evaluate(el => {
    const centre = selector => {
      const r = el.querySelector(selector).getBoundingClientRect()
      const x = r.left + r.width / 2, y = r.top + r.height / 2
      if (!r.width || !r.height || document.elementFromPoint(x,y)?.closest('button') !== el) {
        throw new Error(selector + ' cannot be hit at ' + [x,y] + ' in ' + [innerWidth,innerHeight])
      }
      return {x,y}
    }
    const box = el.getBoundingClientRect()
    return { adult:centre('.swimmer-adult'), young:centre('.swimmer-young'),
      button:{ x:box.x+box.width/2, y:box.y+box.height/2 } }
  })
  async function swim() {
    const samples = []
    for (let i = 0; i < 24; i++) {
      await tick(2000)
      samples.push(await birds())
    }
    for (const part of ['adult','young','button']) {
      const xs = samples.map(pair => pair[part].x)
      assert(Math.max(...xs) - Math.min(...xs) > 10, part + ' did not move across the water')
    }
    const gap = samples.map(({adult,young}) => adult.x - young.x)
    assert(Math.min(...gap) < 0 && Math.max(...gap) > 0, 'duckling did not follow the turn')
  }
  async function tapBird(part) {
    const p = (await birds())[part]
    await page.mouse.click(p.x, p.y)
    await feedback('小鸭')
    await page.locator('.rings').waitFor({state:'attached'})
  }
  async function checkScreens(indoors) {
    for (const [width,height] of [[720,1280],[1920,540]]) {
      await page.setViewportSize({width,height})
      await tick(3000)
      await swim()
      await tapBird('adult')
      if (indoors) {
        await button('摸摸小猫').click()
        await feedback('小猫')
      }
    }
    await page.setViewportSize({width:1280,height:720})
    await tick(400)
  }
  const ambient = () => cat.evaluate(el => el.getAnimations({subtree:true})
    .filter(a => a.effect.getTiming().iterations === Infinity)
    .map(a => [a.animationName, a.currentTime, a.playState, getComputedStyle(a.effect.target).transform]))
  async function frozen() {
    await page.locator('.painting.still').waitFor()
    const start = await birds(), sleeping = await ambient()
    await tick(3400)
    assert.deepEqual(await birds(), start)
    assert.deepEqual(await ambient(), sleeping)
    assert(sleeping.every(a => a[2] !== 'running'))
  }
  async function resume() {
    await page.locator('.painting:not(.still)').waitFor()
    const start = await birds(), sleeping = await ambient()
    await tick(2600)
    assert.notDeepEqual(await birds(), start)
    assert.notDeepEqual(await ambient(), sleeping)
  }
  async function toggleEco() {
    await page.mouse.move(160,650)
    await button('设置').click()
    await page.getByRole('switch', {name:'节能模式'}).click()
    await button('关闭').click()
  }

  await resume()
  assert((await ambient()).some(a => a[0] === 'cat-breathe'))
  await page.evaluate(() => window.wallpaperPropertyListener.setPaused(true))
  await frozen()
  await page.evaluate(() => window.wallpaperPropertyListener.setPaused(false))
  await resume()
  await toggleEco()
  await frozen()
  await toggleEco()
  await resume()
  await page.emulateMedia({reducedMotion:'reduce'})
  await frozen()
  await page.emulateMedia({reducedMotion:'no-preference'})
  await resume()

  await swim()
  await tapBird('young')
  await button('摸摸小猫').click()
  await feedback('小猫')
  const reactions = await cat.evaluate(el => el.getAnimations({subtree:true})
    .filter(a => a.playState === 'running').map(a => a.animationName))
  assert(reactions.includes('cat-pet') && reactions.includes('cat-look'))
  await button('去田园').click()
  await page.locator('.garden').waitFor()
  assert.equal(await cat.count(), 0)
  await swim()
  await tapBird('adult')
  await checkScreens(false)
  await button('逛河街').click()
  await page.locator('.lane').waitFor()
  assert.equal(await page.locator('.spot-duck,.napping-cat,.rings').count(), 0)
  await button('回菜圃').click()
  await page.locator('.travel').getByText('回书房').click()
  await cat.waitFor()
  await resume()
  await checkScreens(true)
  assert.deepEqual(errors, [])
}

async function test() {
  const { preview } = await import('vite')
  const server = await preview({build:{outDir:'release/wallpaper-engine'},preview:{host:'127.0.0.1',port:0,open:false}})
  let browser
  try {
    browser = await chromium.launch({executablePath:process.env.CHROMIUM_PATH || undefined, args:['--disable-webgl']})
    const page = await browser.newPage({viewport:{width:1280,height:720},locale:'zh-CN',timezoneId:'Asia/Shanghai'})
    await exercise(page, server.resolvedUrls.local[0])
    console.log('书房与菜圃游鸭、猫咪动作、真实落点、宽窄屏、暂停、节能、减少动态效果与场景切换均通过。')
  } finally {
    await browser?.close()
    await server.close()
  }
}
test().catch(error => { console.error(error); process.exitCode = 1 })
