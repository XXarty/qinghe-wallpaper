import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Delete, LocateFixed, MapPin, Sunrise, Sunset, X } from 'lucide-react'
import { sunTimes, type Coordinates } from './daylight'
import { eventTime, manualPlace, regions, restorePlace, type Place } from './location'
import './sunPanel.css'

type Props = {
  place:Place|undefined, update:(place:Place|undefined)=>void, now:number,
  embedded:boolean, close:()=>void
}

function getPosition():Promise<Coordinates | {error:string}> {
  if (window.qinghe?.locate) return window.qinghe.locate()
  return new Promise(resolve=>{
    if (!navigator.geolocation) return resolve({error:'当前环境无法定位，请选择城市或输入经纬度。'})
    navigator.geolocation.getCurrentPosition(
      ({coords})=>resolve({lat:coords.latitude,lon:coords.longitude}),
      ({code})=>resolve({error:code===1 ? '未获定位许可，请选择城市或输入经纬度。'
        : code===3 ? '定位超时，请重试或选择城市。' : '暂时无法定位，请选择城市或输入经纬度。'}),
      {enableHighAccuracy:false,maximumAge:60_000,timeout:12_000})
  })
}

// A click-through desktop cannot focus text fields. Use actual buttons for
// each field and every key there. Ordinary windows retain native text editing.
function CoordinateForm({place,embedded,choose}:Pick<Props,'place'|'embedded'> & {choose:(p:Place)=>void}) {
  const [values,setValues] = useState(place?.name==='自定坐标' ? [String(place.lat),String(place.lon)] : ['',''])
  const [active,setActive] = useState(0)
  const [invalid,setInvalid] = useState(false)
  function edit(i:number,value:string) {
    setValues(values.map((old,index)=>index===i ? value.slice(0,12) : old))
    setInvalid(false)
  }
  function press(key:string) {
    const old=values[active]
    if (key==='±') edit(active,old.startsWith('-') ? old.slice(1) : '-'+old)
    else if (key==='退格') edit(active,old.slice(0,-1))
    else if (key!=='.' || !old.includes('.')) edit(active,old+key)
  }
  function submit() {
    const p=manualPlace(values[0],values[1])
    if (p) choose(p)
    else setInvalid(true)
  }
  return <div className="sun-coordinates">
    <div className="sun-fields">
      {['纬度','经度'].map((name,i)=>embedded ?
        <button key={name} aria-label={name} aria-pressed={active===i} onClick={()=>setActive(i)}>
          {name}<b>{values[i] || (i?'±180':'±90')}</b>
        </button> :
        <label key={name}>{name}
          <input aria-label={name} inputMode="decimal" maxLength={12} autoComplete="off" spellCheck={false}
            placeholder={i?'±180':'±90'} value={values[i]} onChange={e=>edit(i,e.target.value)}
            onKeyDown={e=>{if (e.key==='Enter') submit()}}/>
        </label>)}
    </div>
    <div className="sun-coord-hint" role="status" data-error={invalid}>
      {invalid ? '纬度须在 ±90° 内，经度须在 ±180° 内。' : '南纬和西经用负数表示。'}
    </div>
    <div className={embedded?'sun-keys':'sun-submit'}>
      {embedded&&['1','2','3','4','5','6','7','8','9','0','±','.','退格'].map(key=>
        <button key={key} onClick={()=>press(key)} aria-label={key==='±'?'正负号':key==='.'?'小数点':key}>
          {key==='退格'?<Delete/>:key}
        </button>)}
      <button className="sun-primary" onClick={submit}>应用坐标</button>
    </div>
  </div>
}

export function SunPanel({place,update,now,embedded,close}:Props) {
  const [manual,setManual] = useState(false)
  const [page,setPage] = useState(()=>Math.max(0,regions.findIndex(r=>r.cities.some(c=>c.name===place?.name))))
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const request=useRef(0)
  const timer=useRef(0)
  const {region,cities}=regions[page]
  const times=place && sunTimes(new Date(now),place)
  // Closing, switching input methods or choosing a city supersedes any OS
  // permission prompt in flight. A late result must never overwrite the choice.
  useEffect(()=>()=>{ request.current++; clearTimeout(timer.current) },[])
  function cancel(message='') {
    request.current++
    clearTimeout(timer.current)
    setBusy(false)
    setError(message)
  }
  function choose(value?:Place) {
    cancel()
    update(value)
    setManual(false)
  }
  async function locate() {
    if (busy) return
    const id=++request.current
    setBusy(true)
    setError('')
    timer.current=window.setTimeout(()=>cancel('定位超时，请重试或选择城市。'),26_000)
    try {
      const result=await getPosition()
      if (request.current!==id) return
      if ('error' in result) return cancel(result.error)
      const next=restorePlace({name:'当前位置',lat:result.lat,lon:result.lon})
      if (next) choose(next)
      else cancel('定位结果无效，请选择城市或输入经纬度。')
    } catch {
      if (request.current===id) cancel('暂时无法定位，请选择城市或输入经纬度。')
    }
  }

  return <section className="sun-panel" role="dialog" aria-label="所在地与日照">
    <div className="sun-heading">
      <h2>所在地与日照</h2>
      <span>今日 · 本机时间</span>
      <button aria-label="关闭" onClick={close}><X/></button>
    </div>
    <div className="sun-overview">
      <div className="sun-summary" aria-live="polite">
        <div className="sun-place">
          <MapPin/><strong>{place?.name??'未设置地点'}</strong>
          <span>{place ? Math.abs(place.lat).toFixed(2)+'°'+(place.lat<0?'S':'N')+'  '+
            Math.abs(place.lon).toFixed(2)+'°'+(place.lon<0?'W':'E') : '使用默认时段'}</span>
          {place&&<button onClick={()=>choose()}>清除位置</button>}
        </div>
        <div className="sun-events">
          <div className="sun-rise"><Sunrise/>{times?'日出':'渐亮'}
            <time>{times?eventTime(times.rise):'05:00–07:30'}</time></div>
          <div className="sun-set"><Sunset/>{times?'日落':'渐暗'}
            <time>{times?eventTime(times.set):'17:00–19:30'}</time></div>
        </div>
      </div>
      <div className="sun-locate">
        <button className="sun-primary" disabled={busy} aria-label="使用当前位置" onClick={locate}>
          <LocateFixed/>{busy?'定位中…':'使用当前位置'}
        </button>
        <span>仅定位一次，位置只存本机。<br/>经纬度保留两位小数。</span>
      </div>
      {error&&<div className="sun-error" role="alert">{error}</div>}
    </div>
    <div className="sun-editor">
      <div className="sun-tabs">
        <button aria-pressed={!manual} onClick={()=>{cancel();setManual(false)}}>选择城市</button>
        <button aria-pressed={manual} onClick={()=>{cancel();setManual(true)}}>输入经纬度</button>
      </div>
      {manual ? <CoordinateForm place={place} embedded={embedded} choose={choose}/> : <>
        <div className="sun-cities">
          {cities.map(city=><button key={city.name} onClick={()=>choose(city)} aria-pressed={place?.name===city.name}>
            {city.name}
          </button>)}
        </div>
        <div className="sun-pages">
          <button aria-label="上一页" onClick={()=>setPage((page+regions.length-1)%regions.length)}><ChevronLeft/></button>
          <span>{region}　{page+1} / {regions.length}</span>
          <button aria-label="下一页" onClick={()=>setPage((page+1)%regions.length)}><ChevronRight/></button>
        </div>
      </>}
    </div>
  </section>
}
