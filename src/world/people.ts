import * as T from 'three'

type Role = 'porter' | 'neighbor' | 'guest' | 'seller'
type XYZ = [number, number, number]
type Ring = [height: number, halfWidth: number, depth: number, color: number]
const { PI, sin, cos, abs, min, max } = Math
const ease = T.MathUtils.smoothstep
const v = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z)
const skin = 0xe8b18b, hair = 0x362f35, cream = 0xffefd0, belt = 0x6d4939

// Rigid weights on cloth panels keep the silhouette legible at the far bank.
// The entire articulated figure shares one material and a single draw call.
class Figure {
  bones: T.Bone[] = []
  positions: number[] = []
  colors: number[] = []
  indices: number[] = []
  ids: number[] = []
  weights: number[] = []
  bone(parent: T.Bone | null, x = 0, y = 0, z = 0) {
    const b = new T.Bone()
    parent?.add(b)
    b.position.set(x, y, z)
    b.updateWorldMatrix(true, false)
    this.bones.push(b)
    return b
  }
  form(bone: T.Bone, origin: XYZ, rows: Ring[], n = 10, rotation?: T.Quaternion) {
    const offset = v(...origin)
    const index = this.bones.indexOf(bone)
    let row = this.positions.length / 3
    rows.forEach(([y, rx, rz, shade], j) => {
      for (let i = 0; i < n; i++) {
        const angle = i * 2 * PI / n
        const p = v(rx * cos(angle), y, rz * sin(angle))
        if (rotation) p.applyQuaternion(rotation)
        p.add(offset).applyMatrix4(bone.matrixWorld)
        this.positions.push(p.x, p.y, p.z)
        // Broken washes around folds, with cooler color near the lower hem.
        const k = .81 + .19 * j / (rows.length - 1) + .073 * sin(i * 17 + 2 * j)
        const c = new T.Color(shade).multiplyScalar(k)
        this.colors.push(c.r, c.g, c.b + .009)
        this.ids.push(index, 0, 0, 0)
        this.weights.push(1, 0, 0, 0)
        const a = row + i, b = row + (i + 1) % n
        if (j) this.indices.push(a - n, a, b - n, b - n, a, b)
        if (i > 0 && i < n - 1) {
          if (!j) this.indices.push(row, a, b)
          if (j === rows.length - 1) this.indices.push(row, b, a)
        }
      }
      row += n
    })
  }
  oval(bone: T.Bone, p: XYZ, [x, y, z]: XYZ, shade: number, n = 8) {
    this.form(bone, p, [
      [-.97 * y, .27 * x, .27 * z, shade], [-.48 * y, .88 * x, .88 * z, shade],
      [0, x, z, shade], [.48 * y, .88 * x, .88 * z, shade], [.97 * y, .27 * x, .27 * z, shade],
    ], n)
  }
  line(bone: T.Bone, from: XYZ, to: XYZ, r: number, shade: number) {
    const dir = v(...to).sub(v(...from))
    const d = dir.length()
    const q = new T.Quaternion().setFromUnitVectors(v(0, 1), dir.normalize())
    this.form(bone, from, [[0, r, r, shade], [d, r, r, shade]], 6, q)
  }
  mesh() {
    const g = new T.BufferGeometry()
    g.setAttribute('position', new T.Float32BufferAttribute(this.positions, 3))
    g.setAttribute('color', new T.Float32BufferAttribute(this.colors, 3))
    g.setAttribute('skinIndex', new T.Uint16BufferAttribute(this.ids, 4))
    g.setAttribute('skinWeight', new T.Float32BufferAttribute(this.weights, 4))
    g.setIndex(this.indices)
    g.computeVertexNormals()
    const mesh = new T.SkinnedMesh(g, new T.MeshLambertMaterial({ vertexColors: true }))
    const skeleton = new T.Skeleton(this.bones)
    g.addEventListener('dispose', () => skeleton.dispose())
    mesh.add(this.bones[0])
    mesh.bind(skeleton)
    mesh.boundingSphere = new T.Sphere(v(0, .9), 1.6)
    return mesh
  }
}

