// Run with Electron on Windows. The parent and the image are both synthetic.
// No Explorer window access, desktop capture or changes to system settings.
'use strict'

const { app, BaseWindow } = require('electron')
const { mkdtempSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const assert = require('node:assert/strict')
const { createIconBlend } = require('../desktop/icon-blend.cjs')

app.setPath('userData', mkdtempSync(join(tmpdir(), 'qinghe-blend-')))
app.disableHardwareAcceleration()
app.on('window-all-closed', () => {})

function verify() {
  const koffi = require('koffi')
  const user = koffi.load('user32.dll')
  const p = 'void *', i = 'int32'
  const find = user.func('FindWindowExW', p, [p, p, 'str16', 'str16'])
  const style = user.func('GetWindowLongW', i, [p,i])
  const translate = user.func('ClientToScreen', i, [p,p])
  const rect = user.func('GetWindowRect', i, [p,p])
  const hit = user.func('ChildWindowFromPointEx', p, [p,koffi.struct({x:i, y:i}),'uint32'])
  const layer = createIconBlend(koffi)
  const desktop = new BaseWindow({
    frame:false, show:false, x:40, y:30, width:300, height:200,
    focusable:false, skipTaskbar:true, hasShadow:false, thickFrame:false,
  })
  const view = desktop.getNativeWindowHandle().readBigUInt64LE()
  assert.ok(view)
  const child = () => find(view, null, 'STATIC', null)
  try {
    const origin = Buffer.alloc(8)
    assert.ok(translate(view, origin))
    const x = origin.readInt32LE() + 30, y = origin.readInt32LE(4) + 20
    const source = { x, y, width:100, height:100 }
    const input = {
      view, width:x + 200, height:y + 180, source, bitmap:Buffer.alloc(4 * 100 * 100, 255),
      rects:[{ x, y, width:20, height:30 }], percent:50,
    }
    assert.ok(!child())
    const through = () => hit(view, {x:32,y:22}, 4) // CWP_SKIPTRANSPARENT
    const background = through()
    assert.ok(background)
    layer.draw(input)
    const hwnd = child()
    assert.ok(hwnd)
    const expected = 0x08000000 | 0x80000 | 0x20 | 0x04
    assert.equal(style(hwnd,-20) & expected, expected)
    assert.equal(style(hwnd,-16) & 0x48000000, 0x48000000) // WS_CHILD and WS_DISABLED
    const bounds = () => {
      const box = Buffer.alloc(16)
      assert.ok(rect(hwnd, box))
      return [0,4,8,12].map(offset => box.readInt32LE(offset))
    }
    assert.deepEqual(bounds(), [x,y,x+20,y+30])
    // Some versions already skip a transparent layered child with flags=0.
    // Test that hit testing through the covered point still reaches the
    // exact same underlying window as it did without the overlay.
    assert.notEqual(background, hwnd)
    assert.equal(through(), background)
    layer.draw({ ...input, rects:[{x:x+16, y:y+9, width:40, height:50}], percent:25 })
    assert.equal(child(), hwnd)
    assert.deepEqual(bounds(), [x+16,y+9,x+56,y+59])
    layer.close()
    assert.ok(!child())
    layer.draw(input)
    assert.ok(child())
    desktop.destroy()
    layer.close()
    console.log('Windows icon blend passed: child bounds, hit transparency, reposition, cleanup and parent loss.')
  } finally {
    layer.close()
    if (!desktop.isDestroyed()) desktop.destroy()
  }
}
app.whenReady().then(verify).then(() => app.exit(0), error => {
  console.error('::error::' + String(error.stack || error).replace(/[\r\n]+/g,' '))
  app.exit(1)
})
