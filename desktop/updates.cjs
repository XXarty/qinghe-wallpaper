'use strict'

const { createHash }=require('node:crypto')
const { join, dirname }=require('node:path')
const { createReadStream, createWriteStream, promises:fs }=require('node:fs')
const { pipeline }=require('node:stream/promises')
const { Transform }=require('node:stream')

const repo='XXarty/qinghe-wallpaper'
const endpoint='https://api.github.com/repos/'+repo+'/releases/latest'
const headers={'User-Agent':'Qinghe desktop updater'}
const maxSize=512*1024*1024
const clean=/^(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})\.(0|[1-9]\d{0,5})$/
const cdn=['release-assets.githubusercontent.com','objects.githubusercontent.com','github-releases.githubusercontent.com']
function newer(candidate,current){
  if(!clean.test(candidate)||!clean.test(current))throw new Error('版本号无效。')
  const old=current.split('.').map(Number)
  return candidate.split('.').map((n,i)=>Number(n)-old[i]).find(delta=>delta!==0)>0
}

// Derive every URL and filename locally. Releases are public. No credentials,
// release HTML, local file paths, coordinates or caller-supplied URLs in IPC.
function selectRelease(data,{current,platform,arch,mode}){
  const version=String(data?.tag_name).replace(/^v/,'')
  if (data?.draft!==false||data?.prerelease!==false||data.tag_name!=='v'+version||!clean.test(version))
    throw new Error('未找到有效的正式版。')
  if(mode==='app'&&!newer(version,current))return null
  if(mode==='engine'&&newer(current,version))throw new Error('壁纸包尚未同步到当前版本。')
  const suffix=platform==='win32' ? (mode==='engine'?'wallpaper-engine.zip':'win-x64.exe') :
    platform==='darwin'&&mode==='app'&&['arm64','x64'].includes(arch)?'mac-'+arch+'.zip':null
  if(!suffix)throw new Error('当前平台暂不支持此更新。')
  const name='Qinghe-'+version+'-'+suffix
  const asset=data.assets?.find(a=>a.name===name&&a.state==='uploaded')
  if(!asset)throw new Error('本次发布尚未提供当前平台的更新包，请稍后重试。')
  const {size,digest}=asset
  if(!Number.isSafeInteger(size)||size<1||size>maxSize||!/^sha256:[a-f0-9]{64}$/.test(digest))
    throw new Error('无法确认更新包大小或校验值。')
  return {name,version,size,hash:digest.slice(7),url:'https://github.com/'+repo+'/releases/download/v'+version+'/'+name}
}

async function fetchPackage(fetcher,asset,signal){
  let url=asset.url
  for(let i=0;i<4;i++){
    const response=await fetcher(url,{headers,signal,redirect:'manual'})
    if(response.status===200)return response
    await response.body?.cancel()
    if(![301,302,303,307,308].includes(response.status))break
    const location=response.headers.get('location')
    if(!location)break
    const next=new URL(location,url)
    if(next.protocol!=='https:'||next.username||next.password||next.port||!cdn.includes(next.hostname))break
    url=next.href
  }
  throw new Error('无法从 GitHub 的发布页下载更新。')
}

async function discard(file){
  if(!file)return
  await fs.unlink(file).catch(()=>{})
  await fs.rmdir(dirname(file)).catch(()=>{})
}

// Single-instance app. Only remove our own previous downloads. Skip links,
// unrelated files, backups and any installer still in use by Windows.
async function prepareCache(folder){
  await fs.mkdir(folder,{recursive:true,mode:0o700})
  if(!(await fs.lstat(folder)).isDirectory())return false
  for(const entry of await fs.readdir(folder,{withFileTypes:true})){
    if(!entry.isDirectory()||!/^qinghe-[a-zA-Z0-9]{6}$/.test(entry.name))continue
    const dir=join(folder,entry.name)
    for(const item of await fs.readdir(dir,{withFileTypes:true})){
      if(item.isFile()&&/^Qinghe-\d+\.\d+\.\d+-(win-x64\.exe|mac-(arm64|x64)\.zip|wallpaper-engine\.zip)$/.test(item.name))
        await fs.unlink(join(dir,item.name)).catch(()=>{})
    }
    await fs.rmdir(dir).catch(()=>{})
  }
  return true
}

// Both streaming checks and a second read immediately before install are
// needed. A "ready" window may have been closed and reopened hours later.
async function verify(file,asset){
  const info=await fs.lstat(file)
  if(!info.isFile()||info.size!==asset.size)throw new Error('更新包已变化，请重新下载。')
  const hash=createHash('sha256')
  for await(const chunk of createReadStream(file))hash.update(chunk)
  if(hash.digest('hex')!==asset.hash)throw new Error('校验失败，已取消安装。')
}

