'use strict'

// Composite a copy of the wallpaper over each icon, with opacity 1 - p.
// An icon I over background B thus becomes p * I + (1 - p) * B. The rest
// of the desktop has zero coverage. Never sample the desktop or another app.
function crop(rects, scale, size) {
  // Start on an integral physical pixel (also for 125%, 150%, 175%).
  const align = (n, round) => 4 * round(n / scale / 4)
  const x = align(Math.min(...rects.map(r => r.x)), Math.floor)
  const y = align(Math.min(...rects.map(r => r.y)), Math.floor)
  const right = align(Math.max(...rects.map(r => r.x + r.width)), Math.ceil)
  const bottom = align(Math.max(...rects.map(r => r.y + r.height)), Math.ceil)
  return {x,y,width:Math.min(size.width,right)-x,height:Math.min(size.height,bottom)-y}
}

async function snapshot({ contents, scale, size }, rects) {
  const box = crop(rects,scale,size)
  const image = await contents.capturePage(box, { stayHidden:true })
  if (image.isEmpty()) throw new Error('壁纸尚未准备好。')
  const bitmap = image.toBitmap({scaleFactor:scale})
  const source = {x:Math.round(box.x*scale), y:Math.round(box.y*scale)}
  // On a fractional last DIP Chromium may clip one physical pixel.
  const width = Math.round(box.width*scale), height = Math.round(box.height*scale)
  for (const w of [width,width-1,width+1]) {
    const h = bitmap.length / 4 / w
    if (Number.isInteger(h) && Math.abs(h-height)<=1 &&
        rects.every(r=>r.x>=source.x && r.y>=source.y && r.x+r.width<=source.x+w && r.y+r.height<=source.y+h)) {
      return {bitmap,source:{...source,width:w,height:h}}
    }
  }
  throw new Error('当前屏幕缩放无法精确对齐图标，已保留原样。')
}

function createIconOpacity({ read, blend, stage, fail, recover, schedule=setTimeout, cancel=clearTimeout }) {
  let percent=100, revision=0, timer, last, blocked=[], paused=false
  const enabled=()=>!paused&&percent<100
  function clear(){
    revision++
    cancel(timer)
    last=null
    blend.close()
  }
  function restore(){
    percent=100
    clear()
    return {ok:true,percent}
  }
  function refresh(exclusions=blocked, delay=180){
    if(Array.isArray(exclusions))blocked=exclusions
    if(!enabled())return
    cancel(timer)
    const id=++revision
    // Only the geometry is periodically rechecked for Explorer changes.
    // Reuse the child as-is until the scene or icon layout actually changes.
    timer=schedule(()=>render(id,false),delay)
  }
  async function render(id,poll){
    if(id!==revision||!enabled())return
    try{
      const frame=stage()
      if(!frame)throw new Error('壁纸已暂停。')
      const {width,height,scale}=frame
      const target=read({width,height})
      // A frozen piece of a moving clock or a transient menu would ghost.
      const rects=target.rects.filter(r=>!blocked.some(b=>
        b.x*scale < r.x+r.width && (b.x+b.width)*scale > r.x &&
        b.y*scale < r.y+r.height && (b.y+b.height)*scale > r.y))
      const key=target.view+':'+target.list+':'+JSON.stringify(rects)
      if(!rects.length)blend.close()
      else if(!poll||key!==last){
        const pixels=await snapshot(frame,rects)
        if(id!==revision||!enabled())return
        if(!read.connected(target))throw new Error('桌面已变化，请重新调节图标。')
        blend.draw({...pixels,view:target.view,rects,width,height,percent})
      }
      last=key
      timer=schedule(()=>render(id,true),12000)
    }catch(err){
      if(id!==revision)return
      try{restore()}finally{
        fail(/[\u4e00-\u9fff]/.test(err.message)?err.message:'无法单独淡化图标，已保留原样。')
      }
    }
  }
  function set(value){
    if(!Number.isInteger(value)||value<10||value>100||value%5)return {ok:false,percent,error:'无效的图标不透明度。'}
    if(value===100)return restore()
    percent=value
    refresh(blocked,45)
    return {ok:true,percent}
  }
  function pause(value){
    if(value===paused)return
    paused=value
    if(value)clear()
    else refresh()
  }
  return {set,restore,pause,refresh,recover}
}

function nativeIcons(koffi,persist,stage,fail) {
  return createIconOpacity({
    read:require('./icon-bounds.cjs').createIconBounds(koffi),
    blend:require('./icon-blend.cjs').createIconBlend(koffi),
    stage,fail,
    recover:record=>require('./icon-legacy.cjs').recoverLegacy(koffi,persist,record),
  })
}
module.exports={createIconOpacity,nativeIcons,snapshot}
