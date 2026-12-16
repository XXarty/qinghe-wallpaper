import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { ArrowRight, ShoppingBasket as Basket, Bell, EyeOff, House, Lamp, Leaf, Maximize, Minimize, Music2, Pause, Play, Settings as Settings2, Sprout, Timer as Clock, Wallpaper } from 'lucide-react'
import { audio, defaultAudioSettings, type AudioSettings } from './audio'
import { harvest, NAMES, plant, plotInfo, restoreFarm, water, type Crop } from './farm/model'
import { restoreTimer, tick, toggle } from './timer'
import { LocalTime } from './LocalTime'
import { Sunrise, Download } from 'lucide-react'
import { Poetry } from './Poetry'
import { poems } from './poems'
import { SunPanel } from './SunPanel'
import { restorePlace } from './location'
import { bindDesktopPointer, engine, type NativeStatus } from './wallpaper'
import { daylight } from './daylight'
import { PaperScene } from './PaperScene'
import { Barn, format, pad, Panel, phaseName, Player, SeedBox, Setting, TimerPanel } from './ui'
import '@fontsource/cormorant-garamond/latin-600.css'
import './style.css'

const key='qinghe.v1'
function read(){
  try{return JSON.parse(localStorage.getItem(key)??'{}')??{}}catch{return {}}
}
const stored=read()
type Overlay='sound'|'settings'|'timer'|'barn'|'seed'|'plots'|'poem'|'sun'|null
function Branding(){
  return <div className="wordmark"><svg viewBox="0 0 74 36" aria-hidden="true">
      <circle cx="44" cy="12" r="8.8" fill="#ffe5a0" stroke="none"/>
      <path d="M1 29C13 27 21 8 30 11Q35 12 45 22M24 29C36 29 44 18 52 18S65 28 73 29M18 31q8-3 20-1t16 0m-27 4q6-1 13 0" strokeWidth="1.8" strokeLinecap="round"/></svg>
      青禾<span>闲</span></div>
}
function App(){
  const [now,setNow]=useState(Date.now)
  const [farm,setFarm]=useState(()=>restoreFarm(stored.farm,now))
  const [timer,setTimer]=useState(()=>restoreTimer(stored.timer,now))
  const [sound,setSound]=useState<AudioSettings>(defaultAudioSettings)
  const [native,setNative]=useState<NativeStatus>()
  const [tone,setTone]=useState<number[]|null>(null)
  const [market,setMarket]=useState(false)
  const [field,setField]=useState(stored.field===true)
  const [eco,setEco]=useState(stored.eco===true || (stored.eco==null && matchMedia('(prefers-reduced-motion: reduce)').matches))
  const [lamp,setLamp]=useState(stored.lamp!==false)
  const [bell,setBell]=useState(stored.bell!==false)
  const [quiet,setQuiet]=useState(false)
  const [full,setFull]=useState(false)
  const [panel,setPanel]=useState<Overlay>(null)
  const [selected,setSelected]=useState(-1)
  const [hover,setHover]=useState({id:'',x:0,y:0})
  const [message,setMessage]=useState('')
  const [stretch,setStretch]=useState(stored.stretch===true)
  const [showClock,setShowClock]=useState(stored.clock!==false)
  const [place,setPlace]=useState(()=>restorePlace(stored.place))
  const [poem,setPoem]=useState(()=>Number.isInteger(stored.poem)&&stored.poem>=0&&stored.poem<poems.length?stored.poem:-1)
  const [paused,setPaused]=useState(false)
  const [awake,setAwake]=useState(false)
  const idle=useRef(0)
  const wake=useCallback(()=>{
    setAwake(true)
    clearTimeout(idle.current)
    idle.current=window.setTimeout(()=>setAwake(false),5500)
  },[])
  const notice=useRef(0)
  const notify=useCallback((msg:string,delay=2500)=>{
    clearTimeout(notice.current)
    setMessage(msg)
    notice.current=window.setTimeout(()=>setMessage(''),delay)
  },[])
  const wallpaper=engine||native?.mode==='wallpaper'
  const hidden=quiet||(wallpaper&&!awake&&!panel)
  const inset=native?.insets
  const layout=wallpaper?{
    '--safe-top':(inset?.top??0)+'px','--safe-bottom':(inset?.bottom??44)+'px',
    '--safe-left':(inset?.left??0)+'px','--safe-right':(inset?.right??0)+'px'
  } as React.CSSProperties:undefined
  const minute=Math.floor(now/60_000)
  const date=new Date(minute*60_000)
  const sunlight=daylight(date,place)
  const light=Math.round(sunlight*10)
  useEffect(()=>{window.qinghe?.palette?.(field,light)},[field,light])
  // Invalidate a small static icon blend on scene changes, never on clock ticks.
  useEffect(()=>{
    if(wallpaper)window.qinghe?.refreshIcons?.()
  },[wallpaper,field,market,sunlight,lamp,stretch,farm,panel,hidden,poem,showClock,quiet,message,!!timer.until])
  const config={field,eco,lamp,now,farm,wallpaper,paused,sunlight}
  const close=()=>setPanel(null)
  const open=(item:Overlay)=>setPanel(panel===item?null:item)
  useEffect(()=>{
    const update=()=>setNow(Date.now())
    const full=()=>setFull(!!document.fullscreenElement)
    const onStatus=(s:NativeStatus)=>{
      setNative(s)
      setTone(s.color??null)
      if(s.error)notify(s.error,5200)
      setQuiet(false);close();setHover({id:'',x:0,y:0})
      if(s.mode==='wallpaper')wake()
    }
    window.qinghe?.status().then(onStatus)
    const off=window.qinghe?.onStatus(onStatus)
    const offColor=window.qinghe?.onColor?.(setTone)
    if(engine)window.wallpaperPropertyListener={setPaused:value=>{setPaused(value);update()}}
    document.addEventListener('visibilitychange',update)
    document.addEventListener('fullscreenchange',full)
    return ()=>{
      offColor?.();off?.();clearTimeout(idle.current)
      document.removeEventListener('visibilitychange',update)
      document.removeEventListener('fullscreenchange',full)
      if(engine)delete window.wallpaperPropertyListener
    }
  },[notify,wake])
  useEffect(()=>{
    if(!wallpaper)return
    const motion=(event:PointerEvent)=>{
      if(event.clientY>innerHeight-(inset?.bottom??44)-113)wake()
    }
    const reveal=()=>wake()
    const off=engine?undefined:bindDesktopPointer()
    window.addEventListener('pointermove',motion)
    window.addEventListener('click',reveal,true)
    wake()
    return ()=>{
      off?.()
      window.removeEventListener('pointermove',motion)
      window.removeEventListener('click',reveal,true)
    }
  },[wallpaper,inset,wake])
  // LocalTime supplies minute ticks. Only wake more often for a running
  // Pomodoro or at the exact instant a crop enters a new stage.
  useEffect(()=>{
    const time=Date.now()
    if(timer.until){
      const id=window.setInterval(()=>setNow(Date.now()),1000)
      return ()=>clearInterval(id)
    }
    let delay=Infinity
    if(field){
      for(const plot of farm.plots){
        if(!plot)continue
        for(const hours of [8,16,24]){
          const delta=plot.plantedAt+hours*3_600_000-time
          if(delta>0)delay=Math.min(delta,delay)
        }
      }
    }
    if(!Number.isFinite(delay)||delay>60_000)return
    const id=window.setTimeout(()=>setNow(Date.now()),delay+5)
    return ()=>clearTimeout(id)
  },[timer.until,field,timer.until?null:now,farm])
  useEffect(()=>{
    try{localStorage.setItem(key,JSON.stringify({timer,farm,field,eco,lamp,bell,stretch,clock:showClock,place,poem}))}
    catch{notify('无法写入本地存档，请检查可用空间。')}
  },[timer,farm,field,eco,lamp,bell,stretch,showClock,place,poem,notify])
  useEffect(()=>{
    const next=tick(timer,now)
    if(next===timer)return
    setTimer(next)
    const msg=timer.phase==='focus'?'一轮专注结束，歇一会儿吧。':'休息结束，可以开始下一轮了。'
    notify(msg,6000)
    if(bell){
      window.qinghe?.notify('青禾 · 番茄钟',msg)
      void audio.chime(timer.phase==='focus'?'focus':'break').catch(()=>{})
    }
  },[timer,now,bell,notify])
  function start(){
    const time=Date.now()
    if(bell&&!timer.until)void audio.unlock().catch(()=>{})
    setNow(time)
    setTimer(toggle(timer,time))
  }
  function changeAudio(p:Partial<AudioSettings>){
    const next={...sound,...p}
    setSound(next)
    void audio.set(next).catch(()=>{notify('暂时不能播放，请检查音频设备。');setSound(defaultAudioSettings);audio.dispose()})
  }
  function describe(i:number){
    const info=plotInfo(farm,i,now)
    if(!info)return '空地 · 播种'
    const name=(info.giant.length?'硕大':'')+NAMES[info.crop]
    if(info.stage===3)return name+' · '+(info.hybrids.length?'采收并留种':'采收')
    const min=Math.ceil(info.remaining/60000)
    return name+' · '+(info.watered?'已浇水':'点击浇水')+' · '+Math.floor(min/60)+'时'+min%60+'分后成熟'
  }
  function sow(crop:Crop){
    const time=Date.now()
    const next=plant(farm,selected,crop,time)
    if(next===farm)return
    setFarm(next)
    setNow(time)
    close()
    notify('已播下'+NAMES[crop]+'，再点一次可以浇水。')
  }
  function tend(i:number){
    const time=Date.now()
    setNow(time)
    const info=plotInfo(farm,i,time)
    if(!info){
      setSelected(i)
      setPanel('seed')
      return
    }
    const result=harvest(farm,i,time)
    close()
    if(result){
      setFarm(result.farm)
      const extra=[...new Set(result.hybrids)].map(c=>NAMES[c]+'种子 × '+result.hybrids.filter(x=>x===c).length)
      notify([(result.giant?'硕大':'')+NAMES[result.crop]+' × '+result.amount,...extra].join('　·　'),3400)
    }else if(!info.watered){
      setFarm(water(farm,i,time))
      notify(NAMES[info.crop]+'已浇水，收成多一份。')
    }else notify(describe(i))
  }
  function go(){
    close()
    setMessage('')
    setHover({id:'',x:0,y:0})
    setNow(Date.now())
    if(market){setMarket(false);return}
    setField(!field)
    if(!field&&!stored.seen){
      stored.seen=true
      notify('点空地播种，点幼苗浇水，点成熟作物采收。',4200)
    }
  }
  const handle=useRef((id:string)=>{})
  handle.current=id=>{
    if(quiet){setQuiet(false);return}
    if(panel){close();return}
    if(id.startsWith('plot-'))tend(Number(id.slice(5)))
    if(id==='home')go()
    if(id==='market'&&field){setMessage('');setHover({id:'',x:0,y:0});setMarket(true)}
    if(id==='duck')notify('水面漾开一圈涟漪，小鸭跟上了妈妈。')
    if(id==='bao')notify(sunlight>.3?'包子刚出笼，热气正好。':'包子铺收摊了，明早再来。')
    if(id==='teaHouse'){changeAudio({track:'tea',playing:true});notify('茶棚传来一曲《松窗煮茶》')}
    if(id==='lantern')setLamp(!lamp)
    if(id==='chair'){open('timer')}
    if(id==='drawer'){open('barn')}
    if(id==='shelf'){open('sound')}
    if(id==='cat')notify('小猫打了个呼噜，又眯上了眼。',1800)
    if(id==='tea')notify('茶汤正暖，歇一会儿。',1800)
    if(id==='flowers')notify('一枝春色入窗来。',1800)
    if(id==='book'||id==='scroll'){
      setMessage('')
      setPoem((poem+1)%poems.length)
      open('poem')
    }
  }
  useEffect(()=>{
    const onKey=(e:KeyboardEvent)=>{
      if(e.key==='Escape'){if(!panel&&!quiet)setMarket(false);close();setQuiet(false)}
      if(e.target instanceof HTMLInputElement||e.altKey||e.ctrlKey||e.metaKey||e.repeat)return
      if(e.key===' '&&!(e.target instanceof HTMLButtonElement)&&!panel){e.preventDefault();start()}
      if(e.key.toLowerCase()==='h'){close();setQuiet(x=>!x)}
    }
    window.addEventListener('keydown',onKey)
    return ()=>window.removeEventListener('keydown',onKey)
  })
  useEffect(()=>()=>audio.dispose(),[])
  const tips:Record<string,string>={market:'逛河街',duck:'逗逗小鸭',drawer:'查看收成',chair:'打开番茄钟',shelf:'打开随身听',scroll:'读一首诗',home:'回书房',bao:'包子铺',teaHouse:'听一曲茶乐',tea:'斟一杯茶',flowers:'轻拂花枝',cat:'摸摸小猫',book:'翻一页书',lantern:lamp?'熄灯':'点灯'}
  const tip=hover.id.startsWith('plot-')?describe(Number(hover.id.slice(5))):tips[hover.id]
  const areas=<div className="plotlist">{farm.plots.map((_,i)=><button key={i} onClick={()=>tend(i)}>
    <b>{pad(i+1)}</b>{describe(i)}</button>)}</div>
  const active=sound.playing||sound.rain+sound.stream+sound.birds>0
  return <main className={(field?'outside':'inside')+(wallpaper?' embedded':'')+(stretch?' stretch':'')} style={layout}>
    <PaperScene config={config} market={market} tips={tips}
      action={id=>handle.current(id)} hover={(id,x,y)=>setHover({id,x,y})}/>
    <header>{!hidden&&<Branding/>}<LocalTime paused={paused} visible={showClock&&!quiet} onMinute={setNow}
      sunny={sunlight>.3} openSun={()=>open('sun')}/></header>
    {!hidden&&<>
      <div className="shade"/>
      {tip&&!panel&&!message&&<span className="tip" style={{left:Math.min(innerWidth-145,Math.max(145,hover.x)),top:Math.max(48,hover.y-42)}}>{tip}</span>}
      <footer>
        <div className="travel">
          <button onClick={go}>{field&&!market?<House/>:<Sprout/>}{market?'回菜圃':field?'回书房':'去田园'}<ArrowRight className="arrow"/></button>
          {field&&!market&&<button aria-label="谷仓" title="谷仓和种植手记" onClick={()=>open('barn')}><Basket/></button>}
        </div>
        <div className="dock">
          <button onClick={()=>open('timer')} aria-label="番茄钟" title="番茄钟设置">
            <Clock/><span>{phaseName[timer.phase]}</span><strong>{format(timer,now)}</strong>
          </button>
          <button className="mini" aria-label={timer.until?'暂停计时':'开始计时'} title={timer.until?'暂停计时':'开始计时'} onClick={start}>{timer.until?<Pause/>:<Play/>}</button>
        </div>
        <nav>
          <button aria-label="随身听" title="随身听" className={active?'playing':''} onClick={()=>open('sound')}><Music2/></button>
          {!wallpaper&&<button aria-label={full?'退出全屏':'全屏'} title={full?'退出全屏':'全屏'} onClick={async()=>{
            try{if(document.fullscreenElement)await document.exitFullscreen();else await document.documentElement.requestFullscreen()}
            catch{notify('请使用系统菜单切换全屏。')}
          }}>{full?<Minimize/>:<Maximize/>}</button>}
          <button aria-label="设置" title="设置" onClick={()=>open('settings')}><Settings2/></button>
        </nav>
      </footer>
      {panel&&<div className="dismiss" onClick={close}/>}
      {panel==='poem'&&<Poetry index={poem} change={setPoem} close={close}/>}
      {panel==='sun'&&<SunPanel place={place} update={setPlace} now={now} embedded={wallpaper} close={close}/>}
      {panel==='timer'&&<Panel label="番茄钟" position="center" close={close}>
        <TimerPanel key={timer.phase} timer={timer} now={now} set={setTimer} toggle={start} embedded={wallpaper}/>
      </Panel>}
      {panel==='sound'&&<Panel label="随身听" close={close}><Player sound={sound} change={changeAudio}/></Panel>}
      {panel==='seed'&&<Panel label={'种子袋 · '+pad(selected+1)} position="seedbox" close={close}><SeedBox farm={farm} sow={sow}/></Panel>}
      {panel==='barn'&&<Panel label="谷仓" position="left" close={close}><Barn farm={farm}/><button className="wide-btn" onClick={()=>open('plots')}>逐块照料</button></Panel>}
      {panel==='plots'&&<Panel label="逐块照料" position="left" close={close}>{areas}</Panel>}
      {panel==='settings'&&<Panel label="设置" close={close}>
        <Setting text="显示实时时钟" value={showClock} icon={<Clock/>} onChange={()=>setShowClock(!showClock)}/>
        <button className="line setting" onClick={()=>open('sun')}><span><Sunrise/>所在地与日照</span>
          <small>{place?.name??'设置地点'}</small><ArrowRight/></button>
        <Setting text="拉伸铺满（不裁边）" value={stretch} icon={<Maximize/>} onChange={()=>setStretch(!stretch)}/>
        <Setting text="节能模式" value={eco} icon={<Leaf/>} onChange={()=>setEco(!eco)}/>
        <Setting text="计时结束提醒" value={bell} icon={<Bell/>} onChange={()=>setBell(!bell)}/>
        {!field&&<Setting text="窗边灯笼" value={lamp} icon={<Lamp/>} onChange={()=>setLamp(!lamp)}/>}
        <button className="line setting" onClick={()=>{close();setQuiet(true);notify('轻点画面或按 H 恢复界面')}}><span><EyeOff/>隐藏界面</span><small>H</small></button>
        {native?.supported&&<>
          <div className="desk-links">
            {window.qinghe?.openOptions&&<button onClick={()=>{close();window.qinghe?.openOptions?.()}}>
              <Settings2/>桌面与启动
            </button>}
            {window.qinghe?.openUpdates&&<button onClick={()=>{close();window.qinghe?.openUpdates?.()}}>
              <Download/>版本更新
            </button>}
          </div>
          <button className="wide-btn" onClick={()=>{close();void window.qinghe?.setMode(wallpaper?'window':'wallpaper')}}>
            <Wallpaper/>{wallpaper?'返回普通窗口':'设为桌面壁纸'}
          </button>
          <p>{native.platform==='darwin'?'⌘':'Ctrl'} + Shift + 空格切换壁纸与窗口。{wallpaper&&!native.direct?'桌面点击当前不可用，可从托盘打开窗口。':''}</p>
        </>}
        <p>{place?'日出日落按所选位置计算。':'设置地点后，日照将跟随当地的日出日落。'}{eco?'节能已开启。':''}数据保存在本机。</p>
      </Panel>}
    </>}
    {wallpaper&&hidden&&!quiet&&timer.until&&<button className="running" onClick={()=>open('timer')}>{phaseName[timer.phase]}　{format(timer,now)}</button>}
    {native?.mode==='wallpaper'&&inset&&tone&&<div aria-hidden="true" className="system-shade" style={{borderColor:'rgb('+tone.join(',')+')'}}/>}
    {message&&<div role="status" className="notice">{message}</div>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
