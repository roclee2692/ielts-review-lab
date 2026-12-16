const {contextBridge,ipcRenderer}=require('electron')
if(location.protocol==='file:'){
  contextBridge.exposeInMainWorld('reviewDisk',{
    save:(key,value)=>ipcRenderer.sendSync('review-write',key,value),
    load:key=>ipcRenderer.sendSync('review-read',key)
  })
}