async function download({fetcher,asset,folder,signal,progress}){
  const response=await fetchPackage(fetcher,asset,signal)
  const dir=await fs.mkdtemp(join(folder,'qinghe-'))
  const file=join(dir,asset.name)
  let length=0
  const hash=createHash('sha256')
  const check=new Transform({transform(chunk,encoding,next){
    length+=chunk.length
    if(length>asset.size)return next(new Error('更新包超出预期大小。'))
    hash.update(chunk)
    progress(Math.floor(length/asset.size*100))
    next(null,chunk)
  }})
  try{
    await pipeline(response.body,check,createWriteStream(file,{flags:'wx',mode:0o600}),{signal})
    if(length!==asset.size||hash.digest('hex')!==asset.hash)throw new Error('更新包不完整或校验失败。')
    return file
  }catch(error){
    await discard(file)
    throw error
  }
}

// Use ShellExecute so Windows security checks and prompts still apply. The
// NSIS installer retains the chosen installation path and current user.
async function installWindows({file}){
  const koffi=require('koffi')
  const launch=koffi.load('shell32.dll').func('ShellExecuteW','intptr_t',
    ['void *','str16','str16','str16','str16','int32'])
  await fs.writeFile(file+':Zone.Identifier','[ZoneTransfer]\r\nZoneId=3\r\n')
  const status=launch(null,'open',file,'--updated /S --force-run',dirname(file),1)
  if(status<=32)throw new Error('Windows 未启动安装程序，已保留当前版本。')
  return {quit:true}
}

function createUpdates({platform,arch,current,packaged,folder,cache=true,push,install,quit,fetcher=fetch}){
  const base={current,windows:platform==='win32',packaged}
  let state={...base,mode:'app',phase:'idle'}, asset,file,request
  const set=(phase,extra={})=>{
    state={...base,mode:state.mode,phase,...(asset?{version:asset.version,size:asset.size}:{}),...extra}
    push({...state})
  }
  function cancel(){
    request?.abort()
    request=null
    void discard(file)
    file=asset=null
    state.mode='app'
    set('idle')
  }
  async function send(command){
    if(!packaged||state.phase==='installing')return state
    if(command==='cancel'){cancel();return state}
    const {phase}=state
    const checking=['idle','current','error'].includes(phase)&&(command==='check'||command==='engine'&&base.windows)
    if(!checking&&!(command==='download'&&phase==='available')&&!(command==='install'&&phase==='ready'))return state
    const active=request=new AbortController()
    try{
      if(checking){
        state.mode=command==='engine'?'engine':'app'
        set('checking')
        const signal=AbortSignal.any([active.signal,AbortSignal.timeout(18_000)])
        const res=await fetcher(endpoint,{headers,signal,redirect:'error'})
        if(!res.ok)throw new Error(res.status===404?'暂时没有正式发布的版本。':'无法检查更新，请稍后再试。')
        const data=await res.json()
        if(request!==active)return state
        asset=selectRelease(data,{current,platform,arch,mode:state.mode})
        set(asset?'available':'current')
      }else if(command==='download'){
        set('downloading',{percent:0})
        if(!await cache)throw new Error('无法使用更新缓存，请检查文件夹权限。')
        if(request!==active)return state
        const saved=await download({asset,folder,fetcher,
          signal:AbortSignal.any([active.signal,AbortSignal.timeout(15*60_000)]),
          progress:percent=>{if(request===active&&percent!==state.percent)set('downloading',{percent})},
        })
        if(request!==active){await discard(saved);return state}
        file=saved
        set('ready')
      }else{
        set('installing')
        await verify(file,asset)
        const result=await install({file,version:asset.version,mode:state.mode})
        if(result.canceled){set('ready');return state}
        // Windows is still executing the verified installer. Its temp file is
        // cleaned on a subsequent launch. Other installers stage their own copy.
        if(!(result.quit&&base.windows))await discard(file)
        file=null
        set('done',{message:result.message})
        if(result.quit)quit()
      }
    }catch(err){
      if(request===active){
        const stale=file
        file=asset=null
        set('error',{message:/[\u4e00-\u9fff]/.test(err.message)?err.message:'更新未完成，请检查网络、磁盘空间和系统权限。'})
        await discard(stale)
      }
    }
    return state
  }
  return {read:()=>({...state}),send,dispose(){if(state.phase!=='installing')cancel()}}
}

module.exports={createUpdates,selectRelease,installWindows,verify,prepareCache}
