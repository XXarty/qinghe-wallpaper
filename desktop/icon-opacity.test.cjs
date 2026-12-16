'use strict'
const test=require('node:test')
const assert=require('node:assert/strict')
const {createIconOpacity}=require('./icon-opacity.cjs')
function fixture(){
  let queued
  const data={rects:[{x:5,y:10,width:45,height:33}],calls:[],errors:[],closed:0,draws:[],connected:true}
  const contents={async capturePage(rect){
    data.calls.push(rect)
    if(data.wait)await data.wait
    return {isEmpty:()=>data.empty,toBitmap:()=>Buffer.alloc(rect.width*1.25*rect.height*1.25*4,248)}
  }}
  const read=()=>({view:12n,list:15n,rects:data.rects})
  read.connected=()=>data.connected
  const icons=createIconOpacity({
    read,blend:{close(){data.closed++},draw(v){data.draws.push(v)}},
    stage:()=>({width:1920,height:1080,scale:1.25,size:{width:1536,height:864},contents}),
    fail:err=>data.errors.push(err),schedule:fn=>{queued=fn},cancel:()=>{queued=undefined},
  })
  return {data,icons,run:async()=>{const job=queued;queued=undefined;await job?.()}}
}
test('图标托盘只取青禾内容的局部，静止时和 100% 时不重复采样',async()=>{
  const {icons,data,run}=fixture()
  icons.refresh()
  await run()
  assert.equal(data.calls.length,0)
  icons.set(10)
  icons.set(40)
  await run()
  assert.deepEqual(data.calls,[{x:4,y:8,width:36,height:28}])
  assert.equal(data.draws[0].percent,40)
  assert.deepEqual(data.draws[0].source,{x:5,y:10,width:45,height:35})
  await run()
  assert.equal(data.calls.length,1)
  data.rects[0].x+=150
  await run()
  assert.equal(data.calls.length,2)
  icons.set(100)
  await run()
  assert.equal(data.calls.length,2)
  assert.ok(data.closed)
})
test('时钟和弹层不残留旧影，锁屏或退出使在途帧失效',async()=>{
  const {icons,data,run}=fixture()
  icons.set(45)
  icons.refresh([{x:0,y:0,width:50,height:50}])
  await run()
  assert.equal(data.calls.length,0)
  icons.refresh([])
  await run()
  icons.pause(true)
  await run()
  assert.equal(data.calls.length,1)
  icons.pause(false)
  let resume
  data.wait=new Promise(resolve=>{resume=resolve})
  const inFlight=run()
  icons.restore()
  resume()
  await inFlight
  assert.equal(data.draws.length,1)
})
test('桌面连接变化、无壁纸数据时仅撤销自己的图标效果',async()=>{
  for (const change of [{connected:false},{empty:true}]){
    const {icons,data,run}=fixture()
    Object.assign(data,change)
    icons.set(60)
    await run()
    assert.ok(data.closed)
    assert.equal(data.draws.length,0)
    assert.equal(data.errors.length,1)
  }
})
