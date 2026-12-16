'use strict'

// Main process only. No position listener, history, IP lookup or background
// refresh. The caller must route an explicit request from the settings UI.
const denied = '请在 Windows 的“隐私和安全性 → 位置”中允许桌面应用定位，或手动选择地点。'
const timeout = '定位超时，请稍后重试或手动选择地点。'
const unavailable = '系统暂时无法提供位置，请手动选择地点。'
const foreground = '请切换到普通窗口后再申请定位，或手动选择地点。'
class LocationError extends Error {}

function check(hr) {
  if (hr >= 0) return
  const code = hr >>> 0
  if (code === 0x80070005) throw new LocationError(denied)
  if (code === 0x800705b4 || code === 0x80070102) throw new LocationError(timeout)
  if (code === 0x8000000e || code === 0x8001010e) throw new LocationError(foreground)
  throw new LocationError(unavailable)
}

// Windows SDK ABI, 64-bit. The first three fields of each IID are little endian.
const staticsId = Buffer.from('71758e9af52d91459f87eb5fd894e9b7', 'hex') // IGeolocatorStatics
const locatorId = Buffer.from('62bfc3a9244589498aa9de019d2e551f', 'hex') // IGeolocator
const infoId = Buffer.from('3600000000000000c000000000000046', 'hex') // IAsyncInfo

async function readPosition(koffi, now, wait) {
  const ptr = 'void *'
  if (koffi.sizeof(ptr) !== 8) throw new LocationError(unavailable)
  const dll = koffi.load('combase.dll')
  const initialize = dll.func('RoInitialize', 'int32', ['int32'])
  const uninitialize = dll.func('RoUninitialize', 'void', [])
  const create = dll.func('WindowsCreateString', 'int32', ['str16', 'uint32', ptr])
  const dispose = dll.func('WindowsDeleteString', 'int32', [ptr])
  const factory = dll.func('RoGetActivationFactory', 'int32', [ptr, ptr, ptr])
  const activate = dll.func('RoActivateInstance', 'int32', [ptr, ptr])
  const release = koffi.proto('uint32', [ptr])
  const cancel = koffi.proto('int32', [ptr])
  const query = koffi.proto('int32', [ptr, ptr, ptr])
  const getter = koffi.proto('int32', [ptr, ptr])
  const position = koffi.proto('int32', [ptr, 'int64', 'int64', ptr])

  const refs = []
  const slot = (obj, i) => koffi.decode(koffi.decode(obj, ptr), i * 8, ptr)
  function output(fn) {
    const buffer = Buffer.alloc(8)
    check(fn(buffer))
    return buffer
  }
  function object(fn) {
    const value = output(fn).readBigUInt64LE()
    if (!value) throw new LocationError(unavailable)
    refs.push(value)
    return value
  }
  const as = (obj, iid) => object(out => koffi.call(slot(obj, 0), query, obj, iid, out))
  const get = (obj, i) => out => koffi.call(slot(obj, i), getter, obj, out)
  const integer = (obj, i) => output(get(obj, i)).readInt32LE()
  const deadline = now() + 25_000

  // WinRT IAsyncInfo::Status is separate from IAsyncOperation<T>::GetResults.
  // Return to Electron's UI loop between checks so Windows can show consent.
  async function result(operation, read) {
    const info = as(operation, infoId)
    for (;;) {
      const status = integer(info, 7)
      if (status === 1) return read(get(operation, 8))
      if (status === 3) check(integer(info, 8))
      if (status !== 0) throw new LocationError('已取消定位。')
      if (now() >= deadline) {
        koffi.call(slot(info, 9), cancel, info)
        throw new LocationError(timeout)
      }
      await wait(150)
    }
  }

  const hr = initialize(0) // Electron normally uses an STA.
  check(hr === -2147417850 ? initialize(1) : hr) // RPC_E_CHANGED_MODE
  let name
  try {
    const type = 'Windows.Devices.Geolocation.Geolocator'
    name = output(out => create(type, type.length, out)).readBigUInt64LE()
    const statics = object(out => factory(name, staticsId, out))
    const access = await result(object(get(statics, 6)), fn => output(fn).readInt32LE())
    if (access !== 1) throw new LocationError(access === 2 ? denied : foreground)

    const locator = as(object(out => activate(name, out)), locatorId)
    const status = integer(locator, 12) // IGeolocator::LocationStatus
    if (status === 3 || status === 5) throw new LocationError(status === 3 ? denied : unavailable)
    // GetGeopositionAsyncWithAgeAndTimeout, in 100 ns ticks. Default accuracy.
    const request = object(out => koffi.call(slot(locator, 14), position, locator, 600000000n, 100000000n, out))
    const fix = await result(request, object)
    const coordinate = object(get(fix, 6))
    const lat = output(get(coordinate, 6)).readDoubleLE()
    const lon = output(get(coordinate, 7)).readDoubleLE()
    if (!(Math.abs(lat) <= 90 && Math.abs(lon) <= 180)) throw new LocationError(unavailable)
    // Kilometre precision suffices for sunrise and sunset.
    return { lat: Number(lat.toFixed(2)), lon: Number(lon.toFixed(2)) }
  } finally {
    for (const value of refs.reverse()) koffi.call(slot(value, 2), release, value)
    if (name) dispose(name)
    uninitialize()
  }
}

function createLocator(load, now = () => performance.now(), wait = ms => new Promise(resolve => setTimeout(resolve, ms))) {
  let pending
  return function locateWindows() {
    if (!pending) {
      pending = Promise.resolve().then(() => readPosition(load(), now, wait)).catch(error => {
        if (error instanceof LocationError) throw error
        throw new LocationError(unavailable)
      }).finally(() => { pending = undefined })
    }
    return pending
  }
}

const locateWindows = createLocator(() => {
  if (process.platform !== 'win32') throw new LocationError(unavailable)
  return require('koffi')
})
module.exports = { locateWindows, createLocator }