function head(f: Figure, joint: T.Bone, role: Role) {
  f.form(joint, [0, 0, 0], [
    [-.04, .056, .061, skin], [.046, .058, .061, skin], [.056, .074, .085, skin],
    [.102, .09, .103, skin], [.2, .096, .099, skin], [.255, .058, .07, hair],
  ], 12)
  f.oval(joint, [0, .122, .1], [.016, .02, .022], 0xe8a177)
  f.line(joint, [-.021, .087, .099], [.021, .087, .099], .005, 0xaa5645)
  f.oval(joint, [0, .164, -.047], [.106, .126, .099], hair, 12)
  f.oval(joint, [0, .213, 0], [.105, .081, .113], hair, 12)
  for (const side of [-1, 1]) {
    f.oval(joint, [side * .093, .124, .003], [.019, .027, .017], skin)
    f.oval(joint, [side * .04, .14, .096], [.009, .012, .007], hair, 6)
    f.line(joint, [side * .021, .161, .099], [side * .061, .164, .077], .006, hair)
  }
  if (role === 'porter') {
    f.form(joint, [0, 0, 0], [
      [.196, .36, .36, 0x925930], [.214, .364, .364, 0xb08042],
      [.225, .344, .344, 0xe0b771], [.35, .07, .07, 0xf8d296], [.357, .054, .054, 0xbf894b],
    ], 18)
    for (let i = 0; i < 10; i++) {
      const a = i * .2 * PI
      f.line(joint, [.067 * cos(a), .35, .067 * sin(a)], [.35 * cos(a), .22, .35 * sin(a)], .005, 0xc69358)
    }
    for (const side of [-1, 1]) f.line(joint, [side * .15, .205, .014], [0, .026, .086], .008, belt)
  } else if (role === 'seller') {
    f.form(joint, [0, 0, -.013], [
      [.171, .12, .138, 0xe6debe], [.224, .124, .141, cream], [.284, .096, .108, cream],
      [.297, .065, .067, 0xe6d3ab],
    ])
    f.line(joint, [0, .214, -.131], [.037, .122, -.171], .024, cream)
    f.oval(joint, [0, .099, .1], [.046, .011, .007], hair)
  } else {
    const lady = role === 'neighbor'
    f.oval(joint, [0, lady ? .217 : .303, lady ? -.138 : -.032],
      lady ? [.098, .09, .091] : [.069, .059, .071], hair)
    if (lady) {
      f.line(joint, [-.123, .219, -.16], [.15, .256, -.122], .01, 0xdca255)
      for (const side of [-1, 1]) {
        f.oval(joint, [side * .088, .23, -.142], [.034, .035, .032], 0xe57574)
        f.oval(joint, [side * .102, .235, -.138], [.013, .017, .018], 0xffcab0)
      }
    } else f.line(joint, [-.104, .288, -.044], [.104, .308, -.03], .01, 0xbf9761)
  }
}

function basket(f: Figure, joint: T.Bone, height: number, radius: number, flowers: boolean) {
  const r = radius
  f.form(joint, [0, 0, 0], [
    [-height, r * .72, r * .72, 0x956035], [-height + .024, r * .76, r * .76, 0xb47a3d],
    [-height * .58, r * .87, r * .87, 0xe9b765], [-height * .53, r * .88, r * .88, 0x9e632e],
    [-.042, r * .97, r * .97, 0xe3b463], [-.035, r * 1.04, r * 1.04, 0x936337],
    [0, r * 1.04, r * 1.04, 0xc3844b],
  ], 12)
  for (let j = 0; j < 9; j++) {
    const a = j * 2.4
    const x = .64 * r * cos(a), z = .64 * r * sin(a)
    f.oval(joint, [x, .006, z], [.064, .077, .054], j % 2 ? 0x89ae43 : 0x568444, 6)
    if (flowers && j % 2) f.oval(joint, [x, .082, z], [.047, .034, .042], j % 3 ? 0xf3bb60 : 0xffe8cb, 6)
  }
}

