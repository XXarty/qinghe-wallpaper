import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'

type V = [number, number, number]
type Profile = [number, number][]
type Paint = string | ((y: number) => T.Color)
const { sin, cos, PI } = Math
const tau = PI * 2
const sat = (n: number) => Math.min(1, Math.max(0, n))
const smooth = (n: number) => sat(n) ** 2 * (3 - 2 * sat(n))
const pulse = (t: number, a: number, b: number, c: number, d: number) =>
  smooth((t - a) / (b - a)) * smooth((d - t) / (d - c))
const point = ([x, y, z]: V) => new T.Vector3(x, y, z)
const gradient = (dark: string, pale: string, height: number) => {
  const a = new T.Color(dark), b = new T.Color(pale)
  return (y: number) => a.clone().lerp(b, sat(y / height))
}

// 固定种子的水彩晕染与细小矿物斑点。所有器物共用一张可平铺的小纹理。
function pigment() {
  const size = 256, pixels = new Uint8ClampedArray(size * size * 4)
  let seed = 7521
  const random = () => (seed = Math.imul(seed, 1664525) + 1013904223 >>> 0) / 4294967296
  const noise = (n: number) => {
    const grid = Float32Array.from({ length: n * n }, () => random() - .5)
    const at = (x: number, y: number) => grid[(y % n) * n + x % n]
    return (u: number, v: number) => {
      const x = u * n / size, y = v * n / size
      const i = Math.floor(x), j = Math.floor(y), t = smooth(x - i), f = smooth(y - j)
      return (1 - f) * ((1 - t) * at(i, j) + t * at(i + 1, j)) +
        f * ((1 - t) * at(i, j + 1) + t * at(i + 1, j + 1))
    }
  }
  const cloud = noise(9), fleck = noise(34), fine = noise(103)
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4
    const stain = cloud(x, y) + .71 * fleck(x, y) + .43 * fine(x, y) + .23 * fleck(x, y * 2)
    const edge = Math.max(0, 1 - Math.abs(stain + .21) * 18)
    const value = 211 + stain * 103 - 41 * edge + 62 * (random() - .5)
    const speck = random() < .012
    pixels[i] = value + stain * 18 - (speck ? 86 : 0)
    pixels[i + 1] = value - (speck ? 122 : 0)
    pixels[i + 2] = value - stain * 14 - (speck ? 144 : 0)
    pixels[i + 3] = 255
  }
  const map = new T.DataTexture(new Uint8Array(pixels.buffer), size, size)
  map.wrapS = map.wrapT = T.RepeatWrapping
  map.magFilter = T.LinearFilter
  map.minFilter = T.LinearMipmapLinearFilter
  map.generateMipmaps = map.needsUpdate = true
  return map
}

function group(parent: T.Group, xyz: V, action?: string) {
  const g = new T.Group()
  g.position.set(...xyz)
  if (action) g.userData.action = action
  parent.add(g)
  return g
}

// 桌面和茶盘上的柔和接触阴影。透明度直接存入顶点，无需额外纹理。
function shade(parent: T.Group, p: V, width: number, depth: number, angle = 0, round = true) {
  const geometry = new T.PlaneGeometry(3 * width, 3 * depth, 20, 20)
  const pos = geometry.getAttribute('position')
  const color = new Float32Array(pos.count * 4)
  for (let i = 0; i < pos.count; i++) {
    const x = Math.abs(pos.getX(i)), y = Math.abs(pos.getY(i))
    const fade = Math.min(width, depth) * .5
    const distance = round ? Math.hypot(x / width, y / depth)
      : 1 + Math.max(x - width, y - depth) * .5 / fade
    color.set([.04, .014, .007, 1 - smooth((distance - .56) / .86)], 4 * i)
  }
  geometry.setAttribute('color', new T.BufferAttribute(color, 4))
  const material = new T.MeshBasicMaterial({
    vertexColors: true, opacity: .5, depthWrite: false, transparent: true,
  })
  const shadow = new T.Mesh(geometry, material)
  shadow.position.set(...p)
  shadow.rotation.set(-PI / 2, angle, 0, 'YXZ')
  shadow.raycast = () => {}
  parent.add(shadow)
  return material
}

