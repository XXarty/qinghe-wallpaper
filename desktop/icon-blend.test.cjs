'use strict'
const test = require('node:test')
const assert = require('node:assert/strict')
const { createIconBlend } = require('./icon-blend.cjs')

if (process.platform === 'win32') {
  test('图标淡化接口可加载，关闭空层不访问桌面', () => {
    createIconBlend(require('koffi')).close()
  })
}

function fixture() {
  const s = { created:0, destroyed:0, countDC:0, countDIB:0 }
  const api = {
    CreateWindowExW(ex, name, title, style, x, y, w, h, view, id) {
      assert.equal(style & 0x48000000, 0x48000000)
      assert.equal(ex & 0x08080024, 0x08080024)
      s.id = Number(id)
      s.view = view
      s.pid = process.pid
      return s.child = 0x100000000n + BigInt(++s.created)
    },
    GetParent: hwnd => hwnd === s.child && s.view,
    GetDlgCtrlID: hwnd => hwnd === s.child && s.id,
    GetWindowThreadProcessId(hwnd, pid) {
      if (hwnd !== s.child) return 0
      pid.writeUInt32LE(s.pid)
      return 103
    },
    DestroyWindow(hwnd) {
      assert.equal(hwnd, s.child)
      s.destroyed++
      s.child = null
      return 1
    },
    ScreenToClient(parent, pt) {
      pt.writeInt32LE(pt.readInt32LE() + 200)
      return 1
    },
    SetWindowPos(hwnd, after, x, y, w, h, flags) {
      assert.equal(hwnd, s.child)
      assert.equal(after, null)
      assert.equal(flags, 0x51)
      s.origin = [x,y]
      return 1
    },
    GetWindowRect(hwnd, box) {
      assert.equal(hwnd, s.child)
      const [left,y] = s.origin, x = left - 200
      box.writeInt32LE(x)
      box.writeInt32LE(y,4)
      box.writeInt32LE(x + s.size[0] + Number(s.fail === 'alignment'),8)
      box.writeInt32LE(y + s.size[1],12)
      return 1
    },
    CreateCompatibleDC() { s.countDC++; return 23n },
    DeleteDC() { s.countDC--; return 1 },
    CreateDIBSection(dc, info, usage, bits) {
      if (s.fail === 'create') return null
      s.countDIB++
      const width = info.readInt32LE(4), height = -info.readInt32LE(8)
      assert.equal(info.readUInt16LE(14), 32)
      s.size = [width,height]
      s.dib = Buffer.alloc(width * height * 4, 0xee)
      bits.writeBigUInt64LE(123n)
      return 22n
    },
    SelectObject() { return s.fail === 'select' ? null : 50n },
    DeleteObject() { s.countDIB--; return 1 },
    UpdateLayeredWindow(hwnd, target, pos, size, dc, src, key, blend, flags) {
      assert.equal(hwnd, s.child)
      assert.deepEqual([size.readInt32LE(), size.readInt32LE(4)], s.size)
      assert.equal(flags, 2)
      s.blend = [...blend]
      return s.fail !== 'update'
    },
  }
  const koffi = {
    sizeof: () => 8,
    load: () => ({ func: name => api[name] }),
    encode(address, offset, type, data, length) {
      assert.equal(address, 123n)
      assert.equal(length, data.length)
      assert.ok(offset + length <= s.dib.length)
      data.copy(s.dib, offset)
    },
  }
  return { s, layer:createIconBlend(koffi) }
}

const rects = [{x:1,y:1,width:2,height:1}, {x:3,y:3,width:1,height:1}]
const bitmap = Buffer.from(Array.from({length:5*4*4}, (_,n)=>n%4===3 ? 255 : n))
const sample = { view:17n, width:5, height:4, rects, bitmap, percent:50 }

test('只覆写图标局部，图标之间的空白完全透明，叠放处只合成一次', () => {
  const {s,layer} = fixture()
  layer.draw({ ...sample, rects:[...rects, rects[0]] })
  assert.deepEqual(s.size,[3,3])
  assert.deepEqual(s.origin,[201,1])
  assert.deepEqual(s.blend,[0,0,128,1])
  const expected = Buffer.alloc(36)
  bitmap.copy(expected,0,24,32)
  bitmap.copy(expected,32,72,76)
  assert.deepEqual(s.dib,expected)
  layer.draw({ ...sample, percent:95, source:{x:1,y:1,width:3,height:3},
    bitmap:Buffer.concat([24,44,64].map(offset=>bitmap.subarray(offset,offset+12))) })
  assert.deepEqual(s.dib,expected)
  assert.deepEqual(s.blend,[0,0,13,1])
  assert.equal(s.created,1)
  layer.draw({percent:100})
  layer.close()
  assert.equal(s.destroyed,1)
  assert.equal(s.countDC+s.countDIB,0)
})

test('支持跨行分块和 DPI 四舍五入后略大的源画面', () => {
  const {s,layer} = fixture()
  const width=512,height=257,source={x:0,y:0,width:513,height:258}
  const input=Buffer.alloc(source.width*source.height*4,0xff)
  layer.draw({ view:2n,width,height,percent:10,source,bitmap:input,rects:[
    {x:0,y:0,width:2,height},{x:510,y:0,width:2,height},
  ] })
  assert.equal(s.dib.length, width*height*4)
  for (let row=0; row<height; row++) {
    assert.equal(s.dib.readBigUInt64LE(row*width*4), 0xffffffffffffffffn)
    assert.equal(s.dib.readBigUInt64LE(row*width*4+8), 0n)
    assert.equal(s.dib.readBigUInt64LE((row+1)*width*4-8), 0xffffffffffffffffn)
  }
  layer.draw({rects:[]})
  assert.equal(s.destroyed,1)
})

test('拒绝损坏或越界输入，绘制失败时不遗留旧图层和 GDI 对象', () => {
  for (const invalid of [
    {percent:0},{view:null},{width:-4},{bitmap:bitmap.subarray(1)},
    {source:{x:2,y:0,width:5,height:4}},
    {rects:[{x:0,y:0,width:5,height:4}]},
    {rects:[{x:4,y:0,width:2,height:2}]},
  ]) {
    const {s,layer} = fixture()
    layer.draw(sample)
    assert.throws(()=>layer.draw({...sample,...invalid}))
    assert.equal(s.destroyed,1)
  }
  for (const fail of ['create','select','update','alignment']) {
    const {s,layer} = fixture()
    s.fail=fail
    assert.throws(()=>layer.draw(sample))
    assert.equal(s.countDC,0)
    assert.equal(s.countDIB,0)
    assert.equal(s.destroyed,1)
  }
})

test('切换桌面容器时重建自有层，窗口句柄被其他进程复用时不销毁', () => {
  const {s,layer}=fixture()
  layer.draw(sample)
  layer.draw({...sample,view:18n})
  assert.equal(s.created,2)
  assert.equal(s.destroyed,1)
  s.pid++
  layer.close()
  assert.equal(s.destroyed,1)
})
