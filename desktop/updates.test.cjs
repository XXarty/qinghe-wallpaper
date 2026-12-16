'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const { createHash } = require('node:crypto')
const fs = require('node:fs')
const { basename, join } = require('node:path')
const { tmpdir } = require('node:os')
const { createUpdates, selectRelease } = require('./updates.cjs')

// Network, installer, application lifecycle and version are all isolated.
// File writes are restricted to a new temporary fixture for each update.
const bytes = Buffer.from('mock Qinghe package')
const digest = 'sha256:'+createHash('sha256').update(bytes).digest('hex')
const endpoint = 'https://api.github.com/repos/XXarty/qinghe-wallpaper/releases/latest'
const source = 'https://github.com/XXarty/qinghe-wallpaper/releases/download/'
const cdn = 'https://release-assets.githubusercontent.com/package'
const targets = [
  ['win32','x64','win-x64.exe'],
  ['darwin','arm64','mac-arm64.zip'],
  ['darwin','x64','mac-x64.zip'],
]
function release(version='0.10.0') {
  const suffixes = [...targets.map(t=>t[2]),'wallpaper-engine.zip']
  return {
    tag_name:'v'+version, draft:false, prerelease:false,
    assets:suffixes.map(suffix=>({
      name:'Qinghe-'+version+'-'+suffix, state:'uploaded', size:bytes.length, digest,
      browser_download_url:'https://outside.invalid/injected.zip',
    })),
  }
}
const redirect = location => new Response(null,{status:302,headers:{location}})

