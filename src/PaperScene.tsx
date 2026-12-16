import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { PaperGarden } from './PaperGarden'
import type { SceneActions, SceneState } from './world/scene'
import { daylight } from './daylight'
import './paper.css'

const spots:[string,number,number,number,number][]=[
  ['bao',23,28,12,28],['teaHouse',36,27,10,19],
  ['flowers',13,38,15,31],['tea',23,61,15,16],
  ['cat',60,63,14,16],['book',74,70,12,10],['lantern',73,12,9,32]
]

const roomSpots:typeof spots=[
  ['bao',17,25,6,16],['teaHouse',23,23,7,14],
  ['flowers',11,39,13,38],['tea',23,61,14,17],
  ['cat',37,60,10,11],['book',47,59,9,10],['lantern',68,16,8,23],
  ['chair',78,53,17,27],['shelf',56,29,9,36],['scroll',80,18,7,27],
  ['drawer',67,52,14,14]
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
  // The sprite atlas is baked from the articulated villagers in world/people.
  return <div className={'street'+(field?' market':'')} aria-hidden="true">
    <i className="walker porter"><i/></i>
    <i className="walker neighbor"><i/></i>
    <i className="walker seller"><i/></i>
    <i className="mist buns"/>
  </div>
}
function Glints({field}:{field:boolean}){
  return <div className="glints" aria-hidden="true">
    {Array.from({length:20},(_,i)=><i key={i} style={{
      left:(field?79+i*3.353%15:53+i*7.64%28)+'%',top:(field?40:64)+i*5.79%21+'%',
      width:(.26+i%4*.19)+'%',animationDelay:-i*.62+'s'
    }}/>)}
  </div>
}

export function PaperScene({config,action,hover,tips,nook}:SceneActions&{config:SceneState,nook:boolean,tips:Record<string,string>}){
  const {field,now,lamp,eco,view,farm}=config
  const light=daylight(new Date(now))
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
  },[field])
  const muted=eco||hidden
  const vars={'--night':1-light,'--glow':lamp?1:0} as CSSProperties
  const sky={backgroundImage:'url(./art/'+(field?'garden':view)+'.webp)'}
  return <div className={'painting'+(nook&&!field?' nook':'')+(muted?' still':'')} ref={area} style={vars}
    onClick={()=>action('')} onPointerLeave={()=>hover('',0,0)}>
    <div className="paper-world">
      <div className={'wash '+(field?'garden':'panorama')} style={sky}>
        {(view==='lane'||field)&&light>.29&&<Street field={field}/>}
        {(view==='lane'||field)&&!muted&&<Glints field={field}/>}
        {field&&<PaperGarden farm={farm} now={now} action={action} hover={hover}/>}
        <div className="moonlight"/>
        {view==='lane'&&!field&&<i className="shop-light"/>}
      </div>
      {!field&&<>
        <div className="desk-art">{nook&&<RoomFrame/>}</div>
        <div className="warmth"/>
        <i className="mist cuppa"/>
        {(nook?roomSpots:spots).map(([key,x,y,w,h])=>view!=='lane'&&(key==='bao'||key==='teaHouse')?null:
          <button key={key} className={'spot spot-'+key} style={{left:x+'%',top:y+'%',width:w+'%',height:h+'%'}}
            aria-label={tips[key]} onPointerEnter={e=>{if(e.pointerType!=='touch')hover(key,e.clientX,e.clientY)}}
            onPointerLeave={()=>hover('',0,0)}
            onClick={e=>{e.stopPropagation();setTouch({key,n:touch.n+1});action(key)}}>
            {touch.key===key&&<span key={touch.n} aria-hidden="true" className="response">
              {key==='cat'?'♡':key==='flowers'?'❀':key==='tea'?'♨':''}
            </span>}
          </button>)}
      </>}
    </div>
  </div>
}
