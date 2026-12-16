// Render once, then loop on the audio thread. 24 kHz keeps the longest
// arrangement under 22 MiB in stereo and leaves room for all three ambiences.
export const rate = 24_000
export const tracks = [
  { id: 'tea', name: '松窗煮茶', bpm: 74 },
  { id: 'river', name: '溪桥晚渡', bpm: 82 },
  { id: 'moon', name: '月下听禾', bpm: 66 },
] as const
export const ambiences = [
  { id: 'rain', name: '细雨' },
  { id: 'stream', name: '山涧' },
  { id: 'birds', name: '鸟鸣' },
] as const
export type Song = (typeof tracks)[number]['id']
type Nature = (typeof ambiences)[number]['id']
export type Loop = Song | Nature
export type Bell = 'focus' | 'break'
type Sound = Loop | Bell

const tau = 2 * Math.PI
const { exp, min } = Math
// A short wavetable keeps the first play responsive even on integrated CPUs.
const sine = Float32Array.from({ length: 16384 }, (_, i) => Math.sin(i * tau / 16384))
const sin = (phase: number) => sine[(phase * (16384 / tau)) & 16383]
const midi = (key: number) => 440 * 2 ** ((key - 69) / 12)
const seconds = { rain: 17, stream: 23, birds: 49, focus: 4.5, break: 4.5 }
const bars = 32

export function frames(id: Sound) {
  const song = tracks.find(t => t.id === id)
  return Math.round(rate * (song ? bars * 4 * 60 / song.bpm : seconds[id as Nature | Bell]))
}

function random(seed: number) {
  return () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296)
}

// Wrap tails into the start of the loop, including the last bar's echoes.
function mix(left: Float32Array, right: Float32Array) {
  return (wave: Float32Array, start: number, level: number, pan = 0, hold = Infinity) => {
    const l = level * Math.sqrt(1 - pan), r = level * Math.sqrt(1 + pan)
    const length = min(wave.length, Math.round((hold + 0.22) * rate))
    let at = (Math.round(start * rate) + left.length) % left.length
    for (let i = 0; i < length; i++) {
      const sample = wave[i] * min(1, (length - i) / (0.22 * rate))
      left[at] += sample * l
      right[at] += sample * r
      if (++at === left.length) at = 0
    }
  }
}

type Voice = 'keys' | 'bass' | 'string' | 'flute' | 'kick' | 'rim' | 'hat' | 'bell'
function sample(voice: Voice, note: number, rand: () => number) {
  const duration = { keys: 3.0, bass: 1.92, string: 1.75, flute: 2.1, kick: 0.46, rim: 0.35, hat: 0.19, bell: 3.6 }
  const data = new Float32Array(rate * duration[voice])
  const w = tau * midi(note)
  let air = 0, prev = 0
  for (let i = 0; i < data.length; i++) {
    const t = i / rate, p = w * t
    switch (voice) {
      case 'keys': {
        // A short FM tine strike followed by a slow, slightly detuned double.
        const x = p + 0.0015 * w * sin(3.1 * t + note)
        data[i] = min(t * 55, 1) * exp(-1.25 * t) *
          (0.72 * sin(x + 0.53 * exp(-4.6 * t) * sin(x * 2.004)) + 0.28 * sin(x * 1.002))
        break
      }
      case 'bass':
        data[i] = min(1, t * 50) * exp(-1.45 * t) * (sin(p) + 0.28 * sin(2 * p) + 0.1 * sin(3 * p))
        break
      case 'string': {
        const x = p + 0.6 * (1 - exp(-22 * t)) + min(1, t * 3) * 0.24 * sin(27 * t)
        data[i] = min(1, t * 240) * exp(-3.55 * t) * (sin(x) + 0.51 * sin(2.002 * x) +
          exp(-7 * t) * (0.39 * sin(3.009 * x) + 0.2 * sin(5.023 * x) + 0.11 * sin(7.07 * x)))
        break
      }
      case 'flute': {
        const x = p + w * 0.0015 * exp(-22 * t) + min(1, t * 2) * 0.47 * sin(30 * t)
        air = 0.62 * air + 0.38 * (rand() * 2 - 1)
        data[i] = min(1, t * 10) * exp(-0.76 * t) * (sin(x) + 0.1 * sin(2 * x) + 0.07 * air)
        break
      }
      case 'kick':
        data[i] = min(1, t * 420) * exp(-12 * t) * sin(325 * t + 16 * (1 - exp(-40 * t)))
        break
      case 'hat':
      case 'rim': {
        const noise = rand() * 2 - 1
        const high = noise - prev
        prev = noise
        air += 0.6 * (high - air)
        data[i] = voice === 'hat' ? air * exp(-38 * t)
          : min(1, t * 420) * (air * exp(-22 * t) + 0.63 * sin(1198 * t) * exp(-33 * t))
        break
      }
      case 'bell':
        data[i] = min(t * 120, 1) * exp(-1.75 * t) *
          (sin(p) + 0.34 * sin(2.004 * p) + 0.16 * exp(-3 * t) * sin(3.98 * p))
    }
  }
  return data
}

