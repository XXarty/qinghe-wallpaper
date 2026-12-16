'use strict'

const {BrowserWindow,ipcMain,screen,app}=require('electron')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const filename=join(__dirname,'options.html')
const url=pathToFileURL(filename).href

function createOptionsWindow(appearance,changed) {
  let win
  const trusted=event=>win&&!win.isDestroyed()&&event.sender===win.webContents&&
    event.senderFrame===win.webContents.mainFrame&&event.senderFrame.url===url
  ipcMain.handle('options:read',e=>trusted(e)?appearance.read():null)
  ipcMain.handle('options:set',(e,key,value)=>{
    if(!trusted(e))throw new Error('设置窗口已关闭')
    const result=appearance.set(key,value)
    if(key==='tint'||key==='reset')changed()
    return result
  })
  ipcMain.on('options:close',e=>{if(trusted(e))win.close()})
  function publish(){
    if(win&&!win.isDestroyed()&&win.webContents.getURL()===url){
      win.webContents.send('options:changed',appearance.read())
    }
  }
  function open(){
    if(win&&!win.isDestroyed()){
      if(win.isMinimized())win.restore()
      win.show()
      win.focus()
      publish()
      return
    }
    const area=screen.getPrimaryDisplay().workArea
    const width=Math.min(388,area.width),height=Math.min(process.platform==='win32'?530:366,area.height)
    const current=win=new BrowserWindow({
      width,height,x:area.x+Math.max(0,area.width-width-24),y:area.y+Math.max(0,area.height-height-24),
      show:false,frame:false,resizable:false,fullscreenable:false,maximizable:false,
      backgroundColor:'#faf7ee',title:'青禾 · 桌面与启动',icon:join(__dirname,'../dist/art/tray.png'),
      webPreferences:{
        preload:join(__dirname,'options-preload.cjs'), sandbox:true, contextIsolation:true,
        nodeIntegration:false,devTools:!app.isPackaged,
      },
    })
    current.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    current.webContents.on('will-navigate',event=>event.preventDefault())
    current.on('closed',()=>{if(win===current)win=undefined})
    current.once('ready-to-show',()=>{
      if(current!==win||current.isDestroyed())return
      appearance.opened()
      current.show()
    })
    current.loadFile(filename).catch(err=>{
      console.warn('无法加载桌面设置',err.message)
      if(!current.isDestroyed())current.destroy()
    })
  }
  return {open,publish}
}
module.exports={createOptionsWindow}
