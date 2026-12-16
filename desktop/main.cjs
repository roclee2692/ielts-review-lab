const {app,BrowserWindow,session,ipcMain}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const files=new Map([['pair.subjects.v1','sessions.json'],['pair.pulse.v1','timer.json']])
function fileFor(event,key){
  if(event.sender!==main.webContents||event.senderFrame!==main.webContents.mainFrame||!files.has(key))throw Error()
  return path.join(app.getPath('userData'),files.get(key))
}
ipcMain.on('review-write',(event,key,value)=>{
  try{
    const file=fileFor(event,key)
    JSON.parse(value)
    fs.writeFileSync(file+'.tmp',value,{mode:0o600,flush:true})
    fs.renameSync(file+'.tmp',file)
    event.returnValue=true
  }catch{event.returnValue=false}
})
ipcMain.on('review-read',(event,key)=>{
  try{event.returnValue=fs.readFileSync(fileFor(event,key),'utf8')}
  catch(e){event.returnValue=e.code==='ENOENT'?null:false}
})
let main
function open(){
  main=new BrowserWindow({width:1240,height:850,minWidth:720,minHeight:520,webPreferences:{
    preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false
  }})
  main.webContents.setWindowOpenHandler(()=>({action:'deny'}))
  main.webContents.on('will-navigate',event=>event.preventDefault())
  main.loadFile(path.join(__dirname,'dist','index.html'),{hash:'/ielts/companion'})
}
if(!app.requestSingleInstanceLock())app.quit()
else{
  app.on('second-instance',()=>{if(main&&!main.isDestroyed()){main.restore();main.focus()}})
  app.whenReady().then(()=>{
    session.defaultSession.setPermissionRequestHandler((_wc,_permission,cb)=>cb(false))
    open()
    app.on('activate',()=>{if(!BrowserWindow.getAllWindows().length)open()})
  })
  app.on('window-all-closed',()=>app.quit())
}
