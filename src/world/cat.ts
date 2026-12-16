import * as THREE from 'three'
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js'

type Point = [number, number, number]
type Paint = (x: number, y: number, z: number) => THREE.Color
type Shape = (x: number, y: number, z: number) => Point
const color = (hex: number) => new THREE.Color(hex)
const paper = 0xfff4df, ochre = 0xd59056, slate = 0x485861, ink = 0x312e2b
const smooth = THREE.MathUtils.smoothstep

// Dye pools at the edge of a wash. Use the undeformed surface as the paper
// so the granulation follows the fur during breathing, blinking and tail flicks.
function watercolor() {
  const material = new THREE.MeshLambertMaterial({ vertexColors: true })
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 paperPoint;\n' + shader.vertexShader
      .replace('#include <begin_vertex>', '#include <begin_vertex>\n paperPoint = position;')
    shader.fragmentShader = `
      varying vec3 paperPoint;
      float pigment(vec2 p) {
        vec3 h = fract(p.xyx * vec3(.1031, .1030, .0973));
        h += dot(h, h.yzx + 33.33);
        return fract((h.x + h.y) * h.z);
      }
      float wash(vec2 p) {
        vec2 i = floor(p), f = fract(p);
        f = f*f*(3.0-2.0*f);
        return mix(mix(pigment(i), pigment(i+vec2(1,0)), f.x),
                   mix(pigment(i+vec2(0,1)), pigment(i+1.0), f.x), f.y);
      }
    ` + shader.fragmentShader.replace('#include <opaque_fragment>', `
      vec2 p = paperPoint.xy + paperPoint.z * vec2(.59, -.71);
      float pool = wash(p * 16.0);
      float fleck = wash(p * vec2(106., 71.) + 3.0 * pool);
      float grain = wash(p * vec2(48., 34.) + fleck);
      float tint = dot(diffuseColor.rgb, vec3(.3,.6,.1));
      float pigmentLoad = (pool-.5)*.18 + (grain-.5)*.29 + (fleck-.5)*.16;
      float lightEdge = abs(dot(normalize(vViewPosition), normal));
      float rim = 1.0 - smoothstep(.025, .32 + .12*grain, lightEdge);
      outgoingLight = min(outgoingLight, diffuseColor.rgb*1.12);
      outgoingLight *= 1.0 + pigmentLoad * (1.0-.48*tint);
      outgoingLight += vec3(.026,.036,.042) * (1.0-tint) * smoothstep(.49,.91,grain);
      outgoingLight *= mix(vec3(1), vec3(.47,.56,.62), rim*(.72+.28*fleck));
      #include <opaque_fragment>
    `)
  }
  return material
}