// Voicings relative to the tonic, lowest note reserved for the upright bass.
const chords = [
  [0, 4, 7, 11, 14], [2, 5, 9, 12, 16], [4, 7, 11, 14, 16],
  [5, 4, 9, 12, 19], [7, 5, 9, 12, 16], [9, 4, 7, 11, 14], [7, 5, 9, 11, 16],
]
const scores = {
  tea: { key: 55, verse: [3, 2, 5, 0, 1, 6, 0, 0], bridge: [1, 2, 3, 4, 5, 2, 1, 6] },
  river: { key: 53, verse: [0, 2, 3, 4, 5, 2, 1, 6], bridge: [3, 2, 1, 0, 3, 5, 4, 6] },
  moon: { key: 58, verse: [5, 1, 2, 5, 3, 0, 1, 4], bridge: [3, 3, 2, 5, 1, 2, 3, 6] },
}
// Two-bar pentatonic phrases. Each triple is beat, interval and duration.
type Motif = [number, number, number][]
const motifs: Record<Song, Motif[]> = {
  tea: [
    [[0.5, 16, 1], [2, 19, 0.5], [2.5, 21, 1.2], [4, 19, 1.6], [6.5, 14, 0.7]],
    [[0, 16, 1.5], [2.5, 14, 0.4], [3, 12, 1], [5, 9, 0.45], [5.5, 12, 1.5]],
    [[0.5, 9, 1], [2, 14, 0.45], [2.5, 16, 0.9], [4, 14, 1.4], [6, 7, 0.9]],
    [[0, 12, 1.6], [2.5, 14, 0.45], [3, 16, 1.2], [4.5, 12, 1.8]],
  ],
  river: [
    [[0, 7, 0.4], [0.5, 12, 0.65], [1.5, 14, 0.45], [2, 16, 1.3], [4.5, 19, 0.9], [6, 16, 0.75]],
    [[0, 21, 0.75], [1, 19, 0.35], [1.5, 16, 0.9], [3, 12, 0.45], [3.5, 14, 1.8], [6.5, 9, 0.7]],
    [[0.5, 16, 0.8], [1.5, 19, 0.45], [2, 21, 0.45], [2.5, 19, 1.25], [4, 14, 0.9], [5.5, 16, 1.6]],
    [[0, 9, 0.8], [1, 12, 0.35], [1.5, 16, 0.4], [2, 14, 0.8], [3.5, 9, 0.8], [5, 7, 1.8]],
  ],
  moon: [
    [[0.5, 9, 1.6], [2.75, 12, 0.6], [3.5, 14, 1.1], [5, 9, 1.5]],
    [[1, 7, 0.6], [2, 14, 1.45], [4.5, 12, 0.65], [5.5, 9, 1.5]],
    [[0.5, 16, 1.1], [2, 19, 0.4], [2.5, 16, 1.5], [5, 12, 1.65]],
    [[0, 14, 1.7], [2.5, 9, 1.35], [4.5, 7, 1.6]],
  ],
}

