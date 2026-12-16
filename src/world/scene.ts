import { daylight } from '../daylight'
import { createHome } from './homestead'
import { createWindow, type View } from './window'
import { createCanal } from './canal'
import * as T from 'three'
import { createHouse } from './house'
import { createCat } from './cat'
import { createPlots } from './plots'
import { createGarden } from './garden'
import type { Farm } from '../farm/model'

export type SceneState = {
  field:boolean, view:View, eco:boolean, farm:Farm, lamp:boolean, now:number, wallpaper:boolean
}
export type SceneActions = {
  action:(key:string)=>void, hover:(key:string,x:number,y:number)=>void
}

export function createWorld(canvas:HTMLCanvasElement,initial:SceneState,events:SceneActions){
  const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,powerPreference:'low-power'})
  renderer.shadowMap.enabled=true
  renderer.shadowMap.type=T.BasicShadowMap
  renderer.shadowMap.autoUpdate=false
  const scene=new T.Scene()
  scene.background=new T.Color(0xcce0dc)
  const eye=new T.PerspectiveCamera(36,1,.12,170)
  const pointer=new T.Vector2()
  const drift=new T.Vector2()
  const ray=new T.Raycaster()
  const clock=()=>performance.now()/1000
  let current=initial, seconds=0, prev=clock(), timer=0, awake=prev+2, shadowTime=0
  let disposed=false, ready=false
  const textures=new Map<string,T.Texture>()
  const loader=new T.TextureLoader()
  function load(name:string){
    if(textures.has(name))return textures.get(name)!
    const map=loader.load('./art/'+name+'.webp',()=>{ if(ready) wake(.25) })
    map.colorSpace=T.SRGBColorSpace
    map.anisotropy=name==='wood'?4:1
    textures.set(name,map)
    return map
  }
  const background=createCanal(load)
  const vista=createWindow(load)
  scene.add(vista.mesh,background.people)
  const watercolour=load('paper')
  const house=createHouse(load('wood'),watercolour,load('sea'))
  const cat=createCat()
  const outside=new T.Group()
  outside.position.set(10.5,-1.35,0)
  const home=createHome()
  scene.add(home)
  watercolour.wrapS=watercolour.wrapT=T.RepeatWrapping
  const grain=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    transparent:true,depthTest:false,depthWrite:false,
    uniforms:{paper:{value:watercolour},amount:{value:.115}},
    vertexShader:'void main(){gl_Position=vec4(position.xy,0.,1.);}',
    fragmentShader:`uniform sampler2D paper; uniform float amount;
      void main(){
        vec3 tint=texture2D(paper,gl_FragCoord.xy/570.).rgb;
        float alpha=amount*(.22+3.35*(1.-tint.g));
        gl_FragColor=vec4(mix(vec3(.14,.16,.18),vec3(1.,.97,.87),smoothstep(.73,.95,tint.g)),alpha);
        #include <colorspace_fragment>
      }`
  }))
  grain.frustumCulled=false
  grain.renderOrder=50
  scene.add(grain)
  let plots:ReturnType<typeof createPlots>|undefined
  const focus=new T.HemisphereLight(0xfff7e6,0xf0e2d1,1.98)
  const sun=new T.DirectionalLight(0xffedc7,2.14)
  sun.position.set(-4,7,-2)
  sun.castShadow=true
  Object.assign(sun.shadow.camera,{left:-6,right:6,bottom:-5.2,top:5.2,near:.3,far:18})
  sun.shadow.mapSize.set(768,768)
  sun.shadow.intensity=.57
  sun.shadow.normalBias=.015
  sun.shadow.bias=-.00035
  const fill=new T.DirectionalLight(0xffdfac,.54)
  fill.position.set(2,3,4)
  scene.add(background.mesh,cat.root,house.root,outside,focus,sun,sun.target,fill)
  const petals=new T.InstancedMesh(new T.SphereGeometry(1,6,4),new T.MeshBasicMaterial({color:0xffdfd0,side:T.DoubleSide}),14)
  const petal=new T.Object3D()
  petals.frustumCulled=false
  scene.add(petals)
  const sunColor=new T.Color(0xfff9e9),dusk=new T.Color(0xffb474)
  let hint=''
  function arrange(){
    const field=current.field
    if(field&&!plots){
      plots=createPlots()
      outside.add(createGarden(),plots.root)
    }
    outside.visible=field
    home.visible=field
    sun.target.position.set(field?10.5:0,field?-1.35:0,0)
    sun.position.copy(sun.target.position).add(new T.Vector3(-3,7,-3))
    house.root.visible=!field
    vista.mesh.visible=!field
    if(!field)vista.choose(current.view)
    background.mesh.visible=field
    // From the study the same street runs away from the window. Reuse
    // each walk cycle, turning its axis by 90 degrees with the quay.
    const people=background.people
    people.visible=field||current.view==='lane'
    if(field) people.position.set(0,0,0)
    else people.position.set(-21.75,-.65,-18)
    people.rotation.y=field?0:-Math.PI/2
    if(field) cat.root.position.set(14.4,-1.34,.48)
    else cat.root.position.set(1.84,.003,-.25)
    cat.root.rotation.y=field?.25:0
    cat.root.scale.setScalar(field?1.15:1)
    drift.set(0,0)
    pointer.set(0,0)
    plots?.hover(-1)
    resize()
  }
  function resize(){
    const w=canvas.clientWidth||1,h=canvas.clientHeight||1
    eye.aspect=w/h
    const cap=current.eco?1_000_000:2_150_000
    const factor=Math.min(devicePixelRatio,Math.sqrt(cap/(w*h)),1.6)
    renderer.setSize(Math.round(w*factor),Math.round(h*factor),false)
    eye.fov=current.field?52:39

    eye.updateProjectionMatrix()
    renderer.shadowMap.needsUpdate=true
    if(ready) wake(.35)
  }

  function frame(){
    clearTimeout(timer)
    timer=0
    if(disposed||document.hidden)return
    const real=clock(),delta=Math.min(.4,real-prev)
    prev=real
    seconds+=delta
    const {eco,field,lamp,wallpaper}=current
    const active=real<awake&&!wallpaper
    const level=daylight(new Date(current.now))
    const aspect=eye.aspect
    const t=seconds
    // Limit the camera's travel so the edges of the sill stay on screen.
    drift.lerp(pointer,Math.min(1,delta*4.6))
    const dx=drift.x*.28,dy=drift.y*.14
    if(field){
      const scale=Math.max(1,1.05/aspect)
      eye.position.set(10.5+4.1*scale+dx*.68,-1.35+4.8*scale+dy,7.8*scale)
      eye.lookAt(aspect<1?10.5:9.55,aspect<1?-.85:.2,-.4)
    }else{
      const z=Math.min(12,Math.max(8,9.65/aspect))
      eye.position.set(dx+.13,2.48+dy,z)
      eye.lookAt(dx*.46,1.58+dy*.45,0)
    }
    if(field||current.view==='lane')background.update(t,level,!field)
    if(!field)vista.update(t,level)
    grain.material.uniforms.amount.value=.055+.112*level

    sun.intensity=.43+1.78*level
    sun.color.copy(dusk).lerp(sunColor,level)
    focus.color.set(0x9ab9ff).lerp(sunColor,level)
    focus.intensity=1.11+1.39*level
    fill.intensity=(field?.15:.5)+.11*(1-level)
    if(field) plots?.update(t)
    else house.update(t,level,lamp)
    cat.update(t)
    petals.visible=!eco
    if(petals.visible) {
      for(let i=0;i<petals.count;i++){
        const age=(t*(.054+i%4*.007)+i*.618)%1
        petal.position.set(-5+10*((i*.726)%1)+age*1.1+.46*Math.sin(i+t*.9),
          (1-age)*4.3-.15,field?-3+(i%6): -2.4+.32*(i%5))
        if(field)petal.position.x+=10.5
        petal.rotation.set(t*1.47+i,.45*t+i,2*i+t*.77)
        petal.scale.set(.043,.023,.006)
        petal.updateMatrix()
        petals.setMatrixAt(i,petal.matrix)
      }
      petals.instanceMatrix.needsUpdate=true
    }
    if((active&&real-shadowTime>.19)||real-shadowTime>10){
      renderer.shadowMap.needsUpdate=true
      shadowTime=real
    }
    renderer.render(scene,eye)
    // No 60 Hz polling when still. An idle eco view only repaints on change.
    if(!active&&eco)return
    const fps=active?(eco?16:28):wallpaper?5:8
    timer=window.setTimeout(frame,Math.max(10,1000/fps-(clock()-real)*1000))
  }
  function wake(duration=3,animate=false){
    if(disposed||document.hidden)return
    if(current.eco&&!animate)duration=Math.min(duration,.12)
    const wasAsleep=!timer||clock()>=awake||current.wallpaper
    awake=Math.max(awake,clock()+duration)
    if(wasAsleep||duration<1){
      clearTimeout(timer)
      timer=window.setTimeout(frame,0)
    }
  }
  function show(){
    if(document.hidden)clearTimeout(timer)
    else {awake=0;wake(1)}
  }
  function pick(e:PointerEvent|MouseEvent){
    const b=canvas.getBoundingClientRect()
    const pos=new T.Vector2(2*(e.clientX-b.left)/b.width-1,1-2*(e.clientY-b.top)/b.height)
    if(!current.eco)pointer.copy(pos)
    ray.setFromCamera(pos,eye)
    const targets:T.Object3D[]=current.field?[cat.root,plots!.root,home]:[cat.root,house.root]
    if(current.field)targets.push(background.shops)
    else targets.push(vista.mesh)
    for(const hit of ray.intersectObjects(targets,true)){
      if(hit.object===vista.mesh)return vista.hit(hit.uv)
      let obj:T.Object3D|null=hit.object
      while(obj){
        if(obj.userData.action)return String(obj.userData.action)
        obj=obj.parent
      }
    }
    return ''
  }
  function move(e:PointerEvent){
    const key=pick(e)
    if(current.eco&&key===hint)return
    if(key!==hint){
      hint=key
      canvas.style.cursor=key?'pointer':'default'
      plots?.hover(Number(key.split('-')[1]))
      events.hover(key,e.clientX,e.clientY)
    }
    wake(1.3)
  }
  function leave(){
    pointer.set(0,0)
    plots?.hover(-1)
    hint=''
    events.hover('',0,0)
    wake(1)
  }
  function click(e:MouseEvent){
    const key=pick(e)
    if(key==='cat')cat.pet()
    else if(!current.field)house.act(key,seconds)
    events.action(key)
    wake(4,true)
  }
  function sync(next:SceneState){
    const old=current
    current=next
    const changed=old.field!==next.field||old.view!==next.view||old.eco!==next.eco
    const minute=Math.floor(next.now/60000)!==Math.floor(old.now/60000)
    const growth=old.farm!==next.farm||minute||changed
    if(changed)arrange()
    if(growth&&next.field)plots!.sync(next.farm,next.now)
    if(changed||growth||old.lamp!==next.lamp||old.wallpaper!==next.wallpaper){
      renderer.shadowMap.needsUpdate=true
      wake(minute?.05:1.4)
    }
  }
  arrange()
  if(initial.field)plots!.sync(initial.farm,initial.now)
  ready=true
  frame()
  const size=new ResizeObserver(resize)
  size.observe(canvas)
  document.addEventListener('visibilitychange',show)
  canvas.addEventListener('pointermove',move)
  canvas.addEventListener('pointerleave',leave)
  canvas.addEventListener('click',click)
  return {sync,effect(i:number,water:boolean){plots?.effect(i,seconds,water);wake(1.4,true)},
    dispose(){
      disposed=true
      clearTimeout(timer)
      size.disconnect()
      document.removeEventListener('visibilitychange',show)
      canvas.removeEventListener('pointermove',move)
      canvas.removeEventListener('pointerleave',leave)
      canvas.removeEventListener('click',click)
      scene.traverse(o=>{
        if(o instanceof T.Mesh){
          o.geometry.dispose()
          for(const m of Array.isArray(o.material)?o.material:[o.material])m.dispose()
          if(o instanceof T.InstancedMesh)o.dispose()
        }
      })
      sun.shadow.dispose()
      plots?.release()
      textures.forEach(t=>t.dispose())
      renderer.dispose()
    }
  }
}