// 每个独立运动的部件只保留一个网格。釉色、花纹和装订线都烘到顶点色里。
class Shape {
  pieces: T.BufferGeometry[] = []

  add(g: T.BufferGeometry, paint: Paint, xyz: V, rot: V = [0, 0, 0]) {
    const p = g.getAttribute('position')
    const colors = new Float32Array(p.count * 3)
    const flat = typeof paint === 'string' ? new T.Color(paint) : null
    for (let i = 0; i < p.count; i++) {
      const c = flat ?? (paint as (y: number) => T.Color)(p.getY(i))
      c.toArray(colors, i * 3)
    }
    if (!g.index) g.setIndex(Array.from({ length: p.count }, (_, i) => i))
    g.setAttribute('color', new T.BufferAttribute(colors, 3))
    g.deleteAttribute('uv')
    g.applyMatrix4(new T.Matrix4().makeRotationFromEuler(new T.Euler(...rot)))
    this.pieces.push(g.translate(...xyz))
  }

  box(p: V, size: V, color: string, r = .008, rot?: V) {
    this.add(new RoundedBoxGeometry(...size, 1, r), color, p, rot)
  }

  oval(p: V, size: V, paint: string, rot?: V, detail = 10) {
    this.add(new T.SphereGeometry(1, detail, Math.max(4, detail >> 1)).scale(...size), paint, p, rot)
  }

  lathe(p: V, profile: Profile, paint: Paint, detail = 40) {
    this.add(new T.LatheGeometry(profile.map(([x, y]) => new T.Vector2(x, y)), detail), paint, p)
  }

  rim(p: V, radius: number, width: number, color: string) {
    this.add(new T.TorusGeometry(radius, width, 6, 40), color, p, [PI / 2, 0, 0])
  }

  // 斜嘴、壶把和枝条沿样条放样，起末端半径可以不同。
  stem(pts: V[], r: number, end: number, color: string, sides = 6, steps = 8) {
    const curve = new T.CatmullRomCurve3(pts.map(point))
    const tube = new T.TubeGeometry(curve, steps, 1, sides)
    const pos = tube.getAttribute('position')
    const v = new T.Vector3()
    for (let i = 0; i <= steps; i++) {
      const centre = curve.getPointAt(i / steps)
      const radius = T.MathUtils.lerp(r, end, i / steps)
      for (let j = 0; j <= sides; j++) {
        const k = i * (sides + 1) + j
        v.fromBufferAttribute(pos, k).sub(centre).multiplyScalar(radius).add(centre)
        pos.setXYZ(k, v.x, v.y, v.z)
      }
    }
    this.add(tube, color, [0, 0, 0])
  }

  build(parent: T.Group, mat: T.Material, grainX = .81, grainY = .81) {
    const geometry = mergeGeometries(this.pieces)
    for (const p of this.pieces) p.dispose()
    this.pieces.length = 0
    // 局部坐标投影令水痕跟随壶身和书页移动，避免跨几何体的接缝。
    const p = geometry.getAttribute('position'), c = geometry.getAttribute('color')
    const uv = new Float32Array(p.count * 2)
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i), z = p.getZ(i)
      uv[2 * i] = (x - z * .47) / grainX
      uv[2 * i + 1] = (y + z * .72) / grainY
      const wash = sin(21 * x + sin(33 * z)) * cos(16 * y - 7 * z)
      const gain = 1.27 + .21 * wash + .083 * sin(81 * y + 5 * wash)
      const fade = .024 + wash * .021
      c.setXYZ(i, c.getX(i) * gain + fade, c.getY(i) * gain + fade, c.getZ(i) * gain + fade)
    }
    geometry.setAttribute('uv', new T.BufferAttribute(uv, 2))
    const obj = new T.Mesh(geometry, mat)
    obj.castShadow = obj.receiveShadow = true
    parent.add(obj)
    return obj
  }
}