function* song(id: Song, put: ReturnType<typeof mix>) {
  const { key, verse, bridge } = scores[id]
  const beat = 60 / tracks.find(track => track.id === id)!.bpm
  const rand = random(386 + key)
  const cache = new Map<string, Float32Array>()
  function voice(v: Voice, key = 0) {
    const k = v + key
    if (!cache.has(k)) cache.set(k, sample(v, key, rand))
    return cache.get(k)!
  }
  const quiet = id === 'moon'
  const swing = id === 'river' ? 0.055 : 0.075
  const humanize = () => 0.93 + rand() * 0.14
  for (let bar = 0; bar < bars; bar++) {
    const section = Math.floor(bar / 8)
    const start = bar * 4 * beat
    const time = (b: number) => start + (b + (b % 1 === 0.5 ? swing : 0)) * beat + rand() * 0.018
    const [root, ...notes] = chords[(section === 2 ? bridge : verse)[bar % 8]]
    const sparse = bar < 2 || (bar >= 16 && bar < 18) || bar >= 30
    for (const [n, pitch] of notes.entries()) {
      const note = voice('keys', key + pitch)
      yield
      const pan = (n - 1.5) * 0.235
      put(note, time(0) + n * (sparse ? 0.046 : 0.013), 0.145 * humanize(), pan, 3.2 * beat)
      if (!sparse && bar % 4 !== 3) {
        put(note, time(bar % 2 ? 2.5 : 1.5), 0.078 * humanize(), pan, beat)
      }
    }
    const bass = key + root - (key + root > 58 ? 24 : 12)
    put(voice('bass', bass), time(0), 0.33, 0, beat * 1.65)
    if (!sparse) {
      put(voice('bass', bass + (bar % 3 === 0 ? 7 : 0)), time(2.5), 0.24, 0, beat)
      put(voice('kick'), time(0), 0.53)
      put(voice('kick'), time(quiet ? 2 : 2.5), 0.41)
      if (bar % 4 === 2 && !quiet) put(voice('kick'), time(1.5), 0.29)
      for (const b of [1, 3]) put(voice('rim'), time(b) + 0.021, (quiet ? 0.1 : 0.15) * humanize(), 0.1)
      for (let i = 0; i < 8; i++) {
        if (quiet && i % 2 === 0) continue
        put(voice('hat'), time(i / 2), (i % 2 ? 0.046 : 0.027) * humanize(), -0.22)
      }
    }
    if (bar % 2 === 0 && bar !== 30) {
      const phrase = motifs[id][((bar / 2) + [0, 1, 3, 0][section]) % 4]
      const flute = quiet ? section !== 1 : section === 2
      for (const [b, pitch, len] of phrase) {
        const wav = voice(flute ? 'flute' : 'string', key + pitch)
        yield
        const at = time(b), vol = (flute ? 0.132 : 0.2) * humanize()
        put(wav, at, vol, -0.1, len * beat)
        put(wav, at + 0.75 * beat, vol * 0.23, 0.58, len * beat)
        put(wav, at + 1.5 * beat, vol * 0.085, -0.58, len * beat)
      }
      if (section === 1 || section === 3) {
        put(voice('string', key + 7), time(7), 0.105, 0.4, 0.4)
        put(voice('string', key + (bar % 4 ? 9 : 12)), time(7.5), 0.098, 0.25, 0.3)
      }
    }
    yield
  }
}

