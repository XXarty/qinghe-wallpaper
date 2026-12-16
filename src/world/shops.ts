import * as T from 'three'

type P = [number, number, number]
const { sin, cos, PI } = Math
const timber = '#935f40', honey = '#c98a50', dark = '#5a4740', paper = '#fff5d1'
const ink = '#3b585d', jade = '#568880', brick = '#c95537', gold = '#f6bb5b'
const up = new T.Vector3(0, 1, 0)

// 岸上小摊以顶点色表现淡彩笔触及远处的空气感，按店铺合并图元。
class Wash {
  pos: number[] = []
  colors: number[] = []
  indices: number[] = []
  vertex(x: number, y: number, z: number, paint: T.Color, light: number) {
    const wash = sin(32 * y + 13 * z + sin(18 * x)) * .083 + cos(22 * x + 7 * y + 15 * z) * .062
    const a = (1 + wash) * light
    this.pos.push(x, y, z)
    this.colors.push(paint.r * a + .042, paint.g * a + .044, paint.b * a + .048)
  }

  geometry(g: T.BufferGeometry, p: P, paint: string, rot?: T.Quaternion) {
    if (rot) g.applyQuaternion(rot)
    const offset = this.pos.length / 3, tint = new T.Color(paint)
    const v = g.attributes.position, n = g.attributes.normal
    for (let i = 0; i < v.count; i++) {
      const light = .89 - .18 * n.getX(i) + .235 * n.getY(i) + .065 * n.getZ(i)
      this.vertex(v.getX(i) + p[0], v.getY(i) + p[1], v.getZ(i) + p[2], tint, light)
    }
    if (g.index) for (const i of g.index.array) this.indices.push(offset + i)
    g.dispose()
  }

  sheet(nx: number, ny: number, sample: (u: number, v: number) => [P, string, number]) {
    for (let y = 0; y <= ny; y++) for (let x = 0; x <= nx; x++) {
      const [xyz, color, light] = sample(x / nx, y / ny)
      const k = this.pos.length / 3
      this.vertex(...xyz, new T.Color(color), light)
      if (x && y) this.indices.push(k - nx - 2, k - nx - 1, k, k - nx - 2, k, k - 1)
    }
  }

  box(p: P, size: P, c: string) {
    this.geometry(new T.BoxGeometry(...size), p, c)
  }
  egg(p: P, size: P, c: string) {
    this.geometry(new T.SphereGeometry(1, 9, 6).scale(...size), p, c)
  }
  jar(p: P, top: number, base: number, height: number, c: string, n = 12) {
    this.geometry(new T.CylinderGeometry(top, base, height, n), p, c)
  }
  line(a: P, b: P, r: number, c: string, end = r) {
    const d = new T.Vector3(...b).sub(new T.Vector3(...a))
    const p = d.clone().multiplyScalar(.5).add(new T.Vector3(...a)).toArray()
    const cylinder = new T.CylinderGeometry(end, r, d.length(), 6)
    this.geometry(cylinder, p, c, new T.Quaternion().setFromUnitVectors(up, d.normalize()))
  }
  attach(root: T.Group, material: T.Material) {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.pos, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setIndex(this.indices)
    root.add(new T.Mesh(g, material))
  }
}

function sign(root: T.Group, label: string, x: number, y: number, z: number, w: number, h: number) {
  const flag = label === '茶'
  const canvas = document.createElement('canvas')
  canvas.width = 192
  canvas.height = flag ? 224 : 544
  const ctx = canvas.getContext('2d')!
  const texture = new T.CanvasTexture(canvas)
  texture.colorSpace = T.SRGBColorSpace
  const draw = () => {
    const { width, height } = canvas
    ctx.fillStyle = flag ? '#2d6862' : '#ffedbf'
    ctx.fillRect(0, 0, width, height)
    ctx.strokeStyle = flag ? '#ffe6a1' : '#b85535'
    ctx.lineWidth = 6
    ctx.strokeRect(9, 12, width - 18, height - 24)
    ctx.fillStyle = flag ? '#fff4cf' : '#55352b'
    ctx.font = '156px Brush, STKaiti, KaiTi, "Noto Serif CJK SC", serif'
    ctx.textBaseline = 'middle'
    ctx.textAlign = 'center'
    Array.from(label).forEach((glyph, i) => ctx.fillText(glyph, width / 2, (i + .5) * height / label.length))
    ctx.fillStyle = '#be522c'
    ctx.fillRect(width - 38, height - 44, 19, 22)
    texture.needsUpdate = true
  }
  draw()
  let disposed = false
  if (!document.fonts.check('156px Brush', label))
    void document.fonts.load('156px Brush', label).then(() => { if (!disposed) draw() }).catch(() => {})
  const material = new T.MeshBasicMaterial({ map: texture, side: T.DoubleSide })
  material.addEventListener('dispose', () => { disposed = true; texture.dispose() })
  const panel = new T.Mesh(new T.PlaneGeometry(w, h), material)
  panel.position.set(x, y, z)
  root.add(panel)
  return panel
}

