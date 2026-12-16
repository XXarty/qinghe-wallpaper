'use strict'

const { contextBridge, ipcRenderer } = require('electron')

function subscribe(channel, listener) {
  const handler = (_event, value) => listener(value)
  ipcRenderer.on(channel, handler)
  return () => ipcRenderer.removeListener(channel, handler)
}

contextBridge.exposeInMainWorld('qinghe', {
  status: () => ipcRenderer.invoke('qinghe:status'),
  setMode: mode => ipcRenderer.invoke('qinghe:mode', mode),
  onStatus: listener => subscribe('qinghe:changed', listener),
  openOptions: () => ipcRenderer.send('qinghe:options'),
  palette: (field,level) => ipcRenderer.send('qinghe:palette',field,level),
  onColor: listener => subscribe('qinghe:color', listener),
  onPointer: listener => subscribe('qinghe:pointer', listener),
  onResume: listener => subscribe('qinghe:resume', listener),
  notify: (title, body) => ipcRenderer.send('qinghe:notify', title, body),
})