function yoke(f: Figure, chest: T.Bone) {
  f.line(chest, [.155, .585, -.83], [.155, .61, 0], .024, 0xb58945)
  f.line(chest, [.155, .61, 0], [.155, .585, .83], .024, 0xb58945)
  return [-1, 1].map(side => {
    const pivot = f.bone(chest, .155, .585, side * .768)
    for (const dx of [-.179, .179]) for (const dz of [-.112, .112]) {
      f.line(pivot, [0, -.001, 0], [dx, -.654, dz], .008, belt)
    }
    basket(f, f.bone(pivot, 0, -.65, 0), .337, .213, side === 1)
    return pivot
  })
}

function person(role: Role) {
  const f = new Figure()
  const lady = role === 'neighbor', porter = role === 'porter', seller = role === 'seller'
  const coat = lady ? 0xdf8c7c : porter ? 0x436884 : seller ? 0x687d80 : 0x6b9276
  const pants = lady ? 0x6d9692 : porter ? 0x3d485d : 0x405456
  const trim = lady ? 0xf8d2b6 : porter ? 0xb7d3ce : cream
  // The seller stands a handspan back from the lip of the steamer counter.
  const pelvis = f.bone(null, 0, .864, seller ? -.115 : 0)
  const chest = f.bone(pelvis)
  const neck = f.bone(chest, 0, .577)
  head(f, neck, role)
  f.form(chest, [0, 0, 0], [
    [porter ? -.102 : .048, porter ? .229 : .163, porter ? .211 : .123, trim],
    [porter ? -.076 : .075, porter ? .22 : .161, porter ? .204 : .121, coat], [.105, .154, .124, coat],
    [.347, .182, .137, coat], [.49, .208, .128, coat], [.547, .157, .103, coat],
    [.579, .076, .068, trim],
  ], 12)
  f.line(chest, [.058, .563, .066], [0, .473, .132], .029, trim)
  f.line(chest, [-.054, .566, .069], [0, .467, .139], .028, trim)
  f.line(chest, [0, .473, .139], [.107, .305, .114], .025, trim)
  f.line(chest, [.107, .305, .114], [.132, .17, .079], .016, trim)
  f.form(chest, [0, 0, 0], [[.109, .167, .138, belt], [.18, .169, .137, lady ? 0xbb5559 : belt]])
  if (lady || seller || role === 'guest') {
    const shade = seller ? 0xe5d7b6 : lady ? pants : coat
    f.oval(pelvis, [0, .096, 0], [.147, .115, .122], belt)
    const hem = lady ? -.598 : seller ? -.27 : -.163
    f.form(pelvis, [0, 0, 0], [
      [hem, .266, lady ? .29 : .244, trim], [hem + .029, .268, lady ? .29 : .241, shade],
      [-.083, .23, .202, shade], [.104, .172, .146, shade],
    ], 14)
    if (seller) f.form(chest, [0, 0, .131], [[.082, .152, .043, shade], [.389, .109, .027, cream]])
  }

  const limbs = [-1, 1].map(side => {
    const thigh = f.bone(pelvis, side * .098)
    const shin = f.bone(thigh, 0, -.414)
    const foot = f.bone(shin, 0, -.414)
    if (!lady) f.form(thigh, [0, 0, 0], [
      [-.455, .082, .086, pants], [-.256, .091, .088, pants], [-.045, .079, .077, pants],
    ])
    f.form(shin, [0, 0, 0], [
      [-.428, .056, .056, trim], [-.275, .062, .065, trim], [-.264, .082, .086, lady ? trim : pants],
      [lady ? -.225 : -.197, .077, .078, lady ? trim : pants],
      [lady ? -.21 : .037, .072, .077, pants],
    ])
    f.form(foot, [0, 0, .047], [
      [-.077, .063, .133, 0xcdbf9d], [-.055, .068, .136, hair], [-.024, .07, .131, hair],
      [.024, .06, .073, hair],
    ])
    const arm = f.bone(chest, side * .204, .48)
    const fore = f.bone(arm, 0, -.286)
    const hand = f.bone(fore, 0, -.255)
    f.form(arm, [0, 0, 0], [
      [-.344, .085, .089, coat], [-.112, .084, .099, coat], [.02, .078, .091, coat],
      [.059, .048, .06, coat],
    ])
    f.form(fore, [0, 0, 0], [
      [-.244, .075, .078, trim], [-.206, .085, .09, trim], [-.196, .082, .09, coat],
      [-.07, .086, .094, coat], [.05, .073, .084, coat],
    ])
    f.oval(hand, [0, -.039, 0], [.041, .07, .049], skin)
    if (seller && side === -1) f.oval(hand, [0, -.076, .047], [.081, .073, .076], cream)
    if (lady && side === 1) {
      const grip = f.bone(hand, .058, -.282, 0)
      basket(f, grip, .191, .171, true)
      for (const sign of [-1, 1]) {
        f.line(grip, [0, .242, 0], [0, .185, sign * .121], .015, 0xba8041)
        f.line(grip, [0, .185, sign * .121], [0, 0, sign * .163], .014, 0xba8041)
      }
    }
    return { side, thigh, shin, foot, arm, fore, hand }
  })
  const loads = porter ? yoke(f, chest) : []
  const mesh = f.mesh()
  if (lady) mesh.scale.setScalar(.944)
  else mesh.scale.setScalar(seller ? .977 : .966)
  function pose(t: number, distance: number, walking: number, look: number) {
    const step = (lady ? .421 : porter ? .517 : .496) / mesh.scale.y
    const phase = distance / (step * mesh.scale.y * 2)
    const cycle = 2 * PI * phase
    const breath = sin(2 * t)
    const serve = seller ? Math.pow(.5 - .5 * cos(t * 1.57), 3) : 0
    pelvis.position.y = .899 - walking * (.021 + .026 * cos(cycle) ** 2)
    chest.rotation.set(.023 + .015 * breath + .215 * serve, .072 * walking * sin(cycle) + .21 * look,
      .025 * walking * sin(cycle))
    chest.position.y = .005 * breath
    neck.rotation.set(.036 + serve * .24 + .035 * sin(t * 1.69), .145 * sin(t * .61) + .34 * look, .02 * breath)
    for (const { side, thigh, shin, foot, arm, fore, hand } of limbs) {
      // Solve each leg from the ankle target. During stance the planted foot travels
      // backwards in local space by the same distance the walker travels forwards.
      const u = (phase + (side < 0 ? .5 : 0)) % 1
      const swing = max(0, 2 * u - 1)
      const dz = walking * step * (u < .5 ? .5 - 2 * u : -.5 * cos(swing * PI))
      const lift = walking * .076 * sin(PI * swing)
      const h = pelvis.position.y - .077 - lift
      const tilt = Math.atan2(dz, h)
      const bend = Math.acos(min(1, Math.hypot(h, dz) / .828))
      thigh.rotation.x = -tilt - bend
      shin.rotation.x = 2 * bend
      foot.rotation.x = tilt - bend + .227 * sin(2 * PI * swing) * walking
      const sway = walking * .355 * cos(u * 2 * PI)
      arm.rotation.set(sway - .041, 0, side * .143)
      fore.rotation.x = -.23 - .11 * walking
      if (porter && side === 1) {
        arm.rotation.set(-.802, 0, -.086)
        fore.rotation.x = -1.745
      } else if (lady && side === 1) {
        arm.rotation.set(.187 + sway * .23, 0, .196)
        fore.rotation.x = -.896
        hand.rotation.x = .707 + .035 * sin(t * 3)
      } else if (seller && side === -1) {
        arm.rotation.set(-.59 - .65 * serve, 0, side * .19)
        fore.rotation.x = -1.12 + .48 * serve
      } else if (seller) {
        arm.rotation.set(.68 + .07 * breath, 0, .22)
        fore.rotation.x = -1.77
      }
    }
    for (const load of loads) load.rotation.x = -.025 + .09 * walking * sin(cycle * 2 - .49)
  }
  return { mesh, pose }
}

