'use strict'

const { test } = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const { join, dirname } = require('node:path')
const { tmpdir } = require('node:os')
const { crc32, deflateRawSync } = require('node:zlib')
const { installEngine } = require('./update-engine.cjs')

// Small in-memory test ZIP. Include Unix file modes so the same tests cover
// links and malformed entries on all three build platforms.
function archive(entries) {
  const files = [], directory = []
  let offset = 0
  for (const [name,contents,mode=0x81a4] of entries) {
    const data = Buffer.from(contents), packed = deflateRawSync(data), path = Buffer.from(name)
    const header = Buffer.alloc(30)
    header.writeUInt32LE(0x04034b50)
    header.writeUInt16LE(20,4)
    header.writeUInt16LE(8,8)
    header.writeUInt32LE(crc32(data),14)
    header.writeUInt32LE(packed.length,18)
    header.writeUInt32LE(data.length,22)
    header.writeUInt16LE(path.length,26)
    files.push(header,path,packed)
    const meta = Buffer.alloc(46)
    meta.writeUInt32LE(0x02014b50)
    meta.writeUInt16LE(0x0314,4)
    header.copy(meta,6,4)
    meta.writeUInt16LE(mode,40)
    meta.writeUInt32LE(offset,42)
    directory.push(meta,path)
    offset += header.length + path.length + packed.length
  }
  const end = Buffer.alloc(22), index = Buffer.concat(directory)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(entries.length,8)
  end.writeUInt16LE(entries.length,10)
  end.writeUInt32LE(index.length,12)
  end.writeUInt32LE(offset,16)
  return Buffer.concat([...files,index,end])
}

function bundle(id) {
  return [
    ['project.json',JSON.stringify({title:'青禾 · 江南慢时光',type:'web',file:'index.html',preview:'preview.png'})],
    ['index.html','<html data-wallpaper="engine"><script src="./assets/index-'+id+'.js"></script>'+
      '<link href="./assets/style-'+id+'.css"></html>'],
    ...['preview.png','art/bank.webp','art/garden.webp','art/lane.webp','art/nook.webp',
      'assets/index-'+id+'.js','assets/style-'+id+'.css','fonts/qinghe.woff','fonts/brush-LICENSE.txt'].map(p=>[p,id]),
  ]
}

