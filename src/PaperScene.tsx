import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { PaperGarden } from './PaperGarden'
import type { Farm } from './farm/model'
import { daylight } from './daylight'
import './paper.css'

type SceneState={field:boolean,eco:boolean,farm:Farm,lamp:boolean,now:number,wallpaper:boolean,paused:boolean}
type SceneActions={action:(key:string)=>void,hover:(key:string,x:number,y:number)=>void}

const roomSpots:[string,number,number,number,number][]=[
  ['duck',43,45,7.4,7],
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
      left:(market?53+i*7.64%28:field?80+i*3.353%12:46+i*7.64%42)+'%',top:(market?64+i*5.79%21:field?47+i*5.79%15:78+i*4.79%17)+'%',
      width:(.26+i%4*.19)+'%',animationDelay:-i*.62+'s'
    }}/>)}
  </div>
}

export function PaperScene({config,action,hover,tips,market}:SceneActions&{config:SceneState,market:boolean,tips:Record<string,string>}){
  const {field,now,lamp,eco,farm}=config
  const light=daylight(new Date(now))
  const awake=light>.29
  const [touch,setTouch]=useState({key:'',n:0})
  const [hidden,setHidden]=useState(document.hidden)
  const area=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const change=()=>setHidden(document.hidden)
    document.addEventListener('visibilitychange',change)
    return ()=>document.removeEventListener('visibilitychange',change)
  },[])
  useEffect(()=>{
    if(area.current)area.current.scrollLeft=(area.current.scrollWidth-area.current.clientWidth)/2
  },[field,market])
  const muted=eco||hidden||config.paused
  // Keep the street, tea steam and reflections on one slow clock. CSS
  // animation timelines stay paused between samples, including in wallpaper
  // mode where compositor-only animations otherwise run at display refresh.
  const progress=useRef(0)
  useEffect(()=>{
    if(muted||!area.current)return
    const animations=area.current.getAnimations({subtree:true}).filter(a=>
      a instanceof CSSAnimation&&['stroll','to-market','gait','curl','gleam'].includes(a.animationName))
    if(!animations.length)return
    const start=performance.now()-progress.current
    const draw=()=>{
      progress.current=performance.now()-start
      for(const a of animations)a.currentTime=progress.current
    }
    draw()
    const id=setInterval(draw,config.wallpaper?200:125)
    return ()=>clearInterval(id)
  },[field,market,muted,awake,config.wallpaper])
  const vars={'--night':1-light,'--glow':lamp?1:0} as CSSProperties
  const sky={backgroundImage:'url(./art/'+(market?'lane':field?'garden':'bank')+'.webp)'}
  return <div className={'painting'+(!field?' nook':'')+(muted?' still':'')} ref={area} style={vars}
    onClick={()=>action('')} onPointerLeave={()=>hover('',0,0)}>
    <div className="paper-world">
      <div className={'wash '+(market?'lane':field?'garden':'panorama')} style={sky}>
        {field&&awake&&<Street field={!market}/>}
        {!muted&&<Glints field={field} market={market}/>}
        {field&&!market&&<PaperGarden farm={farm} now={now} action={action} hover={hover}/>}
        <div className="moonlight"/>
        {!field&&<>
          <i className="bank-edge"/>
          <i className="window-light"/>
          {touch.key==='duck'&&<i className="rings" key={touch.n}/>}
        </>}
      </div>
      {!field&&<>
        <div className="desk-art"><RoomFrame/></div>
        <div className="warmth"/>
        <i className="mist cuppa"/>
      </>}
      {(!field||market)&&(market?streetSpots:roomSpots).map(([key,x,y,w,h])=>
          <button key={key} className={'spot spot-'+key} style={{left:x+'%',top:y+'%',width:w+'%',height:h+'%'}}
            aria-label={tips[key]} onPointerEnter={e=>{if(e.pointerType!=='touch')hover(key,e.clientX,e.clientY)}}
            onPointerLeave={()=>hover('',0,0)}
            onClick={e=>{e.stopPropagation();setTouch({key,n:touch.n+1});action(key)}}>
            {touch.key===key&&<span key={touch.n} aria-hidden="true" className="response">
              {key==='cat'?'♡':key==='flowers'?'❀':key==='tea'?'♨':''}
            </span>}
          </button>)}
    </div>
  </div>
}