const brass = '#c3964d'
const straw = '#f3d08a'
const blue = '#2f6385'
const sienna = '#a75535'

// 青花的竹叶和竹枝顺着花器的曲面落笔。笔锋从中段向两端收细。
function bamboo(m: Shape, profile: Profile, angle: number, start: number, height: number) {
  const at = (a: number, t: number): V => {
    const y = start + height * t
    const i = profile.findIndex(([, h]) => h > y)
    const [r0, y0] = profile[i - 1], [r1, y1] = profile[i]
    const r = r0 + (r1 - r0) * (y - y0) / (y1 - y0) + .002
    return [r * sin(a), y, r * cos(a)]
  }
  for (const side of [-1, 1]) {
    const path = (v: number) => angle + .52 * v * side + .05 * sin(v * 8)
    const end = side === 1 ? .94 : .73
    const points = Array.from({ length: 11 }, (_, k) => at(path(end * k / 10), end * k / 10))
    m.stem(points, .011, .002, blue, 5, 19)
    for (const h of [.27, .54, .75, .95]) {
      const v = h * end
      for (const d of [-1, 1]) {
        const theta = path(v)
        const mid = at(theta + d * .165, v + end * .051)
        m.stem([at(theta, v), mid], .002, .014, blue, 5, 3)
        m.stem([mid, at(theta + d * .404, v - .016 * d)], .014, .001, '#507a92', 5, 3)
      }
    }
  }
}

function teapot(parent: T.Group, mat: T.Material) {
  const pot = new Shape()
  // 扁腹菊瓣紫砂壶。十二道筋纹从圈足一直收到盖沿。
  const body = new T.LatheGeometry([
    [0, 0], [.164, 0], [.17, .035], [.232, .042], [.28, .066], [.316, .101],
    [.333, .146], [.328, .201], [.301, .244], [.244, .28], [.167, .312], [.17, .337], [0, .337],
  ].map(([r, h]) => new T.Vector2(r, h)), 84)
  const p = body.attributes.position
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), z = p.getZ(i)
    const k = 1 + .041 * cos(Math.atan2(x, z) * 12) * sin(p.getY(i) * PI / .337)
    p.setXYZ(i, x * k, p.getY(i), z * k)
  }
  body.computeVertexNormals()
  pot.add(body, gradient('#7b3424', '#e59459', .36), [0, 0, 0])
  pot.rim([0, .028, 0], .17, .005, brass)
  pot.rim([0, .336, 0], .174, .007, '#602d21')
  pot.lathe([0, .338, 0], [
    [0, 0], [.169, 0], [.187, .009], [.173, .024], [.116, .03], [.063, .052],
    [.046, .057], [.023, .071], [.039, .083], [.037, .11], [0, .114],
  ], gradient('#ac5637', '#6b3926', .104))
  pot.rim([0, .359, 0], .18, .005, straw)
  // 两座铜耳及藤缠提梁
  const cane: V[] = []
  for (let i = 0; i <= 20; i++) {
    const a = PI * (i / 20 * 1.16 - .08)
    cane.push([-.021 - .312 * cos(a), .398 + .332 * sin(a), 0])
  }
  pot.stem(cane, .022, .022, '#764326', 9, 28)
  for (const side of [-1, 1]) {
    const x = -.021 + .302 * side
    pot.stem([[x * .86, .192, 0], [x, .276, 0], [x, .342, 0]], .047, .028, sienna)
    pot.oval([x, .321, .014], [.032, .034, .021], brass)
  }
  for (let k = 0; k < 17; k++) {
    const a = (k - 8) * .054
    pot.oval([-.021 + .312 * sin(a), .398 + .332 * cos(a), 0],
      [.013, .029, .027], k % 2 ? '#b37b32' : '#ebb458', [0, 0, -a])
  }
  pot.stem([[.239, .117, .04], [.368, .202, .027], [.408, .303, .011],
    [.433, .346, 0], [.469, .36, 0]], .078, .032, sienna, 14, 14)
  pot.oval([.47, .361, 0], [.039, .008, .038], brass, [0, 0, -1], 14)
  pot.oval([.474, .364, 0], [.026, .008, .026], '#522a20', [0, 0, -1], 14)
  return pot.build(parent, mat, .61, .47)
}

