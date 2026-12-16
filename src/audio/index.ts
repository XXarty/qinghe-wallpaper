import { ambiences, frames, rate, render, tracks } from './render.ts'
import type { Bell, Loop, Song } from './render.ts'

export { ambiences, tracks }
export type AudioSettings = {
  playing: boolean
  track: Song
  volume: number
  rain: number
  stream: number
  birds: number
}

export const defaultAudioSettings: AudioSettings = {
  playing: false, track: 'tea', volume: 0.65, rain: 0, stream: 0, birds: 0,
}

type Voice = { source: AudioBufferSourceNode; gain: GainNode; start: number }

const clamp = (n: number) => Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0
const isSong = (id: Loop): id is Song => tracks.some(t => t.id === id)

// Keep the UI responsive while preparing a loop, without depending on
// animation frames or timer accuracy when the desktop is in the background.
async function prepare(context: AudioContext, id: Loop | Bell, wanted: () => boolean) {
  const buffer = context.createBuffer(2, frames(id), rate)
  const chunks = render(id, buffer.getChannelData(0), buffer.getChannelData(1))
  const scheduler = (globalThis as { scheduler?: { yield(): Promise<void> } }).scheduler
  let since = performance.now()
  for (const _ of chunks) {
    if (performance.now() - since > 9) {
      if (scheduler?.yield) await scheduler.yield()
      else if (!document.hidden) await new Promise(resolve => setTimeout(resolve, 0))
      if (!wanted()) return
      since = performance.now()
    }
  }
  return buffer
}

let settings = { ...defaultAudioSettings }
let session: ReturnType<typeof createSession> | undefined

function createSession() {
  const context = new AudioContext({ latencyHint: 'playback' })
  const bed = context.createGain()
  bed.connect(context.destination)
  const playing = new Map<Loop, Voice>()
  const offsets = new Map<Loop, number>()
  const buffers = new Map<Loop, AudioBuffer>()
  const pending = new Map<Loop, Promise<void>>()
  let closed = false

  function level(id: Loop) {
    return isSong(id)
      ? (settings.playing && settings.track === id ? settings.volume : 0)
      : settings[id]
  }

  function fadeOut(id: Loop, voice: Voice) {
    const now = context.currentTime
    offsets.set(id, (now - voice.start) % voice.source.buffer!.duration)
    voice.gain.gain.setTargetAtTime(0, now, 0.055)
    voice.source.stop(now + 0.4)
    playing.delete(id)
  }

  async function start(id: Loop) {
    const buffer = buffers.get(id) ?? await prepare(context, id, () => !closed && level(id) > 0)
    if (closed || !buffer || !level(id)) return
    // Cache only the selected song and the three much smaller ambience loops.
    if (isSong(id)) {
      for (const k of buffers.keys()) if (isSong(k) && k !== id) buffers.delete(k)
      for (const [k, voice] of playing) if (isSong(k)) fadeOut(k, voice)
    }
    buffers.set(id, buffer)
    const source = context.createBufferSource()
    const gain = context.createGain()
    const now = context.currentTime
    const offset = offsets.get(id) ?? 0
    source.buffer = buffer
    source.loop = true
    source.connect(gain).connect(bed)
    gain.gain.value = 0
    gain.gain.setTargetAtTime(level(id), now, 0.09)
    source.onended = () => { source.disconnect(); gain.disconnect() }
    source.start(now, offset)
    playing.set(id, { source, gain, start: now - offset })
  }

  async function sync() {
    if (closed) return
    const active = settings.playing && settings.volume > 0
    for (const [id, voice] of playing) {
      if (level(id)) voice.gain.gain.setTargetAtTime(level(id), context.currentTime, 0.035)
      // During a track change let the previous song play until its replacement is ready.
      else if (!isSong(id) || !active) fadeOut(id, voice)
    }
    for (const { id } of [...tracks, ...ambiences]) {
      if (!level(id) || playing.has(id) || pending.has(id)) continue
      pending.set(id, start(id).finally(() => pending.delete(id)))
    }
    await Promise.all(pending.values())
  }

  async function chime(phase: Bell) {
    const buffer = await prepare(context, phase, () => !closed)
    if (closed || !buffer) return
    const source = context.createBufferSource()
    source.buffer = buffer
    const now = context.currentTime
    bed.gain.cancelScheduledValues(now)
    bed.gain.setTargetAtTime(0.45, now, 0.05)
    bed.gain.setTargetAtTime(1, now + 1.8, 0.42)
    source.connect(context.destination)
    source.onended = () => source.disconnect()
    source.start(now)
  }

  return {
    sync, chime, context,
    close() {
      closed = true
      buffers.clear()
      playing.clear()
      void context.close().catch(() => {})
    },
  }
}

// Call inside a user gesture, including the gesture that starts a timer.
async function unlock() {
  session ??= createSession()
  const { context } = session
  if (context.state === 'running') return
  let timeout: ReturnType<typeof setTimeout> | undefined
  try {
    await Promise.race([
      context.resume(),
      new Promise<never>((_, reject) => {
        timeout = setTimeout(() => reject(new Error('请点击页面后再开启声音')), 2500)
      }),
    ])
  } finally {
    clearTimeout(timeout)
  }
}

export const audio = {
  unlock,
  async set(patch: Partial<AudioSettings>) {
    settings = { ...settings, ...patch }
    if (!isSong(settings.track)) settings.track = 'tea'
    for (const k of ['volume', 'rain', 'stream', 'birds'] as const) settings[k] = clamp(settings[k])
    if ((settings.playing && settings.volume) || settings.rain || settings.stream || settings.birds) {
      await unlock()
    }
    await session?.sync()
  },
  async chime(phase: Bell) {
    await unlock()
    await session?.chime(phase)
  },
  dispose() {
    session?.close()
    session = undefined
    settings = { ...defaultAudioSettings }
  },
}
