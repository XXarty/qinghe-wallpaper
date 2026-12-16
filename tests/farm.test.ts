import test from 'node:test'
import assert from 'node:assert/strict'
import {
  BASE, COLS, CROPS, DAY_MS, RECIPES, ROWS,
  canPlant, createFarm, harvest, isBase, plant, plotInfo, restoreFarm, water,
  type Crop, type Farm,
} from '../src/farm/model.ts'

const start = Date.UTC(2026, 2, 7, 23, 59)
const ripe = start + DAY_MS

function empty(): Farm {
  return restoreFarm({ plots: Array(ROWS * COLS).fill(null) }, start)
}

function sow(crop: Crop, cells: number[], field = empty(), when = start): Farm {
  return cells.reduce((farm, i) => plant(farm, i, crop, when), field)
}

test('新田能直接采收杂交种，重新加载不会补种或重复发放', () => {
  const initial = createFarm(start)
  assert.equal(initial.plots.length, 12)
  assert.ok(initial.plots.includes(null))
  const first = harvest(initial, 0, start)!
  assert.deepEqual(first.hybrids, ['ruby'])
  assert.equal(first.farm.stock.corn, 2)
  assert.equal(initial.stock.corn, 0)
  const saved = restoreFarm(JSON.parse(JSON.stringify(first.farm)), start)
  assert.deepEqual(saved, first.farm)
  assert.equal(harvest(saved, 0, start), null)
  assert.deepEqual(harvest(saved, 1, start)!.hybrids, [])
})

test('所有品种离线满 24 小时即可收获，跨午夜本身不会催熟', () => {
  for (const crop of CROPS) {
    const initial = empty()
    if (!isBase(crop)) initial.seeds[crop] = 1
    const farm = plant(initial, 2, crop, start)
    assert.equal(farm.seeds[crop], 0)
    assert.equal(plotInfo(farm, 2, start - 1)?.remaining, DAY_MS)
    assert.equal(plotInfo(farm, 2, start + 60_000)?.stage, 0)
    assert.equal(plotInfo(farm, 2, start + DAY_MS / 3)?.stage, 1)
    assert.equal(plotInfo(farm, 2, start + DAY_MS * 2 / 3)?.stage, 2)
    assert.equal(plotInfo(farm, 2, ripe - 1)?.remaining, 1)
    assert.equal(harvest(farm, 2, ripe - 1), null)
    const restored = restoreFarm(JSON.parse(JSON.stringify(farm)), ripe)
    assert.equal(plotInfo(restored, 2, ripe)?.stage, 3)
    assert.equal(plotInfo(restored, 2, ripe + DAY_MS * 3)?.remaining, 0)
    const result = harvest(restored, 2, ripe)!
    assert.equal(result.farm.stock[crop], 1)
    assert.equal(result.farm.seeds[crop], isBase(crop) ? 0 : 1)
    assert.equal(canPlant(result.farm, crop), true)
  }
})

test('播种不可覆盖、越界、消耗不存在的种子或改写原存档', () => {
  const initial = empty()
  for (const crop of BASE) assert.ok(canPlant(initial, crop))
  for (const i of [-1, 0.5, 12]) {
    assert.equal(plant(initial, i, 'corn', start), initial)
    assert.equal(water(initial, i, start), initial)
    assert.equal(harvest(initial, i, start), null)
  }
  assert.equal(plant(initial, 0, 'unknown' as Crop, start), initial)
  assert.equal(plant(initial, 0, 'ruby', start), initial)
  initial.seeds.ruby = 1
  const farm = plant(initial, 0, 'ruby', start)
  assert.equal(initial.seeds.ruby, 1)
  assert.equal(initial.plots[0], null)
  assert.equal(plant(farm, 0, 'corn', start), farm)
  assert.equal(plant(farm, 1, 'ruby', start), farm)
})

test('生长期间只可浇水一次，增产一份且不影响成熟时间', () => {
  const initial = sow('carrot', [1])
  assert.equal(water(initial, 0, start), initial)
  assert.equal(water(initial, 1, ripe), initial)
  const farm = water(initial, 1, ripe - 1)
  assert.equal(initial.plots[1]?.watered, false)
  assert.equal(water(farm, 1, ripe - 1), farm)
  assert.equal(harvest(farm, 1, ripe - 1), null)
  assert.equal(harvest(farm, 1, ripe)?.amount, 2)
})

test('六种两两杂交组合均可双向收种，收获顺序不影响收益', () => {
  assert.equal(RECIPES.length, BASE.length * (BASE.length - 1) / 2)
  assert.equal(new Set(RECIPES.map(([a, b]) => [a, b].sort().join('/'))).size, RECIPES.length)
  assert.deepEqual(new Set(RECIPES.map(pair => pair[2])), new Set(CROPS.filter(crop => !isBase(crop))))
  for (const [a, b, seed] of RECIPES) {
    const farm = sow(b, [5], sow(a, [1]))
    const first = harvest(farm, 1, ripe)!
    assert.deepEqual(first.hybrids, [seed])
    assert.equal(first.farm.seeds[seed], 1)
    const forward = harvest(first.farm, 5, ripe)!
    assert.deepEqual(forward.hybrids, [])
    const reverse = harvest(harvest(farm, 5, ripe)!.farm, 1, ripe)!
    assert.deepEqual(forward.farm, reverse.farm)
  }
})