function fixture(t) {
  const dir = fs.mkdtempSync(join(fs.realpathSync.native(tmpdir()),'qinghe-engine-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const root = join(dir,'青禾 旧版'), file = join(dir,'release.zip'), parent = {}
  for (const [name,data] of [...bundle('old'),['notes.txt','用户笔记'],['art/user.png','用户图片']]) {
    fs.mkdirSync(dirname(join(root,name)),{recursive:true})
    fs.writeFileSync(join(root,name),data)
  }
  const entries = [...bundle('new'),['version.txt','0.7.0']]
  fs.writeFileSync(file,archive(entries))
  let confirmations = 0
  const dialog = {
    async showOpenDialog(win,options) {
      assert.equal(win,parent)
      assert.ok(options.properties.includes('openDirectory'))
      return {filePaths:[root]}
    },
    async showMessageBox(win,options) {
      assert.equal(win,parent)
      assert.equal(options.defaultId,options.cancelId)
      assert.ok(options.detail.includes(root))
      confirmations++
      return {response:0}
    },
  }
  return {
    root,dir,file,entries,dialog,confirmations:()=>confirmations,
    run:()=>installEngine({file,version:'0.7.0',parent,dialog}),
    read:name=>fs.readFileSync(join(root,name),'utf8'),
    backups:()=>fs.readdirSync(root).filter(name=>name.startsWith('.qinghe-backup-')),
  }
}

test('明确确认后在原路径更新，保留可用备份、旧的哈希资源与用户文件',async t=>{
  const {run,root,entries,read,backups,confirmations} = fixture(t)
  const result = await run()
  assert.equal(confirmations(),1)
  assert.equal(result.quit,false)
  assert.equal(backups().length,1)
  assert.ok(result.message.includes(join(root,backups()[0])))
  for (const [name,data] of entries) assert.equal(read(name),data)
  for (const [name,data] of bundle('old')) assert.equal(read(join(backups()[0],name)),data)
  assert.equal(read('assets/index-old.js'),'old')
  assert.equal(read('notes.txt'),'用户笔记')
  assert.equal(read('art/user.png'),'用户图片')
  assert.ok(!fs.existsSync(join(root,backups()[0],'art/user.png')))
})

test('选目录或最终确认时取消均不产生写入',async t=>{
  const {dialog,run,backups,read} = fixture(t)
  dialog.showMessageBox = async()=>({response:1})
  assert.deepEqual(await run(),{quit:false,canceled:true})
  dialog.showOpenDialog = async()=>({canceled:true})
  assert.deepEqual(await run(),{quit:false,canceled:true})
  assert.deepEqual(backups(),[])
  assert.equal(read('preview.png'),'old')
})

test('拒绝路径越界、链接、设备名、重复项和不完整的更新包',async t=>{
  const {file,entries,run,read,dir,backups,confirmations} = fixture(t)
  for (const bad of [['../escape','x'],['art/../escape','x'],['art\\bad.png','x'],['art/CON.png','x'],
    ['assets/update.exe','x'],['art/file.png','target',0xa1ff],['preview.png','other'],['art/BANK.webp','other']]) {
    fs.writeFileSync(file,archive([...entries,bad]))
    await assert.rejects(run(),/更新包/)
  }
  fs.writeFileSync(file,archive(entries.filter(([name])=>!name.endsWith('.js'))))
  await assert.rejects(run(),/更新包/)
  assert.equal(confirmations(),0)
  assert.equal(read('preview.png'),'old')
  assert.ok(!fs.existsSync(join(dir,'escape')))
  assert.deepEqual(backups(),[])
})

test('不更新其他应用、文件夹链接或用户确认期间被换掉的目录',async t=>{
  const {root,dir,run,dialog,read,backups,file,entries} = fixture(t)
  fs.writeFileSync(file,archive([...entries,['art/user.png','同名文件']]))
  await assert.rejects(run(),/停止更新/)
  assert.equal(read('art/user.png'),'用户图片')
  fs.writeFileSync(file,archive(entries))
  const project = read('project.json')
  fs.writeFileSync(join(root,'project.json'),project.replace('青禾','其他'))
  await assert.rejects(run(),/青禾/)
  fs.writeFileSync(join(root,'project.json'),project)
  const art = join(root,'art'), other = join(dir,'other')
  fs.renameSync(art,other)
  fs.symlinkSync(other,art,process.platform==='win32'?'junction':'dir')
  await assert.rejects(run(),/链接/)
  fs.unlinkSync(art)
  fs.renameSync(other,art)
  dialog.showMessageBox = async()=>{
    fs.renameSync(art,other)
    fs.mkdirSync(art)
    return {response:0}
  }
  await assert.rejects(run(),/未替换/)
  assert.equal(read('preview.png'),'old')
  assert.deepEqual(backups(),[])
})

test('模拟最后一步文件锁定，回滚之前的替换与新建文件，保留备份',async t=>{
  const {root,run,read,backups} = fixture(t)
  const rename = fs.renameSync
  let attempted = false
  t.mock.method(fs,'renameSync',(from,to)=>{
    if (to === join(root,'index.html')) {
      attempted = true
      throw new Error('EBUSY')
    }
    return rename(from,to)
  })
  await assert.rejects(run(),/原项目已恢复/)
  assert.ok(attempted)
  for (const [name,data] of bundle('old')) assert.equal(read(name),data)
  assert.equal(read('notes.txt'),'用户笔记')
  assert.equal(backups().length,1)
  assert.ok(!fs.existsSync(join(root,'assets/index-new.js')))
})