// 半透明渐隐的带状茶气，刷新时只更新位置，不生成新网格。
function steam(parent: T.Group) {
  const steps = 18, strands = 2
  const geometry = new T.BufferGeometry()
  const position = new T.Float32BufferAttribute(new Float32Array((steps + 1) * strands * 9), 3)
  const color: number[] = [], faces: number[] = []
  for (let i = 0; i < strands; i++) {
    for (let j = 0; j <= steps; j++) {
      const k = (i * (steps + 1) + j) * 3
      const opacity = .32 * sin(PI * (j / steps) ** .52)
      color.push(1, 1, 1, 0, 1, .98, .9, opacity, 1, 1, 1, 0)
      if (j < steps) faces.push(k, k + 1, k + 3, k + 3, k + 1, k + 4,
        k + 1, k + 2, k + 4, k + 2, k + 5, k + 4)
    }
  }
  geometry.setIndex(faces)
  geometry.setAttribute('color', new T.Float32BufferAttribute(color, 4))
  geometry.setAttribute('position', position)
  const mat = new T.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: T.DoubleSide })
  const puff = new T.Mesh(geometry, mat)
  puff.frustumCulled = false
  puff.raycast = () => {}
  puff.position.set(.496, .272, 0)
  parent.add(puff)
  return (t: number, light: number) => {
    mat.opacity = .6 + light * .4
    for (let i = 0; i < strands; i++) {
      for (let j = 0; j <= steps; j++) {
        const a = j / steps
        const s = a * 9 - t * 1.7 + i * 2
        const x = (i - .5) * .081 + a * .078 * sin(s) + a * .032 * sin(t)
        const w = .018 + a * .045
        const y = a * (.56 + i * .12 + .046 * cos(t + i))
        for (let l = 0; l < 3; l++)
          position.setXYZ(((steps + 1) * i + j) * 3 + l, x + w * (l - 1), y, a * .055 * cos(s))
      }
    }
    position.needsUpdate = true
  }
}