test('杂交只计算成熟的上下左右邻株，行尾、对角和未熟邻株除外', () => {
  for (const i of [4, 6]) {
    const farm = sow('corn', [i], sow('tomato', [3]))
    assert.deepEqual(plotInfo(farm, 3, ripe)?.hybrids, [])
  }
  const farm = sow('corn', [9], sow('tomato', [5]), start + 1)
  assert.deepEqual(plotInfo(farm, 5, ripe)?.hybrids, [])
  assert.deepEqual(plotInfo(farm, 5, ripe + 1)?.hybrids, ['ruby'])
  const allSides = sow('corn', [1, 4, 6, 9], farm)
  assert.equal(harvest(allSides, 5, ripe + 1)?.farm.seeds.ruby, 4)
})

test('杂交作物继承母类参与授粉，同时返还自己的种子', () => {
  const initial = empty()
  initial.seeds.ruby = 1
  const farm = sow('ruby', [1], sow('tomato', [0], sow('pumpkin', [2], initial)))
  const result = harvest(farm, 1, ripe)!
  assert.deepEqual(result.hybrids, ['snow'])
  assert.equal(result.farm.seeds.snow, 1)
  assert.equal(result.farm.seeds.ruby, 1)
})

test('硕大需要四格同种全部成熟，点击任一格都一次合收，浇水逐格增产', () => {
  const cells = [6, 7, 10, 11]
  const partial = sow('pumpkin', [6, 7, 10])
  const mixed = sow('tomato', [11], partial)
  assert.deepEqual(plotInfo(mixed, 6, ripe)?.giant, [])
  const farm = water(sow('pumpkin', [11], partial, start + 1), 6, start + 2)
  assert.deepEqual(plotInfo(farm, 6, ripe)?.giant, [])
  for (const i of cells) {
    assert.deepEqual(plotInfo(farm, i, ripe + 1)?.giant, cells)
    const result = harvest(farm, i, ripe + 1)!
    assert.equal(result.giant, true)
    assert.equal(result.amount, 9)
    assert.equal(result.farm.stock.pumpkin, 9)
    assert.equal(result.farm.giants.pumpkin, 1)
    assert.ok(result.farm.plots.every(item => item === null))
    assert.equal(harvest(result.farm, i, ripe + 1), null)
  }
})

test('可形成重叠方块时先成熟者优先，不会拆散或重复计算硕大作物', () => {
  const first = [1, 2, 5, 6]
  const farm = sow('corn', [0, 4], sow('corn', first), start + 1)
  assert.deepEqual(plotInfo(farm, 1, ripe)?.giant, first)
  assert.deepEqual(plotInfo(farm, 1, ripe + 1)?.giant, first)
  assert.deepEqual(plotInfo(farm, 0, ripe + 1)?.giant, [])
  assert.equal(harvest(farm, 0, ripe + 1)?.amount, 1)
  const adjacent = sow('corn', [0, 1, 2, 3, 4, 5, 6, 7])
  assert.deepEqual(plotInfo(adjacent, 2, ripe)?.giant, [2, 3, 6, 7])
  assert.deepEqual(plotInfo(adjacent, 1, ripe)?.giant, [0, 1, 4, 5])
})

test('两个硕大作物按共享边杂交，特殊种子按株返还', () => {
  const initial = empty()
  initial.seeds.ruby = 4
  const farm = sow('ruby', [0, 1, 4, 5], sow('corn', [2, 3, 6, 7], initial))
  const result = harvest(farm, 0, ripe)!
  assert.deepEqual(result.hybrids, ['ruby', 'ruby'])
  assert.equal(result.farm.seeds.ruby, 6)
  const second = harvest(result.farm, 2, ripe)!
  assert.equal(second.farm.seeds.ruby, 6)
  assert.equal(second.farm.stock.ruby + second.farm.stock.corn, 16)
})

test('坏存档逐项修复，忽略未知键、非法时间和损坏的计数', () => {
  assert.deepEqual(restoreFarm(null, start), createFarm(start))
  const farm = restoreFarm({
    plots: [
      { crop: 'pumpkin', plantedAt: start - 20, watered: true },
      { crop: 'corn', plantedAt: start + DAY_MS, watered: 'yes' },
      { crop: '__proto__', plantedAt: 0 },
      { crop: 'tomato', plantedAt: NaN },
      { crop: 'carrot', plantedAt: Infinity },
      ...Array(20).fill(null),
    ],
    seeds: { ruby: -1, jade: '1', snow: 3.2, corn: 88 },
    stock: { pumpkin: 5, corn: Infinity, unknown: 2 },
    giants: { corn: 1e25 },
  }, start)
  assert.deepEqual(farm.plots[0], { crop: 'pumpkin', plantedAt: start - 20, watered: true })
  assert.deepEqual(farm.plots[1], { crop: 'corn', plantedAt: start, watered: false })
  assert.equal(farm.plots.length, 12)
  assert.ok(farm.plots.slice(2).every(item => item === null))
  assert.deepEqual(farm.seeds, empty().seeds)
  assert.deepEqual(farm.giants, empty().giants)
  assert.deepEqual(farm.stock, { ...empty().stock, pumpkin: 5 })
})
