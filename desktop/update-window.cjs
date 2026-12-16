'use strict'
const {app,dialog,BrowserWindow,ipcMain,screen}=require('electron')
const {join}=require('node:path')
const {pathToFileURL}=require('node:url')
const {createUpdates,installWindows,prepareCache}=require('./updates.cjs')

function createUpdateWindow(){
  const html=join(__dirname,'update.html')
  const url=pathToFileURL(html).href
  let win
  const openNow=()=>win&&!win.isDestroyed()
  const trusted=e=>openNow()&&e.sender===win.webContents&&e.senderFrame===win.webContents.mainFrame&&e.senderFrame.url===url
  const folder=join(app.getPath('userData'),'update-cache')
  const cache=prepareCache(folder).catch(()=>false)
  const service=createUpdates({
    platform:process.platform,arch:process.arch,current:app.getVersion(),packaged:app.isPackaged,
    folder,cache,
    push:state=>{if(openNow())win.webContents.send('update:state',state)},
    install:args=>{
      if(!openNow())return {canceled:true}
      if(args.mode==='engine')return require('./update-engine.cjs').installEngine({...args,dialog,parent:win})
      if(process.platform==='darwin')return require('./update-mac.cjs').installMac({...args,app})
      return installWindows(args)
    },
    quit:()=>app.quit(),
  })
  ipcMain.handle('update:read',e=>trusted(e)?service.read():null)
  ipcMain.handle('update:send',(e,command)=>trusted(e)?service.send(command):null)
  ipcMain.on('update:close',e=>{if(trusted(e))win.close()})
  app.on('before-quit',()=>service.dispose())
  function open(){
    if(openNow()){win.restore();win.show();win.focus();return}
    const {width,height}=screen.getPrimaryDisplay().workArea
    const current=win=new BrowserWindow({
      width:Math.min(width,404),height:Math.min(height,440),center:true,show:false,
      frame:false,resizable:false,maximizable:false,fullscreenable:false,backgroundColor:'#faf7ee',
      title:'青禾 · 版本更新',icon:join(__dirname,'../dist/art/tray.png'),
      webPreferences:{preload:join(__dirname,'update-preload.cjs'),sandbox:true,
        contextIsolation:true,nodeIntegration:false,devTools:!app.isPackaged},
    })
    current.webContents.setWindowOpenHandler(()=>({action:'deny'}))
    current.webContents.on('will-navigate',e=>e.preventDefault())
    current.on('closed',()=>{if(win===current)win=undefined})
    current.once('ready-to-show',()=>{if(!current.isDestroyed())current.show()})
    current.loadFile(html).catch(()=>{if(!current.isDestroyed())current.destroy()})
  }
  return {open}
}
module.exports={createUpdateWindow}