// A travel segment eases into and out of a constant walking speed. Integrating
// that ramp gives distance, so footfall timing does not depend on frame rate.
function route(stops: number[], pace: number) {
  const ramp = .56
  const segments = stops.map((x, i) => {
    const end = stops[(i + 1) % stops.length]
    const sign = Math.sign(end - x)
    const distance = abs(end - x)
    const next = Math.sign(stops[(i + 2) % stops.length] - end)
    const shop = next === sign
    return { x, sign, distance, shop, travel: distance / pace + ramp, pause: shop ? 4.2 : 1.48 }
  })
  const period = segments.reduce((sum, s) => sum + s.travel + s.pause, 0)
  const integral = (t: number) => {
    const u = t / ramp
    return t < ramp ? ramp * (u ** 3 - .5 * u ** 4) : t - ramp / 2
  }
  return (t: number) => {
    let now = t % period
    for (const s of segments) {
      if (now > s.travel + s.pause) {
        now -= s.travel + s.pause
        continue
      }
      const stop = now - s.travel
      const d = stop > 0 ? s.distance
        : now < s.travel / 2 ? pace * integral(now) : s.distance - pace * integral(-stop)
      const walk = ease(min(now, -stop), 0, ramp)
      const shopping = s.shop ? ease(stop, 0, .69) * ease(s.pause - stop, 0, .69) : 0
      const turn = s.shop ? .5 + .5 * shopping : .5 - ease(stop, .06, s.pause - .06)
      return { x: s.x + s.sign * d, heading: s.sign * PI * turn, d, walk, shopping }
    }
    throw new Error('Invalid walk period')
  }
}