function teaSet(root: T.Group, clay: T.Material, matte: T.Material) {
  const set = group(root, [-2.19, 0, -.345], 'tea')
  set.rotation.y = -.155
  shade(set, [0, .002, 0], .808, .446)
  shade(set, [.496, .127, 0], .169, .154)
  const contact = shade(set, [-.206, .127, 0], .278, .259)
  const tray = new Shape()
  // 漆木椭圆茶船
  tray.lathe([0, 0, 0], [[0, 0], [.69, 0], [.73, .054], [.818, .069], [.863, .157],
    [.84, .17], [.798, .126], [0, .126]], gradient('#562d20', '#ac7036', .15), 56)
  tray.rim([0, .153, 0], .857, .01, straw)
  tray.rim([0, .079, 0], .823, .008, brass)
  for (const part of tray.pieces) part.scale(1, 1, .568)
  tray.build(set, matte, 1.23, .32)
  const pot = teapot(set, clay)
  const cup = new Shape()
  cup.lathe([.496, .126, 0], [[0, 0], [.118, 0], [.221, .032], [.231, .056], [.173, .038],
    [.087, .026], [.087, .059], [.116, .074], [.152, .123], [.18, .183],
    [.192, .198], [.176, .201], [.111, .099], [0, .079]], gradient('#88b4bb', '#fffce8', .137))
  cup.rim([.496, .18, 0], .089, .008, blue)
  cup.rim([.496, .18, 0], .226, .005, blue)
  cup.rim([.496, .321, 0], .19, .007, blue)
  cup.rim([.496, .302, 0], .178, .004, blue)
  for (let j = 0; j < 14; j++) {
    const a = j * tau / 14
    cup.oval([.496 + .154 * sin(a), .249, .154 * cos(a)], [.009, .024, .006],
      blue, [-.54, a, -.3], 7)
  }
  cup.build(set, clay)
  const tea = new Shape()
  tea.lathe([0, 0, 0], [[.13, -.027], [.157, 0], [0, 0]], '#b66713')
  tea.oval([-.04, .001, -.098], [.062, .002, .008], straw, [0, .42, 0])
  const water = tea.build(set, clay)
  water.castShadow = false
  const stream = new T.Mesh(new T.CylinderGeometry(.014, .009, 1, 8),
    new T.MeshStandardMaterial({ color: '#e49a32', roughness: .12, opacity: .83, transparent: true }))
  set.add(stream)
  const mist = steam(set)
  const up = new T.Vector3(0, 1, 0), tip = new T.Vector3(), diff = new T.Vector3()
  return (s: number, t: number, light: number) => {
    const lift = pulse(s, 0, .58, 2.05, 2.75)
    const tilt = pulse(s, .48, .97, 1.62, 2.11)
    contact.opacity = .5 * (1 - lift)
    pot.position.set(-.206 + .116 * lift, .126 + .566 * lift, 0)
    pot.rotation.z = -.86 * tilt
    water.position.set(.496, .288 + .014 * pulse(s, .95, 1.67, 3.1, 5.5), 0)
    stream.visible = s > .9 && s < 1.77
    if (stream.visible) {
      tip.set(.475, .364, 0).applyQuaternion(pot.quaternion).add(pot.position)
      diff.subVectors(tip, water.position)
      const length = diff.length(), extent = pulse(s, .9, 1.03, 1.65, 1.77)
      stream.scale.y = length * extent
      stream.position.copy(tip).addScaledVector(diff, -.5 * extent)
      stream.quaternion.setFromUnitVectors(up, diff.normalize())
    }
    mist(t, light)
  }
}

function flower(model: Shape, p: V, r: number, i: number) {
  const spin = i * 2.4
  const rot = new T.Euler(-.56 + .55 * sin(spin), .26 + .96 * cos(spin), spin)
  const center = point(p)
  function local(x: number, y: number, z: number): V {
    return new T.Vector3(x * r, y * r, z * r).applyEuler(rot).add(center).toArray()
  }
  const petal = ['#ffcdbe', '#f69b8e', '#fff8e1', '#eb7773'][i % 4]
  for (let j = 0; j < 5; j++) {
    const a = j * tau / 5
    model.oval(local(.53 * cos(a), .53 * sin(a), .16), [.45 * r, .45 * r, .19 * r],
      petal, [rot.x, rot.y, rot.z], 7)
  }
  model.oval(local(0, 0, .31), [.296 * r, .296 * r, .218 * r], '#a54436', undefined, 7)
  for (let j = 0; j < 5; j++) {
    const a = j * tau / 5
    model.oval(local(.203 * cos(a), .203 * sin(a), .509), [.072 * r, .07 * r, .063 * r], straw, undefined, 5)
  }
}

