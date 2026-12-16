'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createLocator } = require('./location.cjs')

// Only fake WinRT objects are used, including on the Windows build machine.
function fixture(options = {}) {
  const state = {
    access: 1, status: 0, latitude: 30.274158, longitude: 120.155165,
    loads: 0, requests: 0, reads: 0, cancellations: 0, refs: 0, names: 0, apartments: 0,
    ...options,
  }
  const write = (out, value) => { out.writeInt32LE(value); return 0 }
  const object = (out, id) => { state.refs++; out.writeBigUInt64LE(id); return 0 }
  const funcs = {
    RoInitialize() { state.apartments++; return 1 },
    RoUninitialize() { state.apartments-- },
    WindowsCreateString(type, length, out) {
      assert.equal(type, 'Windows.Devices.Geolocation.Geolocator')
      assert.equal(length, type.length)
      state.names++
      return write(out, 99)
    },
    WindowsDeleteString() { state.names-- },
    RoGetActivationFactory(name, iid, out) {
      assert.equal(iid.readUInt32LE(), 0x9a8e7571)
      return object(out, 1n)
    },
    RoActivateInstance(name, out) { state.reads++; return object(out, 4n) },
  }
  const table = {
    '1/6': out => { state.requests++; return object(out, 2n) },
    '2/0': (iid, out) => { assert.equal(iid.readUInt32LE(), 0x36); return object(out, 3n) },
    '3/7': out => write(out, state.accessStatus ?? 1),
    '3/9': () => { state.cancellations++; return 0 },
    '2/8': out => write(out, state.access),
    '4/0': (iid, out) => { assert.equal(iid.readUInt32LE(), 0xa9c3bf62); return object(out, 5n) },
    '5/12': out => write(out, state.status),
    '5/14': (age, limit, out) => {
      assert.equal(age, 600000000n)
      assert.equal(limit, 100000000n)
      return object(out, 6n)
    },
    '6/0': (iid, out) => { assert.equal(iid.readUInt32LE(), 0x36); return object(out, 7n) },
    '7/7': out => write(out, state.positionStatus ?? 1),
    '7/8': out => write(out, state.error),
    '7/9': () => { state.cancellations++; return 0 },
    '6/8': out => object(out, 8n),
    '8/6': out => object(out, 9n),
    '9/6': out => { out.writeDoubleLE(state.latitude); return 0 },
    '9/7': out => { out.writeDoubleLE(state.longitude); return 0 },
  }
  const koffi = {
    sizeof: () => 8, load: () => ({func: key => funcs[key]}), proto: () => {},
    decode: (value, offset) => offset === 'void *' ? value : offset / 8,
    call(slot, type, obj, ...args) {
      if (slot === 2) { state.refs--; return 0 }
      return table[obj + '/' + slot](...args)
    },
  }
  let now = 0
  const locate = createLocator(() => { state.loads++; return koffi }, () => now, async ms => { now += ms })
  function freed() {
    assert.deepEqual([state.refs, state.names, state.apartments], [0, 0, 0])
  }
  return { state, locate, freed }
}

test('只在主动请求时读一次位置，合并并发请求，坐标降至两位小数，不缓存结果', async () => {
  const { state, locate, freed } = fixture()
  assert.equal(state.loads, 0)
  const pending = locate()
  assert.equal(locate(), pending)
  assert.deepEqual(await pending, { lat: 30.27, lon: 120.16 })
  freed()
  assert.equal(state.requests, 1)
  assert.equal(state.reads, 1)
  state.longitude = -123.456
  state.latitude = 0
  assert.deepEqual(await locate(), { lat: 0, lon: -123.46 })
  assert.equal(state.requests, 2)
  freed()
})

test('未授权或取消后不实例化定位器，系统停用或不可用时中止', async () => {
  for (const [config, expected, reads] of [
    [{ access: 2 }, /允许桌面应用定位/, 0],
    [{ access: 0 }, /普通窗口/, 0],
    [{ accessStatus: 2 }, /取消定位/, 0],
    [{ status: 3 }, /允许桌面应用定位/, 1],
    [{ status: 5 }, /无法提供/, 1],
    [{ positionStatus: 3, error: -2147024891 }, /允许桌面应用定位/, 1],
  ]) {
    const { state, locate, freed } = fixture(config)
    await assert.rejects(locate(), expected)
    assert.equal(state.reads, reads)
    freed()
  }
})

test('超时取消对应系统请求，释放资源后允许重试', async () => {
  for (const key of ['accessStatus', 'positionStatus']) {
    const { state, locate, freed } = fixture({ [key]: 0 })
    await assert.rejects(locate(), /超时/)
    assert.equal(state.cancellations, 1)
    freed()
    state[key] = 1
    assert.deepEqual(await locate(), { lat: 30.27, lon: 120.16 })
    freed()
  }
})

test('无效坐标和组件异常不会作为定位结果或原始错误传给界面', async () => {
  for (const config of [{ latitude: NaN }, { longitude: Infinity }, { latitude: 90.001 }, { longitude: -181 }]) {
    const { locate, freed } = fixture(config)
    await assert.rejects(locate(), /无法提供/)
    freed()
  }
  const missing = createLocator(() => { throw new Error('Internal component details') })
  await assert.rejects(missing(), /系统暂时无法提供位置/)
})