function contactShadow() {
  const geometry = new T.CircleGeometry(1, 20).rotateX(-PI / 2)
  const rgba = new Float32Array(geometry.attributes.position.count * 4)
  rgba[3] = .54
  geometry.setAttribute('color', new T.BufferAttribute(rgba, 4))
  const shadow = new T.Mesh(geometry, new T.MeshBasicMaterial({
    transparent: true, vertexColors: true, depthWrite: false,
  }))
  shadow.scale.set(.34, 1, .52)
  return shadow
}

export function createPeople() {
  const root = new T.Group()
  root.name = '沿河街市'
  function resident(role: Role, z: number, firstLight: number, offset: number, path?: ReturnType<typeof route>) {
    const { mesh, pose } = person(role)
    const shadow = contactShadow()
    root.add(mesh, shadow)
    mesh.name = role
    return (t: number, light: number, along: boolean) => {
      const alpha = ease(light, firstLight, firstLight + .14)
      mesh.visible = shadow.visible = alpha > .001
      if (!mesh.visible) return
      if (mesh.material.transparent !== (alpha < 1)) {
        mesh.material.transparent = alpha < 1
        mesh.material.needsUpdate = true
      }
      mesh.material.opacity = shadow.material.opacity = alpha
      const local = t + offset
      const at = path?.(local)
      const x = at?.x ?? (along ? 2 : -6.85)
      // Let the long pole clear the canal edge while its carrier turns.
      const lane = along && role==='seller' ? -16.55 : role === 'porter' ? z - .52 * ease(abs(x + 4.93), 8.34, 9.67) : z
      mesh.position.set(x, -.3, lane)
      mesh.rotation.y = at?.heading ?? .075 * sin(t * .93)
      shadow.position.set(x + .045, -.289, lane + .02)
      shadow.rotation.y = mesh.rotation.y
      pose(local, at?.d ?? 0, at?.walk ?? 0, at?.shopping ?? .45 * sin(t * .89))
    }
  }
  const street = [
    resident('porter', -17.37, .52, 5.38, route([-14.6, 4.74], .91)),
    resident('neighbor', -18.46, .23, 2.81, route([3.06, -12.74], .812)),
    resident('guest', -19.5, .39, 13.88, route([-14.33, -6.85, 4.29, -6.85], 1.16)),
    resident('seller', -20.97, .1, 0),
  ]
  function update(t: number, light: number, along=false) {
    for (const step of street) step(t, light, along)
  }
  update(0, 1)
  return { root, update }
}
