import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserRouter, HashRouter } from 'react-router-dom'
import './index.css'
import { checkpointKeys, flushCheckpoints } from './services/storage/IeltsStore.js'
import App from './App.jsx'

const Router = window.location.protocol === 'file:' ? HashRouter : BrowserRouter
async function start(){
  const bridge=window.webkit?.messageHandlers?.bank
  if(bridge){
    await flushCheckpoints(bridge)
    for(const key of checkpointKeys){
      const backup=await bridge.postMessage({op:'checkpoint',key})
      const file=JSON.parse(backup)
      const current=JSON.parse(localStorage.getItem(key)||'null')
      if(file&&(!current||(file.savedAt||file.at||0)>(current.savedAt||current.at||0)))localStorage.setItem(key,backup)
    }
  }
  createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Router>
      <App />
    </Router>
  </StrictMode>,
)
}
start().catch(()=>{document.getElementById('root').textContent='读取本地复盘失败，已停止写入。请保留原存档。'})