function lantern(m: Wash, x: number, y: number, z: number, color: string) {
  m.line([x, y + .25, z], [x, y + .48, z], .013, dark)
  m.egg([x, y, z], [.194, .26, .193], color)
  for (const side of [-1, 1]) m.jar([x, y + .24 * side, z], .095, .095, .05, timber)
  m.line([x, y - .24, z], [x, y - .466, z], .014, brick, .036)
  m.egg([x, y - .32, z], [.04, .04, .04], gold)
}

function frame(m: Wash, w: number, z: number, h: number) {
  for (const side of [-1, 1]) {
    const x = side * w
    m.box([x, h, 0], [.1, .13, z * 2 + .39], honey)
    m.box([0, h, z * side], [w * 2 + .36, .125, .126], timber)
    for (const end of [-1, 1]) {
      const at = z * end
      m.jar([x, .122, at], .132, .155, .244, '#89887b', 8)
      m.box([x, h / 2 + .093, at], [.102, h - .12, .106], timber)
      m.line([x, h - .42, at], [x - side * .38, h, at], .046, honey)
      m.box([x, h - .16, at], [.146, .072, .144], dark)
    }
  }
}

// 蒸笼的热气用有浓淡变化的细带，更新顶点而不重新分配几何。
function steam(root: T.Group) {
  const g = new T.BufferGeometry(), n = 15
  const attr = new T.Float32BufferAttribute(new Float32Array((n + 1) * 27), 3)
  const colors: number[] = [], index: number[] = []
  for (let strand = 0; strand < 3; strand++) for (let i = 0; i <= n; i++) {
    const k = colors.length / 4
    colors.push(1, 1, 1, 0, 1, 1, .93, .7 * (1 - i / n), 1, 1, 1, 0)
    if (i) index.push(k - 3, k, k + 1, k - 3, k + 1, k - 2, k - 2, k + 1, k + 2, k - 2, k + 2, k - 1)
  }
  g.setIndex(index)
  g.setAttribute('position', attr)
  g.setAttribute('color', new T.Float32BufferAttribute(colors, 4))
  const mat = new T.MeshBasicMaterial({ transparent: true, vertexColors: true, depthWrite: false, side: T.DoubleSide })
  const vapor = new T.Mesh(g, mat)
  vapor.frustumCulled = false
  vapor.raycast = () => {}
  root.add(vapor)
  return (t: number, light: number) => {
    mat.opacity = .45 + .55 * light
    for (let j = 0; j < 3; j++) for (let i = 0; i <= n; i++) {
      const v = i / n, x = [-.98, -.73, .93][j] + (.03 + v * .106) * sin(v * 7 + j * 4 - t * 2.15)
      for (let k = 0; k < 3; k++)
        attr.setXYZ((j * (n + 1) + i) * 3 + k, x + (k - 1) * (.05 + .14 * v), (j === 2 ? 1.32 : 1.52) + v * .86, .52)
    }
    attr.needsUpdate = true
  }
}

