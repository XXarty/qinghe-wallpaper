import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { PaperGarden } from './PaperGarden'
import type { Farm } from './farm/model'
import { SceneLight } from './SceneLight'
import { Swimmers } from './Swimmers'
import { NappingCat } from './NappingCat'
import './paper.css'

type SceneState={field:boolean,eco:boolean,farm:Farm,lamp:boolean,now:number,wallpaper:boolean,paused:boolean,sunlight:number}
type SceneActions={action:(key:string)=>void,hover:(key:string,x:number,y:number)=>void}

const roomSpots:[string,number,number,number,number][]=[
  ['flowers',11,39,13,38],['tea',23,61,14,17],
  ['cat',37,60,10,11],['book',47,59,9,10],['lantern',68,16,8,23],
  ['chair',78,53,17,27],['shelf',56,29,9,36],['scroll',80,18,7,27],
  ['drawer',67,52,14,14]
]

const streetSpots:typeof roomSpots=[
  ['bao',18,35,14,38],['teaHouse',34,32,11,30]
]

// The white paper in the window opening acts as a luminance matte. Restrict
// it to the inner edges of the jambs, preserving the sunlit white plaster.
// Flowers, mullions and brush tips occlude passers-by at their true outlines.
function RoomFrame(){
  return <svg className="room-frame" viewBox="0 0 1672 941" preserveAspectRatio="none" aria-hidden="true">
    <defs>
      <image id="study" href="./art/nook.webp" width="1672" height="941"/>
      <filter id="ink" colorInterpolationFilters="sRGB" x="0" y="0" width="100%" height="100%">
        <feColorMatrix type="matrix" values="1 0 0 0 0  0 1 0 0 0  0 0 1 0 0  0 -8 -8 0 14.85"/>
      </filter>
      <clipPath id="solid">
        <path clipRule="evenodd" d="M0 0H1672V941H0Z M177 69L905 309V509L177 618Z"/>
      </clipPath>
      <clipPath id="cut"><path d="M176 68L906 308V510L176 619Z"/></clipPath>
    </defs>
    <use href="#study" clipPath="url(#solid)"/>
    <g clipPath="url(#cut)"><use href="#study" filter="url(#ink)"/></g>
  </svg>
}

function Street({field}:{field:boolean}){
  // The feet trace lines towards the same vanishing point as the stone road.
  // The same eight-frame sequences animate both outdoor views.
  return <div className={'street'+(field?' market':'')} aria-hidden="true">
    <i className="walker porter"><i/></i>
    <i className="walker neighbor"><i/></i>
    <i className="walker seller"><i/></i>
    <i className="mist buns"/>
  </div>
}
function Glints({field,market}:{field:boolean,market:boolean}){
  return <div className="glints" aria-hidden="true">
    {Array.from({length:10},(_,i)=><i key={i} style={{
      left:(market?53+i*7.64%28:field?80+i*3.353%12:28+i*17.37%60)+'%',top:(market?64+i*5.79%21:field?47+i*5.79%15:65+i*4.79%10)+'%',
      width:(.26+i%4*.19)+'%',animationDelay:-i*.62+'s'
    }}/>)}
  </div>
}

export function PaperScene({config,action,hover,tips,market}:SceneActions&{config:SceneState,market:boolean,tips:Record<string,string>}){
  const {field,now,lamp,eco,farm}=config
  const light=config.sunlight
  const awake=light>.3
  const [touch,setTouch]=useState({key:'',n:0})
  const [pets,setPets]=useState(0)
  useEffect(()=>setTouch(current=>current.key?{key:'',n:current.n}:current),[field,market])
  const swim=useRef<((time:number)=>void)|null>(null)
  const [hidden,setHidden]=useState(document.hidden)
  const [reduce,setReduce]=useState(()=>matchMedia('(prefers-reduced-motion: reduce)').matches)
  const area=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const media=matchMedia('(prefers-reduced-motion: reduce)')
    const preference=()=>setReduce(media.matches)
    const change=()=>setHidden(document.hidden)
    media.addEventListener('change',preference)
    document.addEventListener('visibilitychange',change)
    return ()=>{
      media.removeEventListener('change',preference)
      document.removeEventListener('visibilitychange',change)
    }
  },[])
  const muted=eco||hidden||config.paused||reduce
  // The animals, pedestrians, steam and reflections use one clock. CSS
  // animation timelines stay paused between samples, including in wallpaper
  // mode where compositor-only animations otherwise run at display refresh.
  const progress=useRef(0)
  useEffect(()=>{
    if(muted||!area.current)return
    const animations=area.current.getAnimations({subtree:true}).filter(a=>
      a instanceof CSSAnimation&&a.effect?.getTiming().iterations===Infinity&&a.playState==='paused')
    if(!animations.length&&!swim.current)return
    const start=performance.now()-progress.current
    const draw=()=>{
      progress.current=performance.now()-start
      for(const a of animations)a.currentTime=progress.current
      swim.current?.(progress.current)
    }
    draw()
    const id=setInterval(draw,config.wallpaper?200:125)
    return ()=>clearInterval(id)
  },[field,market,muted,awake,config.wallpaper])
  const vars={'--night':1-light,'--glow':lamp?1:0,'--room-light':1-(1-light)**1.35*(lamp ? .34 : .55)} as CSSProperties
  const plate=market?'lane':field?'garden':'bank'
  const sky={backgroundImage:'url(./art/'+plate+'.webp)'}
  return <div className={'painting'+(!field?' nook':'')+(muted?' still':'')} ref={area} style={vars}
    onClick={()=>action('')} onPointerLeave={()=>hover('',0,0)}>
    <div className="paper-world">
      <div className={'wash '+(market?'lane':field?'garden':'panorama')} style={sky}>
        {!market&&<div className="river-wash" aria-hidden="true"><i/></div>}
        {field&&awake&&<Street field={!market}/>}
        {!muted&&<Glints field={field} market={market}/>}
        {field&&!market&&<PaperGarden farm={farm} now={now} action={action} hover={hover}/>}
        {!market&&<Swimmers key={plate} ref={swim} garden={field} label={tips.duck} muted={muted}
          action={action} hover={hover}/>}
        <SceneLight scene={plate} light={light}/>
      </div>
      {!field&&<>
        <div className="desk-art"><RoomFrame/><NappingCat pet={pets}/></div>
        <div className="warmth"/>
        <i className="mist cuppa"/>
      </>}
      {(!field||market)&&(market?streetSpots:roomSpots).map(([key,x,y,w,h])=>
          <button key={key} className={'spot spot-'+key} style={{left:x+'%',top:y+'%',width:w+'%',height:h+'%'}}
            aria-label={tips[key]} onPointerEnter={e=>{if(e.pointerType!=='touch')hover(key,e.clientX,e.clientY)}}
            onPointerLeave={()=>hover('',0,0)}
            onClick={e=>{
              e.stopPropagation()
              if(key==='cat')setPets(n=>n+1)
              setTouch({key,n:touch.n+1})
              action(key)
            }}>
            {touch.key===key&&<span key={touch.n} aria-hidden="true" className="response">
              {key==='cat'?'♡':key==='flowers'?'❀':key==='tea'?'♨':''}
            </span>}
          </button>)}
    </div>
  </div>
}
