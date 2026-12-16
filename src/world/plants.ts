import * as THREE from 'three'
import type { Crop } from '../farm/model'

type Stage = 0 | 1 | 2 | 3
type Vec = THREE.Vector3
type Curve = (t: number) => Vec
const { sin, cos, PI } = Math
const v = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z)
const up = v(0, 1)
const radial = (angle: number, radius: number, y = 0) => v(radius * cos(angle), y, radius * sin(angle))
const arc = (a: Vec, b: Vec, c: Vec): Curve => t =>
  a.clone().multiplyScalar((1 - t) ** 2).addScaledVector(b, 2 * t * (1 - t)).addScaledVector(c, t * t)
const mix = (a: string, b: string, t: number) => new THREE.Color(a).lerp(new THREE.Color(b), t)
// Wash follows local coordinates rather than the screen, so the pigment stays
// still as a leaf sways. Broad pools, broken edges and tiny flecks of bare paper.
const paper = new THREE.Color('#fff5d8')
const ink = new THREE.Color('#273f3f')
const ochre = new THREE.Color('#e7b648')
function wash({ x, y, z }: Vec, dye: THREE.Color) {
  const grain = sin(708.3 * x + 947.1 * y + 383.7 * z)
  const tide = sin(34 * x + 15 * z + 2 * sin(25 * y)) * cos(55 * y + 15 * x + grain * .5)
  const pool = sin(10 * x + 18 * y - 21 * z + tide * .75)
  const stain = dye.clone().lerp(ink, .10 + .11 * Math.max(0, pool))
  stain.multiplyScalar(1 + .19 * tide + .10 * grain)
  if (tide < -.67) stain.lerp(ink, .29) // drying edge
  if (pool > .82 && grain > .89) stain.lerp(ochre, .31)
  return stain.lerp(paper, .019 + .044 * Math.max(0, -pool) + .36 * Math.max(0, tide) ** 5)
}
type Section = (angle: number) => [Vec, THREE.Color]
type Leaf = 'round' | 'blade' | 'lobed' | 'point'

// Construct each plant directly in one indexed buffer. Even a full ear of
// individually shaped kernels needs just one material and one draw call.
class PlantMesh {
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []

  // Each section is a closed ring around a path. Collapse the two ends for
  // fruit/foliage so there is a single normal at each pole.
  sweep(rows: number, sides: number, section: (t: number) => Section, pointed = true) {
    let previous: number[] = []
    for (let j = 0; j <= rows; j++) {
      const point = section(j / rows)
      const pole = pointed && (j === rows || j === 0)
      const ring: number[] = []
      for (let k = 0; k < sides; k++) {
        if (pole && k) {
          ring.push(ring[0])
          continue
        }
        const [p, shade] = point(k * PI * 2 / sides)
        ring.push(this.positions.length / 3)
        this.positions.push(p.x, p.y, p.z)
        const hue = wash(p, shade)
        this.colors.push(hue.r, hue.g, hue.b)
      }
      if (j) for (let k = 0; k < sides; k++) {
        const next = (k + 1) % sides
        if (previous[k] !== previous[next]) this.indices.push(previous[k], ring[k], previous[next])
        if (ring[k] !== ring[next]) this.indices.push(previous[next], ring[k], ring[next])
      }
      previous = ring
    }
  }

  oval(center: Vec, size: Vec, color: string, axis = up, sides = 8, rows = 5) {
    const rotation = new THREE.Quaternion().setFromUnitVectors(up, axis.clone().normalize())
    this.sweep(rows, sides, t => {
      const r = sin(PI * t)
      const h = -cos(PI * t)
      const tint = new THREE.Color(color).multiplyScalar(.84 + .16 * h)
      return a => [v(cos(a) * r, h, sin(a) * r).multiply(size).applyQuaternion(rotation).add(center), tint]
    })
  }

  stem(path: Curve, start: number, end: number, color = '#526840', rows = 6, sides = 6) {
    let side = v(1)
    this.sweep(rows, sides, t => {
      const pos = path(t)
      const axis = path(t + .001).sub(path(t - .001)).normalize()
      if (Math.abs(side.dot(axis)) > .99) side = v(0, 0, 1)
      side.addScaledVector(axis, -side.dot(axis)).normalize()
      const normal = side.clone().cross(axis)
      const r = THREE.MathUtils.lerp(start, end, t)
      const tint = new THREE.Color(color).multiplyScalar(.62 + .38 * t)
      return a => [pos.clone().addScaledVector(side, cos(a) * r).addScaledVector(normal, sin(a) * r), tint]
    }, false)
  }

