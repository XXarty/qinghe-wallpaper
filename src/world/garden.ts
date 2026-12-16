import * as THREE from 'three'

const { abs, min, max, sin, cos, PI } = Math
const { smoothstep, lerp } = THREE.MathUtils
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const tint = (hex: number, light = 1) => new THREE.Color(hex).multiplyScalar(light)
const radial = (a: number, r: number, h = 0) => v(cos(a) * r, h, sin(a) * r)
const from = (p: Point, a: number, r: number, h = 0) => radial(a, r, h).add(p)
type Point = THREE.Vector3

function random(seed: number) {
  return () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296)
}

// The path follows the beds and widens into stepping stones at the gate.
function path(x: number, z: number) {
  const a = abs(x) - 2.96, b = abs(z) - 2.19
  const edge = Math.hypot(max(0, a), max(0, b)) + min(0, max(a, b))
  return min(abs(edge - .425), max(2.63 - z, abs(x - .39 * sin(z * 1.1)) * .65))
}

// Paint the washes into two small, immutable maps. Fine grain breaks only the
// margins of larger wet patches. No noise or extra passes per rendered frame.
function pigments() {
  const rand = random(842)
  const grid = Float32Array.from({ length: 65536 }, () => rand() - .5)
  function noise(x: number, y: number) {
    const a = Math.floor(x), b = Math.floor(y)
    const left = a & 255, right = (a + 1) & 255, top = (b & 255) << 8, bottom = ((b + 1) & 255) << 8
    return lerp(lerp(grid[top + left], grid[top + right], x - a),
      lerp(grid[bottom + left], grid[bottom + right], x - a), y - b)
  }
  function create(width: number, height: number, paint: (x: number, z: number, out: Uint8ClampedArray, i: number) => void) {
    const data = new Uint8ClampedArray(width * height * 4)
    for (let j = 0, i = 0; j < height; j++) for (let x = 0; x < width; x++, i += 4) {
      paint(x, j, data, i)
      data[i + 3] = 255
    }
    const t = new THREE.DataTexture(new Uint8Array(data.buffer), width, height)
    t.colorSpace = THREE.SRGBColorSpace
    t.generateMipmaps = true
    t.magFilter = THREE.LinearFilter
    t.minFilter = THREE.LinearMipmapLinearFilter
    t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping
    t.needsUpdate = true
    return t
  }
  const glaze = create(256, 256, (x, z, out, i) => {
    const ink = noise(x / 43, z / 36) + noise(x / 11, z / 17) * .63 + noise(x / 3, z / 4) * .48
    const fleck = rand()
    const value = 227 + 59 * ink + fleck * 17 - (fleck < .022 ? 49 : 0)
    out[i] = value
    out[i + 1] = value + 3
    out[i + 2] = value + 7
  })
  const lawn = create(960, 512, (u, w, out, i) => {
    const x = u / 54 - 8.89, z = w / 54 - 4.18
    const pool = noise(u / 88, w / 75)
    const mid = noise(u / 20, w / 26) + noise(u / 9, w / 7) * .61
    const nib = noise(u / 3, w / 4)
    const wet = pool * .58 + mid * .53 + nib * .27
    const d = path(x, z) + wet * .4 + .036 * sin(x * 7 - z * 4)
    const grass = smoothstep(d, .15, .52)
    const edge = smoothstep(abs(x) + .4 * sin(z * 3), 3.8, 5.95) + .45 * smoothstep(-z, 3.2, 4.08)
    const mark = rand()
    const granules = nib * 32 + (mark - .5) * 13 + (mark > .984 ? 39 : mark < .013 ? -28 : 0)
    const rim = 1 - min(1, abs(.384 - d) * 13)
    const light = granules + mid * 17 - rim * 13 + pool * 21
    const stain = wet - edge * .5
    out[i] = light + lerp(222, 169 + 96 * stain, grass)
    out[i + 1] = light + lerp(197, 191 + 61 * stain, grass)
    out[i + 2] = light + lerp(159, 115 + 28 * stain, grass)
  })
  return { glaze, lawn }
}

