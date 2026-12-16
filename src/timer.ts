export type Phase = 'focus' | 'short' | 'long'
export type Timer = {
  phase: Phase
  done: number
  until: number | null // Absolute deadline in milliseconds, null if paused.
  left: number // Milliseconds at the last pause or start of this phase.
  lengths: Record<Phase, number> // Minutes.
}

const minute = 60_000
const defaults = { focus: 25, short: 5, long: 15 }

function validPhase(value: unknown): value is Phase {
  return value === 'focus' || value === 'short' || value === 'long'
}

function durations(raw: unknown, fallback: Timer['lengths']) {
  const values = { ...fallback }
  if (!raw || typeof raw !== 'object') return values
  for (const phase of ['focus', 'short', 'long'] as const) {
    const n = (raw as Partial<Timer['lengths']>)[phase]
    if (typeof n === 'number' && Number.isInteger(n) && n >= 1 && n <= 90) values[phase] = n
  }
  return values
}

export function restoreTimer(raw: unknown, now: number): Timer {
  const data = (raw && typeof raw === 'object' ? raw : {}) as Partial<Timer>
  const lengths = durations(data.lengths, defaults)
  const phase = validPhase(data.phase) ? data.phase : 'focus'
  const full = lengths[phase] * minute
  const done = typeof data.done === 'number' && Number.isSafeInteger(data.done) && data.done >= 0
    ? data.done : 0
  const left = validPhase(data.phase) && typeof data.left === 'number' && Number.isInteger(data.left)
    && data.left > 0 && data.left <= full ? data.left : full
  // A past deadline must survive reload. Only tick settles it and signals a phase change.
  const until = validPhase(data.phase) && typeof data.until === 'number' && Number.isSafeInteger(data.until)
    && data.until > 0 && data.until <= now + full ? data.until : null
  return { phase, done, until, left, lengths }
}

export function remaining(timer: Timer, now: number): number {
  if (timer.until === null) return timer.left
  return Math.max(0, Math.min(timer.lengths[timer.phase] * minute, timer.until - now))
}

export function reset(timer: Timer): Timer {
  return { ...timer, until: null, left: timer.lengths[timer.phase] * minute }
}

export function selectPhase(timer: Timer, phase: Phase): Timer {
  if (!validPhase(phase) || timer.phase === phase) return timer
  return reset({ ...timer, phase })
}

export function configure(timer: Timer, changes: Partial<Timer['lengths']>): Timer {
  const prev = timer.lengths
  const lengths = durations(changes, prev)
  if (prev.focus === lengths.focus && prev.short === lengths.short && prev.long === lengths.long) return timer
  const next = { ...timer, lengths }
  return lengths[timer.phase] === prev[timer.phase] ? next : reset(next)
}

export function tick(timer: Timer, now: number): Timer {
  if (timer.until === null || now < timer.until) return timer
  if (timer.phase !== 'focus') return selectPhase(timer, 'focus')
  const done = Math.min(Number.MAX_SAFE_INTEGER, timer.done + 1)
  return selectPhase({ ...timer, done }, done % 4 === 0 ? 'long' : 'short')
}

export function toggle(timer: Timer, now: number): Timer {
  if (timer.until === null) return { ...timer, until: now + timer.left }
  if (timer.until <= now) return tick(timer, now)
  return { ...timer, until: null, left: remaining(timer, now) }
}
