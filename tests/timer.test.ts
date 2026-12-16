import test from 'node:test'
import assert from 'node:assert/strict'
import {
  configure, remaining, reset, restoreTimer, selectPhase, tick, toggle, type Phase,
} from '../src/timer.ts'

const start = Date.UTC(2026, 3, 2, 23, 57, 0, 109)
const minute = 60_000
const initial = restoreTimer(null, start)

test('初次打开时暂停，专注、短休、长休默认为 25、5、15 分钟', () => {
  assert.deepEqual(initial, {
    phase: 'focus', done: 0, until: null, left: 25 * minute,
    lengths: { focus: 25, short: 5, long: 15 },
  })
  assert.equal(tick(initial, start + 90 * minute), initial)
})

test('跨午夜、暂停、恢复保留毫秒精度，期间无需轮询', () => {
  const running = toggle(initial, start)
  assert.equal(running.until, start + 25 * minute)
  assert.equal(remaining(running, start - minute), initial.left)
  assert.equal(remaining({ ...running, left: 0 }, start + 2 * minute), 23 * minute)
  const elapsed = 4 * minute + 777
  const paused = toggle(running, start + elapsed)
  assert.equal(paused.left, 25 * minute - elapsed)
  assert.equal(paused.until, null)
  const later = start + 7 * 86_400_000
  assert.equal(remaining(paused, later), paused.left)
  const reloaded = restoreTimer(JSON.parse(JSON.stringify(paused)), later)
  assert.deepEqual(reloaded, paused)
  const resumed = toggle(reloaded, later)
  assert.equal(resumed.until, later + paused.left)
  assert.deepEqual(restoreTimer(resumed, later + 1000), resumed)
  assert.equal(remaining(resumed, resumed.until! - 1), 1)
  assert.equal(tick(resumed, resumed.until! - 1), resumed)
  assert.equal(remaining(resumed, resumed.until!), 0)
  assert.equal(remaining(resumed, resumed.until! + 100), 0)
})

test('每四轮长休，完成时停在下一段起点，休息不增加专注次数', () => {
  let timer = initial
  let now = start
  for (let n = 1; n <= 8; n++) {
    timer = toggle(timer, now)
    now += 25 * minute
    const rest = tick(timer, now)
    assert.equal(rest.phase, n % 4 ? 'short' : 'long')
    assert.equal(rest.done, n)
    assert.equal(rest.left, (n % 4 ? 5 : 15) * minute)
    assert.equal(rest.until, null)
    now += 30 * minute
    assert.equal(tick(rest, now), rest)
    timer = toggle(rest, now)
    now += rest.left
    timer = tick(timer, now)
    assert.deepEqual(timer, { ...initial, done: n })
  }
})

test('睡眠或关机过期，重启后保留截止时刻，首次 tick 只结算已经开始的一轮', () => {
  const running = toggle({ ...initial, done: 3 }, start)
  const wake = start + 3 * 86_400_000
  const loaded = restoreTimer(JSON.parse(JSON.stringify(running)), wake)
  assert.deepEqual(loaded, running)
  assert.equal(remaining(loaded, wake), 0)
  const settled = tick(loaded, wake)
  assert.deepEqual(settled, { ...initial, done: 4, phase: 'long', left: 15 * minute })
  assert.equal(tick(settled, wake + 99 * minute), settled)
  assert.deepEqual(toggle(loaded, wake), settled)
  const afterRest = tick(restoreTimer(toggle(settled, wake), wake + 86_400_000), wake + 86_400_000)
  assert.deepEqual(afterRest, { ...initial, done: 4 })
})

test('手动切段与重置不会累计轮次，点击当前阶段不丢失进度', () => {
  const running = toggle({ ...initial, done: 3 }, start)
  assert.equal(selectPhase(running, 'focus'), running)
  assert.equal(selectPhase(running, 'bogus' as Phase), running)
  const rest = selectPhase(running, 'short')
  assert.deepEqual(rest, { ...initial, phase: 'short', left: 5 * minute, done: 3 })
  assert.deepEqual(reset(toggle(rest, start)), rest)
  assert.deepEqual(reset(running), { ...initial, done: 3 })
  assert.equal(running.until, start + initial.left)
})

test('只在当前阶段时长变动时重置，支持 1~90 分钟，完成后应用新的休息长度', () => {
  const running = toggle(initial, start)
  assert.equal(configure(running, { focus: 25 }), running)
  assert.equal(configure(running, { focus: 0, short: 2.1, long: 91 }), running)
  const update = { short: 1, long: 90 }
  const changed = configure(running, update)
  update.short = 30
  assert.equal(changed.until, running.until)
  assert.equal(changed.lengths.short, 1)
  assert.equal(changed.lengths.long, 90)
  assert.equal(running.lengths.short, 5)
  const rest = tick(changed, running.until!)
  assert.equal(rest.left, minute)
  const paused = toggle(toggle(rest, start), start + 320)
  assert.equal(configure(paused, { focus: 8 }).left, minute - 320)
  assert.equal(configure(paused, { short: 4 }).left, 4 * minute)
  const canceled = configure(changed, { focus: 90 })
  assert.equal(canceled.until, null)
  assert.equal(canceled.left, 90 * minute)
  assert.equal(canceled.done, 0)
})

test('损坏的存档只修正无效字段，不生成虚假的专注记录', () => {
  for (const raw of [undefined, null, 5, 'broken', {}, [], {
    phase: '__proto__', done: -1, until: start, left: 1,
    lengths: { focus: '20', short: NaN, long: Infinity },
  }]) assert.deepEqual(restoreTimer(raw, start), initial)
  for (const until of [NaN, Infinity, -1, start + 300 * minute, '123']) {
    const loaded = restoreTimer({
      phase: 'short', done: 7, until, left: 0, lengths: { focus: 22, short: 1.1, long: 300 },
    }, start)
    assert.deepEqual(loaded, {
      phase: 'short', done: 7, until: null, left: 5 * minute,
      lengths: { focus: 22, short: 5, long: 15 },
    })
    assert.equal(tick(loaded, start), loaded)
  }
})
