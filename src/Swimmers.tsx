import { memo, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type Ref } from 'react'
import { riverRoute, type Bird } from './river'
import './swimmers.css'

// Local painted shapes in units of one adult body, with the waterline at y=0.
// The breast, far wing and neck overlap differently on the two halves of a turn.
const paint=<defs>
  <linearGradient id="porcelain" x2=".1" y2="1">
    <stop stopColor="#fffdf3"/><stop offset=".52" stopColor="#fffef6"/>
    <stop offset=".81" stopColor="#f6e3c3"/><stop offset="1" stopColor="#aaa79c"/>
  </linearGradient>
  <linearGradient id="duckling" x2=".22" y2="1">
    <stop stopColor="#ffffc9"/><stop offset=".4" stopColor="#ffe568"/>
    <stop offset=".79" stopColor="#f6b438"/><stop offset="1" stopColor="#bf762b"/>
  </linearGradient>
  <linearGradient id="pinions" x2=".2" y2="1">
    <stop stopColor="#fffdf7"/><stop offset=".45" stopColor="#fff8de"/>
    <stop offset=".87" stopColor="#ded1c4"/><stop offset="1" stopColor="#c5bbb6"/>
  </linearGradient>
  <linearGradient id="bill" x2="0" y2="1">
    <stop stopColor="#ffe473"/><stop offset=".64" stopColor="#f9a328"/><stop offset="1" stopColor="#b66321"/>
  </linearGradient>
  <linearGradient id="milk" x2="0" y2="1">
    <stop stopColor="#fffef8"/><stop offset=".71" stopColor="#fffcf1"/>
    <stop offset="1" stopColor="#fff1cd"/>
  </linearGradient>
  <linearGradient id="down" x2=".15" y2="1">
    <stop stopColor="#fffdd1"/><stop offset=".56" stopColor="#ffea79"/>
    <stop offset="1" stopColor="#ffce4c"/>
  </linearGradient>
</defs>

const eye=<g transform="scale(.76)">
  <ellipse fill="#7f6042" rx="2.9" ry="2.75"/><circle r="2.35" fill="#322823"/>
  <circle cx=".94" cy="-.83" r=".87" fill="white"/>
</g>
const feathers=<g>
  <path fill="url(#pinions)" d="M11-16Q4-31-14-28Q-28-25-41-29Q-37-22-31-19L-36-19Q-31-14-24-14L-27-12Q-20-8-13-9L-15-7C-4-4 13-7 11-16Z"/>
  <path fill="#fffbf2" d="M10-17Q5-27-8-26Q-19-24-31-25L-19-20L-24-19Q-15-17-10-18L-15-16Q-9-14-5-15L-8-13Q-2-11 3-13L1-11Q11-11 10-17"/>
  <path fill="none" stroke="#ba8a50" opacity=".55" strokeWidth="1" d="M-38-25Q-29-18-21-19M-30-17Q-20-12-13-14M-17-11L-10-10M-5-9Q2-6 6-11"/>
  <path fill="#efd2ac" d="M-30-24L-22-20L-26-23ZM-13-23L-6-21L-10-21ZM-10-17L-1-15L-5-15Z"/>
</g>