function ellipsoid(center: Point, size: Point, paint: number | Paint, res = 20, form?: Shape) {
  const g = new THREE.SphereGeometry(1, res, Math.max(8, Math.round(res * .64)))
  const verts = g.getAttribute('position')
  const colors = new Float32Array(verts.count * 3)
  for (let i = 0; i < verts.count; i++) {
    const x = verts.getX(i), y = verts.getY(i), z = verts.getZ(i)
    const shade = typeof paint === 'number' ? color(paint) : paint(x, y, z)
    shade.toArray(colors, i * 3)
    if (form) verts.setXYZ(i, ...form(x, y, z))
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  if (form) g.computeVertexNormals()
  return g.scale(...size).translate(...center)
}

// Taper individual ink strokes and the tail along their own arc length.
function stroke(points: Point[], width: (t:number) => number, paint: number | Paint, steps = 14, sides = 6) {
  const curve = new THREE.CatmullRomCurve3(points.map(p => new THREE.Vector3(...p)))
  const g = new THREE.TubeGeometry(curve, steps, 1, sides)
  const verts = g.getAttribute('position')
  const colors = new Float32Array(verts.count * 3)
  const v = new THREE.Vector3()
  for (let i = 0; i <= steps; i++) {
    const t = i / steps, p = curve.getPointAt(t)
    for (let j = 0; j <= sides; j++) {
      const k = i * (sides + 1) + j
      v.fromBufferAttribute(verts, k).sub(p).multiplyScalar(width(t)).add(p)
      verts.setXYZ(k, v.x, v.y, v.z)
      const shade = typeof paint === 'number' ? color(paint) : paint(t, v.y, v.z)
      shade.toArray(colors, k * 3)
    }
  }
  g.setAttribute('color', new THREE.BufferAttribute(colors, 3))
  g.computeVertexNormals()
  return g
}

function bleed(x:number, y:number, z:number) {
  return .048*Math.sin(13*x + 7*y + 4*z) + .031*Math.sin(24*y - 18*x + z) + .017*Math.cos(47*x + 16*z)
}

function patch(base:THREE.Color, tint:number, edge:number) {
  return base.lerp(color(tint), smooth(edge, -.1, .14))
    .multiplyScalar(1 - .18 * Math.exp(-((edge - .12)**2)/.006))
}

function ear(side: number) {
  return ellipsoid([0,0,0], [1,1,1], (x,y,z) => {
    const t = .5*y + .5
    const inset = z + .2*t - .1*side*x + .5*bleed(x,y,z)
    return color(side < 0 ? ochre : slate)
      .lerp(color(paper), smooth(inset, .55, .76))
      .lerp(color(0xc27466).lerp(color(0xffc3a2), t), smooth(inset,.76,.91))
  }, 38, (x,y,z) => {
    const t = (1+y)*.5
    return [x*(.213-.186*t) + side*(.172*t-.036), y*.159+.069,
      z*(.124-.105*t) - t*.051 + .018*x*side]
  })
}

function coat(x:number, y:number, z:number) {
  const w = bleed(x,y,z)
  const fur = color(paper).lerp(color(0xb2b5ac), .45*smooth(-y, .25, .92))
  const saddle = y + .24 - (x-.46)**2*.85 + w
  patch(fur, ochre, saddle)
  patch(fur, slate, .33 + w - (x-.11)**2*2.4 + y*.25 - .35*z)
  patch(fur, slate, x-.71 - .21*y + w)
  const stripe = Math.cos(27*x + 3.5*y + 4*w)
  return fur.multiplyScalar(1-.26 * smooth(stripe,.59,1)*smooth(saddle,.08,.48))
}

function face(x:number, y:number, z:number) {
  const w = bleed(x,y,z)
  const fur = color(paper).lerp(color(0xc0bfad), .3*smooth(-y,.2,.92))
  const split = Math.abs(x + .067 + .045*Math.sin(8*y))
  const cap = y + split*.76 - .7 + w
  patch(fur, x < -.07 ? ochre : slate, Math.min(cap, split-.18+.13*y))
  if (z > 0) {
    const cheek = ((Math.abs(x)-.575)/.24)**2 + ((y+.2)/.16)**2
    fur.lerp(color(0xec9277), .64*Math.exp(-cheek))
  }
  return fur
}

function tailShape(swing:number, lift:number) {
  return stroke([
    [.374,.19,-.2], [.56,.116,-.101], [.584,.1,.1], [.471,.098,.29],
    [.275,.095+.2*lift,.382], [.125,.09+.55*lift,.423+.33*swing],
    [.049+.26*lift,.123+lift,.48+swing],
  ], t => (.103 - .021*t) * Math.sqrt(1 - Math.max(0,(t-.89)/.11)**2 + 1e-6),
  (t,y,z) => {
    const f = t+.009*Math.sin(y*54 + z*38)
    const fur = color(slate).lerp(color(0x929897), smooth(f,.25,.79))
    patch(fur, ochre, (f-.45)*4)
    patch(fur, paper, (f-.819)*4)
    return fur.multiplyScalar(1 - .32*smooth(Math.cos(29*f),.31,1)*(1-smooth(t,.76,.83)))
  }, 52, 16)
}

export function createCat() {
  const root = new THREE.Group()
  root.name = '三花'
  root.userData.action = 'cat'
  const fur = watercolor()
  function part(parent:THREE.Group, shapes:THREE.BufferGeometry[]) {
    const mesh = new THREE.Mesh(shapes.length === 1 ? shapes[0] : mergeGeometries(shapes), fur)
    mesh.castShadow = mesh.receiveShadow = true
    parent.add(mesh)
    return mesh
  }

  // Low, side-lying pose. The chin rests on the near paw while the other
  // foreleg reaches diagonally across the sill.
  const body = part(root, [
    ellipsoid([.078,.244,-.058], [.51,.297,.339], coat, 78,
      (x,y,z) => [x, Math.max(-.82,y*(1+.177*x)+.112*x), z*(1+.13*x-.12*y)-.113*x]),
    ellipsoid([.323,.165,.069], [.225,.2,.183], coat, 40,
      (x,y,z) => [x,Math.max(-.8,y),z]),
    ellipsoid([-.207,.199,.063], [.285,.225,.239], paper, 28,
      (x,y,z) => [x,Math.max(-.88,y),z]),
  ])
  const paws:THREE.BufferGeometry[] = []
  for (const side of [-1,1]) {
    const x = side < 0 ? -.487 : -.198
    const z = side < 0 ? .31 : .287
    paws.push(ellipsoid([x,.084,z],[.121,.109,.215],(u,v,w) =>
      color(paper).lerp(color(0xb2aba3), .43*smooth(-w,.03,.9)), 30,
      (u,v,w) => [u*(1+.145*w)+w*side*.5, Math.max(-.76,v-.118*w),w]))
    for (let i=-1; i<=1; i++) {
      paws.push(ellipsoid([x+.039*side+i*.047,.057,z+.156-.012*i*i],
        [.046,.054,.066],paper,14))
    }
  }
  paws.push(
    stroke([[-.392,.237,-.088],[-.219,.195,.261],[-.084,.189,.302],[.006,.254,.22]],
      () => .019,0xac4835),
    ellipsoid([-.074,.15,.31],[.044,.049,.046],0x6d9a8b),
    stroke([[-.116,.151,.329],[-.073,.143,.353],[-.036,.151,.331]], () => .008,0xe9b468),
    ellipsoid([-.079,.133,.354],[.008,.01,.006],ink,10)
  )
  const toes = part(root,paws)

  const tailGeometry = tailShape(0,0)
  const poses = [tailShape(.036,.029),tailShape(-.041,.167)]
  for (const key of ['position','normal'] as const) {
    tailGeometry.morphAttributes[key] = poses.map(g=>g.getAttribute(key) as THREE.BufferAttribute)
  }
  const tail = part(root,[tailGeometry])
  const head = new THREE.Group()
  root.add(head)
  const breadth = (y:number) => 1 - y*.09 + .055*Math.exp(-((y+.27)**2)/.11)
  const skin = (x:number,y:number) => {
    const ny = y/.281, nx = x/(.34*breadth(ny))
    return .302*Math.sqrt(Math.max(0,1-nx*nx-ny*ny))
  }
  const faceParts:THREE.BufferGeometry[] = [
    ellipsoid([0,0,0],[.34,.281,.302], face, 86, (x,y,z) => [x*breadth(y),y,z]),
    ellipsoid([0,-.051,.301],[.027,.017,.012],0xa2524a,18,(x,y,z)=>[x*(1+.5*y),y,z]),
    stroke([[0,-.057,.3],[0,-.073,.297],[0,-.08,.293]],()=>.004,ink)
  ]
  const eyes:THREE.BufferGeometry[] = [], shut:THREE.BufferGeometry[] = []
  const ears = [-1,1].map(side => {
    const e = part(head, [ear(side)])
    e.position.set(side*.19,.143,-.045)
    e.rotation.y = side*.28
    const cheek = (x:number,y:number,dz=.003):Point => [x*side,y,skin(x,y)+dz]
    const eye = (x:number,y:number,w:number,h:number,depth:number,tint:number) =>
      ellipsoid([0,0,0],[1,1,1],tint,18,(u,v,z) => {
        const px=side*.141+x+w*u, py=y+h*v+.04*side*w*u
        return [px,py,skin(px,py)+depth+z*.0045]
      })
    eyes.push(
      eye(0,0,.049,.048,.002,ink),
      eye(0,-.007,.043,.039,.005,0x96764b),
      eye(0,.006,.036,.039,.009,0x272629),
      eye(-.014,.021,.013,.011,.014,0xfffcf3),
      eye(.019,-.012,.005,.005,.015,0xffdf9c)
    )
    const brush = (t:number) => .002+.006*Math.sin(Math.PI*t)
    shut.push(stroke([cheek(.084,-.009),cheek(.138,.011),cheek(.201,-.01)],brush,ink))
    faceParts.push(stroke([cheek(0,-.078),cheek(.028,-.092),cheek(.063,-.072)],
      t=>.005-.003*t, ink))
    for (let i=0;i<3;i++) {
      const base = -.062-.023*i
      faceParts.push(stroke([
        cheek(.15,base), [side*.284,base+.008-.015*i,.23],
        [side*(.438-.026*i),base+.042-.039*i,.171]
      ],t => .0038*(1-.92*t),0x735849))
    }
    return e
  })
  part(head,faceParts)
  const openEyes = part(head,eyes), closedEyes = part(head,shut)

  let now=0, lastPet=-10, holdUntil=-10, startPose=0, happy=0
  function update(seconds:number) {
    now=seconds
    happy = THREE.MathUtils.lerp(startPose,1,smooth(now-lastPet,0,.25))*(1-smooth(now-holdUntil,0,1.02))
    const breath = Math.sin(seconds*1.91)
    const nuzzle = Math.sin((now-lastPet)*5.6)*happy
    body.scale.y = 1+breath*.029
    toes.scale.y = 1+.072*nuzzle
    head.position.set(-.287+.043*nuzzle,.39+breath*.007+happy*.096,.159+.011*happy)
    head.rotation.set(-.202-.22*happy,-.282+.053*Math.cos(.46*seconds)+nuzzle*.104,
      .155+.024*breath+.247*nuzzle,'YXZ')
    const blink=(seconds+.25*Math.sin(seconds*.8))%5.9
    const close=Math.max(happy*1.7,1-Math.abs(blink-3.5)*5.7,1-Math.abs(blink-4.06)*8.2)
    openEyes.scale.y=Math.max(.04,1-close)
    openEyes.visible=close<.78
    closedEyes.visible=!openEyes.visible
    ears.forEach((e,i)=>{
      const turn=(seconds+i*2.51)%7
      const flick=Math.sin(turn*17)*(1-smooth(turn,0,.55))
      e.rotation.z=(i===0?1:-1)*(.152*flick+.31*happy+.059*nuzzle)
    })
    const weights=tail.morphTargetInfluences!
    weights[0]=(1-happy)*(.5+.5*Math.sin(seconds*1.24))
    weights[1]=happy*.78+nuzzle*.2
  }
  function pet() {
    startPose=happy
    lastPet=now
    holdUntil=now+1.17
  }
  update(0)
  return {root,update,pet}
}
