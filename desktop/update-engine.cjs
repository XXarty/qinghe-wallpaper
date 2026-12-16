'use strict'

const fs = require('node:fs')
const path = require('node:path')
const { buffer } = require('node:stream/consumers')
const { crc32 } = require('node:zlib')
const yauzl = require('yauzl')

const folders = ['art', 'assets', 'fonts']
const required = ['project.json', 'index.html', 'preview.png', 'art/bank.webp',
  'art/garden.webp', 'art/lane.webp', 'art/nook.webp', 'fonts/qinghe.woff']
const invalid = '请选择已导入的青禾 Wallpaper Engine 项目目录，目录中应有 project.json 和 index.html。'
const unsafe = '项目包含链接、异常路径或正在变化的文件，已停止更新。'
const damaged = '青禾壁纸更新包内容不完整或不安全，请重新下载。'
const limit = 32 * 1024 * 1024

// Match the one-level web project produced by scripts/wallpaper.mjs. Do not
// accept executables, device names, alternate data streams or arbitrary paths.
function managed(name) {
  return name.length <= 160 && !/(?:^|\/)(?:con|prn|aux|nul|com\d|lpt\d)\./i.test(name) &&
    /^(?:project\.json|index\.html|preview\.png|version\.(?:txt|json)|art\/[\w-]+\.(?:webp|png)|assets\/[\w-]+\.(?:js|css|woff2?)|fonts\/[\w-]+(?:\.woff2?|-LICENSE\.txt))$/.test(name)
}

