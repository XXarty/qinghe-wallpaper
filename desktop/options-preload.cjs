'use strict'
const { contextBridge, ipcRenderer } = require('electron')
contextBridge.exposeInMainWorld('desktopOptions',{
  read: () => ipcRenderer.invoke('options:read'),
  set: (key,value) => ipcRenderer.invoke('options:set',key,value),
  close: () => ipcRenderer.send('options:close'),
  onChange: listener => {
    const callback=(_event,state)=>listener(state)
    ipcRenderer.on('options:changed',callback)
    return ()=>ipcRenderer.removeListener('options:changed',callback)
  },
})