function bouquet(root: T.Group, clay: T.Material, matte: T.Material) {
  const base = group(root, [-3.32, 0, -.78], 'flowers')
  shade(base, [0, .002, 0], .227, .227)
  const vessel = new Shape()
  const vase: Profile = [
    [0, 0], [.174, 0], [.184, .041], [.191, .068], [.238, .106], [.292, .189],
    [.305, .263], [.296, .343], [.251, .412], [.165, .491], [.106, .552], [.086, .66],
    [.089, .753], [.136, .837], [.138, .849], [.125, .851], [.074, .767], [.066, .672], [0, .593],
  ]
  vessel.lathe([0, 0, 0], vase, gradient('#a0c5cc', '#fffee8', .51))
  for (const [radius, y] of [[.137, .845], [.086, .66], [.092, .613], [.175, .484], [.185, .039]])
    vessel.rim([0, y, 0], radius, .006, blue)
  bamboo(vessel, vase, .26, .112, .337)
  bamboo(vessel, vase, 1.655, .147, .219)
  vessel.build(base, clay)
  const spray = group(base, [0, .78, 0])
  const branches = new Shape()
  const tips: V[] = [
    [-.45, 1.58, -.01], [-.557, .983, .16], [-.88, .664, -.117],
    [.151, 1.27, -.17], [.786, 1.11, -.216], [.985, .76, .001],
    [-.514, .373, .278], [.309, .52, .299],
  ]
  // 斜出瓶口的梅枝和小蓓蕾
  tips.forEach(([x, y, z], i) => {
    const bend = .165 * sin(i * 5.1)
    const points: V[] = [
      [x * .038, -.1, z * .024], [x * .084, .115, z * .19], [.225 * x + bend, y * .454, .314 * z],
      [x * .55 + bend, y * .69, z * .54], [x, y, z],
    ]
    branches.stem(points, .023, .004, '#604638', 6, 12)
    const curve = new T.CatmullRomCurve3(points.map(point))
    for (let k = 0; k < 6; k++) {
      const node = curve.getPointAt(.36 + k * .103)
      const a = k * 2.4 + i * 4.7
      const dir = new T.Vector3(cos(a), .37 + .44 * sin(a), sin(a))
      const leaf = node.clone().addScaledVector(dir, .084)
      branches.oval(leaf.toArray(), [.074, .022, .014], ['#659167', '#aabe63', '#91af54'][k % 3],
        [0, -a, Math.atan(dir.y)], 8)
      if (k === 1 || k === 3 || k === 4 || k === 5) {
        const end = node.clone().addScaledVector(dir, -.123)
        end.y += .09
        branches.stem([node.toArray(), end.toArray()], .005, .003, '#77522f', 4, 2)
        if (k === 5) {
          branches.oval(end.toArray(), [.034, .04, .033], '#df6e60', [0, 0, -a], 7)
        } else flower(branches, end.toArray(), .081 + .021 * sin(a), i + k)
      }
    }
    flower(branches, [x, y, z], .088 + .022 * sin(i * 8), i)
  })
  branches.build(spray, matte)
  const petals = tips.map((p, i) => {
    const petal = new Shape()
    petal.oval([0, 0, 0], [.049, .012, .031], i % 2 ? '#ff978d' : '#ffd4bf', undefined, 8)
    const piece = petal.build(base, matte)
    piece.castShadow = false
    piece.raycast = () => {}
    return { piece, p }
  })
  return (s: number, t: number) => {
    spray.rotation.z = .012 * sin(.92 * t) + .13 * sin(9.2 * s) * Math.exp(-s * 2)
    petals.forEach(({ piece, p: [x, y, z] }, i) => {
      const a = (s - i * .082) / 2.54
      piece.visible = a >= 0 && a < 1
      if (!piece.visible) return
      const fall = a ** 1.28
      piece.rotation.set(s * 3, i * 2 + s * 3, sin(s * 6 + i))
      piece.position.set(x + .68 * a + .21 * sin(i + 10 * a) * sin(a * PI),
        (y + .78) * (1 - fall) + .015, z + .71 * a)
      piece.scale.setScalar(1 - smooth((a - .76) / .24))
    })
  }
}

