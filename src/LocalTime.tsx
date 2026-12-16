import { useEffect, useState } from 'react'
import { Moon, Sun } from 'lucide-react'
import { pad } from './ui'

function cn(n:number):string {
  if(n<10)return '一二三四五六七八九'[n-1]
  return (n>=20?cn(Math.floor(n/10)):'')+'十'+(n%10?cn(n%10):'')
}

// Only this small clock redraws every second. Always reread the system
// clock rather than counting ticks. Polling remains accurate across sleep,
// time zone changes and daylight saving transitions.
export function LocalTime({visible,paused,onMinute,sunny,openSun}:{
  visible:boolean,paused:boolean,onMinute:(time:number)=>void,sunny:boolean,openSun:()=>void
}){
  const [time,setTime]=useState(Date.now)
  useEffect(()=>{
    let id=0,previous=''
    function update(){
      clearTimeout(id)
      const t=Date.now(),date=new Date(t)
      const key=Math.floor(t/60000)+'/'+date.getTimezoneOffset()
      if(key!==previous){
        previous=key
        onMinute(t)
      }
      if(visible)setTime(t)
      if(document.hidden||paused)return
      const step=visible?1000:60_000
      id=window.setTimeout(update,step-t%step+8)
    }
    update()
    window.addEventListener('focus',update)
    window.addEventListener('pageshow',update)
    document.addEventListener('visibilitychange',update)
    const off=window.qinghe?.onResume(update)
    return ()=>{
      off?.()
      clearTimeout(id)
      window.removeEventListener('focus',update)
      window.removeEventListener('pageshow',update)
      document.removeEventListener('visibilitychange',update)
    }
  },[onMinute,visible,paused])
  if(!visible)return null
  const date=new Date(time)
  const clock=pad(date.getHours())+':'+pad(date.getMinutes())
  return <button className="date" title="查看所在地与日照" onClick={openSun}>
    {sunny?<Sun/>:<Moon/>}
    <time dateTime={date.toISOString()} aria-label={'本机时间 '+clock+':'+pad(date.getSeconds())}>{clock}<small>:{pad(date.getSeconds())}</small></time>
    <span>{cn(date.getMonth()+1)}月{cn(date.getDate())}日　周{'日一二三四五六'[date.getDay()]}</span>
  </button>
}
