import { useEffect } from 'react'
import { ChevronLeft, ChevronRight, X } from 'lucide-react'
import { poems } from './poems'
import './poetry.css'

export function Poetry({index,change,close}:{
  index:number,change:(index:number)=>void,close:()=>void
}){
  const {title,dynasty,author,text}=poems[index]
  const prev=(index+poems.length-1)%poems.length
  const next=(index+1)%poems.length
  useEffect(()=>{
    function turn(event:KeyboardEvent){
      if(event.altKey||event.metaKey||event.ctrlKey||event.repeat)return
      if(event.key==='ArrowLeft')change(prev)
      if(event.key==='ArrowRight')change(next)
    }
    window.addEventListener('keydown',turn)
    return ()=>window.removeEventListener('keydown',turn)
  },[change,prev,next])

  return <div className="poetry">
    <section className="poem-sheet" role="dialog" aria-label="诗词">
      <svg aria-hidden="true" className="poem-hills" viewBox="0 0 420 108">
        <circle cx="338" cy="33" r="15" fill="#e09661"/>
        <path fill="#91b6ab" d="M0 83Q20 78 48 82T112 77Q165 46 178 56T210 63Q241 46 267 48Q306 52 342 75Q367 81 420 65V102H0Z"/>
        <path fill="#5f8f7b" d="M0 72Q50 62 76 48T129 53Q141 64 169 69T223 86L0 95Z"/>
        <path fill="#497566" d="M0 83Q25 83 40 74T84 77Q96 83 152 86L0 93ZM420 57Q389 58 355 74Q339 81 273 87L420 91Z"/>
      </svg>
      <button className="poem-close" onClick={close} aria-label="关闭"><X/></button>
      <div className="poem-leaf" aria-live="polite" aria-atomic="true">
        <div className="poem-heading">
          <h2>{title}</h2>
          <div className="poem-byline">{dynasty} · {author}</div>
        </div>
        <div className="poem-verse">
          {text.split('\n\n').map(part=><p key={part}>{part}</p>)}
        </div>
      </div>
      <div className="poem-turn">
        <button onClick={()=>change(prev)}><ChevronLeft/>上一首</button>
        <span>{String(index+1).padStart(2,'0')} <i>/</i> {poems.length}</span>
        <button onClick={()=>change(next)}>下一首<ChevronRight/></button>
      </div>
    </section>
  </div>
}