function bao(m: Wash) {
  frame(m, 1.79, .44, 2.48)
  // 油布篷顺竹竿下垂，前端是一排弧形垂边。
  const wave = (u: number) => .031 * cos(22 * PI * u)
  m.sheet(66, 9, (u, v) => [[(u - .5) * 4.12, 3.27 - .73 * v - .17 * sin(PI * v) + wave(u),
    -1.22 + v * 2.06], '#edb567', .99 + wave(u) * 3.5])
  m.sheet(66, 4, (u, v) => [[(u - .5) * 4.12, 2.54 + wave(u) - .216 * v, .841 + v * .031],
    v < .7 ? '#d99148' : '#f6cd83', .96 + wave(u) * 3])
  for (const side of [-1, 1]) m.line([1.8 * side, 2.41, -.44], [1.8 * side, 3.19, -1.16], .036, honey)
  // 柜台在摊主前方，中央留出递餐位置。
  m.box([0, .474, .513], [3.04, .83, .421], timber)
  m.box([0, .85, .5], [3.24, .1, .5], honey)
  for (let i = -6; i <= 6; i++) m.box([.23 * i, .445, .731], [.216, .646, .037],
    i % 3 ? '#c07f43' : '#b37142')
  m.box([0, .18, .762], [3.09, .075, .04], timber)
  m.box([0, .703, .779], [.77, .397, .028], ink)
  m.box([0, .57, .794], [.76, .037, .01], paper)
  for (const [x, layers] of [[-.86, 3], [.93, 2], [.24, 1]]) {
    for (let n = 0; n < layers; n++) {
      const y = .9 + n * .185
      m.jar([x, y + .094, .48], .319, .308, .184, '#d79c55', 18)
      m.jar([x, y + .166, .48], .332, .332, .035, '#92562b', 18)
    }
    const y = .9 + layers * .185
    m.jar([x, y, .48], .316, .324, .045, '#f2cd80', 18)
    for (let k = 0; k < 5; k++) {
      const a = k * PI * .4, px = x + .195 * cos(a), pz = .48 + .195 * sin(a)
      m.egg([px, y + .063, pz], [.112, .096, .109], paper)
      m.jar([px, y + .156, pz], .019, .067, .041, '#ffeece', 6)
    }
    m.egg([x, y + .102, .48], [.13, .118, .13], '#fffbdc')
  }
  m.box([-1.678, 2.245, .868], [.724, .055, .063], dark)
  for (const x of [-1.887, -1.47]) m.line([x, 2.23, .868], [x, 2.449, .751], .017, timber)
  m.box([-1.678, .525, .868], [.661, .055, .063], timber)
  lantern(m, 1.476, 1.926, .658, brick)
}

