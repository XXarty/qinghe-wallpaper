import * as T from 'three'

export type View = 'lane' | 'rear' | 'sea'

// Register each watercolour against the fixed eye at the desk. Below the
// horizon, intersect sight lines with the quay. The moving figures share
// that surface, so their feet stay on the stones during the small head tilt.
function projection(){
  const eye=new T.PerspectiveCamera(39,16/9,.12,170)
  eye.position.set(.13,2.48,8)
  eye.lookAt(0,1.58,0)
  eye.updateMatrixWorld()
  const geom=new T.PlaneGeometry(1,1,18,90)
  const p=geom.attributes.position,uv=geom.attributes.uv
  const dir=new T.Vector3()
  for(let i=0;i<p.count;i++){
    const u=uv.getX(i)*1.24-.12, v=1.17-uv.getY(i)*1.32
    const x=.088+.824*u,y=.04+.716*v
    dir.set(2*x-1,1-2*y,.5).unproject(eye).sub(eye.position)
    const depth=Math.min(-74/dir.z,dir.y<0?(-1.015-eye.position.y)/dir.y:Infinity)
    dir.multiplyScalar(depth).add(eye.position)
    p.setXYZ(i,dir.x,dir.y,dir.z)
    uv.setXY(i,u,1-v)
  }
  return geom
}

export function createWindow(load:(name:string)=>T.Texture){
  const art:Partial<Record<View,T.Texture>>={lane:load('lane')}
  const uniforms={art:{value:art.lane!},view:{value:0},time:{value:0},day:{value:1}}
  const material=new T.ShaderMaterial({
    uniforms,side:T.DoubleSide,
    vertexShader:`
      varying vec2 sheet;
      void main(){
        sheet=uv;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec2 sheet;
      uniform sampler2D art;
      uniform float time,day,view;
      void main(){
        vec2 uv=1.-abs(mod(sheet,2.)-1.);
        vec2 p=vec2(uv.x,1.-uv.y);
        float bank=mix(.566,.404,smoothstep(.52,1.,p.y));
        bool water=view<.5?(p.x>bank&&p.y>mix(.571,.659,smoothstep(.71,.85,p.x))):p.y>(view<1.5?.811:.73);
        float ripple=0.;
        if(water){
          float a=sin(183.*p.y+time*1.26+sin(61.*p.x+p.y*13.));
          float b=sin(293.*p.y-time+sin(p.x*81.-.3*time));
          ripple=smoothstep(1.72,1.99,a+b);
          uv+=vec2(a*.0009,b*.0011);
        }
        vec3 noon=texture2D(art,uv).rgb;
        vec3 col=mix(noon*vec3(.091,.163,.32)+vec3(.011,.024,.051),noon,day);
        col*=mix(vec3(1.),vec3(1.15,.89,.68),4.*day*(1.-day));
        col+=ripple*(.026+day*.18);
        if(view<.5){
          vec2 s=(p-vec2(.405,.424))*vec2(1.6,1.);
          col+=vec3(.92,.33,.08)*(1.-day)*exp(-26.*length(s));
        }
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(projection(),material)
  let picked:View='lane'
  function choose(view:View){
    picked=view
    uniforms.art.value=art[view]??(art[view]=load(view))
    uniforms.view.value=view==='lane'?0:view==='rear'?1:2
  }
  function hit(uv?:T.Vector2){
    if(picked!=='lane'||!uv)return ''
    const y=1-uv.y
    if(uv.x>.18&&uv.x<.32&&y>.32&&y<.74)return 'bao'
    if(uv.x>.325&&uv.x<.445&&y>.315&&y<.62)return 'teaHouse'
    return ''
  }
  function update(time:number,day:number){
    uniforms.time.value=time
    uniforms.day.value=day
  }
  return {mesh,choose,hit,update}
}