  // Curved leaf with a folded midrib, subtly twisted blade and darker underside.
  leaf(base: Vec, delta: Vec, width: number, lift: number, color: string, shape: Leaf = 'round') {
    const side = v(-delta.z, 0, delta.x).normalize()
    const rows = shape === 'lobed' ? (width < .06 ? 10 : 14) : shape === 'blade' ? 11 : (width < .026 ? 4 : 5)
    const lean = sin(delta.x * 13 + delta.y * 9 + base.z * 17)
    const blade = (t: number) => base.clone().addScaledVector(delta, t)
      .addScaledVector(up, lift * sin(t * PI))
      .addScaledVector(side, width * lean * sin(PI * 1.8 * t) * .31)
    this.sweep(rows, 8, t => {
      const curve = sin(t * PI)
      const center = blade(t)
      const tangent = delta.clone()
      tangent.y += PI * lift * cos(t * PI)
      const normal = side.clone().cross(tangent).normalize()
      const radius = width * ({
        blade: curve ** .75 * (1.48 - 1.12 * t),
        round: curve ** .65 * (.74 + .52 * t),
        lobed: curve ** .77 * (1.46 - .86 * t) * (.79 + .23 * cos(8 * PI * t)),
        point: curve ** .9,
      })[shape]
      const tint = new THREE.Color(color).multiplyScalar(.62 + .48 * t)
      return a => {
        const fold = .105 * sin(a) + .15 * (1 - Math.abs(cos(a))) + cos(a) * (lean * .53 + .67 * (t - .5))
        const pos = center.clone().addScaledVector(side, cos(a) * radius).addScaledVector(normal, fold * radius)
        const shade = tint.clone().multiplyScalar(sin(a) < -.1 ? .67 : 1)
        if (sin(a) > .99) shade.lerp(paper, .33)
        if (Math.abs(cos(a)) > .99) shade.lerp(ink, .65)
        if (cos(a) > .55 && t > .65) shade.lerp(ochre, .25)
        return [pos, shade]
      }
    })
    if (width > .064) {
      // Two calligraphic strokes, the second broken near the tip.
      this.stem(t => blade(t).addScaledVector(up, .19 * width * sin(PI * t)),
        .0065, .0011, '#516848', 9, 4)
      this.stem(t => blade(t * .7).addScaledVector(up, .23 * width * sin(PI * t * .7)),
        .003, .0008, '#ddcc7c', 6, 4)
    }
  }

  blossom(center: Vec, size: number) {
    for (let j = 0; j < 5; j++) {
      const dir = radial(j * PI * .4, 1, .28)
      this.oval(center.clone().addScaledVector(dir, size * .54),
        v(size * .36, size * .56, size * .28), '#fcd86a', dir)
    }
    this.oval(center.clone().addScaledVector(up, size * .22), v(.43, .34, .43).multiplyScalar(size), '#e18731')
  }

  build(scale: number) {
    const geometry = new THREE.BufferGeometry()
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3))
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 3))
    geometry.setIndex(this.indices)
    geometry.scale(scale, scale, scale)
    geometry.computeVertexNormals()
    const mesh = new THREE.Mesh(geometry, new THREE.MeshLambertMaterial({ vertexColors: true }))
    mesh.castShadow = mesh.receiveShadow = true
    const group = new THREE.Group()
    group.add(mesh)
    return group
  }
}

function sprout(m: PlantMesh, crop: Crop) {
  if (crop === 'corn' || crop === 'jade') {
    m.leaf(v(), v(-.142, .102, .052), .038, .084, '#77904a', 'blade')
    m.leaf(v(), v(.109, .19, .01), .03, .054, '#abbf65', 'blade')
    m.leaf(v(), v(.028, .277, -.049), .028, .014, '#adc15a', 'blade')
    return
  }
  const base = v(-.022, .129)
  m.stem(arc(v(), v(.021, .096), base), .011, .008, '#5d714d')
  if (crop === 'carrot' || crop === 'gold') {
    for (let j = -2; j <= 2; j++) {
      m.leaf(base, v(j * .074, .15 - j * j * .025, .05 * cos(j * 3)), .022, .04, '#80a35e', 'point')
    }
  } else {
    const broad = crop === 'pumpkin' || crop === 'snow'
    const width = broad ? .108 : .065
    m.leaf(base, v(-.145, .026, .065), width, .045, '#75984e')
    m.leaf(base, v(.205, .097, .045), width * .92, .046, '#b4bf63')
    m.leaf(base, v(-.033, .132, -.075), .048, .028, '#90aa61', broad ? 'lobed' : 'point')
  }
}

