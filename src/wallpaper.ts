export type DesktopPointer={kind:'move'|'click'|'leave',x:number,y:number}
export type NativeStatus={
  mode:'wallpaper'|'window', supported:boolean, direct:boolean, platform:string,error?:string,
  color?:number[]|null
  insets?:{top:number,bottom:number,left:number,right:number}
}

declare global {
  interface Window {
    qinghe?: {
      status:()=> Promise<NativeStatus>
      setMode:(mode:NativeStatus['mode'])=>Promise<NativeStatus>
      onStatus:(fn:(s:NativeStatus)=>void)=>()=>void
      openOptions?:()=>void
      openUpdates?:()=>void
      locate?:()=>Promise<{lat:number,lon:number}|{error:string}>
      refreshIcons?:()=>void
      palette?:(field:boolean,level:number)=>void
      onColor?:(fn:(tone:number[]|null)=>void)=>()=>void
      onPointer:(fn:(s:DesktopPointer)=>void)=>()=>void
      onResume:(fn:()=>void)=>()=>void
      notify:(title:string,body:string)=>void
    }
    wallpaperPropertyListener?: {setPaused:(paused:boolean)=>void}
  }
}

export const engine=document.documentElement.dataset.wallpaper==='engine'

// Native wallpaper windows never claim focus. A click on verified empty
// desktop is routed to the painted control underneath, only inside this page.
export function bindDesktopPointer(){
  let last:Element|null=null
  function handle({kind,x,y}:DesktopPointer){
    const target=kind==='leave'?null:document.elementFromPoint(x,y)
    const options={bubbles:true,clientX:x,clientY:y,pointerType:'mouse'}
    if(last!==target){
      last?.dispatchEvent(new PointerEvent('pointerout',{...options,relatedTarget:target}))
      target?.dispatchEvent(new PointerEvent('pointerover',options))
      last=target
    }
    if(!target)return
    target.dispatchEvent(new PointerEvent('pointermove',options))
    if(kind!=='click')return
    const slider=target.closest<HTMLInputElement>('input[type=range]')
    if(slider){
      const bounds=slider.getBoundingClientRect()
      const v=100*Math.min(1,Math.max(0,(x-bounds.left)/bounds.width))
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value')?.set?.call(slider,String(Math.round(v)))
      slider.dispatchEvent(new Event('input',{bubbles:true}))
      return
    }
    const control=target.closest<HTMLElement>('button,.dismiss,.painting')
    control?.click()
  }
  return window.qinghe?.onPointer(handle)
}
