import { useState, type ReactNode } from 'react'
import { Bird, Check, CloudRain, Droplets, Leaf, Music2, Pause, Play, RotateCcw, SkipBack, SkipForward, Volume2, Waves, X } from 'lucide-react'
import { ambiences, tracks, type AudioSettings } from './audio'
import { BASE, CROPS, NAMES, RECIPES, isBase, canPlant, type Crop, type Farm } from './farm/model'
import { configure, remaining, reset, selectPhase, type Timer, type Phase } from './timer'

export const phaseName={focus:'专注',short:'小憩',long:'长休'}
export const pad=(n:number)=>String(n).padStart(2,'0')
export function format(timer:Timer,now:number){
  const seconds=Math.ceil(remaining(timer,now)/1000)
  return pad(Math.floor(seconds/60))+':'+pad(seconds%60)
}

export function Panel({label,close,children,position='right'}:{
  label:string,close:()=>void,children:ReactNode,position?:string
}) {
  return <section className={'panel '+position} role="dialog" aria-label={label}>
    <div className="panel-title"><h2>{label}</h2><button className="icon close" aria-label="关闭" onClick={close}><X/></button></div>
    {children}
  </section>
}

export function TimerPanel({timer,set,toggle,now,embedded}:{
  timer:Timer,set:(t:Timer)=>void,toggle:()=>void,now:number,embedded:boolean
}){
  const [mins,setMins]=useState(String(timer.lengths[timer.phase]))
  const adjust=(by:number)=>{
    const n=Math.min(90,Math.max(1,timer.lengths[timer.phase]+by))
    setMins(String(n))
    set(configure(timer,{[timer.phase]:n}))
  }
  const apply=()=>{
    const n=Number(mins)
    if(n>=1&&n<=90&&Number.isInteger(n))set(configure(timer,{[timer.phase]:n}))
    else setMins(String(timer.lengths[timer.phase]))
  }
  return <>
    <div className="tabs">
      {(Object.keys(phaseName) as Phase[]).map(phase=><button key={phase} aria-pressed={phase===timer.phase}
        onClick={()=>{set(selectPhase(timer,phase));setMins(String(timer.lengths[phase]))}}>{phaseName[phase]}</button>)}
    </div>
    <div className="clock-large">{format(timer,now)}</div>
    <div className="timer-actions">
      <button className="main-btn" onClick={toggle}>{timer.until?'暂停':timer.left===timer.lengths[timer.phase]*60000?'开始':'继续'}</button>
      <button className="icon" aria-label="重置" title="重置" onClick={()=>set(reset(timer))}><RotateCcw/></button>
    </div>
    <div className="line duration"><label htmlFor="mins">{phaseName[timer.phase]}时长</label>
      {embedded?<div className="nudge">
        <button aria-label="缩短一分钟" onClick={()=>adjust(-1)}>−</button>
        <span>{mins} 分钟</span>
        <button aria-label="延长一分钟" onClick={()=>adjust(1)}>＋</button>
      </div>:<div><input id="mins" type="number" min="1" max="90" value={mins} onChange={e=>setMins(e.target.value)}
        onBlur={apply} onKeyDown={e=>{if(e.key==='Enter')e.currentTarget.blur()}}/> 分钟</div>}</div>
    <p>已完成 {timer.done} 次专注 · 每四轮长休一次</p>
  </>
}
export function Player({sound,change}:{sound:AudioSettings,change:(p:Partial<AudioSettings>)=>void}){
  const index=tracks.findIndex(t=>t.id===sound.track)
  const move=(n:number)=>change({track:tracks[(index+n+tracks.length)%tracks.length].id,playing:true})
  const icons={birds:Bird,stream:Waves,rain:CloudRain,volume:Volume2}
  const slider=(id:keyof typeof icons,name:string)=>{
    const Icon=icons[id]
    return <label className="mix" key={id}><Icon/>{name}
      <input aria-label={name} type="range" min={0} max={100} value={Math.round(sound[id]*100)} onChange={e=>change({[id]:Number(e.target.value)/100})}/>
    </label>
  }
  return <>
    <div className="song"><Music2/>{tracks[index].name}<small>Lo-fi · {tracks[index].bpm} BPM</small></div>
    <div className="transport">
      <button className="icon" aria-label="上一首" onClick={()=>move(-1)}><SkipBack/></button>
      <button className="round" aria-label={sound.playing?'暂停音乐':'播放音乐'} onClick={()=>change({playing:!sound.playing})}>
        {sound.playing?<Pause/>:<Play/>}
      </button>
      <button className="icon" aria-label="下一首" onClick={()=>move(1)}><SkipForward/></button>
    </div>
    {slider('volume','音乐')}
    <div className="divider"/>
    {ambiences.map(t=>slider(t.id,t.name))}
    <button className="wide-btn" onClick={()=>change({playing:false,rain:0,stream:0,birds:0})}>全部静音</button>
  </>
}

export function SeedBox({farm,sow}:{farm:Farm,sow:(crop:Crop)=>void}){
  return <>
    <p>选择一粒种子，明天此时就能收获。</p>
    <div className="seeds">{CROPS.map((crop,i)=>
      <button key={crop} className={'seed c'+i} disabled={!canPlant(farm,crop)} onClick={()=>sow(crop)}>
        <Leaf/>{NAMES[crop]} <small>{isBase(crop)?'∞':'× '+farm.seeds[crop]}</small>
      </button>)}</div>
    <p>采收相邻成熟的异种作物，可获得杂交种。</p>
  </>
}

export function Barn({farm}:{farm:Farm}){
  const [guide,show]=useState(false)
  return <>
    <div className="tabs">
      <button aria-pressed={!guide} onClick={()=>show(false)}>我的收成</button>
      <button aria-pressed={guide} onClick={()=>show(true)}>种植手记</button>
    </div>
    {guide?<div className="guide">
      <p>点空地播种，点幼苗浇水，每格多收一份。所有品种满 24 小时成熟，离线也会生长。</p>
      <p>上下左右相邻的异种同时成熟，先采一株就能留种。变种按原家族配对，采收还会返种。</p>
      {RECIPES.map(([a,b,c])=><div key={a+b} className="line"><span>{NAMES[a]} × {NAMES[b]}</span><b>{NAMES[c]}</b></div>)}
      <p>同品种种成 2 × 2，全部成熟后合成硕大作物。点任意一格一起收，基础产量翻倍。</p>
    </div>:<div className="stock">
      <div><span>作物</span><span>收成</span><span>种子</span><span>硕大</span></div>
      {CROPS.map((crop,i)=><div key={crop} className={'c'+i}><span><Leaf/>{NAMES[crop]}</span>
        <span>{farm.stock[crop]}</span><span>{BASE.includes(crop)?'∞':farm.seeds[crop]}</span><span>{farm.giants[crop]}</span></div>)}
    </div>}
  </>
}

export function Setting({text,value,onChange,icon}:{text:string,value:boolean,onChange:()=>void,icon?:ReactNode}){
  return <button className="line setting" role="switch" aria-checked={value} onClick={onChange}>
    <span>{icon??<Droplets/>}{text}</span><i>{value&&<Check size={14}/>}</i>
  </button>
}