function tomato(m: PlantMesh, stage: Stage, pink: boolean) {
  const branch = arc(v(), v(-.185, .56, -.142), v(.125, .926, -.081))
  m.stem(branch, .024, .008, '#4d6740', 10)
  // Branches spread out behind the fruit, leaving the camera side open.
  const leaves = [
    [.13, 3.55, .373, .085], [.21, .28, .417, -.065], [.16, 1.84, .319, -.03],
    [.38, 4.58, .36, .118], [.48, -.56, .481, .04], [.6, 3.30, .429, .096],
    [.78, .18, .384, -.054], [.95, 3.39, .346, .014], [.9, 5.48, .267, .075],
  ]
  for (const [t, a, length, y] of leaves) {
    const base = branch(t)
    const end = radial(a, length, y)
    const color = t < .4 ? '#477365' : t > .8 ? '#98ae52' : '#6e9158'
    const twig = arc(base, base.clone().addScaledVector(up,.16).addScaledVector(end,.35),base.clone().add(end))
    m.stem(twig, .011, .002,'#475f44')
    m.leaf(twig(.60), end.clone().multiplyScalar(.53).addScaledVector(up,-.081), .078, .042, color,'lobed')
    for (const sign of [-1, 1]) for (const d of [.24, .48]) {
      m.leaf(twig(d + sign * .045), radial(a + sign * 1.14, length * (.60 - .35 * d), y * .32 - .057),
        .053, .052, color, 'lobed')
    }
  }
  const bloom = v(-.144, .878, -.03)
  m.stem(arc(branch(.85), v(-.12, .76, -.048), bloom), .014, .009)
  m.blossom(bloom, .078)
  if (stage === 1) return
  const fruit = [
    [-.152, .364, .218, .196], [.201, .413, .039, .175],
    [-.318, .581, -.034, .127], [.071, .709, .105, .147], [.33, .663, -.045, .084],
  ]
  fruit.forEach(([x, y, z, radius], i) => {
    const center = v(x, y, z)
    const r = radius * (stage === 2 ? .72 : 1)
    const base = center.clone().addScaledVector(up, .76 * r)
    m.stem(arc(branch(Math.min(1, y + .24)), base.clone().addScaledVector(up, r), base), .019, .014)
    const blush = stage === 2 || i === 4 ? '#bed17b' : pink ? '#fc98ac' : i === 2 ? '#f5984f' : '#f87750'
    const shade = stage === 2 || i === 4 ? '#649064' : pink ? '#ab366f' : i === 2 ? '#c45136' : '#a52a22'
    m.sweep(14, 26, t => {
      const h = -cos(t * PI)
      const color = mix(shade, blush, t)
      return a => {
        const ring = r * sin(t * PI) * (1 + .044 * cos(a * 6 + h) + .095 * h)
        return [radial(a, ring, r * ((.92 + .2 * sin(i)) * h - .14 * h ** 9)).add(center), color]
      }
    })
    for (let j = 0; j < 5; j++) {
      m.leaf(base, radial(PI * .4 * j + i, r * .87, r * -.054), r * .13, r * .235, '#42684d', 'point')
    }
    m.stem(arc(base, base.clone().add(v(.02, .05, .02)), base.clone().add(v(.04, .028, .029))),.009,.002,'#6c7347')
  })
}

