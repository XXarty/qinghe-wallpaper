import { createBridge } from './bridge'
import * as T from 'three'
import { createPeople } from './people'
import { createShops } from './shops'

// One metric waterfront used by both cameras. The stone street and canal are
// horizontal surfaces. Buildings and walkers stand on the street at y=-.30.
// The only distant matte is behind them, at the end of the lane.
export function createCanal(load:(name:string)=>T.Texture){
  const mesh=new T.Group()
  const shops=createShops(),people=createPeople()
  mesh.add(shops.root,createBridge())
  const map=load('canal')
  const uniforms={day:{value:map},light:{value:1},seconds:{value:0}}
  const material=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:`
      varying vec2 p;
      varying vec3 here;
      varying float wet;
      attribute float water;
      void main(){
        p=uv;wet=water;here=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform sampler2D day;
      uniform float light,seconds;
      varying vec2 p;
      varying vec3 here;
      varying float wet;
      void main(){
        vec2 coord=1.-abs(mod(p,2.)-1.);
        float glint=0.;
        if(wet>.5){
          float w=sin(here.z*8.+sin(here.x*1.6+seconds*.39)+seconds*1.26);
          float r=sin(here.z*19.7+here.x*.98-seconds*1.12);
          coord+=vec2(.002*w,w*.0016+r*.0011);
          glint=smoothstep(1.74,1.98,r+w);
        }
        vec3 noon=texture2D(day,coord).rgb;
        vec3 evening=noon*vec3(.105,.20,.36)+vec3(.018,.022,.057);
        vec3 col=mix(evening,noon,light);
        col*=mix(vec3(1.),vec3(1.1,.89,.71),4.*light*(1.-light));
        if(wet>.5) {
          float band=abs(sin(here.z*12.+sin(here.x*12.+seconds)+seconds*.7));
          float glow=1.-smoothstep(0.,1.3,min(abs(here.x-3.9),abs(here.x+6.85)));
          col+=vec3(.28,.148,.052)*glow*(1.-light)*pow(band,12.)*(1.-smoothstep(-16.,-9.,here.z));
          col+=glint*(.04+light*.13);
        }
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  })
  const vertices:number[]=[],uv:number[]=[],indices:number[]=[],water:number[]=[]
  type Sample=[number,number,number,number,number]
  // Source coordinates in the 1672 × 941 watercolour. All meshes have fixed UVs.
  function grid(cols:number,rows:number,sample:(a:number,b:number)=>Sample,river=false){
    for(let j=0;j<=rows;j++)for(let i=0;i<=cols;i++){
      const [x,y,z,u,v]=sample(i/cols,j/rows)
      const k=vertices.length/3
      vertices.push(x,y,z)
      uv.push(u/1672,1-v/941)
      water.push(+river)
      if(i&&j)indices.push(k-cols-2,k-1,k,k-cols-2,k,k-cols-1)
    }
  }
  const repeat=(n:number)=>Math.abs((((n+1)%2)+2)%2-1)
  // Misty mountains and trees at the end of the cobbled road.
  grid(360,16,(a,b)=>{
    const x=a*144-72
    const u=775+44*x
    const v=553-b*1260
    return [x,-2.36+b*26,-26,30+1050*repeat(u/1050),Math.max(3,v)]
  })
  // Split the far quay at the arch. The bridge has a separate, curved
  // intrados, not a painted opening carried along with the moving camera.
  const span=6.44,L=6.32,R=L+span
  for(const [a,b] of [[-65,L],[R,65]]){
    grid(72,2,(s,t)=>[a+(b-a)*s,-.3,-26.1+9.6*t,80+1000*repeat((a+(b-a)*s+14)/19),564+44*t])
    grid(90,2,(s,t)=>[a+(b-a)*s,-.3-1.55*t,-16.5,50+1040*repeat((a+(b-a)*s+15)/18),610+t*84])
  }
  for(const x of [L,R]){
    grid(8,2,(s,t)=>[x,-.3-1.55*t,-26.1+9.6*s,100+575*s,615+t*76])
  }
  grid(100,35,(s,t)=>[-70+s*140,-1.85,-26+33*t,1672*(s*4.7-1.83),709+225*repeat((-9.5+33*t)/14)],true)
  // Near side footpath between the house and mooring.
  grid(96,2,(s,t)=>[-50+s*100,-1.352,-6.5+t*5,37+1028*repeat(6*s),563+39*t])
  grid(96,1,(s,t)=>[-50+s*100,-1.35-t*.5,-6.5,58+1012*repeat(6*s),627+59*t])
  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3))
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2))
  geometry.setAttribute('water',new T.Float32BufferAttribute(water,1))
  geometry.setIndex(indices)
  mesh.add(new T.Mesh(geometry,material))

  return {mesh,shops:shops.root,people:people.root,update(t:number,light:number,along=false){
    uniforms.seconds.value=t
    uniforms.light.value=light
    people.update(t,light,along)
    if(!along)shops.update(t,light)
  }}
}
