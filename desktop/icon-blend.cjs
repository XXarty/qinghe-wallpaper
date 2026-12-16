'use strict'

// One private, non-interactive child above Explorer's icon list. We only use
// pixels from our own wallpaper renderer. Never apply alpha to a shell HWND.
const WS_CHILD = 0x40000000, WS_DISABLED = 0x08000000
const EX = 0x08000000 | 0x80000 | 0x20 | 0x04 // NOACTIVATE | LAYERED | TRANSPARENT | NOPARENTNOTIFY
const SWP_SHOW_NOACTIVATE = 0x40 | 0x10 | 0x01 // SHOWWINDOW | NOACTIVATE | NOSIZE
let nextId = 0x51480000

function requireValid(valid, message = '图标区域与壁纸尺寸不一致，已停用淡化。') {
  if (!valid) throw new Error(message)
}

function bounds({ width, height, rects, bitmap, percent, source = { x:0, y:0, width, height } }) {
  const dimension = n => Number.isInteger(n) && n > 0 && n <= 32768
  const box = b => b && Number.isInteger(b.x) && b.x >= 0 && Number.isInteger(b.y) && b.y >= 0 &&
    dimension(b.width) && dimension(b.height)
  requireValid(dimension(width) && dimension(height) && box(source) && Buffer.isBuffer(bitmap) &&
    bitmap.length === 4 * source.width * source.height && Number.isInteger(percent) && percent >= 10 && percent <= 95 &&
    Array.isArray(rects) && rects.length > 0 && rects.length <= 4096)
  let x = width, y = height, right = 0, bottom = 0
  for (const r of rects) {
    requireValid(box(r) && r.x >= source.x && r.y >= source.y &&
      r.x + r.width <= width && r.y + r.height <= height &&
      r.x + r.width <= source.x + source.width && r.y + r.height <= source.y + source.height &&
      (r.width < width || r.height < height))
    x = Math.min(x, r.x)
    y = Math.min(y, r.y)
    right = Math.max(right, r.x + r.width)
    bottom = Math.max(bottom, r.y + r.height)
  }
  requireValid((right - x) * (bottom - y) <= 64 * 1024 * 1024)
  return { x, y, width: right - x, height: bottom - y, source }
}

// A top-down 32-bit DIB uses the same premultiplied BGRA layout as nativeImage.
// Write small strips, including transparent gaps, so Electron never has to
// wrap external memory or allocate a second full-size bitmap in the JS heap.
function paint({ bitmap, rects }, frame, write) {
  const { x, y, width, height, source } = frame
  const stride = width * 4
  const rows = Math.min(height, Math.floor(262144 / stride))
  const strip = Buffer.allocUnsafe(rows * stride)
  for (let top = y; top < y + height; top += rows) {
    const bottom = Math.min(y + height, top + rows)
    strip.fill(0)
    for (const r of rects) {
      const stop = Math.min(r.y + r.height, bottom)
      for (let row = Math.max(r.y, top); row < stop; row++) {
        const start = 4 * ((row - source.y) * source.width + r.x - source.x)
        bitmap.copy(strip, (row - top) * stride + 4 * (r.x - x), start, start + 4 * r.width)
      }
    }
    write((top - y) * stride, strip.subarray(0, (bottom - top) * stride))
  }
}

