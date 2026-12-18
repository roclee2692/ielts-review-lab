import {build} from 'vite'
import react from '@vitejs/plugin-react'
import tailwind from '@tailwindcss/vite'
import {readFileSync,writeFileSync} from 'node:fs'
const dir=process.argv[2]
if(!dir)throw Error('Missing output directory')
await build({configFile:false,base:'./',plugins:[react(),tailwind()],build:{
  outDir:dir,cssCodeSplit:false,modulePreload:false,
  rolldownOptions:{output:{codeSplitting:false,format:'iife'}}
}})
const html=dir+'/index.html'
writeFileSync(html,readFileSync(html,'utf8')
 .replace('type="module" crossorigin','defer')
 .replaceAll(' crossorigin',''))
