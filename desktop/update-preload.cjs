'use strict'
const {contextBridge,ipcRenderer}=require('electron')
contextBridge.exposeInMainWorld('updates',{
  read:()=>ipcRenderer.invoke('update:read'),
  send:command=>ipcRenderer.invoke('update:send',command),
  close:()=>ipcRenderer.send('update:close'),
  onChange:fn=>{
    const push=(_,state)=>fn(state)
    ipcRenderer.on('update:state',push)
    return ()=>ipcRenderer.removeListener('update:state',push)
  },
})
