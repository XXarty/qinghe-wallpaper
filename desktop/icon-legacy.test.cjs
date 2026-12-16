'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')
const { recoverLegacy } = require('./icon-legacy.cjs')

const shell = 0x100000001n, worker = 0x100000002n, view = 0x100000003n, list = 0x100000004n
const plain = 0x40000, layered = 0x80000
const alpha = (value, key = 0, flags = 2) => ({ key, flags, alpha: value })

function fixture(options = {}) {
  const state = {
    pid: 19, created: 133484429153146786n, image: 'C:\\Windows\\explorer.exe',
    style: plain, attrs: null, list, host: worker, record: null, open: 0, written: [],
    ...options,
  }
  const api = {
    GetShellWindow: () => shell,
    FindWindowExW(root, after, name) {
      if (name === 'Progman') return shell
      if (name === 'WorkerW') return !after ? worker : null
      if (root === state.host && name === 'SHELLDLL_DefView') return view
      if (root === view && name === 'SysListView32') return state.list
      return null
    },
    GetWindowThreadProcessId(hwnd, result) {
      result.writeUInt32LE(hwnd === state.foreign ? 8 : state.pid)
      return 20
    },
    IsHungAppWindow: () => Number(!!state.hung),
    GetWindowInfo(hwnd, result) {
      if (state.readFail || hwnd !== state.list || result.readUInt32LE() !== 60) return 0
      result.writeInt32LE(state.style, 40)
      return 1
    },
    SetWindowLongW(hwnd, field, style) {
      state.written.push(['style', hwnd, field, style])
      if (state.denyStyle) return 0
      const old = state.style
      state.style = style
      if (!(style & layered)) state.attrs = null
      return old
    },
    GetLayeredWindowAttributes(hwnd, key, value, flags) {
      if (!state.attrs || state.unreadable) return 0
      key.writeUInt32LE(state.attrs.key)
      value[0] = state.attrs.alpha
      flags.writeUInt32LE(state.attrs.flags)
      return 1
    },
    SetLayeredWindowAttributes(hwnd, key, value, flags) {
      state.written.push(['alpha', hwnd, value])
      if (state.throwAlpha) throw new Error('写入失败')
      if (state.denyAlpha) return 0
      state.attrs = alpha(value, key, flags)
      return 1
    },
    RedrawWindow(hwnd) { state.written.push(['paint', hwnd]); return 1 },
    OpenProcess(access, inherit, pid) {
      if (state.denyProcess || access !== 0x1000 || inherit || pid !== state.pid) return null
      state.open++
      return 32n
    },
    CloseHandle() { state.open--; return 1 },
    GetSystemWindowsDirectoryW(buffer) { return buffer.write('C:\\Windows', 'utf16le') / 2 },
    QueryFullProcessImageNameW(proc, flags, path, count) {
      count.writeUInt32LE(path.write(state.image, 'utf16le') / 2)
      return 1
    },
    GetProcessTimes(proc, born) { born.writeBigUInt64LE(state.created); return 1 },
  }
  const koffi = {
    sizeof: () => 8,
    load: () => ({ func(name) {
      assert.equal(typeof api[name], 'function', name)
      return api[name]
    } }),
  }
  function persist(record) {
    if (state.noBackup) return false
    state.record = JSON.parse(JSON.stringify(record))
    state.onSave?.(record)
  }
  const id=[19,state.created,shell,view,list,20].join(':')
  state.record={version:1,id,original:null,percent:50}
  return { state, recover:()=>recoverLegacy(koffi,persist,state.record) }
}
test('只还原中断的 0.6 整层效果，并保留无关样式',()=>{
  for (const host of [worker,shell]) {
    const {state,recover}=fixture({style:plain|layered,attrs:alpha(128),host})
    assert.ok(recover().ok)
    assert.equal(state.style,plain)
    assert.equal(state.record,null)
    assert.equal(state.open,0)
    assert.equal(state.written[0][1],list)
    assert.equal(state.written.length,2)
  }
})
test('恢复 0.6 之前已有的色键与透明度，兼容拖动中断',()=>{
  const {state,recover}=fixture({style:plain|layered,attrs:alpha(76,0x12ef57,3)})
  state.record.original=alpha(190,0x12ef57,3)
  state.record.previous=40
  assert.ok(recover().ok)
  assert.deepEqual(state.attrs,alpha(190,0x12ef57,3))
})
test('旧进程、被替换的样式和损坏的恢复记录都不能触发写入',()=>{
  for(const change of [{created:15n},{pid:20},{list:88n},{attrs:alpha(90)},{record:{}},{foreign:view}]){
    const {state,recover}=fixture({style:plain|layered,attrs:alpha(128)})
    Object.assign(state,change)
    assert.equal(recover().ok,false)
    assert.deepEqual(state.written,[])
  }
})
test('恢复失败保留记录供重试',()=>{
  const {state,recover}=fixture({style:plain|layered,attrs:alpha(128),denyStyle:true})
  assert.equal(recover().ok,false)
  assert.ok(state.record)
  state.denyStyle=false
  assert.ok(recover().ok)
})
