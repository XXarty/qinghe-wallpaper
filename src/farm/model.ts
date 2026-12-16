export const ROWS = 3
export const COLS = 4
export const DAY_MS = 24 * 60 * 60 * 1000

export type Crop = 'tomato' | 'corn' | 'carrot' | 'pumpkin' | 'ruby' | 'jade' | 'gold' | 'snow'
export const BASE: Crop[] = ['tomato', 'corn', 'carrot', 'pumpkin']
export const CROPS: Crop[] = [...BASE, 'ruby', 'jade', 'gold', 'snow']
export const NAMES: Record<Crop, string> = {
  tomato: '番茄', corn: '玉米', carrot: '胡萝卜', pumpkin: '南瓜',
  ruby: '粉玉番茄', jade: '碧玉玉米', gold: '金心萝卜', snow: '白玉南瓜',
}

// [亲本甲, 亲本乙, 收获的种子]，交换亲本次序不影响结果。
export const RECIPES: [Crop, Crop, Crop][] = [
  ['tomato', 'corn', 'ruby'],
  ['tomato', 'carrot', 'gold'],
  ['tomato', 'pumpkin', 'snow'],
  ['corn', 'carrot', 'jade'],
  ['corn', 'pumpkin', 'jade'],
  ['carrot', 'pumpkin', 'snow'],
]
const parent: Record<Crop, Crop> = {
  tomato: 'tomato', corn: 'corn', carrot: 'carrot', pumpkin: 'pumpkin',
  ruby: 'tomato', jade: 'corn', gold: 'carrot', snow: 'pumpkin',
}
export type Plant = { crop: Crop; plantedAt: number; watered: boolean }
type Counts = Record<Crop, number>
export type Farm = {
  plots: (Plant | null)[]
  seeds: Counts
  stock: Counts
  giants: Counts
}
export type PlotInfo = {
  crop: Crop
  stage: 0 | 1 | 2 | 3
  remaining: number
  watered: boolean
  giant: number[]
  hybrids: Crop[]
}
export type Harvest = {
  farm: Farm
  crop: Crop
  amount: number
  hybrids: Crop[]
  giant: boolean
}

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function isCrop(value: unknown): value is Crop {
  return typeof value === 'string' && CROPS.some(crop => value === crop)
}

function counts(raw?: unknown): Counts {
  const result = {} as Counts
  for (const crop of CROPS) {
    const n = record(raw) ? raw[crop] : 0
    result[crop] = typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 ? n : 0
  }
  return result
}

function credit(store: Counts, crop: Crop, amount = 1) {
  store[crop] = Math.min(Number.MAX_SAFE_INTEGER, store[crop] + amount)
}

export function createFarm(now: number): Farm {
  // 初次打开时有一对相邻成熟作物，采下任何一株即可拿到杂交种。
  const started = (crop: Crop, hours: number, watered = false): Plant =>
    ({ crop, plantedAt: now - hours * 3_600_000, watered })
  return {
    plots: [
      started('corn', 25, true), started('tomato', 24), null, started('pumpkin', 19),
      null, started('carrot', 12), null, null,
      started('pumpkin', 24), null, started('tomato', 4), null,
    ],
    seeds: counts(), stock: counts(), giants: counts(),
  }
}

/** 修复单格坏数据，不影响其余作物进度，空地或已经收空的田不会补种。 */
export function restoreFarm(raw: unknown, now: number): Farm {
  if (!record(raw) || !Array.isArray(raw.plots)) return createFarm(now)
  const saved = raw.plots
  const plots = Array.from({ length: ROWS * COLS }, (_, i): Plant | null => {
    const item: unknown = saved[i]
    if (!record(item) || !isCrop(item.crop)) return null
    const time = item.plantedAt
    if (typeof time !== 'number' || !Number.isSafeInteger(time) || Math.abs(time) > 8.64e15) return null
    return { crop: item.crop, plantedAt: Math.min(time, now), watered: item.watered === true }
  })
  const seeds = counts(raw.seeds)
  for (const crop of BASE) seeds[crop] = 0
  return { plots, seeds, stock: counts(raw.stock), giants: counts(raw.giants) }
}

export function isBase(crop: Crop): boolean {
  return BASE.includes(crop)
}

export function canPlant(farm: Farm, crop: Crop): boolean {
  return isCrop(crop) && (isBase(crop) || farm.seeds[crop] > 0)
}