// Geometry is painted once, then batched by shadow behaviour.
class Batch {
  positions: number[] = []
  colors: number[] = []
  uv: number[] = []
  indices: number[] = []
  point(p: Point, c: THREE.Color) {
    this.positions.push(p.x, p.y, p.z)
    this.colors.push(c.r, c.g, c.b)
    this.uv.push((p.x + .47 * p.y) * .76, (p.z - .87 * p.y) * .76)
    return this.positions.length / 3 - 1
  }
  mesh(name: string, map: THREE.Texture, leaves: boolean) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2))
    geometry.setIndex(this.indices)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({
      vertexColors: true, map, side: leaves ? THREE.DoubleSide : THREE.FrontSide,
    }))
    mesh.name = name
    mesh.castShadow = !leaves
    mesh.receiveShadow = true
    return mesh
  }
}

export function createGarden() {
  const rand = random(54149)
  const range = (a: number, b: number) => lerp(a, b, rand())
  const pick = (options: number[]) => options[Math.floor(rand() * options.length)]
  const wood = new Batch(), brush = new Batch()
  const up = v(0, 1)
  const moss = [0x518573, 0x729c63, 0x8aa954, 0xacc960, 0xbfd371]
  const jade = [0x528783, 0x739c7b, 0x98b968, 0x659765, 0x477158]

  function rings(n: number, rows: number, point: (i: number, j: number) => number) {
    let prev: number[] = []
    for (let j = 0; j < rows; j++) {
      const ring = Array.from({ length: n }, (_, i) => point(i, j))
      if (j) for (let i = 0; i < n; i++) {
        const k = (i + 1) % n
        wood.indices.push(prev[i], ring[i], prev[k], prev[k], ring[i], ring[k])
      }
      if (!j || j === rows - 1) for (let i = 1; i < n - 1; i++) {
        if (j) wood.indices.push(ring[0], ring[i + 1], ring[i])
        else wood.indices.push(ring[0], ring[i], ring[i + 1])
      }
      prev = ring
    }
  }

  function rod(a: Point, b: Point, r: number, end: number, color: number, n = 6) {
    const axis = b.clone().sub(a).normalize()
    const u = axis.clone().cross(abs(axis.y) > .8 ? v(0, 0, 1) : up).normalize()
    const w = u.clone().cross(axis)
    rings(n, 2, (i, j) => {
      const angle = i * PI * 2 / n
      const radius = j ? end : r
      const p = (j ? b : a).clone().addScaledVector(u, radius * cos(angle)).addScaledVector(w, radius * sin(angle))
      return wood.point(p, tint(color, .78 + .22 * j + .14 * cos(angle * 3.2)))
    })
  }

  // Tapered brushstroke for willow twigs, climbing vines and rock fissures.
  function stroke(a: Point, b: Point, width: number, color: number) {
    const cross = b.clone().sub(a).cross(v(0, .71, .7)).normalize().multiplyScalar(width)
    const l = brush.point(a.clone().add(cross), tint(color, .92))
    const r = brush.point(a.clone().sub(cross), tint(color, 1.1))
    brush.indices.push(l, r, brush.point(b, tint(color)))
  }

  // Curved leaves have a dark pooled pigment at the base and a split wash at
  // the fold. Thin blades use two triangles, broad leaves use six.
  function leaf(p: Point, a: number, r: number, h: number, width: number, c: number, broad = false) {
    const side = radial(a + PI / 2, width)
    const curl = range(-.54, .54)
    const mid = from(p, a, .47 * r, h * .5 + r * .16).addScaledVector(side, curl)
    const base = brush.point(p, tint(c, .55))
    const left = brush.point(mid.clone().add(side), tint(c, 1.09))
    const right = brush.point(mid.clone().sub(side), tint(c, .94))
    const tip = brush.point(from(p, a, r, h), tint(c, 1.26))
    if (!broad) {
      brush.indices.push(base, left, right, right, left, tip)
      return
    }
    const ridge = brush.point(mid.addScaledVector(up, width * .31), tint(c, 1.29))
    const top = from(p, a, r * .77, h * .84 + r * .1)
    const l = brush.point(top.clone().addScaledVector(side, .63), tint(c, 1.17))
    const b = brush.point(top.clone().addScaledVector(side, -.56), tint(c, .8))
    brush.indices.push(base, left, ridge, base, ridge, right, ridge, left, l, ridge, l, tip,
      ridge, tip, b, ridge, b, right)
  }

  function flower(p: Point, normal: Point, size: number, n: number, color: number) {
    const u = normal.clone().cross(v(0, 0, 1)).normalize()
    const w = u.clone().cross(normal)
    const a0 = rand() * PI
    const center = brush.point(p.clone().addScaledVector(normal, size * .35), tint(0xfabc48))
    const core: number[] = []
    for (let i = 0; i < n; i++) {
      const angle = a0 + i * PI * 2 / n
      const axis = u.clone().multiplyScalar(cos(angle)).addScaledVector(w, sin(angle))
      const r = size * range(.76, 1.19)
      const side = axis.clone().cross(normal).multiplyScalar(r * (n === 4 ? .45 : .32))
      const end = p.clone().addScaledVector(axis, .76 * r).addScaledVector(normal, r * .2)
      const a = brush.point(end.clone().add(side), tint(color, 1.14))
      const b = brush.point(end.clone().sub(side), tint(color, 1.07))
      const top = brush.point(p.clone().addScaledVector(axis, r).addScaledVector(normal, r * .25), tint(0xfffae8))
      const base = brush.point(p.clone().addScaledVector(axis, r * .19), tint(color, .66))
      brush.indices.push(base, a, b, b, a, top)
      core.push(base)
    }
    for (let i = 0; i < n; i++) brush.indices.push(center, core[(i + 1) % n], core[i])
  }

  function tuft(p: Point, s: number, count = 8) {
    const wind = range(-.05, .05)
    for (let i = 0; i < count; i++) {
      const a = i * 2.4
      leaf(from(p, a, s * rand() * .24), a, s * range(.21, .87) + wind, s * range(.54, 1.3),
        s * range(.057, .126), pick(moss))
    }
  }

  function fence(x: number, z: number, dx: number, dz: number, count: number) {
    const at = (t: number, h: number, side = 0) => v(x + dx * t - dz * side, h, z + dz * t + dx * side)
    let prev = at(0, 0)
    for (let i = 0; i <= count; i++) {
      const h = range(.675, .84), r = range(.055, .073)
      const p = at(i, -.05), tip = at(i + range(-.044, .044), h, range(-.035, .035))
      const along = (height: number) => p.clone().lerp(tip, (height + .05) / (h + .05))
      rod(p, tip, r, r * .92, pick([0xc9a873, 0xd5aa67, 0xb28b60, 0xc0955e]), 8)
      rod(tip, along(h + .017), r, r * .87, 0xf8d898)
      rod(along(.355), along(.381), r * 1.07, r * 1.03, 0x9d7538)
      for (const height of [.17, .56]) {
        const a = along(height)
        if (i) {
          const b = prev.clone().setY(height)
          rod(b, a, .034, .044, 0xe7c183)
          if (height === .56) rod(b.clone().setY(.17), a, .025, .018, 0xd8af74, 5)
        }
        rod(along(height - .041), along(height + .034), r * 1.085, r * 1.085, 0x795039)
        rod(along(height - .019), along(height - .009), r * 1.115, r * 1.115, 0xba8857)
      }
      prev = along(.43)
      if (i === count) continue
      for (let j = 1; j <= 2; j++) {
        const f = i + j / 3
        rod(at(f, -.02), at(f + range(-.057, .057), range(.585, .71)), .023, .017, 0xc8a063, 5)
      }
      if ((i + 1) % 4 !== 0) continue
      for (let j = 0; j < 19; j++) {
        const t = j / 18
        const p = at(i - .64 + t * 1.45, .16 + .48 * sin(t * 3.55) + .096 * sin(t * 19), .063)
        if (j) stroke(prev, p, .016, 0x657b38)
        const a = j * 2.4
        leaf(p, a, range(.125, .228), range(-.082, .11), .061, pick(jade), true)
        if (j % 3 === 0) flower(p, v(0, .685, .728), range(.06, .109), 5, pick([0xf3855d, 0xffb070]))
        prev = p
      }
      prev = along(.43)
    }
  }
  fence(-8.8, -3.57, 1.1, 0, 16)
  fence(-5.5, -3.5, 0, 1.1, 4)
  fence(5.5, -3.5, 0, 1.04, 4)

  // Flexible willow wands drape independently from arched branches.
  function willow(p: Point, length: number, angle: number) {
    const count = Math.ceil(length / .092)
    const colors = pick([0x8fb54f, 0xacca53, 0xc2d966, 0x92b94f, 0x739d56])
    let prev = p
    for (let i = 1; i <= count; i++) {
      const t = i / count
      const point = from(p, angle, .29 * sin(t * 2.5) + t * .15, -t * length)
      point.x += .037 * sin(i * .9)
      stroke(prev, point, .011, 0x869247)
      leaf(prev, angle + (i % 2 ? 1.2 : -1.2), range(.064, .24), range(-.24, -.09),
        range(.022, .046), rand() < .66 ? colors : pick(moss))
      prev = point
    }
  }
  const root = v(-6.35, -.08, -1.89)
  const bend = v(-6.04, .91, -1.97)
  const fork = v(-6.23, 1.57, -2.03)
  rod(root, bend, .28, .19, 0x9b765b, 10)
  rod(bend, fork, .21, .145, 0xaa8560, 9)
  for (let i = 0; i < 6; i++) {
    const a = i * PI / 3
    rod(from(root, a, .62, .07), from(root, a, .14, .45), .048, .115, 0x80624d)
    const arm = from(fork, a, range(.55, .85), range(.31, .69))
    const reach = from(arm, a + .21, range(.46, 1.1), range(.2, .49))
    rod(fork, arm, .098, .066, 0x795c47)
    rod(arm, reach, .069, .028, 0x826644)
    for (let j = 0; j < 7; j++) {
      const twig = from(reach, 2.4 * j, range(.17, .91), range(-.08, .51))
      rod(reach, twig, .024, .009, 0x988051, 4)
      willow(twig, range(.86, 1.78), a + j * 2.3)
    }
  }
  for (let i = 0; i < 18; i++) {
    willow(v(range(4.24, 7.1), range(2.64, 3.1), range(-3.5, -2.83)), range(1.28, 2.38), i * 2.4)
  }

  function hydrangea(x: number, z: number, s: number, petals: number[]) {
    const p = v(x, .007, z)
    for (let i = 0; i < 71; i++) {
      const a = i * 2.4, r = range(.13, .58)
      const h = .65 - .85 * r
      const q = from(p, a, r * s, h * s)
      if (i % 3 === 0) rod(p, q, .021, .014, 0x608251, 4)
      leaf(q, a + range(-.45, .45), range(.26, .39) * s, range(-.12, .21) * s, .135 * s, pick(jade), true)
      leaf(from(p, a, .18 * s), a, r * s, h * s, .16 * s, pick(jade), true)
    }
    for (let k = 0; k < 6; k++) {
      const head = from(p, k * 2.4, (k === 5 ? .05 : range(.31, .52)) * s, (k === 5 ? .68 : range(.4, .56)) * s)
      rod(p, head, .032, .015, 0x608251, 4)
      const size = range(.156, .219) * s
      for (let j = 0; j < 21; j++) {
        const y = j / 16 - .26
        const norm = radial(j * 2.399, Math.sqrt(1 - y * y), y)
        const q = head.clone().addScaledVector(norm, size * range(.72, 1.06))
        flower(q, norm, size * range(.41, .67), 4, pick(petals))
      }
    }
  }
  const white = [0xfffcec, 0xf3f4c6, 0xfff5cc, 0xbcd49b]
  const mauve = [0x939ed3, 0xc2b3de, 0xa8bdec, 0xbfa5cf, 0xd3c4e8]
  hydrangea(-5.16, -1.37, 1.08, white)
  hydrangea(-4.75, 1.48, 1.08, mauve)
  hydrangea(5.19, -1.02, 1.25, mauve)
  hydrangea(5.9, -2.55, 1.06, white)
  hydrangea(4.87, 3.02, .95, [0xf2b398, 0xf5ccbd, 0xe48865, 0xe89d86])

  function stone(x: number, z: number, r: number, h: number, width = .87) {
    const p = v(x, 0, z)
    const n = 8, a = rand() * PI
    const rim = Array.from({ length: n }, (_, i) => radial(a + i * 2 * PI / n, r * range(.83, 1.2)))
    const c = pick([0xa1a69e, 0xb0ac95, 0xc0b59b, 0x95a29b, 0xb9b7ab])
    const slope = range(.05, .21)
    rings(n, 4, (i, j) => {
      const offset = rim[i].clone().multiplyScalar([.89, 1, .76, .59][j])
      offset.y = h * ([-.054, .43, .89, .97][j] + slope * offset.x / r)
      offset.z *= width
      return wood.point(offset.add(p), tint(c, [.45, .8, 1.05, 1.18][j] * range(.84, 1.16)))
    })
    if (r < .23) return
    for (let i = 0; i < 7; i++) {
      const q = from(p, i * 2.4, .61 * r, .86 * h)
      stroke(q, from(q, i * 2.4, r * .45, -h * .56), .027 * r, pick([0x6b756a, 0xe0cfa4]))
      if (h > .16 && i % 2 === 0) tuft(from(p, i * 2.4, r), .14, 6)
    }
  }
  for (const [x, z, r, h] of [
    [4.6, -2.79, .49, .53], [4.25, -2.52, .29, .21], [5, -.07, .55, .39], [4.46, .1, .23, .16],
    [-4.4, -1.72, .28, .31], [-4.15, 1.86, .36, .26], [-3.96, 2.15, .21, .17],
    [-4.45, 2.14, .44, .38], [-4.7, -3.19, .56, .42], [-5.2, -3.32, .34, .32],
  ]) stone(x, z, r, h)
  for (const [x, z] of [[.04, 2.72], [-.23, 3.17], [-.346, 3.65], [-.37, 4.12]]) {
    stone(x, z, range(.33, .39), .047, .52)
  }

  // Buttercups, daisies and a few scattered flecks of bare paper.
  for (const [x, z, n, yellow] of [
    [-4.22, -.3, 12, 1], [-4.23, -2.45, 9, 0], [-4.09, 2.52, 9, 0], [-3.4, 3.29, 8, 1],
    [-2.67, -3.24, 8, 1], [-.95, -3.23, 10, 0], [1.69, -3.22, 7, 0], [3.63, -3.06, 11, 1],
    [4.04, -.82, 9, 0], [4.28, .45, 9, 1], [3.89, 2.91, 9, 0], [2.7, 3.42, 8, 1],
  ]) {
    for (let i = 0; i < n; i++) {
      const p = v(x + range(-.34, .34), 0, z + range(-.25, .25))
      const q = from(p, rand() * 2 * PI, .11, range(.135, .38))
      stroke(p, q, .017, 0x648850)
      tuft(p, .13, 5)
      flower(q, v(range(-.6, .6), 1, range(.1, 1)).normalize(), range(.045, .095),
        yellow ? 5 : 7, yellow ? 0xffc523 : 0xfffce9)
    }
  }
  for (let i = 0; i < 85; i++) {
    const x = range(-8.7, 8.7)
    tuft(v(x, 0, range(-4.1, -3.72)), .33 + .14 * sin(2.6 * x), 8)
  }
  for (let i = 0; i < 1590; i++) {
    const x = range(-8, 8), z = range(-4.06, 4.29)
    if (abs(x) < 3.36 && abs(z) < 2.55) continue
    if (x > 3 && x < 4.88 && z > .68 && z < 2.38) continue
    if (abs(x) + .52 * z > 6.86 && z > -.95) continue
    const d = path(x, z)
    const p = v(x, .006, z)
    if (d > .31 && rand() < .46) {
      tuft(p, range(.049, .21), 6)
    } else if (d > .22 && d < .46 && rand() < .22) {
      const r = range(.027, .089)
      stone(x, z, r, r * .43)
    } else {
      const c = d < .34 ? pick([0xffffe6, 0xb08a62, 0xe5c695]) : pick([0xfffbba, 0x6e985a, 0xb6d77d])
      for (let j = 0; j < 3; j++) {
        const a = from(p, j * 2.4, .06 * rand())
        stroke(a, from(a, range(-.68, .68), range(.03, .14), .003), range(.004, .019), c)
      }
    }
  }

  const { lawn, glaze } = pigments()
  const ground = new THREE.PlaneGeometry(42, 15).rotateX(-PI / 2).translate(0, 0, 7.5 - 4.16)
  const pos = ground.getAttribute('position')
  for (let i = 0; i < pos.count; i++) {
    ground.getAttribute('uv').setXY(i, (pos.getX(i) + 8.89) * 54 / 960, (pos.getZ(i) + 4.18) * 54 / 512)
  }
  const turf = new THREE.Mesh(ground, new THREE.MeshLambertMaterial({ map: lawn }))
  turf.name = '浅赭花径'
  turf.receiveShadow = true
  turf.material.addEventListener('dispose', () => { lawn.dispose(); glaze.dispose() })
  const group = new THREE.Group()
  group.name = '田间小院'
  group.add(turf, wood.mesh('竹篱与石', glaze, false), brush.mesh('柳荫花影', glaze, true))
  return group
}