function createIconBlend(koffi) {
  requireValid(koffi.sizeof('void *') === 8, '图标淡化需要 64 位 Windows。')
  const user = koffi.load('user32.dll'), gdi = koffi.load('gdi32.dll')
  const p = 'void *', i = 'int32', u = 'uint32'
  const create = user.func('CreateWindowExW', p, [u,'str16','str16',u,i,i,i,i,p,p,p,p])
  const destroy = user.func('DestroyWindow', i, [p])
  const parent = user.func('GetParent', p, [p])
  const owner = user.func('GetWindowThreadProcessId', u, [p,p])
  const childId = user.func('GetDlgCtrlID', i, [p])
  const client = user.func('ScreenToClient', i, [p,p])
  const screenRect = user.func('GetWindowRect', i, [p,p])
  const move = user.func('SetWindowPos', i, [p,p,i,i,i,i,u])
  const update = user.func('UpdateLayeredWindow', i, [p,p,p,p,p,p,u,p,u])
  const createDC = gdi.func('CreateCompatibleDC', p, [p])
  const deleteDC = gdi.func('DeleteDC', i, [p])
  const createDIB = gdi.func('CreateDIBSection', p, [p,p,u,p,p,u])
  const select = gdi.func('SelectObject', p, [p,p])
  const dispose = gdi.func('DeleteObject', i, [p])
  let child

  function owned() {
    if (!child) return false
    const pid = Buffer.alloc(4)
    return owner(child.hwnd, pid) && pid.readUInt32LE() === process.pid && childId(child.hwnd) === child.id
  }

  function close() {
    // If the shell restarted, its old child may already be gone or recycled.
    if (owned()) requireValid(destroy(child.hwnd), '无法关闭图标淡化层，请退出青禾。')
    child = null
  }

  function render(input) {
    const { view, percent } = input
    const frame = bounds(input)
    const { x, y, width, height } = frame
    requireValid(typeof view === 'bigint' && view > 0n, '桌面图标容器不可用。')
    const origin = Buffer.alloc(8)
    origin.writeInt32LE(x)
    origin.writeInt32LE(y, 4)
    requireValid(client(view, origin), '无法定位桌面图标。')
    const left = origin.readInt32LE(), top = origin.readInt32LE(4)
    if (!owned() || parent(child.hwnd) !== view) {
      close()
      const id = ++nextId
      const hwnd = create(EX, 'STATIC', '', WS_CHILD | WS_DISABLED, left, top, width, height,
        view, BigInt(id), null, null)
      requireValid(hwnd, '当前桌面不支持独立图标淡化层。')
      child = { hwnd, id }
    }
    requireValid(owned() && parent(child.hwnd) === view, '桌面图标容器已变化。')
    const dc = createDC(null)
    requireValid(dc, '无法创建图标绘图环境。')
    let dib, previous
    try {
      const info = Buffer.alloc(40), bits = Buffer.alloc(8)
      info.writeUInt32LE(40)
      info.writeInt32LE(width, 4)
      info.writeInt32LE(-height, 8)
      info.writeUInt16LE(1, 12)
      info.writeUInt16LE(32, 14)
      dib = createDIB(dc, info, 0, bits, null, 0)
      const address = bits.readBigUInt64LE()
      requireValid(dib && address, '无法创建图标淡化画面。')
      paint(input, frame, (offset, data) => {
        koffi.encode(address, offset, 'uint8', data, data.length)
      })
      previous = select(dc, dib)
      requireValid(previous, '无法准备图标淡化画面。')
      // AC_SRC_OVER and AC_SRC_ALPHA. Apply constant alpha once, even in
      // overlapping icon rectangles. Leave the per-pixel alpha gaps intact.
      const blend = Buffer.from([0, 0, Math.round(255 * (100 - percent) / 100), 1])
      const size = Buffer.alloc(8)
      size.writeInt32LE(width)
      size.writeInt32LE(height, 4)
      requireValid(owned() && parent(child.hwnd) === view, '桌面图标容器已变化。')
      requireValid(update(child.hwnd, null, null, size, dc, Buffer.alloc(8), 0, blend, 2),
        '系统未能显示独立图标淡化层。')
      // Position relative to the verified parent, never as a top-level window.
      const box = Buffer.alloc(16)
      requireValid(move(child.hwnd, null, left, top, 0, 0, SWP_SHOW_NOACTIVATE) &&
        screenRect(child.hwnd, box) && box.readInt32LE() === x && box.readInt32LE(4) === y &&
        box.readInt32LE(8) === x + width && box.readInt32LE(12) === y + height,
        '无法对齐桌面图标。')
    } finally {
      if (previous) select(dc, previous)
      deleteDC(dc)
      if (dib) dispose(dib)
    }
  }

  function draw(input) {
    if (input?.percent === 100 || input?.rects?.length === 0) return close()
    try { render(input) }
    catch (error) {
      close()
      if (/[\u4e00-\u9fff]/.test(error.message)) throw error
      throw new Error('无法单独淡化桌面图标，已保留原样。')
    }
  }
  return { draw, close }
}
module.exports = { createIconBlend }
