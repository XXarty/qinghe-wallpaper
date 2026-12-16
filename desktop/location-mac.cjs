'use strict'

const { join } = require('node:path')

class LocationError extends Error {}
const unavailable = 'Mac 暂时无法提供位置，请手动选择地点。'
const denied = '请在 Mac 的“系统设置 → 隐私与安全性 → 定位服务”中允许青禾定位，或手动选择地点。'

function load() {
  if (process.platform !== 'darwin' || !process.resourcesPath) throw new LocationError(unavailable)
  const lib = require('koffi').load(join(process.resourcesPath, 'QingheLocation.dylib'))
  return {
    start: lib.func('qingheLocationStart', 'int32', []),
    poll: lib.func('qingheLocationPoll', 'int32', ['void *']),
    stop: lib.func('qingheLocationStop', 'void', []),
  }
}

// Only called from the explicit location action in settings. Retain the
// library, never the result. No background requests or permission checks.
function createMacLocator(open, now = () => performance.now(), wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let native, pending
  async function read() {
    native ??= open()
    const deadline = now() + 25_000
    const point = Buffer.alloc(16)
    if (native.start() !== 0) throw new LocationError(unavailable)
    try {
      for (;;) {
        const left = deadline - now()
        if (left <= 0) throw new LocationError('定位超时，请稍后重试或手动选择地点。')
        const status = native.poll(point)
        if (status === 1) {
          const lat = point.readDoubleLE(), lon = point.readDoubleLE(8)
          if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new LocationError(unavailable)
          return { lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) }
        }
        if (status !== 0) throw new LocationError(status === -1 ? denied : unavailable)
        // Let the macOS main run loop process consent and delegate callbacks.
        await wait(Math.min(150, left))
      }
    } finally {
      native.stop()
    }
  }
  return function locateMac() {
    if (!pending) {
      pending = read().catch(error => {
        if (error instanceof LocationError) throw error
        throw new LocationError(unavailable)
      }).finally(() => { pending = undefined })
    }
    return pending
  }
}

module.exports = { locateMac: createMacLocator(load), createMacLocator }
