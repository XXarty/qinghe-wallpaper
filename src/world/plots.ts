import * as T from 'three'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'
import { plotInfo, type Farm } from '../farm/model.ts'
import { createPlant } from './plants'

export function createPlots() {
  const root=new T.Group()
  const ground=new RoundedBoxGeometry(1.48,.29,1.48,3,.145)
  const coords=ground.getAttribute('position')
  const color=[]
  for(let i=0;i<coords.count;i++){
    const x=coords.getX(i),z=coords.getZ(i)
    const noise=Math.sin(x*14+z*4)*Math.cos(z*6.3+x*2)
    const value=.94+noise*.14
    color.push(value,value,value)
    coords.setY(i,coords.getY(i)+noise*.013)
  }
  ground.setAttribute('color',new T.Float32BufferAttribute(color,3))
  const dry=new T.MeshStandardMaterial({color:0x996447,vertexColors:true,roughness:1})
  const wet=new T.MeshStandardMaterial({color:0x603c29,vertexColors:true,roughness:.87})
  const separator=new T.Mesh(new RoundedBoxGeometry(6.13,.17,4.6,3,.082),
    new T.MeshStandardMaterial({color:0x71452c}))
  separator.position.y=-.043
  separator.receiveShadow=true
  root.add(separator)
  const queue=new Map<string,T.Group>()
  const tiles=Array.from({length:12},(_,i)=>{
    const tile=new T.Group()
    tile.userData.action='plot-'+i
    tile.position.set((i%4-1.5)*1.505,.047,(Math.floor(i/4)-1)*1.505)
    const soil=new T.Mesh(ground,dry)
    soil.castShadow=soil.receiveShadow=true
    tile.add(soil)
    root.add(tile)
    return {tile,soil,plant:new T.Group(),key:''}
  })
  let state=42
  function rand(){state=state*16807%2147483647;return state/2147483647}
  const grit=new T.InstancedMesh(new T.IcosahedronGeometry(1,0),new T.MeshLambertMaterial(),12*28)
  const obj=new T.Object3D()
  for(let i=0;i<grit.count;i++){
    const p=tiles[Math.floor(i/28)].tile.position
    const s=rand()*.038+.009
    obj.position.set(p.x+rand()*1.23-.615,.188,p.z+rand()*1.23-.615)
    obj.rotation.y=rand()*6.28
    obj.scale.set(s*1.38,s*.52,s*.81)
    obj.updateMatrix()
    grit.setMatrixAt(i,obj.matrix)
    grit.setColorAt(i,new T.Color().setHSL(.066,.39,.25+rand()*.114))
  }
  grit.receiveShadow=true
  root.add(grit)
  const halo=new T.Mesh(new RoundedBoxGeometry(1.50,.31,1.5,3,.15),
    new T.MeshBasicMaterial({color:0xffdb7d,transparent:true,opacity:.23,depthWrite:false}))
  halo.visible=false
  root.add(halo)
  const drops=new T.InstancedMesh(new T.SphereGeometry(1,6,4),new T.MeshBasicMaterial({color:0xaeeaff}),32)
  drops.visible=false
  root.add(drops)
  let sprayed=-1, start=-10, pulse=-1
  function sync(farm:Farm,now:number){
    tiles.forEach((item,i)=>{
      const info=plotInfo(farm,i,now)
      item.soil.material=info?.watered?wet:dry
      const big=!!info?.giant.length
      const key=info&&(!big||info.giant[0]===i)?info.crop+info.stage+(big?'big':''):''
      if(item.key===key) return
      item.key=key
      item.tile.remove(item.plant)
      if(!info||!key) return
      const model=info.crop+info.stage
      if(!queue.has(model)) queue.set(model,createPlant(info.crop,info.stage))
      item.plant=queue.get(model)!.clone()
      item.plant.position.set(big?.753:0,.139,big?.753:0)
      item.plant.rotation.y=.26*Math.sin(i*5)
      item.plant.userData.scale=big?2.14:1.05
      item.plant.scale.setScalar(item.plant.userData.scale)
      item.tile.add(item.plant)
    })
  }
  return {root,sync,
    hover(i:number){
      halo.visible=!!tiles[i]
      if(tiles[i])halo.position.copy(tiles[i].tile.position)
    },
    effect(i:number,t:number,water:boolean){
      start=t
      sprayed=water?i:-1
      pulse=i
    },
    update(t:number){
      const dt=t-start
      drops.visible=sprayed>=0&&dt<.86
      if(drops.visible){
        const p=tiles[sprayed].tile.position
        for(let j=0;j<drops.count;j++){
          const a=2.4*j,r=.12+.47*Math.sqrt(j/drops.count),f=(dt-j*.013)*2.3
          obj.position.set(p.x+r*Math.sin(a)+.21*(1-f),1.4-1.2*f*f,p.z+r*Math.cos(a))
          obj.scale.set(.026,.061,.026).multiplyScalar(f<0||f>1?0:1)
          obj.updateMatrix()
          drops.setMatrixAt(j,obj.matrix)
        }
        drops.instanceMatrix.needsUpdate=true
      }
      tiles.forEach(({plant,key},i)=>{
        if(!key)return
        plant.rotation.z=.024*Math.sin(t*1.52+i)
        plant.scale.setScalar(plant.userData.scale*(pulse===i&&dt<.64?1+.16*Math.sin(dt*9.82)*(1-dt/.64):1))
      })
    },
    release(){
      for(const g of queue.values())g.traverse(o=>{
        if(o instanceof T.Mesh){o.geometry.dispose();o.material.dispose()}
      })
      queue.clear()
    }
  }
}