function pumpkin(m: PlantMesh, stage: Stage, white: boolean) {
  const vine = arc(v(), v(-.34, .083, -.28), v(-.429, .417, -.097))
  m.stem(vine, .038, .023, '#586744', 10)
  for (const [angle, x, y, z, tint] of [
    [2.75, -.12, .127, -.08, '#467360'], [.36, .13, .1, -.075, '#86994d'],
    [-.62, .11, .19, -.084, '#557648'], [4.1, -.23, .295, -.15, '#94ad6c'],
    [3.6, -.205, .23, -.084, '#517265'],
  ] as const) {
    const joint = v(x, y, z)
    m.stem(arc(v(), v(x * .6, y, -.07), joint), .026, .015)
    m.leaf(joint, radial(angle, .372, .046 * sin(angle * 7)), .21, .104, tint, 'lobed')
  }
  m.blossom(v(-.425, .419, -.082), .096)
  const runner = arc(v(),v(-.33,.029,.061),v(-.466,.066,.22))
  m.stem(runner,.019,.007,'#677a4d')
  m.leaf(runner(1),v(-.064,.068,.16),.112,.04,'#598166','lobed')
  m.stem(t => runner(1).add(v(-.05 + .047 * cos(9*t),.05 + .045 * sin(9*t),t * .112)),.008,.001,'#485a3d',28)
  if (stage === 1) return
  const f = stage === 2 ? .71 : 1
  const center = v(.068, .241 * f, .055)
  const ripe = stage === 3
  const bottom = ripe ? white ? '#6c9688' : '#aa5128' : '#457258'
  const top = ripe ? white ? '#fff8d9' : '#f9bc51' : '#b4be62'
  m.sweep(26, 96, t => {
    const h = -cos(t * PI)
    const color = mix(bottom, top, t)
    return a => {
      const rib = (.5 + .5 * cos(a * 12 + .31 * h + .41 * sin(4 * a))) ** 2
      const ring = .405 * sin(t * PI) * (1 - rib * .096 - h * .092 + .027 * sin(5 * a))
      const height = .295 * h * (1 - .31 * h ** 8 - rib * .067)
      return [radial(a, ring * f, height * f).add(center), color.clone().lerp(ink, .58 * rib ** 3).lerp(paper, .21 * Math.max(0, sin(62*a + t)) ** 4)]
    }
  })
  const base = center.clone().addScaledVector(up, .202 * f)
  const end = base.clone().add(v(.134, .223, -.072).multiplyScalar(f))
  const stalk = arc(base, base.clone().add(v(-.139, .233, -.042).multiplyScalar(f)), end)
  m.stem(stalk, .058 * f, .024 * f, '#6d7048', 9, 9)
  m.oval(end, v(.024, .01, .024).multiplyScalar(f), '#c69448', stalk(1).sub(stalk(.9)))
  const fork = stalk(.5)
  m.leaf(fork, v(.333, -.05, -.088).multiplyScalar(f), .117 * f, .083 * f, '#779e5d', 'lobed')
  m.stem(t => fork.clone().add(v(-.055 - .17 * t + .04 * cos(PI * 3 * t),
    .063 * sin(PI * 3 * t) + .045 * t, .065 * t).multiplyScalar(f)), .015 * f, .004 * f, '#9da556', 26)
}

function carrot(m: PlantMesh, stage: Stage, gold: boolean) {
  const roots = [[-.242, -.102, .315, -.41], [.235, -.101, .439, .25], [-.068, .145, .502, -.157]]
  roots.forEach(([x, z, height, lean], index) => {
    const base = v(x * .57, -.045, z * .5)
    const crown = v(x, height * (stage === 1 ? .045 : stage === 2 ? .59 : 1), z)
    const radius = height * (stage === 2 ? .246 : .326)
    if (stage !== 1) {
      const dark = gold ? '#c88d29' : '#b53f27'
      const light = gold ? '#f5cf55' : '#f59448'
      m.sweep(18, 22, t => {
        const ring = radius * Math.sqrt(1 - t ** 11) * (.13 + .99 * t)
        const center = base.clone().lerp(crown, t)
        const color = mix(dark, light, t)
        return a => [center.clone().add(radial(a, ring, -lean * cos(a) * ring)), color]
      })
      for (const [t, angle] of [[.3,1.89],[.43, 1.15], [.63, 2.1], [.71,.95],[.79, 1.62]]) {
        const center = base.clone().lerp(crown, t)
        const ring = radius * (.13 + .99 * t) * Math.sqrt(1 - t ** 11)
        m.stem(s => {
          const a = angle + .68 * (s - .5)
          return center.clone().add(radial(a, ring, -lean * cos(a) * ring + .008 * s))
        }, .006, .002, dark, 5)
      }
    }
    const joint = crown.clone().addScaledVector(up, -.025)
    for (let j = 0; j < 4; j++) {
      const a = .5 * PI * j + index * .83
      const dir = radial(a, j === 0 ? .106 : .198, j === 0 ? .48 : .38 - .046 * j)
      const path = arc(joint, joint.clone().addScaledVector(up, .26), joint.clone().add(dir))
      const color = ['#9ab651', '#317356', '#6f9f55', '#4c8142'][j]
      m.stem(path, .011, .003, color, 5, 5)
      for (let k = 0; k < 7; k++) {
        const t = .30 + k * .083
        const angle = a + (k % 2 ? 1 : -1) * 1.38
        const tip = radial(angle, .189 - .089 * t, .102 - .044 * j + .014 * k)
        m.leaf(path(t), tip, .032, .037, color, 'point')
        m.leaf(path(t).addScaledVector(tip, .4).addScaledVector(up,.032), radial(angle + .52, .082, .064),
          .018, .021, color, 'point')
      }
      m.leaf(path(.78), radial(a, .067, .137), .031, .032, color, 'point')
    }
  })
}

