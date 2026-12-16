'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createMacLocator } = require('./location-mac.cjs')

// A fake main-run-loop interface only. Never ask the build host for its location.
function fixture() {
  let time = 0
  const state = { opens: 0, requests: 0, stops: 0, status: 1, lat: 30.27415, lon: 120.15516 }
  const locate = createMacLocator(() => {
    state.opens++
    return {
      start() { state.requests++; return 0 },
      poll(out) {
        if (time === 0) return 0
        out.writeDoubleLE(state.lat)
        out.writeDoubleLE(state.lon, 8)
        return state.status
      },
      stop() { state.stops++ },
    }
  }, () => time, async ms => { time += ms })
  return { locate, state, now: () => time }
}

test('Mac 只在用户操作时启动一次定位，不缓存结果，合并并发读取', async () => {
  const { locate, state } = fixture()
  assert.equal(state.opens, 0)
  const request = locate()
  assert.equal(locate(), request)
  assert.deepEqual(await request, { lat: 30.27, lon: 120.16 })
  assert.equal(state.stops, 1)
  state.lat = 0
  state.lon = -71.1234
  assert.deepEqual(await locate(), { lat: 0, lon: -71.12 })
  assert.deepEqual([state.opens, state.requests, state.stops], [1, 2, 2])
})

test('Mac 拒绝授权、不可用、无效坐标和超时均结束请求，之后仍能重试', async () => {
  const { locate, state, now } = fixture()
  state.status = -1
  await assert.rejects(locate(), /定位服务/)
  state.status = -2
  await assert.rejects(locate(), /无法提供/)
  state.status = 1
  state.lat = NaN
  await assert.rejects(locate(), /无法提供/)
  state.status = 0
  const started = now()
  await assert.rejects(locate(), /超时/)
  assert.equal(now() - started, 25_000)
  state.status = 1
  state.lat = 39
  assert.equal((await locate()).lat, 39)
  assert.equal(state.stops, 5)
})

test('Mac 无法装载定位组件时只给出手动选址提示', async () => {
  const unavailable = createMacLocator(() => { throw new Error('internal') })
  await assert.rejects(unavailable(), /Mac 暂时无法提供位置，请手动选择地点。/)
})
