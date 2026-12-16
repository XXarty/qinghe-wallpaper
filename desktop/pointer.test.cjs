const test = require('node:test')
const assert = require('node:assert/strict')
const {makeGesture,toLocal,insets}=require('./pointer.cjs')
const sample=(down,x=150,y=200)=>({x,y,down})

test('只转发完整的一次短点击，静止时不重复刷新',()=>{
  const events=[]
  const track=makeGesture(e=>events.push(e))
  track(sample(false),0)
  track(sample(false),100)
  track(sample(true),160)
  track(sample(false),235)
  track(sample(false),300)
  assert.deepEqual(events,[{kind:'move',x:150,y:200},{kind:'click',x:150,y:200}])
})
test('从图标拖入、跨越应用、框选后折返、长按和中断都不触发操作',()=>{
  for(const points of [
    [sample(true),sample(false)],
    [sample(false),sample(true),null,sample(false)],
    [sample(false),sample(true),sample(true,177),sample(false)],
    [sample(false),sample(true),sample(false,200)],
    [sample(false),sample(true),...Array(10).fill(sample(true)),sample(false)]
  ]){
    const events=[]
    const track=makeGesture(e=>events.push(e))
    points.forEach((p,i)=>track(p,i*100))
    assert(!events.some(e=>e.kind==='click'))
  }
})
test('按 Windows 缩放换算，Mac 使用逻辑点，排除副屏，避让任务栏和菜单栏',()=>{
  const d={scaleFactor:1.5,bounds:{x:0,y:0,width:1280,height:720},workArea:{x:30,y:23,width:1250,height:650}}
  assert.deepEqual(toLocal(sample(true,300,600),d,true),sample(true,200,400))
  assert.deepEqual(toLocal(sample(true,300,600),d,false),sample(true,300,600))
  assert.equal(toLocal(sample(false,-1,20),d,true),null)
  assert.equal(toLocal(sample(false,1920,1050),d,true),null)
  assert.deepEqual(insets(d),{top:23,bottom:47,left:30,right:0})
})
