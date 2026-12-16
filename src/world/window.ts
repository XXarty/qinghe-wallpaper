import * as T from 'three'

// The reference eye projects the opposite bank inside the actual window.
// The lower rays meet water before the cottages, allowing gentle parallax.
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
    const x=.152+.696*u,y=.084+.628*v
    dir.set(2*x-1,1-2*y,.5).unproject(eye).sub(eye.position)
    const depth=Math.min(-74/dir.z,dir.y<0?(-1.015-eye.position.y)/dir.y:Infinity)
    dir.multiplyScalar(depth).add(eye.position)
    p.setXYZ(i,dir.x,dir.y,dir.z)
    uv.setXY(i,u,1-v)
  }
  return geom
}

export function createWindow(load:(name:string)=>T.Texture){
  const uniforms={art:{value:load('bank')},time:{value:0},day:{value:1}}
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
      uniform float time,day;
      void main(){
        vec2 uv=1.-abs(mod(sheet,2.)-1.);
        vec2 p=vec2(uv.x,1.-uv.y);
        float shore=mix(.826,.735,smoothstep(.43,.65,p.x));
        bool water=p.y>shore&&distance((p-vec2(.89,.763))*vec2(1.,1.5),vec2(0.))>.074;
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
        vec2 s=(p-vec2(.26,.47))*vec2(1.6,1.);
        col+=vec3(.92,.33,.08)*(1.-day)*exp(-26.*length(s));
        gl_FragColor=vec4(col,1.);
        #include <colorspace_fragment>
      }`
  })
  const mesh=new T.Mesh(projection(),material)
  function hit(uv?:T.Vector2){
    if(!uv)return ''
    const y=1-uv.y
    if(uv.x>.83&&uv.x<.965&&y>.7&&y<.81)return 'duck'
    return ''
  }
  function update(time:number,day:number){
    uniforms.time.value=time
    uniforms.day.value=day
  }
  return {mesh,hit,update}
}