function Swimmer({bird,small=false,t,nod}:{bird:Bird,small?:boolean,t:number,nod:number}) {
  const s=Math.abs(bird.side), f=bird.toward, back=f<0
  const down=Math.sin(t*(small?5.6:3.24))
  const turn=1-s
  const coat=small?'url(#duckling)':'url(#porcelain)'
  const neckHeight=small?-36:-44
  const headX=(small?24:28)*s+nod*9*s
  const headY=neckHeight+4*f+1.45*down+24*nod
  const breast=<g>
    <ellipse cy="-13.1" rx={23+s*17} ry="14.6" fill={coat}/>
    <g transform={`scale(${.59+.41*s} 1)`} opacity={Math.min(1,s*2)}>
      <path fill={coat} d="M-41-16Q-46-22-49-31Q-42-23-30-25Q-9-33 8-26Q18-21 27-24C48-28 44-5 28-1C10 3-31 3-37-6Z"/>
      <path fill="#8f6b59" opacity=".24" d="M-39-15Q-26 0-2-4L-5-1L-22-1Q-36-2-39-15Z"/>
      <path fill={small?'#fff89e':'#fffefa'} d="M-27-23Q-8-32 10-24L6-23Q1-25-8-24L-5-23L-17-24L-15-23Z"/>
    </g>
    <g opacity={.19+.81*s} transform={`translate(${-19*turn} 0) scale(${.26+.74*s} 1) rotate(${down*2})`}>
      {small?<path fill="#fff1a3" d="M11-14Q5-24-13-21Q-23-19-36-24Q-28-15-19-14L-25-13Q-9-6 1-9Q10-8 11-14"/>:feathers}
    </g>
    <g fill={small?'#db830e':'#bb9578'} opacity=".49">
      <path d="M-21-9L-19-7L-14-7L-18-6ZM-12-5L-7-3L-3-5L-6-4ZM-4-8L0-8L4-11L1-8Z"/>
      <path d="M7-5L11-4L13-6L12-4L9-4ZM17-8L20-8L21-10L21-8L18-7Z"/>
    </g>
    {back&&<path opacity={turn} fill={small?'#fff295':'#fffdf9'} d="M-16-10Q-12-16-13-23L-6-20L-8-24L4-19L9-25L11-18L16-18Q9-4-6-5Z"/>}
  </g>
  const face=small?'url(#down)':'url(#milk)'
  const head=<g>
    <path fill={face} d={`M${13*s-10}-7Q${headX-5} -20 ${headX-10} ${headY-2}L${headX+7} ${headY-2}C${headX+2} ${headY+12} ${32*s+15} -15 ${25*s+8} -6Q${16*s} 1 ${13*s-10}-7Z`}/>
    <path d={`M${headX-7} ${headY+4}q0 12 -7 18q8-4 13-16L${headX-5} ${headY+8}Z`} fill="#b28970" opacity=".25"/>
    <g transform={`translate(${headX} ${headY}) rotate(${s*(nod*37+down*3)}) scale(${small?1.33:1})`}>
      <path d="M-10 4Q-13-7-4-10Q6-14 11-4L12 1Q10 9 3 10L2 8L-2 10L-2 8L-6 9Z" fill={face}/>
      <path d="M-9-5Q-6-12 2-10L0-9Q6-10 10-5Q0-10-9-5" fill="#fffef5"/>
      <path fill="#f7afb1" opacity=".45" d="M-2 3q3-3 6-.6q-2 4-6 .6"/>
      {(!back||s>.32)&&<g transform={`translate(${(back?12.5:9)*s} ${2.6+3.3*f}) scale(${.88+.12*s} 1)`}>
        <path fill="url(#bill)" stroke="#bd711d" strokeWidth=".55" d={`M${-6*turn}-1Q4-2 ${5+10*s} 4Q${7*s} 8 ${-7*turn} 3Z`}/>
        <path stroke="#ad551a" strokeWidth=".68" fill="none" d={`M0 2L${4+9*s} 4`}/>
        <circle cx="2" cy=".5" r=".66" fill="#824624"/>
      </g>}
      {(!back||s>.43)&&<g transform={`translate(${back?10-5*s:7-3*s} -2)`}>{eye}</g>}
      {f>.92&&<g transform={`translate(${-7-6*s} -2)`}>{eye}</g>}
    </g>
  </g>
  return <g className={small?'swimmer-young':'swimmer-adult'}
    transform={`translate(${bird.x} ${bird.y+down*bird.size}) scale(${bird.side<0?-bird.size:bird.size} ${bird.size})`}>
    {back?head:breast}
    {back?breast:head}
    <path fill="#fffde4" opacity=".87" d="M-34-1L-14 0L-23 1L4 2L10 1L-1 0L18-1L24 0L37-2L25 1L3 3L-25 2Z"/>
  </g>
}