function references(html) {
  return Array.from(html.matchAll(/(?:src|href)=["']\.\/(assets\/[\w-]+\.(?:js|css))["']/g), m => m[1])
}

function validate(files, message) {
  if (!required.every(name => files.has(name))) throw new Error(message)
  let project
  try { project = JSON.parse(files.get('project.json').toString('utf8')) } catch { throw new Error(message) }
  const html = files.get('index.html').toString('utf8')
  const refs = references(html)
  if (project?.title !== '青禾 · 江南慢时光' || project.type !== 'web' ||
      project.file !== 'index.html' || project.preview !== 'preview.png' ||
      !html.includes('<html data-wallpaper="engine"') || !refs.some(n => n.endsWith('.js')) ||
      !refs.some(n => n.endsWith('.css')) || !refs.every(n => files.has(n))) throw new Error(message)
  return files
}

// The caller verifies the release SHA-256. Decode the whole bounded payload
// before asking for confirmation. No archive-provided pathname is extracted.
async function readPackage(file) {
  try {
    const zip = await yauzl.openPromise(file, { strictFileNames:true })
    const files = new Map(), seen = new Set()
    let size = 0
    for await (const e of zip.eachEntry()) {
      const name = e.fileName, dir = name.endsWith('/')
      const type = (e.externalFileAttributes >>> 16) & 0xf000
      if (seen.size >= 128 || seen.has(name.toLowerCase()) || e.isEncrypted() ||
          e.externalFileAttributes & 0x400 || (type && type !== (dir ? 0x4000 : 0x8000))) throw new Error()
      seen.add(name.toLowerCase())
      if (dir) {
        if (!folders.includes(name.slice(0,-1)) || e.uncompressedSize) throw new Error()
        continue
      }
      size += e.uncompressedSize
      if (!managed(name) || !e.uncompressedSize || size > limit) throw new Error()
      const data = await buffer(await zip.openReadStreamPromise(e))
      if (crc32(data) !== e.crc32) throw new Error()
      files.set(name, data)
    }
    return validate(files, damaged)
  } catch { throw new Error(damaged) }
}

function stamp(file, directory = false) {
  const s = fs.lstatSync(file, { bigint:true, throwIfNoEntry:false })
  if (!s && !directory) return null
  if (!s || (directory ? !s.isDirectory() : !s.isFile() || s.nlink !== 1n)) throw new Error(unsafe)
  return directory ? [s.dev,s.ino].join(':') : [s.dev,s.ino,s.mtimeNs,s.size].join(':')
}

function inspect(root, incoming) {
  if (!path.isAbsolute(root) || root.startsWith('\\\\') || path.normalize(root) !== root ||
      path.dirname(root) === root || path.relative(root, fs.realpathSync.native(root))) throw new Error(unsafe)
  const dirs = new Map(), before = new Map(), originals = new Map()
  const active = new Set([...required,'art/atlas.webp','art/tray.png','art/walk.webp','version.json','version.txt'])
  let size = 0
  for (const dir of ['',...folders]) {
    const folder = path.join(root,dir)
    dirs.set(folder, stamp(folder,true))
    for (const item of fs.readdirSync(folder, {withFileTypes:true})) {
      if (item.isSymbolicLink()) throw new Error(unsafe)
      const name = dir ? dir+'/'+item.name : item.name
      // Only snapshot the running bundle, not a user's other images or
      // scripts, or old hashed entry points from earlier installations.
      if (!managed(name) || !(active.has(name) || name.endsWith('-LICENSE.txt') ||
        name.startsWith('assets/cormorant-garamond-'))) continue
      const file = path.join(root,name)
      before.set(name,stamp(file))
      size += fs.statSync(file).size
      if (size > limit || before.size > 128) throw new Error(unsafe)
      originals.set(name,fs.readFileSync(file))
    }
    if (!dir) {
      if (!originals.has('index.html') || !originals.has('project.json')) throw new Error(invalid)
      for (const name of references(originals.get('index.html').toString('utf8'))) active.add(name)
    }
  }
  validate(originals,invalid)
  function verify(name,expected) {
    const file = path.join(root,name)
    for (const dir of new Set([root,path.dirname(file)])) {
      if (stamp(dir,true) !== dirs.get(dir)) throw new Error(unsafe)
    }
    if (stamp(file) !== expected) throw new Error(unsafe)
  }
  for (const name of incoming.keys()) verify(name,before.get(name) ?? null)
  return { originals, before, verify }
}

// Keep unrelated files in place. Save an independent, usable copy before
// replacing any file, and switch index.html last. Do not remove old hashed
// assets that an already-open wallpaper may still be reading.
function replace(root, incoming, {originals,before,verify}) {
  const changed = []
  let backup
  try {
    for (const [name,id] of before) verify(name,id)
    backup = fs.mkdtempSync(path.join(root,'.qinghe-backup-'))
    for (const dir of folders) fs.mkdirSync(path.join(backup,dir))
    for (const [name,data] of originals) fs.writeFileSync(path.join(backup,name),data,{flag:'wx'})
  } catch {
    throw new Error('无法安全备份项目，未替换原文件。请检查目录权限与可用空间。'+(backup?'未完成的备份位于 '+backup:''))
  }
  let sequence = 0
  const stage = () => path.join(backup,'.staging-'+(++sequence))
  function prepare(data) {
    const tmp = stage()
    fs.writeFileSync(tmp,data,{flag:'wx'})
    return tmp
  }
  function put(name,tmp,expected) {
    const id = stamp(tmp)
    verify(name,expected)
    fs.renameSync(tmp,path.join(root,name))
    return id
  }
  try {
    const order = [...incoming.keys()].filter(n => n !== 'index.html').concat('index.html')
    // A full disk should fail before the first replacement.
    const ready = order.filter(n=>!originals.get(n)?.equals(incoming.get(n)))
      .map(n=>[n,prepare(incoming.get(n))])
    for (const [name,tmp] of ready) {
      changed.push([name,put(name,tmp,before.get(name) ?? null)])
    }
  } catch {
    let restored = true
    for (const [name,id] of changed.reverse()) {
      try {
        if (originals.has(name)) put(name,prepare(originals.get(name)),id)
        else {
          verify(name,id)
          fs.renameSync(path.join(root,name),stage())
        }
      } catch { restored = false }
    }
    throw new Error((restored ? '更新失败，原项目已恢复。' : '更新中断，部分文件无法自动恢复。请从备份还原。')+'备份位于 '+backup)
  }
  return backup
}

async function installEngine({file,version,dialog,parent}) {
  const incoming = await readPackage(file)
  const canceled = {quit:false,canceled:true}
  const selected = await dialog.showOpenDialog(parent,{
    title:'选择已导入的青禾壁纸项目', properties:['openDirectory','dontAddToRecent'],
  })
  if (selected.canceled || selected.filePaths.length !== 1) return canceled
  const root = selected.filePaths[0]
  let current
  try { current = inspect(root,incoming) }
  catch (err) { throw new Error(err.message === unsafe ? unsafe : invalid) }
  const {response} = await dialog.showMessageBox(parent,{
    type:'question', buttons:['更新此项目','取消'], defaultId:1, cancelId:1, noLink:true,
    message:'将青禾壁纸更新到 '+version+'？',
    detail:'请先暂停此壁纸。青禾会在下列项目内保留旧版备份，并替换同名壁纸文件。\n'+root,
  })
  if (response !== 0) return canceled
  const backup = replace(root,incoming,current)
  return {quit:false,message:'已更新到 '+version+'。请在 Wallpaper Engine 中重新载入此壁纸。旧版备份位于 '+backup}
}

module.exports = { installEngine }
