const {app,BrowserWindow,session,ipcMain,shell}=require('electron')
const path=require('node:path')
const fs=require('node:fs')
const {fileURLToPath}=require('node:url')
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
const roomFile=path.join(__dirname,'dist','cambridge-room','index.html')
const exerciseRe=/^https:\/\/cambridgeielts\.org\/cambridge-ielts-(?:11|12|13|14)\/test-[1-4](?:\/(?:listening\/section-[1-4]|reading\/passage-[1-3]|writing\/task-[1-2]))?$/
function isExercise(raw){
  if(typeof raw!=='string'||!exerciseRe.test(raw))return false
  try{
    const u=new URL(raw)
    return u.protocol==='https:'&&u.hostname==='cambridgeielts.org'&&
      !u.username&&!u.password&&!u.port&&!u.search&&!u.hash&&u.href===raw
  }catch{return false}
}
function isRoom(raw){
  try{
    if(typeof raw!=='string')return false
    const p=fileURLToPath(raw)
    return process.platform==='win32'
      ?p.toLowerCase()===roomFile.toLowerCase()
      :p===roomFile
  }catch{return false}
}
const isLocalBlob=raw=>typeof raw==='string'&&raw.startsWith('blob:file:')
let main
function open(){
  main=new BrowserWindow({width:1240,height:850,minWidth:720,minHeight:520,webPreferences:{
    preload:path.join(__dirname,'preload.cjs'),contextIsolation:true,nodeIntegration:false,sandbox:true,backgroundThrottling:false
  }})
  const wc=main.webContents
  wc.setWindowOpenHandler(details=>{
    if(isExercise(details?.url)){
      try{Promise.resolve(shell.openExternal(details.url)).catch(()=>{})}catch{}
    }
    return{action:'deny'}
  })
  wc.on('will-navigate',(event,url)=>{
    const target=typeof url==='string'?url:event?.url
    if(!isRoom(target)&&!isLocalBlob(target))event.preventDefault()
  })
  wc.on('will-frame-navigate',event=>{
    if(event?.isMainFrame){
      if(!isRoom(event.url)&&!isLocalBlob(event.url))event.preventDefault()
      return
    }
    const url=event?.url
    if(url==='about:blank'||isRoom(url)||isExercise(url)||isLocalBlob(url))return
    event.preventDefault()
  })
  main.loadFile(path.join(__dirname,'dist','index.html'),{hash:'/ielts'})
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