// Broken strokes keep the reflections attached to the water instead of the
// feathers. The short wake trails behind the heading of each bird.
function Wake({bird:b,t,small=false}:{bird:Bird,t:number,small?:boolean}){
  const ripple=(t*(small?1.3:.81))%1
  const x=32*b.side
  return <g transform={`translate(${b.x} ${b.y}) scale(${b.size})`}>
    <ellipse rx={43-16*Math.abs(b.toward)} ry="7" fill="#20685b" opacity=".39"/>
    <g fill={small?'#ffdd58':'#fffbe4'} opacity=".73">
      {Array.from({length:9},(_,i)=>{
        const w=i<4?34-i*4:12-i*.41
        const cx=(i<4 ? .13 : .86)*x+Math.sin(t*3.7+i*1.54)*6
        return <path key={i} opacity={1-.068*i}
          d={`M${cx-w} ${4+i*4.5}l${w} -1.7l${w*1.18} 1.2l${-w*.7} 1.1l${-w*.42} 1.8Z`}/>
      })}
    </g>
    <g fill="none" stroke="#ffffe8" strokeWidth="1.6" strokeLinecap="round">
      <ellipse rx={47-12*Math.abs(b.toward)} ry="7" opacity=".74" strokeDasharray="24 5 47 30 18 7"/>
      <ellipse cx={-b.side*12*ripple} cy={-b.toward*6*ripple} rx={48+19*ripple} ry={7+8*ripple}
        opacity={(1-ripple)*.83} strokeDasharray="36 4 11 23 57 7"/>
      <g opacity={b.side**2*.81} transform={`scale(${b.side<0?-1:1} 1) skewY(${26*b.toward})`}>
        <path d="M-26 4Q-49 9-83 12T-144 23M-35-5Q-58-9-80-10T-131-17" strokeDasharray="25 3 8 2 27 8 12 4"/>
        <path d="M-39 3Q-78 9-117 11M-29-3Q-50-7-102-7" opacity=".72"/>
      </g>
    </g>
  </g>
}

type Props={
  ref:Ref<(time:number)=>void>, garden:boolean, label:string, muted:boolean,
  action:(key:string)=>void,hover:(key:string,x:number,y:number)=>void
}
const pct=(n:number)=>n*100+'%'
export const Swimmers=memo(function Swimmers({ref,garden,label,action,hover,muted}:Props){
  const [time,setTime]=useState(0)
  const [edge,setEdge]=useState(1672)
  const [tap,setTap]=useState<{x:number,y:number,time:number,n:number}|null>(null)
  const box=useRef<HTMLDivElement>(null)
  useImperativeHandle(ref,()=>setTime,[])
  // The garden is cropped on portrait displays. Keep both birds in the
  // visible reach near the bridge, including on multi-monitor layouts.
  useLayoutEffect(()=>{
    const water=box.current
    if(!garden||!water)return
    const measure=()=>{
      const r=water.getBoundingClientRect()
      if(r.width)setEdge(1672*(innerWidth-r.left)/r.width)
    }
    const observer=new ResizeObserver(measure)
    observer.observe(water)
    window.addEventListener('resize',measure)
    measure()
    return ()=>{observer.disconnect(); window.removeEventListener('resize',measure)}
  },[garden])

  const route=useMemo(()=>riverRoute(garden,edge),[garden,edge])
  const t=time/1000
  const age=tap?t-tap.time:10
  const response=Math.max(0,Math.min(1,age/1.12))
  const nod=Math.sin(Math.PI*response)**2
  const {adult:a,young:b}=route.sample(t,Math.sin(Math.PI*Math.min(1,age/3.2))**2)
  const x=Math.min(a.x-57*a.size,b.x-61*b.size)-8
  const y=Math.min(a.y-58*a.size,b.y-59*b.size)-9
  const w=Math.max(a.x+57*a.size,b.x+61*b.size)+8-x
  const h=Math.max(a.y+10,b.y+10)+9-y
  const adult=<Swimmer bird={a} t={t} nod={nod}/>
  const young=<Swimmer bird={b} t={t} small nod={0}/>
  return <div ref={box} className="duck-water">
    {tap&&<i key={tap.n} aria-hidden="true" className="rings" style={{left:pct(tap.x),top:pct(tap.y)}}/>}
    <button className="spot spot-duck" aria-label={label} style={{
      left:pct(x/route.width),top:pct(y/route.height),width:pct(w/route.width),height:pct(h/route.height)
    }}
      onPointerEnter={e=>{if(e.pointerType!=='touch')hover('duck',e.clientX,e.clientY)}}
      onPointerLeave={()=>hover('',0,0)}
      onClick={e=>{
        e.stopPropagation()
        setTap({time:muted?t-10:t,x:b.x/route.width,y:b.y/route.height,n:(tap?.n??0)+1})
        action('duck')
      }}>
      <svg aria-hidden="true" viewBox={`${x} ${y} ${w} ${h}`} preserveAspectRatio="none">
        {paint}
        <Wake bird={a} t={t}/><Wake bird={b} t={t} small/>
        {a.y<b.y?adult:young}
        {a.y<b.y?young:adult}
      </svg>
    </button>
  </div>
})
