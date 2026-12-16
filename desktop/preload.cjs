'use strict'

const { contextBridge, ipcRenderer } = require('electron')

contextBridge.exposeInMainWorld('qinghe', {
  status: () => ipcRenderer.invoke('qinghe:status'),
  setMode: mode => ipcRenderer.invoke('qinghe:mode', mode),
  onStatus(listener) {
    const handler = (_event, status) => listener(status)
    ipcRenderer.on('qinghe:changed', handler)
    return () => ipcRenderer.removeListener('qinghe:changed', handler)
  },
  notify: (title, body) => ipcRenderer.send('qinghe:notify', title, body),
})
