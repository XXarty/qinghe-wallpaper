import * as T from 'three'

type Point = [number,number,number]
const { sin, cos, PI } = Math
const plaster=1, stone=2, standing=3, cross=4, roof=5, paper=6, leaf=7
const lime=0xfffae9, beam=0xb47c53, dark=0x77513b, light=0xd7a771, trim=0x955e41
const slate=0x617885, edge=0x435866, bronze=0xc59856

// Grain follows the timber rather than the camera. The same shader handles
// paper, lime, stone and tile, leaving the exterior in a single draw call.
function pigments(){
  const mat=new T.MeshLambertMaterial({vertexColors:true,side:T.DoubleSide})
  mat.onBeforeCompile=shader=>{
    const varying='varying vec3 wallPoint; varying float finish;\n'
    shader.vertexShader=varying+'attribute float surface;\n'+shader.vertexShader
      .replace('#include <begin_vertex>','#include <begin_vertex>\nwallPoint=position;finish=surface;')
    shader.fragmentShader=varying+`
      float dab(vec2 p) {
        vec3 q = fract(p.xyx * vec3(.1031,.1030,.0973));
        q += dot(q, q.yzx + 33.33);
        return fract((q.x + q.y) * q.z);
      }
      float pool(vec2 p){
        vec2 k=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        return mix(mix(dab(k),dab(k+vec2(1.,0.)),f.x),
                   mix(dab(k+vec2(0.,1.)),dab(k+1.),f.x),f.y);
      }
    `+shader.fragmentShader
      .replace('#include <color_fragment>',`
        #include <color_fragment>
        vec3 w=wallPoint;
        vec2 p=w.zy+vec2(.69,.37)*w.x;
        float bloom=pool(p*2.6);
        float wash=pool(p*9.+bloom*2.);
        float grain=pool(p*45.+wash);
        vec3 dye=diffuseColor.rgb;
        if(finish<1.5){
          float age=1.-smoothstep(-.36,.84,w.y+.78*bloom+.16*grain);
          float shade=smoothstep(2.74,4.37,w.y+.12*wash);
          dye=mix(dye,vec3(.28,.38,.36),age*(.26+.52*wash)+.28*shade);
          dye*=1.+.1*(bloom-.5)+.065*(wash-.5);
          dye*=mix(vec3(1),vec3(.74,.68,.60),smoothstep(.68,.94,grain+.19*wash)*.46);
        }else if(finish<2.5){
          dye*=.68+.35*bloom+.24*grain;
          dye=mix(dye,vec3(.19,.27,.124),.49*smoothstep(.6,.9,wash));
        }else if(finish<4.5){
          vec2 along=finish<3.5?vec2(w.y,w.z+.64*w.x):vec2(w.z+w.x,w.y+.07*w.x);
          float fibre=pool(along*vec2(1.4,51.)+bloom*2.8);
          dye*=.64+.46*fibre+.18*grain+.1*wash;
          dye=mix(dye,vec3(.68,.53,.41),.24*smoothstep(.57,.84,wash));
        }else if(finish<5.5){
          dye*=.79+.22*wash+.2*grain;
          dye=mix(dye,vec3(.44,.47,.25),.47*smoothstep(.65,.88,bloom+.11*wash));
        }else{
          dye*=.88+.13*grain+.11*wash;
        }
        diffuseColor.rgb=dye;
      `)
      .replace('#include <opaque_fragment>',`
        if(finish>5.5 && finish<6.5) outgoingLight+=diffuseColor.rgb*vec3(.21,.13,.059);
        outgoingLight=min(outgoingLight,diffuseColor.rgb*1.19);
        #include <opaque_fragment>
      `)
  }
  return mat
}