export function plant(farm: Farm, i: number, crop: Crop, now: number): Farm {
  if (farm.plots[i] !== null || !canPlant(farm, crop)) return farm
  const plots = farm.plots.slice()
  const seeds = { ...farm.seeds }
  if (!isBase(crop)) seeds[crop]--
  plots[i] = { crop, plantedAt: now, watered: false }
  return { ...farm, plots, seeds }
}

function mature(item: Plant, now: number): boolean {
  return now - item.plantedAt >= DAY_MS
}

export function water(farm: Farm, i: number, now: number): Farm {
  const item = farm.plots[i]
  if (!item || item.watered || mature(item, now)) return farm
  const plots = farm.plots.slice()
  plots[i] = { ...item, watered: true }
  return { ...farm, plots }
}

// 按四株全部成熟的时间依次占地。下次打开时即使更多作物已成熟，
// 后成熟的方块也不能拆散先前合成的硕大作物。
function giantGroup(plots: Farm['plots'], i: number, crop: Crop, now: number): number[] {
  const groups: { cells: number[]; ripeAt: number }[] = []
  for (let r = 0; r < ROWS - 1; r++) {
    for (let c = 0; c < COLS - 1; c++) {
      const a = r * COLS + c
      const cells = [a, a + 1, a + COLS, a + COLS + 1]
      if (!cells.every(id => plots[id]?.crop === crop)) continue
      const ripeAt = Math.max(...cells.map(id => plots[id]!.plantedAt)) + DAY_MS
      if (ripeAt <= now) groups.push({ cells, ripeAt })
    }
  }
  const occupied = new Set<number>()
  groups.sort((a, b) => a.ripeAt - b.ripeAt)
  for (const { cells } of groups) {
    if (cells.some(id => occupied.has(id))) continue
    if (cells.includes(i)) return cells
    for (const id of cells) occupied.add(id)
  }
  return []
}

function neighbors(i: number): number[] {
  const result: number[] = []
  if (i >= COLS) result.push(i - COLS)
  if (i < (ROWS - 1) * COLS) result.push(i + COLS)
  if (i % COLS > 0) result.push(i - 1)
  if (i % COLS < COLS - 1) result.push(i + 1)
  return result
}

// 每条接壤的成熟异种边产一粒种子，任一方先收获都会移除该边。
function pollinate(plots: Farm['plots'], cells: number[], crop: Crop, now: number): Crop[] {
  const a = parent[crop]
  const seeds: Crop[] = []
  for (const id of cells) {
    for (const index of neighbors(id)) {
      const next = plots[index]
      if (!next || !mature(next, now)) continue
      const b = parent[next.crop]
      const recipe = RECIPES.find(([x, y]) => (x === a && y === b) || (x === b && y === a))
      if (recipe) seeds.push(recipe[2])
    }
  }
  return seeds
}

export function plotInfo(farm: Farm, i: number, now: number): PlotInfo | null {
  const plant = farm.plots[i]
  if (!plant) return null
  const { crop, watered, plantedAt } = plant
  const age = Math.max(0, now - plantedAt)
  const remaining = Math.max(0, DAY_MS - age)
  const stage = age >= DAY_MS ? 3 : age >= DAY_MS * 2 / 3 ? 2 : age >= DAY_MS / 3 ? 1 : 0
  const giant = stage === 3 ? giantGroup(farm.plots, i, crop, now) : []
  const hybrids = stage === 3 ? pollinate(farm.plots, giant.length ? giant : [i], crop, now) : []
  return { crop, stage, remaining, watered, giant, hybrids }
}

export function harvest(farm: Farm, i: number, now: number): Harvest | null {
  const info = plotInfo(farm, i, now)
  if (!info || info.stage !== 3) return null
  const { crop, hybrids } = info
  const giant = info.giant.length > 0
  const cells = giant ? info.giant : [i]
  const plots = farm.plots.slice()
  const seeds = { ...farm.seeds }
  const stock = { ...farm.stock }
  const giants = { ...farm.giants }
  let amount = 0
  for (const id of cells) {
    amount += (giant ? 2 : 1) + (plots[id]?.watered ? 1 : 0)
    if (!isBase(crop)) credit(seeds, crop)
    plots[id] = null
  }
  for (const seed of hybrids) credit(seeds, seed)
  credit(stock, crop, amount)
  if (giant) credit(giants, crop)
  return { farm: { plots, seeds, stock, giants }, crop, amount, hybrids, giant }
}
