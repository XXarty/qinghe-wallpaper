'use strict'
const { test } = require('node:test')
const assert = require('node:assert/strict')
const { mkdtempSync, writeFileSync } = require('node:fs')
const { tmpdir } = require('node:os')
const { join } = require('node:path')
const { createAppearance, storage, palette } = require('./appearance.cjs')

function fixture(settings={}, windows=true) {
  const calls=[]
  const records={'desktop-options':settings,'icons-restore':{old:1},'tint-restore':{old:2}}
  const store={
    read:key=>structuredClone(records[key]),
    write(key,value){records[key]=structuredClone(value)},
  }
  let enabled=false
  const login={
    status:()=>({enabled,supported:true}),
    set(value){calls.push(['login',value]);enabled=value;return this.status()},
  }
  const theme={dark:false,contrast:false}
  const icons={
    set(p){calls.push(['icons',p]);return {ok:true,percent:p}},
    restore(){calls.push(['icons',100]);return {ok:true,percent:100}},
    recover(data){calls.push(['recover-icons',data]);return {ok:true}},
  }
  const tint={
    apply(rgb){calls.push(['tint',rgb]);return true},
    restore(){calls.push(['tint',null]);return true},
    recover(data){calls.push(['recover-tint',data]);return true},
  }
  const start=()=>createAppearance({windows,store,login,theme:()=>theme,
    makeIcons:()=>icons,makeTint:()=>tint})
  return {start,calls,theme,icons,tint,store}
}

test('首次展示、后续静默与每次启动显示独立于系统登录项',()=>{
  const {start,calls}=fixture()
  const app=start()
  assert.ok(app.shouldOpen())
  assert.equal(app.read().login,false)
  app.opened()
  assert.equal(start().shouldOpen(),false)
  app.set('show',true)
  assert.ok(start().shouldOpen())
  assert.ok(app.set('login',true).login)
  app.set('reset',true)
  app.mode(false)
  assert.ok(start().read().login)
  assert.deepEqual(calls.filter(([key])=>key==='login'),[['login',true]])
})

test('先恢复上次中断记录，进入壁纸才调节，退回窗口恢复两项并保留偏好',()=>{
  const {start,calls}=fixture({icons:70})
  const app=start()
  assert.deepEqual(calls,[['recover-icons',{old:1}],['recover-tint',{old:2}]])
  app.set('icons',55)
  assert.match(app.read().iconNote,/设为壁纸/)
  assert.equal(app.color(),null)
  app.scene(true,4)
  app.mode(true)
  assert.deepEqual(calls.slice(-2),[['icons',55],['tint',palette(true,4,false)]])
  app.mode(false)
  assert.deepEqual(calls.slice(-2),[['icons',100],['tint',null]])
  assert.equal(start().read().icons,55)
  app.mode(true)
  const next=app.set('reset',true)
  assert.equal(next.icons,100)
  assert.equal(next.tint,false)
  assert.equal(app.color(),null)
  assert.deepEqual(calls.slice(-2),[['icons',100],['tint',null]])
})

test('昼夜、场景和系统主题影响配色，同一档位无需重复写入，尊重高对比度',()=>{
  const {start,calls,theme,tint}=fixture()
  const app=start()
  app.mode(true)
  const n=calls.length
  assert.equal(app.scene(false,10),false)
  assert.equal(calls.length,n)
  const day=app.color()
  app.scene(false,0)
  assert.notDeepEqual(day,app.color())
  app.scene(true,0)
  assert.deepEqual(app.color(),palette(true,0,false))
  theme.dark=true
  app.retint()
  assert.deepEqual(app.color(),palette(true,0,true))
  theme.contrast=true
  app.retint()
  assert.equal(app.color(),null)
  assert.equal(calls.at(-1)[1],null)
  assert.match(app.read().tintNote,/高对比/)
  theme.contrast=false
  tint.apply=()=>false
  app.retint()
  assert.match(app.read().tintNote,/壁纸底色/)
  assert.ok(app.color())
  app.set('tint',false)
  assert.equal(app.color(),null)
})

test('系统状态有冲突时不覆盖，拒绝非法参数',()=>{
  const {start,icons,tint,calls}=fixture({icons:0})
  icons.recover=()=>({ok:false,error:'外部更改'})
  tint.recover=()=>false
  const app=start()
  app.mode(true)
  assert.equal(app.set('icons',35).icons,100)
  assert.match(app.read().iconNote,/外部/)
  assert.match(app.read().tintNote,/原状态/)
  assert.deepEqual(calls,[])
  for(const pair of [['icons',105],['icons',0],['icons',12],['login',1],['tint','true'],['x',1]]) {
    assert.throws(()=>app.set(...pair))
  }
  assert.equal(app.scene({},5),false)
  assert.equal(app.scene(false,11),false)
})

test('macOS 只提供登录与显示偏好',()=>{
  const {start,calls}=fixture({},false)
  const app=start()
  app.mode(true)
  app.scene(true,1)
  assert.equal(app.color(),null)
  assert.equal(app.read().windows,false)
  assert.throws(()=>app.set('icons',15))
  app.set('login',true)
  app.mode(false)
  assert.deepEqual(calls,[['login',true]])
})

test('设置与恢复记录分开存储，丢失或损坏的记录不会伪造桌面状态',()=>{
  const dir=mkdtempSync(join(tmpdir(),'qinghe-appearance-'))
  const store=storage(dir)
  store.write('desktop-options',{icons:45})
  store.write('icons-restore',{old:1})
  store.write('icons-restore',{old:2})
  assert.deepEqual(store.read('icons-restore'),{old:2})
  store.write('icons-restore',null)
  assert.equal(store.read('icons-restore'),undefined)
  assert.equal(store.read('desktop-options').icons,45)
  writeFileSync(join(dir,'icons-restore.json'),'{')
  assert.throws(()=>store.read('icons-restore'))
})