/** The garden faces the east wall. The doorway and all its trim share one hit target. */
export function createHome():T.Group {
  const root=new T.Group()
  root.name='水巷人家'
  root.userData.action='home'
  let seed=9168
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const pick=(colors:number[])=>colors[Math.floor(random()*colors.length)]
  const pos:number[]=[], normals:number[]=[], colors:number[]=[], kinds:number[]=[], index:number[]=[]
  function add(g:T.BufferGeometry,hex:number,kind:number){
    const offset=pos.length/3, rgb=new T.Color(hex)
    const p=g.getAttribute('position'), n=g.getAttribute('normal')
    for(let i=0;i<p.count;i++){
      pos.push(p.getX(i),p.getY(i),p.getZ(i))
      normals.push(n.getX(i),n.getY(i),n.getZ(i))
      colors.push(rgb.r,rgb.g,rgb.b)
      kinds.push(kind)
    }
    const idx=g.index
    if(idx)for(let i=0;i<idx.count;i++)index.push(offset+idx.getX(i))
    else for(let i=0;i<p.count;i++)index.push(offset+i)
    g.dispose()
  }
  function box(x:number,y:number,z:number,w:number,h:number,d:number,c:number,kind=h>d?standing:cross,turn=0){
    const g=new T.BoxGeometry(w,h,d)
    if(turn)g.rotateY(turn)
    add(g.translate(x,y,z),c,kind)
  }
  function rod(a:Point,b:Point,r:number,c:number,kind=standing,sides=8){
    const start=new T.Vector3(...a), end=new T.Vector3(...b)
    const delta=end.clone().sub(start), mid=start.add(end).multiplyScalar(.5)
    const g=new T.CylinderGeometry(r,r,delta.length(),sides)
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()))
    add(g.translate(mid.x,mid.y,mid.z),c,kind)
  }
  function round(x:number,y:number,z:number,r:number,h:number,c:number,kind:number,r2=r){
    add(new T.CylinderGeometry(r,r2,h,18).translate(x,y,z),c,kind)
  }
  function gem(x:number,y:number,z:number,w:number,h:number,d:number,c:number,kind:number){
    const g=kind===leaf ? new T.SphereGeometry(1,5,3) : new T.SphereGeometry(1,9,6)
    add(g.scale(w,h,d).translate(x,y,z),c,kind)
  }

  // Split the wall around a real recessed door. The rear paper screen and
  // dark beams remain visible between the moving leaf and the jamb.
  box(-.91,1.475,4.25,10.18,5.65,11.5,lime,plaster)
  for(const [a,b] of [[-1.5,.93],[3.07,10]]){
    box(5.09,1.475,(a+b)/2,1.82,5.65,b-a,lime,plaster)
    box(6.025,-.93,(a+b)/2,.16,.84,b-a,0x616e71,stone)
    for(let row=0;row<3;row++){
      const count=Math.ceil((b-a)/.77)
      for(let k=0;k<count;k++){
        const d=(b-a)/count
        box(6.078,-1.205+row*.274,a+d*(k+.5),.088,.26,d-.015,
          pick([0xa1a7a0,0x8b9696,0xa5a798,0x848f8d]),stone)
      }
    }
    box(6.08,-.492,(a+b)/2,.18,.072,b-a,0xc4bdaa,stone)
  }
  box(5.09,3.48,2,1.82,1.64,2.14,lime,plaster)
  box(5.12,-1.14,2,1.9,.42,2.14,beam,cross)
  box(4.21,.91,2,.08,3.69,2.16,0x523f38,standing)
  box(4.27,1.24,1.92,.06,1.78,1.52,0xb99563,paper)
  for(let i=0;i<9;i++)box(4.32,1.24,1.15+i*.19,.05,1.86,.035,dark)
  for(let i=0;i<4;i++)box(4.32,.36+.6*i,1.92,.06,.05,1.62,dark)
  box(5.1,.895,.956,1.8,3.63,.08,0x785541,standing)
  for(let i=0;i<6;i++)box(4.32+i*.32,.895,1.008,.025,3.6,.032,0x593e2d)
  for(const z of [.905,3.095]){
    box(6,.94,z,.32,3.96,.19,dark)
    box(6.177,.97,z,.064,3.89,.135,beam)
    box(6.153,-.875,z,.235,.39,.27,0x979888,stone)
    box(6.18,2.622,z,.24,.16,.31,light)
  }
  // Two timber leaves. Local u runs from the hinge toward the latch.
  function door(z:number,angle:number){
    const s=sin(angle),c=cos(angle)
    function board(u:number,y:number,n:number,w:number,h:number,d:number,tint:number,kind?:number){
      box(6.005+s*u+c*n,y,z+c*u-s*n,d,h,w,tint,kind??(h>w?standing:cross),angle)
    }
    board(.51,.888,0,1,3.48,.084,trim)
    for(const u of [.057,.965])board(u,.888,.052,.094,3.48,.076,beam)
    for(const y of [-.778,-.545,.466,2.25,2.55])board(.51,y,.045,1,.116,.127,light)
    board(.51,-.039,.053,.744,.79,.031,beam)
    board(.51,-.039,.074,.632,.679,.023,trim)
    board(.51,1.362,.049,.796,1.614,.03,0x524839)
    // The garden sees the reverse of the open door at this oblique angle.
    if(angle){
      board(.51,1.362,-.05,.796,1.614,.027,0x605042)
      for(let j=0;j<6;j++)board(.132+j*.152,1.35,-.079,.034,1.629,.047,light)
      for(const y of [-.73,.46,.79,1.91,2.29])board(.51,y,-.079,.965,.047,.063,beam)
      board(.51,-.039,-.052,.781,.859,.028,beam)
    }
    for(let j=0;j<6;j++)board(.132+j*.152,1.35,.077,.03,1.629,.052,light)
    for(const y of [.732,.923,1.78,1.983])board(.51,y,.079,.788,.035,.055,light)
    for(const u of [.216,.514,.816]){
      board(u,1.336,.084,.155,.028,.06,light)
      board(u,1.336,.084,.026,.26,.06,light)
    }
    const latch=.883
    const x=6.005+s*latch+c*.114, zp=z+c*latch-s*.114
    gem(x,.288,zp,.067,.084,.067,bronze,cross)
    add(new T.TorusGeometry(.072,.013,5,14).rotateY(PI/2+angle).translate(x+.021*c,.215,zp-.021*s),bronze,cross)
  }
  door(2.012,0)
  door(.99,1.03)
  box(6.1,2.697,2,.34,.18,2.677,dark)
  box(6.2,2.813,2,.35,.088,2.82,light)
  box(6.07,3.06,2,.13,.42,2.23,0x6b503b)
  for(let k=0;k<11;k++)box(6.16,3.05,.98+k*.205,.065,.39,.037,light)
  for(const y of [2.897,3.224])box(6.17,y,2,.17,.067,2.37,beam)
  for(const z of [1.29,2.71])box(6.15,3.055,z,.073,.355,.36,beam)
  for(const z of [1.29,2.71])add(new T.BoxGeometry(.062,.219,.219).rotateX(PI/4).translate(6.226,3.055,z),light,cross)
  for(let i=0;i<3;i++){
    const top=-.891-i*.145, x=6.17+i*.284, d=2.55+.15*i
    box(x,(-1.35+top)*.5,2,.35,top+1.35,d,dark,cross)
    box(x,top,2,.389,.066,d+.065,light,cross)
    box(x+.192,top-.052,2,.022,.034,d,beam,cross)
  }
  function windowFrame(z:number,width:number,panels:number){
    const span=width/panels
    box(6.045,1.32,z,.155,2.26,width+.21,dark)
    for(const y of [.205,2.437]){
      box(6.159,y,z,.224,.119,width+.37,beam)
      box(6.196,y+.075,z,.266,.035,width+.43,light)
    }
    for(let i=0;i<panels;i++){
      const mid=z-width/2+(i+.5)*span
      box(6.132,1.336,mid,.051,2.02,span-.061,0x505051,paper)
      for(const side of [-1,1]){
        box(6.166,1.323,mid+side*span*.46,.091,2.11,.068,beam)
        box(6.167,1.33,mid+side*span*.231,.064,2.023,.037,light)
      }
      for(let j=0;j<3;j++){
        const y=.653+j*.671
        for(const sign of [-1,1])box(6.171,y+sign*.193,mid,.054,.034,span-.046,light)
        add(new T.BoxGeometry(.042,.216,.216).rotateX(PI/4).translate(6.183,y,mid),beam,cross)
        add(new T.BoxGeometry(.046,.119,.119).rotateX(PI/4).translate(6.192,y,mid),0x65513f,cross)
        box(6.172,y,mid,.052,.034,span-.03,light)
      }
    }
  }
  windowFrame(-.349,1.36,2)
  windowFrame(4.765,2.26,3)
  for(const z of [-1.363,6.32,9.864]){
    box(6.02,1.481,z,.26,5.646,.227,beam)
    box(6.139,1.487,z,.041,5.62,.07,light)
    box(6.069,-1.024,z,.346,.64,.367,0x959c92,stone)
  }

  // Cambered tile fields with raised corners. Each curved strip is shared
  // between adjacent tile courses, with separate round covers on the east eave.
  const roofY=(x:number,z:number)=>4.398+2.13*(1-Math.abs(x)/6.77)**2+
    .33*Math.pow(Math.abs(z-4.25)/6.25,9)*(.23+.77*Math.abs(x)/6.77)
  for(const side of [-1,1]){
    box(6.19*side,4.132,4.25,.61,.261,12.06,dark,cross)
    box(6.41*side,4.003,4.25,.19,.083,12.13,light,cross)
    for(let j=0;j<=17;j++){
      const z=-1.7+j*.7
      box(6.36*side,4.202,z,.734,.128,.11,beam,cross)
      if(j%3===1){
        box(6.138*side,3.69,z,.21,.59,.151,beam)
        box(6.235*side,3.83,z,.473,.138,.197,trim,cross)
        box(6.297*side,3.954,z,.565,.114,.231,light,cross)
        rod([6.151*side,3.476,z],[6.487*side,3.928,z],.088,dark,cross)
      }
    }
    const g=new T.PlaneGeometry(1,1,18,50), p=g.attributes.position
    for(let j=0;j<p.count;j++){
      const x=side*6.77*(p.getX(j)+.5),z=4.25+12.5*p.getY(j)
      p.setXYZ(j,x,roofY(x,z),z)
    }
    g.computeVertexNormals()
    add(g,slate,roof)
    for(let j=0;j<50;j++){
      const z=-1.875+j*.25, y=roofY(6.77,z)
      const tint=pick([slate,0x738591,0x677d89,0x879599])
      box(side*6.641,y-.084,z,.324,.142,.247,tint,roof)
      if(side===1){
        rod([6.48,y-.036,z],[6.867,y-.057,z],.109,edge,roof,9)
        rod([6.864,y-.057,z],[6.878,y-.057,z],.081,tint,roof,8)
        const curve=new T.CatmullRomCurve3(Array.from({length:8},(_,k)=>{
          const x=k*6.84/7
          return new T.Vector3(x,roofY(x,z)+.019,z)
        }))
        add(new T.TubeGeometry(curve,10,.068,5),tint,roof)
      }
    }
    for(const z of [-1.983,10.48]){
      const points=Array.from({length:12},(_,k)=>{
        const x=k*6.81/11
        return new T.Vector3(side*x,roofY(x,z)+.047,z)
      })
      add(new T.TubeGeometry(new T.CatmullRomCurve3(points),14,.159,9),edge,roof)
    }
  }
  rod([0,6.556,-2.105],[0,6.556,10.605],.167,edge,roof,14)

  // Paper lantern, narrow hoops and silk tassel suspended from the beam.
  const lx=6.758,lz=3.59,ly=2.728
  box(6.435,3.927,lz,.94,.128,.119,beam,cross)
  const cord=0xa74634
  round(lx,3.587,lz,.019,.689,cord,standing)
  const profile=(t:number)=>.338*Math.pow(1-t*t,.39)
  const rings=Array.from({length:25},(_,k)=>{
    const t=(k-12)/12.25
    return new T.Vector2(profile(t),.486*t)
  })
  add(new T.LatheGeometry(rings,24).translate(lx,ly,lz),0xffcb80,paper)
  for(let i=-7;i<=7;i++){
    const t=i/7.76
    add(new T.TorusGeometry(profile(t),.007,4,20).rotateX(PI/2).translate(lx,ly+.486*t,lz),0xcf8652,cross)
  }
  for(const sign of [-1,1]){
    round(lx,ly+sign*.484,lz,.132,.073,trim,cross)
    round(lx,ly+sign*.526,lz,.094,.025,bronze,cross)
  }
  round(lx,2.052,lz,.014,.352,cord,standing)
  gem(lx,2.02,lz,.055,.06,.055,0xb65835,cross)
  round(lx,1.76,lz,.028,.37,cord,standing,.085)
  round(lx,1.912,lz,.041,.037,bronze,cross)

  function planter(x:number,z:number,scale:number,glaze:number,flowers:number[]){
    const y=-1.35
    const shape=[[.167,0],[.179,.044],[.258,.224],[.25,.337],[.218,.385],
      [.239,.409],[.24,.437],[.202,.443],[.198,.389]]
    const path=shape.map(([r,h])=>new T.Vector2(r*scale,h*scale))
    add(new T.LatheGeometry(path,19).translate(x,y,z),glaze,paper)
    round(x,y+.398*scale,z,.196*scale,.014,0x665443,stone)
    for(const h of [.309,.338])add(new T.TorusGeometry(.254*scale,.008,4,19)
      .rotateX(PI/2).translate(x,y+h*scale,z),0xe1c791,cross)
    for(let i=0;i<12;i++){
      const a=i*2.4, r=(.074+random()*.27)*scale
      const h=(.66+random()*.54)*scale
      const end:Point=[x+cos(a)*r,y+h,z+sin(a)*r]
      rod([x,y+.395*scale,z],end,.011*scale,0x668149,leaf,5)
      for(let j=0;j<5;j++){
        const angle=a+j*2.36, t=.27+.12*j
        const g=new T.SphereGeometry(1,5,3).scale(.031*scale,.019*scale,.126*scale)
          .rotateX(-.49+.41*random()).rotateY(angle)
        add(g.translate(x+cos(a)*r*t+sin(angle)*.094*scale,
          y+.427*scale+(h-.395*scale)*t,z+sin(a)*r*t+cos(angle)*.094*scale),
          pick([0x61875d,0x7c9655,0x506f5a,0x9aaa54]),leaf)
      }
      const tint=pick(flowers)
      for(let j=0;j<5;j++){
        const angle=j*1.257
        gem(end[0]+.04*cos(angle)*scale,end[1]+.018*sin(angle)*scale,end[2]+.04*sin(angle)*scale,
          .039*scale,.03*scale,.039*scale,tint,leaf)
      }
      gem(end[0],end[1]+.022*scale,end[2],.027*scale,.02*scale,.027*scale,0xe1aa41,leaf)
    }
  }
  planter(6.559,3.935,1.28,0x769b93,[0xf7e094,0xfffbdd,0xffedbc])
  planter(6.804,4.487,.808,0xb77357,[0xf8a98a,0xf1c1ae])
  planter(6.36,.042,.994,0xbd8867,[0xf7e094,0xead785,0xfffadb])

  const geometry=new T.BufferGeometry()
  geometry.setAttribute('position',new T.Float32BufferAttribute(pos,3))
  geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3))
  geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3))
  geometry.setAttribute('surface',new T.Float32BufferAttribute(kinds,1))
  geometry.setIndex(index)
  const home=new T.Mesh(geometry,pigments())
  home.castShadow=home.receiveShadow=true
  root.add(home)
  return root
}
