import { listening } from './listening.js'
import { openBank, authorized } from '../reading-bank/bank.mjs'
const bank=openBank('native')
globalThis.checkAudio=raw=>{
  try{const input=JSON.parse(raw);listening(input.payload,input.media);return ''}
  catch(e){return e.message}
}
globalThis.performRequest=raw=>{
  try{
    const msg=JSON.parse(raw)
    if(msg.op==='importAudio')return JSON.stringify(bank.ingest([listening(msg.payload,msg.media)]))
    return JSON.stringify(msg.op==='importNative'?bank.ingest(authorized(msg.payload)):bank.act(msg))
  }catch(e){return JSON.stringify({error:e.message})}
}
