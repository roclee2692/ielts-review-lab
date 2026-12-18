import {build} from 'vite'
import {readFileSync,copyFileSync} from 'node:fs'
import {resolve} from 'node:path'
import {openBank,sheets} from '../reading-bank/bank.mjs'

const [dir,media]=process.argv.slice(2)
await build({configFile:false,publicDir:false,resolve:{alias:{
  'node:sqlite':resolve('macos/adapter.js'),'node:crypto':resolve('macos/adapter.js')
}},build:{outDir:dir,emptyOutDir:false,lib:{entry:'macos/engine.js',formats:['iife'],name:'PrivateEngine',fileName:()=> 'engine.js'}}})
const db=openBank(dir+'/seed.sqlite')
const audio=JSON.parse(readFileSync(media+'/audio.json'))
audio.passage=audio.lines.join(' ')
audio.questions=audio.questions.map(q=>({...q,type:'matching',options:audio.choices,values:audio.choices.map(v=>v[0])}))
console.log(db.ingest([...sheets,audio]))
db.close()
copyFileSync(media+'/riverside.wav',dir+'/web/riverside.wav')
