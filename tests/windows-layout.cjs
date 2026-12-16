// Execute in Electron on Windows. Use two disposable hidden test windows so
// neither Explorer's desktop layer nor the user's wallpaper is touched.
'use strict'
const { app, BaseWindow, WebContentsView, screen } = require('electron')
const { join } = require('node:path')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const assert = require('node:assert/strict')
const { windowsAPI, attachWindows } = require('../desktop/native.cjs')
const { sceneBounds, wallpaperOptions } = require('../desktop/layout.cjs')

app.setPath('userData',mkdtempSync(join(tmpdir(),'qinghe-layout-')))
app.disableHardwareAcceleration()
const handle = win => win.getNativeWindowHandle().readBigUInt64LE()

async function verify() {
  const api = windowsAPI(require('koffi'))
  const display = screen.getPrimaryDisplay()
  const requested = Number(app.commandLine.getSwitchValue('force-device-scale-factor'))
  const options = wallpaperOptions(display,false)
  const desktop = new BaseWindow(options)
  const host = new BaseWindow(options)
  const scene = new WebContentsView({webPreferences:{sandbox:true,contextIsolation:true,nodeIntegration:false}})
  host.setIgnoreMouseEvents(true)
  try {
    const native = attachWindows(api,handle(host),{parent:handle(desktop),after:null})
    const wallpaper = {host,native,display}
    native.layout(display.bounds)
    host.contentView.addChildView(scene)
    scene.setBounds(sceneBounds(host,wallpaper))
    await scene.webContents.loadFile(join(__dirname,'../dist/index.html'))
    native.layout(display.bounds)
    scene.setBounds(sceneBounds(host,wallpaper))
    const viewport = await scene.webContents.executeJavaScript(`(async () => {
      for(let i=0; i<50 && !document.querySelector('.paper-world'); i++) {
        await new Promise(resolve=>setTimeout(resolve,30))
      }
      const frame = document.querySelector('.paper-world').getBoundingClientRect()
      return { width:innerWidth, height:innerHeight, scale:devicePixelRatio,
        covered:frame.left<=0 && frame.top<=0 && frame.right>=innerWidth && frame.bottom>=innerHeight }
    })()`)
    const origin = Buffer.alloc(8)
    const rect = Buffer.alloc(16)
    assert.ok(api.clientPoint(handle(host),origin))
    assert.ok(api.clientRect(handle(host),rect))
    const size = [rect.readInt32LE(8),rect.readInt32LE(12)]
    console.log(JSON.stringify({requested,scale:display.scaleFactor,size,viewport}))
    assert.equal(origin.readBigInt64LE(),0n)
    assert.deepEqual(size,[api.metric(0),api.metric(1)])
    if (requested) assert.equal(viewport.scale,requested)
    assert.equal(viewport.covered,true)
    for (const [i,logical] of [viewport.width,viewport.height].entries()) {
      const outside = logical*viewport.scale - size[i]
      assert.ok(outside>=0 && outside<viewport.scale,'Unexpected edge at '+JSON.stringify({size,viewport}))
    }
  } finally {
    host.contentView.removeChildView(scene)
    scene.webContents.close()
    host.destroy()
    desktop.destroy()
  }
}
app.whenReady().then(verify).then(()=>app.exit(0),error=>{
  console.error('::error::'+String(error.stack||error).replace(/[\n\r]+/g,' '))
  app.exit(1)
})
