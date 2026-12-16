'use strict'

const fs = require('node:fs')
const path = require('node:path')

// Preferences are independent of the two short-lived ownership records.
// Never hand a path, HWND, registry key or snapshot to a renderer.
function storage(directory) {
  return {
    read(name) {
      try { return JSON.parse(fs.readFileSync(path.join(directory,name+'.json'),'utf8')) }
      catch (err) { if (err.code !== 'ENOENT') throw err }
    },
    write(name,value) {
      const file=path.join(directory,name+'.json')
      if (value===null) {
        try { fs.unlinkSync(file) } catch (err) { if (err.code!=='ENOENT') throw err }
        return
      }
      fs.writeFileSync(file+'.new',JSON.stringify(value),{mode:0o600,flush:true})
      fs.renameSync(file+'.new',file)
    },
  }
}

function palette(field,level,dark) {
  // Match the system taskbar's foreground contrast as well as the scene.
  const [night,day] = dark ?
    (field ? [[27,43,53],[50,90,73]] : [[41,41,54],[100,72,51]]) :
    (field ? [[187,203,209],[213,229,200]] : [[205,201,204],[241,221,188]])
  return day.map((v,i)=>Math.round(night[i]+(v-night[i])*level/10))
}

function createAppearance({store,login,windows,makeIcons,makeTint,theme}) {
  let error='',iconNote='',tintNote='',wallpaper=false,field=false,level=10
  let icons,tint,iconBlocked=false,tintBlocked=false,tone=null
  let saved
  try { saved=store.read('desktop-options') }
  catch { error='桌面设置读取失败，已使用默认值。' }
  const validIcon=value=>Number.isInteger(value)&&value>=10&&value<=100&&value%5===0
  const prefs={
    icons:validIcon(saved?.icons)?saved.icons:100,
    tint:saved?.tint!==false,show:saved?.show===true,seen:saved?.seen===true,
  }
  const restoreError='无法确认恢复状态，已保留恢复记录。请稍后重试。'
  const fallback='当前系统仅调整任务栏下方的壁纸底色，效果取决于系统透明度。'
  if (windows) {
    // Each adapter checks the current Explorer process, window and exact
    // applied state before rolling back. Never overwrite a newer user's edit.
    try {
      icons=makeIcons(value=>store.write('icons-restore',value), note=>{
        prefs.icons=100
        iconNote=note
        save()
      })
      const result=icons.recover(store.read('icons-restore'))
      if (!result.ok) {
        iconBlocked=true
        iconNote=result.error||restoreError
      }
    } catch { iconBlocked=true; iconNote='此系统暂无法安全调节桌面图标。' }
    try {
      tint=makeTint(value=>store.write('tint-restore',value))
      if (!tint.recover(store.read('tint-restore'))) {
        tintBlocked=true
        tintNote='任务栏原状态已变化，本次不修改系统配色。'
      }
    } catch { tintBlocked=true; tintNote=fallback }
  }
  function save() {
    try { store.write('desktop-options',prefs); error='' }
    catch { error='无法保存桌面设置，重新打开后可能还原。' }
  }
  function applyIcons() {
    if (!windows||iconBlocked) return
    const next=wallpaper?prefs.icons:100
    try {
      const result=next===100?icons.restore():icons.set(next)
      iconNote=result.ok?'':result.error||restoreError
      if(result.conflict)iconBlocked=true
      if(!result.ok && next<100) prefs.icons=result.percent
    } catch { iconNote=restoreError }
  }
  function applyTint() {
    if (!windows) return
    const {dark,contrast}=theme()
    tone=wallpaper&&prefs.tint&&!contrast ? palette(field,level,dark) : null
    if(tintBlocked)return
    try {
      if(!tone) {
        tintNote=!tint.restore()?restoreError:contrast&&prefs.tint?'高对比度模式下沿用系统颜色。':''
      } else {
        tintNote=tint.apply(tone)?'':fallback
      }
    } catch { tintNote=restoreError }
  }
  function read(result=login.status()) {
    return {
      windows,wallpaper,icons:prefs.icons,tint:prefs.tint,show:prefs.show,
      login:result.enabled,canLogin:result.supported,loginNote:result.error||'',
      iconNote:iconNote||(!wallpaper&&prefs.icons!==100?'设为壁纸后生效。':''),
      tintNote,error,
    }
  }
  function set(key,value) {
    if(key==='login'&&typeof value==='boolean')return read(login.set(value))
    if(key==='show'&&typeof value==='boolean')prefs.show=value
    else if(windows&&key==='icons'&&validIcon(value)){
      if(iconBlocked&&value!==100)return read()
      prefs.icons=value
      applyIcons()
    } else if(windows&&key==='tint'&&typeof value==='boolean'){
      prefs.tint=value
      applyTint()
    } else if(windows&&key==='reset'&&value===true){
      prefs.icons=100
      prefs.tint=false
      applyIcons()
      applyTint()
    } else throw new Error('无效的桌面设置')
    save()
    return read()
  }
  return {
    set,read,
    shouldOpen:()=>!prefs.seen||prefs.show,
    opened(){ if(!prefs.seen){prefs.seen=true;save()} },
    color:()=>tone,
    scene(isField,light){
      if(typeof isField!=='boolean'||!Number.isInteger(light)||light<0||light>10)return false
      if (field===isField&&level===light)return false
      field=isField
      level=light
      if(wallpaper)applyTint()
      return wallpaper
    },
    retint:applyTint,
    refreshIcons:exclusions=>icons?.refresh?.(exclusions),
    pauseIcons:paused=>icons?.pause?.(paused),
    mode(active){
      if(active===wallpaper&&active)return
      wallpaper=active
      applyIcons()
      applyTint()
    },
  }
}
module.exports={createAppearance,storage,palette}
