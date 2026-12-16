import * as T from 'three'
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js'
import { createStudy } from './study'

// Group the timber and fretwork by finish. The camera faces the -Z axis.
export function createHouse(wood: T.Texture,paper:T.Texture,landscape:T.Texture) {
  const root = new T.Group()
  const study = createStudy()
  root.add(study.root)
  const timber = new T.MeshStandardMaterial({ map: wood, color: 0xffefdb, roughness: .76 })
  const highlight = new T.MeshStandardMaterial({ map: wood, color: 0xfff8ee, roughness: .64 })
  const brass = new T.MeshStandardMaterial({ color: 0xc98b44, roughness: .39, metalness: .27 })
  const red = new T.MeshStandardMaterial({ color: 0xab3521, roughness: .85 })
  const parts = new Map<T.Material,T.BufferGeometry[]>()
  function plank(x:number,y:number,z:number,w:number,h:number,d:number,mat:T.Material=timber) {
    const g = new T.BoxGeometry(w,h,d)
    if(h>w) {
      const uv = g.attributes.uv
      for(let i=0;i<uv.count;i++) uv.setXY(i,uv.getY(i),uv.getX(i))
    }
    g.translate(x,y,z)
    if(!parts.has(mat)) parts.set(mat,[])
    parts.get(mat)!.push(g)
  }
  const lime = new T.MeshLambertMaterial({map:paper,color:0xfff4d7})
  const rail = new T.MeshLambertMaterial({map:wood,color:0xb99b8d})
  const indigo = new T.MeshLambertMaterial({map:paper,color:0x657d87})
  const rice = new T.MeshLambertMaterial({map:paper,color:0xf0d7aa})
  const celadon=new T.MeshLambertMaterial({map:paper,color:0x91b8a6})
  plank(0,-.14,.44,13,.28,4.42,highlight)
  plank(0,-.31,2.6,13,.089,.15,rail)
  plank(0,-1.08,2.47,13,1.47,.25)
  plank(0,.078,-1.49,21,.18,.53)
  plank(0,.166,-1.49,21,.045,.57,highlight)
  plank(0,5.67,-1.52,24,3.74,.32,lime)
  plank(0,3.98,-1.49,23,.39,.39,timber)
  plank(0,3.76,-1.49,22,.084,.46,rail)
  plank(0,4.22,-1.49,24,.11,.4,highlight)
  for(const side of [-1,1]){
    const edge=3.51*side
    plank(edge,1.98,-1.48,.167,3.67,.24)
    plank(edge-.091*side,1.98,-1.38,.035,3.74,.068,rail)
    plank(edge+.89*side,1.98,-1.49,.145,3.74,.25)
    plank(edge+4.03*side,1.98,-1.64,6.28,3.8,.18,lime)
    const mid=edge+.45*side
    for(const d of [-1,1]){
      plank(mid+.205*d,1.965,-1.5,.043,3.57,.081)
      for(let i=0;i<4;i++){
        const y=.61+.89*i
        plank(mid,y+.204*d,-1.5,.74,.039,.074)
        plank(mid+.284*d,y+.11*d,-1.5,.163,.038,.07)
        plank(mid+.117*d,y-.311*d,-1.5,.04,.218,.07)
      }
    }
    plank(5.98*side,1.94,-1.49,.23,4.04,.35,rail)
    plank(7.27*side,2.75,0,2.53,7.1,6.5,lime)
  }
  // A hanging silk scroll and a narrow bookcase frame the open casement.
  plank(-5.14,2.07,-1.405,1.07,2.77,.052,celadon)
  const scroll=new T.Mesh(new T.PlaneGeometry(.91,1.89),new T.MeshLambertMaterial({map:landscape}))
  scroll.position.set(-5.14,2.08,-1.375)
  scroll.geometry.getAttribute('uv').array.set([.065,1,.38,1,.065,0,.38,0])
  root.add(scroll)
  for(const y of [.66,3.47])plank(-5.14,y,-1.395,1.18,.068,.081,rail)
  for(const x of [4.53,5.97])plank(x,1.73,-1.02,.083,3.46,.87,rail)
  for(const y of [.07,1.09,2.12,3.25])plank(5.25,y,-1.02,1.55,.092,.89,timber)
  plank(5.25,1.67,-1.47,1.52,3.25,.066,rail)
  for(let k=0;k<3;k++){
    const h=[.134,1.14,2.17][k]
    for(let j=0;j<3+k;j++){
      const x=5.05+.07*Math.cos(j+3*k)
      const y=h+.117*j
      plank(x,y+.05,-.935,.81,.102,.54,rice)
      plank(x,y+.104,-.93,.84,.016,.58,(j+k)%2?indigo:celadon)
    }
    for(let j=0;j<3;j++){
      const x=5.56+j*.124
      const ht=.7+.13*Math.cos(4*j+k)
      plank(x,h+ht/2,-.98,.105,ht,.47,j===1?celadon:indigo)
      plank(x,h+ht*.76,-.733,.068,.16,.02,rice)
    }
  }
  for(const [material,items] of parts) {
    const model=new T.Mesh(mergeGeometries(items),material)
    model.castShadow=model.receiveShadow=true
    root.add(model)
    items.forEach(g=>g.dispose())
  }

  const lantern = new T.Group()
  lantern.position.set(2.91,4.16,-.76)
  lantern.userData.action='lantern'
  root.add(lantern)
  const silk = new T.MeshStandardMaterial({map:paper,color:0xffe6b8,emissive:0xffac48,roughness:.92})
  const ribs = new T.MeshStandardMaterial({color:0xe8c592,emissive:0x75370d})
  const profile=(y:number)=>.407*Math.pow(1-y*y,.47)
  const rings=Array.from({length:37},(_,i)=>{
    const y=(i-18)/18*.986
    return new T.Vector2(profile(y),y*.477)
  })
  const skin=new T.Mesh(new T.LatheGeometry(rings,40),silk)
  skin.position.y=-1.04
  lantern.add(skin)
  const pieces:T.BufferGeometry[]=[]
  for(let i=-8;i<=8;i++) {
    const y=i/8.7
    pieces.push(new T.TorusGeometry(profile(y),.004,4,42).rotateX(Math.PI/2).translate(0,-1.04+y*.477,0))
  }
  for(let i=0;i<8;i++) {
    const angle=i*Math.PI/4
    const path=new T.CatmullRomCurve3(rings.map(v=>new T.Vector3(Math.cos(angle)*v.x,v.y-1.04,Math.sin(angle)*v.x)))
    pieces.push(new T.TubeGeometry(path,32,.003,4,false))
  }
  lantern.add(new T.Mesh(mergeGeometries(pieces),ribs))
  pieces.forEach(g=>g.dispose())
  function segment(r:number,y:number,h:number,m:T.Material,top=r){
    const mesh=new T.Mesh(new T.CylinderGeometry(top,r,h,24),m)
    mesh.position.y=y
    lantern.add(mesh)
  }
  for(const y of [-.576,-1.508]) segment(.142,y,.067,brass)
  segment(.014,-.27,.58,red)
  segment(.044,-.515,.072,brass)
  segment(.012,-1.706,.38,red)
  const fringe:T.BufferGeometry[]=[]
  for(let k=0;k<26;k++){
    const a=k*2.4,r=.042*Math.sqrt(k/26)
    const h=.395+.055*Math.sin(k*13.7)
    fringe.push(new T.CylinderGeometry(.006,.017,h,4)
      .rotateZ(.17*Math.sin(a)).rotateX(.12*Math.cos(a))
      .translate(r*Math.sin(a),-1.879-h*.5,r*Math.cos(a)))
  }
  lantern.add(new T.Mesh(mergeGeometries(fringe),red))
  fringe.forEach(g=>g.dispose())
  segment(.037,-1.87,.063,brass)
  for(const y of [-1.625,-1.742]) {
    const bead=new T.Mesh(new T.SphereGeometry(.042,12,8),red)
    bead.position.y=y
    lantern.add(bead)
  }
  for(const sign of [-1,1]){
    const loop=new T.Mesh(new T.TorusGeometry(.058,.012,5,18),red)
    loop.position.set(.045*sign,-1.685,0)
    lantern.add(loop)
  }
  const glow=new T.PointLight(0xffb44c,0,6,1.4)
  glow.position.set(2.83,2.75,.04)
  root.add(glow)
  let swing=0
  return {root,act(id:string,time:number){
    if(id==='lantern') swing=time+3
    else study.act(id)
  }, update(time:number,light:number,lit:boolean){
    study.update(time,light)
    const dt=Math.max(0,swing-time)
    lantern.rotation.z=Math.sin(time*1.1)*.015+Math.sin(dt*5.25)*dt*.048
    glow.intensity=lit ? 1.35+3.9*(1-light):0
    silk.emissiveIntensity=lit? .26+.86*(1-light)+.035*Math.sin(time*3.1):.08
    ribs.emissiveIntensity=lit?.61:.18
  }}
}