function brushPot(root: T.Group, matte: T.Material) {
  const stand = group(root, [3.38, 0, -.85], 'book')
  shade(stand, [0, .002, 0], .236, .236)
  const jar = new Shape()
  const cup: Profile = [[0, 0], [.214, 0], [.217, .042], [.186, .072], [.197, .443],
    [.218, .506], [.21, .53], [.169, .53], [.153, .064], [0, .064]]
  jar.lathe([0, 0, 0], cup, gradient('#8faeb2', '#f5f1d7', .341))
  bamboo(jar, cup, -.486, .111, .319)
  bamboo(jar, cup, .944, .101, .237)
  for (const [h, r] of [[.028, .214], [.064, .194], [.455, .203], [.521, .215]]) jar.rim([0, h, 0], r, .006, blue)
  jar.build(stand, matte, .42, .692)
  const pens = group(stand, [0, .26, 0])
  const brushes = new Shape()
  for (let i = 0; i < 5; i++) {
    const brush = new Shape()
    const len = [.82, .636, .741, .887, .574][i]
    const r = [.03, .022, .025, .019, .036][i]
    brush.lathe([0, 0, 0], [[r * .86, -.18], [r, len]], ['#9e472a', '#3d342f', '#e5bd7a'][i % 3], 10)
    brush.lathe([0, len, 0], [[r, 0], [r * 1.12, .01], [r * 1.12, .09], [r, .11]],
      '#3a2920', 12)
    for (const h of [.02, .07]) brush.lathe([0, len + h, 0], [[r * 1.14, 0], [r * 1.14, .009]], straw, 12)
    brush.lathe([0, len + .1, 0], [[r, 0], [r * 1.2, .037], [r, .074], [0, .18]],
      gradient('#f0d9a6', '#2b2120', .098), 12)
    for (const part of brush.pieces) {
      part.rotateX(.19 * sin(i * 4)).rotateZ((i - 2) * .166).translate((2 - i) * .017, 0, .04 * sin(i))
      brushes.pieces.push(part)
    }
  }
  brushes.build(pens, matte)
  return (s: number) => { pens.rotation.z = .063 * sin(s * 15) * Math.exp(-s * 2) }
}