function pavilion(m: Wash) {
  frame(m, 1.79, 1.32, 2.535)
  // 弧形筒瓦，四角略起翘。
  for (const side of [-1, 1]) {
    const surface = (u: number, v: number): P => [
      (u - .5) * (3.85 + .45 * v),
      3.61 - 1.38 * v + .39 * v * v + .217 * (2 * u - 1) ** 6 * (.47 + .53 * v),
      side * 1.72 * v,
    ]
    m.sheet(72, 10, (u, v) => [surface(u, v), '#57717b', .96 + .26 * cos(PI * 72 * u)])
    for (let i = 0; i <= 36; i++) {
      const [x, y, z] = surface(i / 36, 1)
      m.egg([x, y, z], [.06, .054, .065], '#364f54')
      if (i) m.line(surface((i - 1) / 36, 1), [x, y, z], .055, '#3d5153')
    }
    for (const u of [0, 1]) for (let i = 0; i < 8; i++)
      m.line(surface(u, i / 8), surface(u, (i + 1) / 8), .053, '#829393')
  }
  m.line([-1.99, 3.669, 0], [1.99, 3.669, 0], .087, ink)
  // 茶棚后侧卷起的竹帘和陈茶陶罐
  for (let i = 0; i < 10; i++) m.box([.12, 2.477 - i * .047, -1.295], [3.27, .042, .039],
    i % 3 ? '#cea060' : '#ad7744')
  m.box([.21, .664, -1.07], [2.66, .108, .457], honey)
  for (let i = 0; i < 5; i++) {
    const x = -.83 + .51 * i
    m.egg([x, .94, -1.07], [.201, .242, .195], i % 2 ? '#a26845' : ink)
    m.jar([x, 1.159, -1.07], .138, .128, .062, brick)
    m.box([x, .963, -.882], [.128, .13, .017], gold)
    if (!i || i === 4) m.box([x, .332, -1.071], [.096, .666, .143], dark)
  }
  for (const [x, z] of [[-.68, .553], [1.037, -.128]]) {
    m.jar([x, .754, z], .555, .525, .09, honey, 18)
    m.jar([x, .656, z], .412, .288, .11, timber)
    for (const side of [-1, 1]) {
      for (const d of [-1, 1]) m.line([x + side * .26, 0, z + d * .25], [x + side * .196, .624, z + d * .191], .045, timber)
      m.jar([x + .327 * side, .859, z + .134], .076, .049, .119, paper)
      m.jar([x + .327 * side, .92, z + .134], .063, .068, .011, honey)
      const px = x + side * .46, pz = z + .625 * side
      m.jar([px, .412, pz], .209, .205, .092, honey)
      for (const d of [-1, 1]) m.line([px + d * .139, 0, pz], [px + d * .107, .374, pz], .037, timber)
    }
    m.egg([x, .931, z], [.18, .142, .157], '#718e78')
    m.line([x - .12, .92, z], [x - .271, 1.044, z], .064, jade, .029)
    m.jar([x, 1.073, z], .062, .119, .049, jade)
  }
  // 两位茶客对坐，长衫袖口、束发与捧着的茶盏。
  for (const side of [-1, 1]) {
    const x = -.68 + side * .46, z = .553 + side * .625
    const coat = side === 1 ? '#648894' : '#bd8560', skin = '#f3bf8e'
    m.jar([x, .722, z], .165, .233, .56, coat)
    m.egg([x, 1.225, z], [.146, .191, .154], skin)
    m.egg([x + .019 * side, 1.302, z + .049 * side], [.163, .165, .158], dark)
    m.egg([x + .036 * side, 1.472, z + .076 * side], [.082, .092, .083], dark)
    for (const d of [-1, 1]) {
      const px = x + d * .11
      m.line([px, .486, z], [px - .064 * side, .368, z - .187 * side], .115, coat)
      m.line([px - .064 * side, .365, z - .187 * side], [px, .077, z - .198 * side], .083, ink)
      m.egg([px, .063, z - .237 * side], [.081, .066, .138], dark)
      m.line([x + d * .159, .967, z], [x + d * .072 - .114 * side, .896, z - .247 * side], .093, coat, .105)
      m.egg([x + d * .065 - .125 * side, .94, z - .31 * side], [.055, .074, .062], skin)
    }
    m.jar([x - side * .122, .983, z - .32 * side], .083, .056, .09, paper)
  }
  m.box([-1.736, 2.382, 1.57], [.917, .055, .071], honey)
  for (const x of [-1.96, -1.54]) m.line([x, 2.382, 1.57], [x, 2.64, 1.47], .015, dark)
  lantern(m, 1.502, 2.03, 1.461, '#ffc560')
}

export function createShops() {
  const root = new T.Group()
  const paint = new T.MeshBasicMaterial({ vertexColors: true, side: T.DoubleSide })
  function booth(id: string, x: number, z: number, make: (batch: Wash) => void) {
    const group = new T.Group(), model = new Wash()
    group.position.set(x, -.3, z)
    group.userData.action = id
    root.add(group)
    make(model)
    model.attach(group, paint)
    return group
  }
  const stall = booth('bao', -6.85, -21, bao)
  const tea = booth('teaHouse', 3.8, -22.2, pavilion)
  tea.scale.x = .974
  const banner = sign(stall, '包子铺', -1.678, 1.388, .882, .615, 1.696)
  const flag = sign(tea, '茶', -1.736, 1.918, 1.57, .777, .91)
  const rise = steam(stall)
  const evening = new T.Color(.21, .24, .325)
  const noon = new T.Color(1, .986, .936)
  function update(t: number, light: number) {
    paint.color.copy(evening).lerp(noon, light)
    banner.material.color.copy(paint.color)
    flag.material.color.copy(paint.color)
    flag.rotation.x = -.085 + .083 * sin(1.88 * t) + .04 * sin(3.7 * t)
    flag.position.z = 1.57 - .455 * sin(flag.rotation.x)
    rise(t, light)
  }
  update(0, 1)
  return { root, update }
}