function fixture(t,opts={}) {
  const folder = fs.mkdtempSync(join(tmpdir(),'qinghe-test-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}))
  const mock = {
    calls:[], installs:[], states:[], quits:0, metadata:()=>Response.json(release()),
    download:url=>url===cdn ? new Response(bytes) : redirect(cdn),
    install:({mode})=>({quit:mode==='app'}),
  }
  const service = createUpdates({
    platform:'win32',arch:'x64',packaged:true,current:'0.9.12',folder,...opts,
    push:state=>mock.states.push(state),
    fetcher:async(url,request)=>{
      mock.calls.push({url,...request})
      return url===endpoint ? mock.metadata() : mock.download(url)
    },
    install(args) {
      mock.installs.push({...args,data:fs.readFileSync(args.file)})
      return mock.install(args)
    },
    quit:()=>{mock.quits++},
  })
  return {mock,service,folder,send:service.send}
}

test('Windows、Apple 芯片、Intel 分开匹配正式版，按数值比较版本',()=>{
  for (const [platform,arch,suffix] of targets) {
    const options = {platform,arch,current:'0.9.12',mode:'app'}
    const asset = selectRelease(release(),options)
    assert.equal(asset.name,'Qinghe-0.10.0-'+suffix)
    assert.equal(asset.url,source+'v0.10.0/'+asset.name)
    for (const version of ['0.9.12','0.9.11','0.8.99']) {
      assert.equal(selectRelease(release(version),options),null)
    }
    const missing = release()
    missing.assets.find(a=>a.name===asset.name).state='uploading'
    assert.throws(()=>selectRelease(missing,options),/更新包/)
  }
})

test('拒绝草稿、预发布、异常标签和不完整的包元数据',()=>{
  const app = {platform:'win32',arch:'x64',mode:'app',current:'0.7.0'}
  for (const patch of [{draft:true},{prerelease:true},{draft:undefined},{tag_name:'0.8.0'},
    {tag_name:'v1.0.0-beta'},{tag_name:'v01.1.1'},{tag_name:'v1.2.3/extra'}]) {
    assert.throws(()=>selectRelease({...release(),...patch},app),/正式版/)
  }
  for (const patch of [{digest:undefined},{digest:'sha256:123'},{digest:'md5:'+digest.slice(7)},
    {size:0},{size:1.5},{size:600*1024*1024}]) {
    const data=release()
    Object.assign(data.assets[0],patch)
    assert.throws(()=>selectRelease(data,app),/大小或校验值/)
  }
  assert.throws(()=>selectRelease(release(),{...app,platform:'darwin',arch:'ia32'}),/平台/)
})

test('只在主动检查时访问发布页，无更新、无正式版、开发版本均不会下载或安装',async t=>{
  const {service,send,mock} = fixture(t,{platform:'darwin'})
  assert.equal(service.read().phase,'idle')
  for (const cmd of ['engine','download','install','https://outside.invalid/']) await send(cmd)
  assert.equal(mock.calls.length,0)
  mock.metadata=()=>Response.json(release('0.9.12'))
  assert.equal((await send('check')).phase,'current')
  await send('download')
  await send('install')
  assert.equal(mock.calls.length,1)
  assert.equal(mock.calls[0].url,endpoint)
  assert.equal(mock.calls[0].redirect,'error')
  assert.equal(new Headers(mock.calls[0].headers).has('authorization'),false)
  mock.metadata=()=>new Response(null,{status:404})
  assert.match((await send('check')).message,/没有正式发布/)
  assert.equal(mock.installs.length,0)
  const dev=fixture(t,{packaged:false})
  for (const cmd of ['check','engine','download','install']) await dev.send(cmd)
  assert.equal(dev.mock.calls.length,0)
})

test('三种独立安装包只从指定地址下载，文件校验通过并明确安装后才退出',async t=>{
  for (const [platform,arch,suffix] of targets) {
    const {mock,send,folder}=fixture(t,{platform,arch})
    assert.equal((await send('check')).phase,'available')
    assert.equal(mock.calls.length,1)
    assert.equal((await send('download')).phase,'ready')
    const name='Qinghe-0.10.0-'+suffix
    assert.deepEqual(mock.calls.map(c=>c.url),[endpoint,source+'v0.10.0/'+name,cdn])
    assert.ok(mock.calls.slice(1).every(c=>c.redirect==='manual'))
    assert.ok(mock.states.some(s=>s.phase==='downloading'&&s.percent===100))
    assert.ok(!JSON.stringify(mock.states).includes(JSON.stringify(folder).slice(1,-1)))
    assert.equal(mock.installs.length,0)
    assert.equal(mock.quits,0)
    assert.equal((await send('install')).phase,'done')
    await send('install')
    assert.equal(mock.installs.length,1)
    assert.equal(mock.installs[0].mode,'app')
    assert.equal(mock.installs[0].version,'0.10.0')
    assert.equal(basename(mock.installs[0].file),name)
    assert.deepEqual(mock.installs[0].data,bytes)
    assert.equal(mock.quits,1)
  }
})

test('同版壁纸可单独更新，取消选目录后仍可确认，安装完成不退出，拒绝旧版',async t=>{
  const {send,mock}=fixture(t,{current:'0.10.0'})
  assert.equal((await send('check')).phase,'current')
  const state=await send('engine')
  assert.equal(state.phase,'available')
  assert.equal(state.mode,'engine')
  await send('download')
  assert.match(mock.calls[2].url,/Qinghe-0\.10\.0-wallpaper-engine\.zip$/)
  mock.install=()=>({canceled:true,quit:false})
  assert.equal((await send('install')).phase,'ready')
  mock.install=()=>({quit:false,message:'已保留备份'})
  assert.equal((await send('install')).message,'已保留备份')
  assert.deepEqual(mock.installs.map(i=>i.mode),['engine','engine'])
  assert.equal(mock.quits,0)
  const old=fixture(t,{current:'0.11.0'})
  assert.equal((await old.send('engine')).phase,'error')
  assert.equal(old.mock.calls.length,1)
})

test('拒绝跳转到非发布域、明文、带凭据或自定义端口的地址，限制连续重定向',async t=>{
  for (const url of ['https://outside.invalid/pkg','https://release-assets.githubusercontent.com.invalid/x',
    'http://release-assets.githubusercontent.com/x','https://name@objects.githubusercontent.com/x',
    'https://objects.githubusercontent.com:8843/x','file:///download.zip',cdn]) {
    const {send,mock}=fixture(t)
    mock.download=()=>redirect(url)
    await send('check')
    assert.equal((await send('download')).phase,'error')
    if (url===cdn) assert.ok(mock.calls.length<=5)
    else assert.equal(mock.calls.length,2)
    await send('install')
    assert.equal(mock.installs.length,0)
  }
})

test('拒绝中断、过长或同长度篡改的下载，安装前再次检查已保存的文件',async t=>{
  for (const bad of [bytes.subarray(1),Buffer.concat([bytes,bytes]),Buffer.alloc(bytes.length)]) {
    const {mock,send}=fixture(t)
    mock.download=()=>new Response(bad)
    await send('check')
    assert.equal((await send('download')).phase,'error')
    await send('install')
    assert.equal(mock.installs.length,0)
  }
  for (const bad of [bytes.subarray(1),Buffer.alloc(bytes.length)]) {
    const {folder,mock,send}=fixture(t)
    await send('check')
    assert.equal((await send('download')).phase,'ready')
    const installer=fs.readdirSync(folder,{recursive:true}).find(s=>s.endsWith('.exe'))
    assert.ok(installer)
    fs.writeFileSync(join(folder,installer),bad)
    assert.equal((await send('install')).phase,'error')
    assert.equal(mock.installs.length,0)
    assert.equal(mock.quits,0)
  }
})

test('取消检查或下载使旧请求失效，迟到的响应不会覆盖新状态',async t=>{
  for (const step of ['check','download']) {
    const {mock,send,service}=fixture(t)
    const pending=Promise.withResolvers()
    if (step==='download') await send('check')
    const started=Promise.withResolvers()
    mock[step==='check'?'metadata':'download']=()=>{started.resolve();return pending.promise}
    const first=send(step)
    await started.promise
    const signal=mock.calls.at(-1).signal
    assert.equal((await send('cancel')).phase,'idle')
    assert.equal(signal.aborted,true)
    mock.metadata=()=>Response.json(release('0.9.12'))
    assert.equal((await send('check')).phase,'current')
    pending.resolve(step==='check'?Response.json(release()):new Response(bytes))
    await first
    assert.equal(service.read().phase,'current')
    assert.equal(mock.installs.length,0)
    assert.equal(mock.quits,0)
  }
})

test('安装期间防止重复执行，失败时不会退出或泄露底层错误',async t=>{
  const {send,mock}=fixture(t)
  await send('check')
  await send('download')
  const start=Promise.withResolvers(),result=Promise.withResolvers()
  mock.install=()=>{start.resolve();return result.promise}
  const pending=send('install')
  await start.promise
  assert.equal((await send('install')).phase,'installing')
  assert.equal((await send('cancel')).phase,'installing')
  result.reject(new Error('private installer detail'))
  const state=await pending
  assert.equal(state.phase,'error')
  assert.doesNotMatch(state.message,/private/)
  assert.equal(mock.installs.length,1)
  assert.equal(mock.quits,0)
})

test('重新启动仅清理应用专用缓存中的旧下载，保留未知文件和链接目标',async t=>{
  const {prepareCache}=require('./updates.cjs')
  const folder=fs.mkdtempSync(join(tmpdir(),'qinghe-clean-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true,maxRetries:3}))
  const name='Qinghe-0.7.0-win-x64.exe'
  const old=fs.mkdtempSync(join(folder,'qinghe-'))
  const keep=join(folder,'backup')
  fs.mkdirSync(keep)
  fs.writeFileSync(join(keep,name),bytes)
  if(process.platform!=='win32')fs.symlinkSync(keep,join(folder,'qinghe-ABCDEF'),'dir')
  fs.writeFileSync(join(old,name),bytes)
  fs.writeFileSync(join(old,'notes.txt'),bytes)
  assert.equal(await prepareCache(folder),true)
  assert.equal(fs.existsSync(join(old,name)),false)
  assert.equal(fs.existsSync(join(old,'notes.txt')),true)
  assert.equal(fs.existsSync(join(keep,name)),true)
})
