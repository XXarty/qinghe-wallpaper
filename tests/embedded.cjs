// Run after npm run wallpaper. This tests the built file:// payload and the
// renderer side of desktop IPC without changing the OS clock or wallpaper.
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { resolve } = require('node:path')
const { pathToFileURL } = require('node:url')

const origins = {}
const entry = folder => origins[folder] || pathToFileURL(resolve(folder, 'index.html')).href
const options = { viewport:{ width:1200,height:675 }, locale:'zh-CN', timezoneId:'Asia/Shanghai' }
const errors = []
async function setup(browser,timezoneId=options.timezoneId) {
  const page = await browser.newPage({...options,timezoneId})
  page.setDefaultTimeout(10000)
  page.on('pageerror', e => errors.push(e.message))
  page.on('requestfailed', r => errors.push(r.url() + ' ' + r.failure().errorText))
  page.on('request', r => { if (/^https?:/.test(r.url())&&!Object.values(origins).some(url=>r.url().startsWith(url))) errors.push('外部请求 '+r.url()) })
  page.on('console', m => { if (m.type()==='error') errors.push(m.text()) })
  return page
}
async function clock(page,time,date) {
  await page.waitForFunction(([value,day]) => {
    const el=document.querySelector('time')
    return el?.textContent===value && el.nextElementSibling.textContent===day
  },[time,date])
  assert(await page.locator('time').isVisible())
}
const set = (page,iso) => page.clock.setFixedTime(new Date(iso))
const button = (page,name) => page.getByRole('button',{name,exact:true})
async function wallpaper(browser) {
  const page=await setup(browser)
  await set(page,'2026-12-31T23:59:59+08:00')
  await page.goto(entry('release/wallpaper-engine'))
  await page.locator('.embedded footer').waitFor()
  await clock(page,'23:59:59','十二月三十一日　周四')
  await set(page,'2027-01-01T00:00:01+08:00')
  await clock(page,'00:00:01','一月一日　周五')
  const night=()=>page.locator('.painting').evaluate(el=>el.style.getPropertyValue('--night'))
  assert.equal(await night(),'1')
  assert.equal(await page.locator('.panorama').evaluate(el=>getComputedStyle(el).isolation),'isolate')
  await button(page,'熄灯').click()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.warmth')).opacity==='0')
  await button(page,'点灯').click()
  await page.waitForFunction(()=>getComputedStyle(document.querySelector('.warmth')).opacity==='1')
  await page.evaluate(()=>window.wallpaperPropertyListener.setPaused(true))
  await page.locator('.painting.still').waitFor()
  await set(page,'2027-01-01T11:42:13+08:00')
  await page.evaluate(()=>window.wallpaperPropertyListener.setPaused(false))
  await clock(page,'11:42:13','一月一日　周五')
  assert.equal(await night(),'0')
  await page.locator('footer').waitFor({state:'hidden'})
  await set(page,'2027-01-01T11:42:14+08:00')
  await clock(page,'11:42:14','一月一日　周五')
  assert.equal(await page.locator('.running').count(),0)
  await page.mouse.move(250,610)
  await button(page,'去田园').click()
  await page.locator('.pg-bed').first().waitFor()
  await button(page,'逛河街').click()
  await button(page,'包子铺').click()
  await page.getByRole('status').filter({hasText:'包子'}).waitFor()
  await page.evaluate(()=>document.fonts.ready)
  assert(await page.evaluate(()=>[...document.fonts].every(f=>f.status!=='error')))
  await page.close()
}