function* water(id: 'rain' | 'stream', left: Float32Array, right: Float32Array) {
  const rain = id === 'rain', rand = random(rain ? 739 : 857)
  const put = mix(left, right)
  // Distant wash, decorrelated in stereo. Remove DC and sub-bass.
  for (const channel of [left, right]) {
    let low = 0, high = 0
    for (let i = 0; i < channel.length; i++) {
      low += (rand() * 2 - 1 - low) * (rain ? 0.45 : 0.11)
      high += (low - high) * (rain ? 0.085 : 0.014)
      channel[i] = (low - high) * min(1, i / 240, (channel.length - i) / 240)
      if (i % rate === 0) yield
    }
  }
  // Foreground droplets. Stream bubbles rise in pitch as they shrink.
  const drop = new Float32Array(0.085 * rate)
  for (let n = 0; n < seconds[id] * (rain ? 99 : 44); n++) {
    const w = tau * (rain ? 950 + rand() * 3100 : 375 + rand() ** 2 * 1400)
    const damp = 65 + 125 * rand()
    let noise = 0
    for (let i = 0; i < drop.length; i++) {
      const t = i / rate
      noise += (rand() * 2 - 1 - noise) * 0.8
      drop[i] = min(1, t * 1200) * exp(-t * damp) *
        (sin(w * t * (1 + (rain ? 0 : 2.5 * t))) + noise * (rain ? 2.9 : 0.42))
    }
    put(drop, rand() * seconds[id], (rain ? 0.23 : 0.095) * rand(), rand() * 1.8 - 0.9)
    if (n % 48 === 0) yield
  }
}

function* birds(put: ReturnType<typeof mix>) {
  const rand = random(338)
  for (const start of [0.3, 2.8, 8.4, 12.8, 19, 20.4, 27.8, 34.4, 38.1, 45.5]) {
    const pan = rand() * 1.6 - 0.8, pitch = 1250 + 860 * rand()
    const notes = 2 + Math.floor(rand() * 4), level = 0.4 + 0.45 * rand()
    let at = start
    for (let n = 0; n < notes; n++) {
      const up = n % 2 === 0, duration = 0.09 + 0.18 * rand()
      const chirp = new Float32Array(rate * duration)
      let phase = 0
      for (let i = 0; i < chirp.length; i++) {
        const x = i / chirp.length
        phase += tau / rate * (pitch * (1 + 0.32 * (up ? x : 1 - x)) +
          128 * sin(4 * x) + 49 * sin(24 * x))
        chirp[i] = sin(Math.PI * x) ** 2 * (sin(phase) + 0.105 * sin(2 * phase))
      }
      put(chirp, at, level, pan)
      put(chirp, at + 0.129, level * 0.14, -pan)
      put(chirp, at + 0.26, level * 0.048, 0)
      at += duration + 0.029 + 0.16 * rand()
    }
    yield
  }
}

export function* render(id: Sound, left: Float32Array, right: Float32Array) {
  const put = mix(left, right)
  let amplitude: number
  if (id === 'focus' || id === 'break') {
    const notes = id === 'focus' ? [67, 74, 79] : [76, 71, 67]
    for (const [i, n] of notes.entries()) {
      put(sample('bell', n, random(1)), i * 0.33, 0.21 - i * 0.018, i * 0.1 - 0.1)
      yield
    }
    return
  } else if (id === 'rain' || id === 'stream') {
    yield* water(id, left, right)
    amplitude = id === 'rain' ? 0.115 : 0.23
  } else if (id === 'birds') {
    yield* birds(put)
    amplitude = 0.15
  } else {
    yield* song(id, put)
    const rand = random(959)
    let l = 0, r = 0
    // Slight tape hiss, soft saturation, roll off the brittle top of the hats.
    for (let i = 0; i < left.length; i++) {
      l += (left[i] - l) * 0.68
      r += (right[i] - r) * 0.68
      left[i] = 0.56 * Math.tanh(l * 1.31) + 0.0036 * (rand() - 0.5)
      right[i] = 0.56 * Math.tanh(r * 1.31) + 0.0036 * (rand() - 0.5)
      if (i % 96000 === 0) yield
    }
    return
  }
  for (let i = 0; i < left.length; i++) {
    // Slowly changing water intensity, periodic across the seam.
    const phase = tau * i / left.length
    const scale = id === 'birds' ? amplitude
      : amplitude * (1 + 0.18 * sin(2 * phase) + 0.064 * sin(5 * phase))
    left[i] *= scale
    right[i] *= scale
    if (i % 96000 === 0) yield
  }
}
