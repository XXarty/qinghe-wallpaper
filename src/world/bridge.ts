import * as T from 'three'

type P = [number, number, number]
const { abs, cos, sin, max, min, sqrt, PI } = Math
const half = 3.22, front = 2, water = -1.85
const deck = (x: number) => -.3 + 1.13 * (1 - (x / half) ** 2)
const crown = (x: number) => water + 2.37 * sqrt(max(0, 1 - (x / 2.65) ** 2))
const palette = [0xcebea2, 0xe4d4b7, 0xc2bdb0, 0xe4c593, 0xc6c4b8, 0xb4b5a6, 0xd7cab1]
const mortar = 0x928b79, cream = 0xe8dbbf, gold = 0xf8eaca, slate = 0x92968c

export function createBridge() {
  const coords: number[] = [], colors: number[] = [], indices: number[] = []
  let seed = 4193
  function rnd() {
    seed = (seed * 16807) % 2147483647
    return seed / 2147483647
  }
  const stone = () => palette[Math.floor(rnd() * palette.length)]
  function vertex(p: P, shade: number, level: number) {
    const c = new T.Color(shade)
    // Damp stone near the waterline acquires a cool green wash.
    const moss = T.MathUtils.smoothstep(-p[1], 1.35, 1.88) * (.22 + .48 * rnd())
    c.lerp(new T.Color(0x6b8054), moss).multiplyScalar(level * (.91 + .17 * rnd()))
    colors.push(c.r, c.g, c.b)
    coords.push(...p)
    return coords.length / 3 - 1
  }
  function quad(a: P, b: P, c: P, d: P, shade: number, level = 1) {
    const i = vertex(a, shade, level)
    vertex(b, shade, level)
    vertex(c, shade, level)
    vertex(d, shade, level)
    indices.push(i, i + 1, i + 2, i, i + 2, i + 3)
  }
  // Extrude the four edges of a sloping stone slab between two cross sections.
  function slab(x: number, x1: number, z: number, width: number, h: number, h1: number, depth: number, tint: number) {
    const a: P = [x, h, z + width], b: P = [x1, h1, z + width]
    const c: P = [x1, h1, z - width], d: P = [x, h, z - width]
    const e: P = [x, h - depth, z + width], f: P = [x1, h1 - depth, z + width]
    const g: P = [x1, h1 - depth, z - width], i: P = [x, h - depth, z - width]
    quad(a, b, c, d, tint)
    quad(e, f, b, a, tint, .89)
    quad(f, g, c, b, tint, .86)
    quad(g, i, d, c, tint, .85)
    quad(i, e, a, d, tint, .9)
    quad(i, g, f, e, tint, .65)
  }

  const arc = (a: number, r: number, z: number): P => [
    -(2.31 + .34 * r) * cos(a), water + (2.03 + .34 * r) * sin(a), z,
  ]
  // The underside is a continuous barrel vault. Both exposed faces are
  // segmented into wedge stones, each with its own inner lip.
  const voussoirs = 25
  for (let k = 0; k < voussoirs; k++) {
    const a = k * PI / voussoirs, b = (k + 1) * PI / voussoirs
    for (let j = 0; j < 8; j++) {
      const s = front - j * .5
      quad(arc(a, 0, s), arc(b, 0, s), arc(b, 0, s - .5), arc(a, 0, s - .5),
        j === 0 ? 0xada78d : 0x949988, .5 + .32 * abs(s / front))
    }
    for (const sign of [-1, 1]) {
      const s = sign * front, face = s + sign * .052
      const u = a + .0036, w = b - .0036
      const main = k === 12 ? 0xf5d398 : stone()
      quad(arc(a, 0, s), arc(b, 0, s), arc(b, 1, s), arc(a, 1, s), mortar)
      quad(arc(u, 0, face), arc(w, 0, face), arc(w, 1, face), arc(u, 1, face), main, 1.12)
      quad(arc(u, 0, s), arc(w, 0, s), arc(w, 0, face), arc(u, 0, face), slate)
      quad(arc(u, 1, face), arc(w, 1, face), arc(w, 1, s), arc(u, 1, s), cream)
      quad(arc(u, .9, face + sign * .002), arc(w, .9, face + sign * .002),
        arc(w, .98, face + sign * .002), arc(u, .98, face + sign * .002), gold)
    }
  }

  // Ashlar spandrels. Trim each staggered course between the arch and the road.
  for (const side of [-1, 1]) {
    const z = front * side
    for (let j = 0; j < 9; j++) {
      const bottom = water + j * .305
      let x0 = -half
      while (x0 < half) {
        const end = min(half, x0 + .335 + rnd() * .36)
        const shade = stone()
        for (let i = 0; i < 8; i++) {
          const a = x0 + (end - x0) * i / 8, b = x0 + (end - x0) * (i + 1) / 8
          if (bottom + .305 > min(crown(a), crown(b)) && bottom < max(deck(a), deck(b))) {
            const edge = (x: number, top: boolean, skin: boolean): P => {
              const row = bottom + (top ? .305 : 0) + (skin ? (top ? -.011 : .007) : 0)
              return [x, max(crown(x), min(deck(x) - .045, row)), z + side * (skin ? .012 : -.006)]
            }
            for (const skin of [false, true]) {
              const x = a + (skin && !i ? .011 : 0)
              quad(edge(x, false, skin), edge(b, false, skin), edge(b, true, skin), edge(x, true, skin),
                skin ? shade : mortar)
            }
          }
        }
        x0 = end
      }
    }
    for (let i = 0; i < 35; i++) {
      const x = -half + i * 2 * half / 35, x1 = x + 2 * half / 35
      slab(x, x1, z - side * .027, .107, deck(x) + .029, deck(x1) + .029, .139, cream)
    }
  }

  // Broad flagstones maintain the exact height of the neighbouring quays at both ends.
  for (let i = 0; i < 24; i++) {
    const x = -half + half * i / 12, x1 = x + half / 12
    slab(x, x1, 0, front, deck(x), deck(x1), .09, i % 3 ? 0xdfd3ba : 0xddd2c1)
  }

  function post(x: number, z: number) {
    const y = deck(x)
    const rings = [[-.08, .135], [.114, .135], [.165, .105], [.654, .104],
      [.699, .124], [.73, .082], [.792, .118], [.885, .098], [.923, .037], [.934, 0]]
    const point = (j: number, i: number): P => {
      const [h, r] = rings[j]
      const a = (i + .5) * PI / 4
      return [x + cos(a) * r, y + h, z + sin(a) * r]
    }
    for (let j = 1; j < rings.length; j++) for (let i = 0; i < 8; i++) {
      quad(point(j - 1, i), point(j, i), point(j, i + 1), point(j - 1, i + 1),
        j === 5 ? slate : j === 2 || j >= 7 ? gold : cream, i === 2 ? 1 : .93)
    }
  }
  for (const side of [-1, 1]) {
    const z = 1.776 * side
    // Pierced parapet panels. The middle is cut away to reveal the far bank.
    for (let i = 0; i <= 6; i++) {
      const left = (i - 3) * 1.006
      post(left, z)
      if (i === 6) continue
      for (let j = 0; j < 12; j++) {
        const a = left + 1.006 * j / 12, b = a + 1.006 / 12
        const opening = (u: number) => .144 * sqrt(max(0, 1 - ((u - 6) / 4.1) ** 4))
        const h = opening(j), h1 = opening(j + 1)
        const center = (x: number) => deck(x) + .34
        const band = (top: number, bottom: number) => {
          const high = (x: number, k: number) => center(x) + (top ? top : -k)
          const low = (x: number, k: number) => center(x) + (bottom ? bottom : k)
          for (const u of [-.061, .061]) quad(
            [a, low(a, h), z + u], [b, low(b, h1), z + u],
            [b, high(b, h1), z + u], [a, high(a, h), z + u], cream)
          const arcHeight = top ? low : high
          quad([a, arcHeight(a, h), z + .061], [b, arcHeight(b, h1), z + .061],
            [b, arcHeight(b, h1), z - .061], [a, arcHeight(a, h), z - .061], top ? slate : cream)
        }
        band(.276, 0)
        band(0, -.312)
        slab(a, b, z, .084, deck(a) + .651, deck(b) + .651, .077, gold)
      }
    }
  }

  // Creepers spill over the masonry without closing the opening.
  function vine(x: number, size: number) {
    const y = deck(x) + .046
    for (let k = 0; k < 5; k++) {
      const reach = size * (.37 + .63 * rnd())
      const x0 = x + .123 * (k - 2)
      const count = Math.ceil(reach * 15)
      for (let j = 0; j < count; j++) {
        const a = x0 + .066 * sin(k + j * .71)
        const b = y - j * .065 + .072 * rnd()
        const z = 2.094 + .022 * rnd()
        const w = (.052 + .064 * rnd()) * (j % 2 ? 1 : -1)
        const tint = [0xbac944, 0x849e44, 0x628337, 0x9db547][Math.floor(rnd() * 4)]
        quad([a, b, z], [a + w, b - .012, z], [a + w * 1.27, b - .107, z - .021],
          [a + .12 * w, b - .071, z + .018], tint)
      }
    }
  }
  vine(-2.74, .92)
  vine(-1.42, .51)
  vine(.31, .32)
  vine(1.35, .61)
  vine(2.72, .87)
  // Small irregular patches break up the clean cuts with ochre and lichen.
  const flecks = [0x9d9e6c, 0xb1b385, 0xbab6a7, 0xf0d5a1, 0xd5bd96, 0xeee7d3]
  for (let j = 0; j < 335; j++) {
    const x = (rnd() - .5) * 6.29
    const y = water + rnd() * (deck(x) - water - .1)
    const radius = .016 + .037 * rnd()
    const rise = sqrt(max(0, 1 - (x / 2.31) ** 2))
    if (y < water + 2.03 * rise + .1) continue
    const z = y < crown(x) ? 2.061 : 2.021
    const hue = flecks[Math.floor(rnd() * flecks.length)]
    for (let k = 0; k < 3; k++) {
      const dx = (.5 - rnd()) * radius, dy = (.5 - rnd()) * radius
      const a = x + dx, b = y + dy
      const r = radius * (.5 + .49 * rnd())
      quad([a - r, b, z], [a, b - r, z + .003], [a + r, b, z],
        [a + dx, b + .57 * r, z + .003], hue, .94 + .13 * rnd())
    }
  }
  const g = new T.BufferGeometry()
  g.setAttribute('position', new T.Float32BufferAttribute(coords, 3))
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  g.setIndex(indices)
  g.computeVertexNormals()
  const root = new T.Group()
  root.position.set(9.54, 0, -18.5)
  root.name = '青石桥'
  root.add(new T.Mesh(g, new T.MeshLambertMaterial({ vertexColors: true, side: T.DoubleSide })))
  return root
}