async function native(browser) {
  const page=await setup(browser,'America/New_York')
  await set(page,'2027-01-01T10:20:00+08:00')
  await page.addInitScript(()=>{
    window.colors=[]
    window.qinghe={
      status:async()=>({mode:'wallpaper',direct:true,supported:true,platform:'win32',
        color:[52,80,73],
        insets:{top:0,bottom:44,left:0,right:0}}),
      palette:(field,light)=>window.colors.push([field,light]),
      onColor:fn=>{window.changeColor=fn;return ()=>{}},
      openOptions:()=>{window.optionsOpened=true},
      onStatus:fn=>{window.changeDisplay=fn;return ()=>{}},
      onResume:fn=>{window.resume=fn;return ()=>{}},
      onPointer:fn=>{window.point=fn;return ()=>{}},
      notify:()=>{}
    }
  })
  await page.goto(entry('dist'))
  await page.locator('.embedded footer').waitFor()
  await clock(page,'21:20:00','十二月三十一日　周四')
  const click = (x,y) => page.evaluate(([x,y])=>window.point({kind:'click',x,y}),[x,y])
  const press = async name=>{
    const el=button(page,name)
    await el.waitFor()
    const box=await el.boundingBox()
    await click(box.x+box.width/2, box.y+box.height/2)
  }
  const save = fn=>page.waitForFunction(fn)
  assert.deepEqual(await page.evaluate(()=>window.colors),[[false,0]])
  const tint=page.locator('.system-shade')
  assert.equal(await tint.evaluate(el=>getComputedStyle(el).borderWidth),'0px 0px 44px')
  await press('设置')
  await press('桌面与启动')
  await save(()=>window.optionsOpened)
  await page.evaluate(()=>window.changeColor(null))
  await tint.waitFor({state:'detached'})
  await click(1030,397)
  await page.getByRole('dialog',{name:'番茄钟'}).waitFor()
  await press('延长一分钟')
  await page.getByText('26 分钟',{exact:true}).waitFor()
  await press('开始')
  await save(()=>JSON.parse(localStorage.getItem('qinghe.v1')).timer.until)
  await press('关闭')
  await press('去田园')
  await page.locator('.pg-bed').first().waitFor()
  await save(()=>window.colors.at(-1)[0])
  await click(440,290)
  await save(()=>JSON.parse(localStorage.getItem('qinghe.v1')).farm.seeds.ruby===1)
  await click(440,290)
  await page.getByRole('dialog',{name:'种子袋 · 01'}).waitFor()
  await press('番茄 ∞')
  await save(()=>JSON.parse(localStorage.getItem('qinghe.v1')).farm.plots[0]?.crop==='tomato')
  await click(440,290)
  await save(()=>JSON.parse(localStorage.getItem('qinghe.v1')).farm.plots[0].watered)
  await set(page,'2027-01-01T13:02:17+08:00')
  await page.evaluate(()=>window.resume())
  await clock(page,'00:02:17','一月一日　周五')
  await save(()=>JSON.parse(localStorage.getItem('qinghe.v1')).timer.done===1)
  // Simulate a side taskbar after changing screens. Only chrome and menus
  // move inwards. The painting keeps the entire desktop rectangle.
  await page.setViewportSize({width:1093,height:615})
  for(const [side,menu] of [['right','设置'],['left','谷仓']]){
    await page.evaluate(async side=>window.changeDisplay({...await window.qinghe.status(),
      insets:{left:0,top:44,right:0,bottom:0,[side]:72}}),side)
    await page.waitForFunction(side=>document.querySelector('main').style.getPropertyValue('--safe-'+side)==='72px',side)
    assert.equal(await tint.evaluate((el,side)=>getComputedStyle(el).getPropertyValue('border-'+side+'-width'),side),'72px')
    await press(menu)
    const box=await page.getByRole('dialog').boundingBox()
    assert(box.y>=44 && (side==='right' ? box.x+box.width<=1093-72 : box.x>=72))
    assert.deepEqual(await page.locator('.painting').boundingBox(),{x:0,y:0,width:1093,height:615})
    await press('关闭')
  }
  await page.close()
}

async function fitScreens(browser) {
  const page=await setup(browser)
  await page.goto(entry('release/wallpaper-engine'))
  const sizes=[[1366,768],[1280,800],[1093,615],[1024,768],[720,1280],[1680,720],[1920,540],[1200,675]]
  const check=async(whole,garden)=>{
    for (const [width,height] of sizes){
      await page.setViewportSize({width,height})
      const result=await page.evaluate(()=>{
        const frame=document.querySelector('.paper-world').getBoundingClientRect()
        const visible=document.querySelector('.painting').getBoundingClientRect()
        const blocked=[...document.querySelectorAll('.pg-bed')].filter(el=>{
          const r=el.getBoundingClientRect()
          return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('.pg-bed')!==el
        }).map(el=>el.id)
        return {
          viewport:[visible.left,visible.top,visible.right,visible.bottom],
          covered:frame.left<=0 && frame.top<=0 && frame.right>=innerWidth && frame.bottom>=innerHeight,
          centered:Math.abs(frame.left+frame.right-innerWidth)<.05,
          frame:[frame.width,frame.height],count:document.querySelectorAll('.pg-bed').length,blocked
        }
      })
      const size=width+'x'+height
      assert.deepEqual(result.viewport,[0,0,width,height],size)
      assert(result.covered&&result.centered,size+' '+JSON.stringify(result))
      if (whole)assert.deepEqual(result.frame,[width,height])
      if (garden){
        assert.equal(result.count,12)
        assert.deepEqual(result.blocked,[],size+' '+result.blocked)
      }
    }
  }
  await page.locator('.embedded footer').waitFor()
  await check(false,false)
  await button(page,'去田园').click()
  await check(false,true)
  await button(page,'设置').click()
  await page.getByRole('switch',{name:/拉伸铺满/}).click()
  await button(page,'关闭').click()
  await page.reload()
  await page.locator('.stretch .pg-bed').first().waitFor()
  await check(true,true)
  await button(page,'逛河街').click()
  await check(true,false)
  await page.close()
}

async function test() {
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined,args:['--disable-webgl']})
  const servers=[]
  try{
    // Administratively managed browsers may forbid navigating to file URLs.
    if(process.env.TEST_LOCAL_HTTP==='1'){
      const { preview } = await import('vite')
      for (const folder of ['dist', 'release/wallpaper-engine']) {
        const server=await preview({build:{outDir:folder},preview:{host:'127.0.0.1',port:0,open:false}})
        servers.push(server)
        origins[folder]=server.resolvedUrls.local[0]
      }
    }
    await Promise.all([wallpaper(browser),native(browser),fitScreens(browser)])
    assert.deepEqual(errors,[])
    console.log('本地壁纸包、静置常显、跨年、时区、暂停与恢复、桌面点击转发、屏幕四边和 12 块地的点击位置均通过。')
  }finally{
    if(errors.length)console.error(errors)
    await browser.close()
    for (const server of servers)await server.close()
  }
}
test().catch(error=>{console.error(error);process.exitCode=1})