function library(root: T.Group, matte: T.Material) {
  const stack = group(root, [3.04, 0, .04], 'book')
  shade(stack, [0, .002, 0], .51, .385, .085, false)
  const covers = ['#325879', '#bc7151', '#648f88']
  const paper = '#f5e3b9'
  for (let i = 0; i < 3; i++) {
    const volume = new Shape()
    const width = 1.01 - i * .052
    const spine = width / 2 - .008
    const h = i * .092
    const unit = group(stack, [0, h, 0])
    unit.rotation.y = [.055, .135, -.055][i]
    volume.box([0, .008, 0], [width, .016, .752], covers[i])
    volume.box([0, .045, 0], [width - .02, .071, .728], paper)
    for (const y of [.024, .036, .055, .069]) volume.box([0, y, 0],
      [width - .018, .003, .73], '#d6b485', .001)
    volume.box([spine, .045, 0], [.018, .09, .75], covers[i])
    volume.box([0, .083, 0], [width, .016, .752], i === 2 ? paper : covers[i])
    if (i === 2) {
      for (let j = 0; j < 3; j++) {
        const z = .073 * j
        volume.stem([[-.38, .092, .085 + z], [-.19, .092, -.074 + z], [-.107, .092, -.022 + z],
          [.035, .092, -.154 + z], [.169, .092, -.043 + z], [.31, .092, .016 + z]],
        .008, .005, ['#608884', '#346164', '#274d51'][j])
      }
      volume.oval([-.18, .092, -.193], [.058, .005, .058], '#cd613c')
    }
    for (let k = 0; k < 5; k++) {
      const z = -.313 + k * .154
      volume.box([spine + .009, .045, z], [.008, .092, .01], straw)
      volume.box([spine - .02, .092, z], [.065, .006, .01], straw)
    }
    volume.box([spine - .049, .092, 0], [.009, .005, .645], straw)
    for (const side of [-1, 1]) {
      volume.box([side * (spine - .034), .013, .368], [.076, .016, .021], '#b67640')
      volume.box([side * (spine - .034), .081, .368], [.076, .016, .021], '#b67640')
    }
    volume.build(unit, matte, .56, .33)
  }
  // 最上册的题签、折梅与包角随封皮沿右侧书脊翻起。
  const top = group(stack, [0, .285, 0])
  top.rotation.y = -.055
  const hinge = group(top, [.377, 0, 0])
  const binding = new Shape()
  binding.box([-.415, .006, 0], [.829, .012, .752], covers[2])
  binding.box([-.696, .014, -.074], [.152, .005, .481], paper)
  binding.box([-.696, .019, .089], [.056, .006, .053], '#b34b37')
  // 题签「山水」
  const ink: [number, number][][] = [
    [[0, -.274], [0, -.187]], [[-.046, -.254], [-.046, -.186], [.043, -.186], [.043, -.254]],
    [[0, -.136], [0, -.01], [-.016, -.018]], [[-.052, -.094], [-.021, -.094], [-.033, -.053], [-.054, -.026]],
    [[.049, -.11], [.009, -.074]], [[0, -.114], [.013, -.075], [.05, -.028]],
  ]
  for (const path of ink)
    binding.stem(path.map(([x, z]) => [x - .696, .019, z]), .009, .005, '#3b4141', 5, 8)
  binding.stem([[-.012, .014, .309], [-.149, .014, .169], [-.228, .014, .006],
    [-.384, .014, -.082], [-.426, .014, -.259]], .013, .003, '#394c42')
  binding.stem([[-.222, .014, .006], [-.339, .014, .011], [-.495, .014, -.027]], .009, .002, '#394c42')
  for (const [x, z, r] of [[-.164, .14, .042], [-.32, -.074, .051], [-.41, -.145, .039], [-.484, -.027, .034]]) {
    for (let j = 0; j < 5; j++) {
      const a = tau * j / 5
      binding.oval([x + r * cos(a) * .562, .016, z + r * sin(a) * .562], [r * .52, .006, r * .52],
        '#ffe0cf', undefined, 8)
    }
    binding.oval([x, .018, z], [r * .33, .008, r * .33], '#bd6544', undefined, 8)
  }
  binding.oval([-.166, .015, -.199], [.068, .003, .068], '#e0a16b', undefined, 18)
  binding.build(hinge, matte)
  const pens = brushPot(root, matte)
  return (s: number) => {
    hinge.rotation.z = -1.15 * pulse(s, 0, .65, 1.08, 1.93)
    pens(s)
  }
}

export function createStudy() {
  const root = new T.Group()
  const map = pigment()
  const clay = new T.MeshStandardMaterial({ map, vertexColors: true, roughness: .57 })
  const matte = new T.MeshStandardMaterial({ map, vertexColors: true, roughness: .93 })
  const release = () => {
    clay.removeEventListener('dispose', release)
    map.dispose()
  }
  clay.addEventListener('dispose', release)
  const tea = teaSet(root, clay, matte)
  const flowers = bouquet(root, clay, matte)
  const book = library(root, matte)
  const start: Record<string, number> = { tea: -10, book: -10, flowers: -10 }
  const duration: Record<string, number> = { tea: 2.76, book: 1.94, flowers: 1.2 }
  let elapsed = 0
  function act(id: string) {
    if (elapsed - start[id] >= duration[id]) start[id] = elapsed
  }
  function update(t: number, light: number) {
    elapsed = t
    tea(t - start.tea, t, light)
    flowers(t - start.flowers, t)
    book(t - start.book)
  }
  update(0, 1)
  return { root, update, act }
}