function corn(m: PlantMesh, stage: Stage, mint: boolean) {
  const stalk = arc(v(), v(-.089, .64), v(.071, 1.095, -.01))
  m.stem(stalk, .032, .014, '#749657', 10, 9)
  for (const [t, a, length, h] of [
    [.08, .25, .44, .13], [.16, 2.61, .506, .14], [.23, 4.1, .422, .13],
    [.32, 1.36, .415, .125], [.4, 3.55, .471, .24], [.46, -.36, .51, .19],
    [.62, 3.96, .434, .256], [.7, -.52, .393, .234], [.76, 2.91, .29, .201],
  ]) {
    const tint = t < .24 ? '#3e725a' : t > .62 ? '#a8b253' : '#668957'
    m.leaf(stalk(t), radial(a, length, h * (1 + .48 * sin(a * 9))), .074, .156 + .115 * t, tint, 'blade')
  }
  const tip = stalk(1)
  for (let j = 0; j < 9; j++) {
    const dir = radial(PI * .22 * j, j ? .152 + .053 * sin(j*7) : .006, j ? .09 + .064 * cos(j) : .234)
    const tassel = arc(tip, tip.clone().addScaledVector(up,.157), tip.clone().add(dir))
    m.stem(tassel, .006, .001, '#97723f', 7)
    for (let n = 3; n <= 6; n++) {
      const seed = radial(j + n * 2.4, .014, .025)
      m.oval(tassel(n/6).add(seed), v(.008,.032,.007), n%2 ? '#d5a249' : '#b59153', seed,5,3)
    }
  }
  if (stage === 1) return
  for (const sign of [-1, 1]) {
    const axis = v(sign < 0 ? -.497 : .323, 1, .105).normalize()
    const turn = new THREE.Quaternion().setFromUnitVectors(up, axis)
    const f = (sign > 0 ? 1 : .80) * (stage === 2 ? .85 : 1)
    const bottom = v(.04 * sign, sign > 0 ? .398 : .267, .061)
    const point = (angle: number, r: number, h: number) =>
      radial(angle, r, h).multiplyScalar(f).applyQuaternion(turn).add(bottom)
    const shades = stage === 2 ? ['#c2d648', '#ebeb78', '#d3da63']
      : mint ? ['#a9d6a8', '#6db69c', '#c6e5c3'] : ['#daa139', '#ffd56a', '#f2be46']
    const center = point(0, 0, .34)
    const core = stage === 2 ? '#94b044' : mint ? '#507f73' : '#bd752e'
    m.oval(center, v(.088, .29, .088).multiplyScalar(f), core, axis, 12, 10)
    for (let row = 0; row < 9; row++) {
      const u = row / 8
      const r = .09 * f * (1 - .51 * u ** 4 - .31 * (1 - u) ** 5)
      for (let j = 0; j < 10; j++) {
        const p = point(.2 * PI * j + u * .28, r / f, .124 + .443 * u + .004 * sin(j + row))
        m.oval(p, v(r * .362, .04 * f, r * .362), shades[(j + 2 * row) % 3], axis, 6, 4)
      }
    }
    for (let j = 0; j < 5; j++) {
      const a = PI * .4 * j + .35
      const length = (stage === 2 ? .59 : .39) - .145 * sin(a)
      const d = point(a, .191, length).sub(bottom)
      m.leaf(bottom, d, .094 * f, .036, j % 2 ? '#759c54' : '#bcc970', 'blade')
    }
    for (let j = 0; j < 5; j++) {
      const a = j * 2.4
      m.stem(arc(point(a, .012, .564), point(a, .015, .685), point(a, .093, .615 + .061 * cos(a))),
        .006, .001, '#b68747', 9)
    }
  }
}

export function createPlant(crop: Crop, stage: Stage): THREE.Group {
  const m = new PlantMesh()
  const isCorn = crop === 'corn' || crop === 'jade'
  const isPumpkin = crop === 'pumpkin' || crop === 'snow'
  if (stage === 0) sprout(m, crop)
  else if (isCorn) corn(m, stage, crop === 'jade')
  else if (isPumpkin) pumpkin(m, stage, crop === 'snow')
  else if (crop === 'tomato' || crop === 'ruby') tomato(m, stage, crop === 'ruby')
  else carrot(m, stage, crop === 'gold')
  const plant = m.build([1, .56, .82, 1][stage])
  plant.name = `plant-${crop}-${stage}`
  return plant
}
