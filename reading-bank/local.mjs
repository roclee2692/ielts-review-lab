import { createServer } from 'node:http'
import { mkdirSync, readFileSync } from 'node:fs'
import { resolve, extname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { argv, env } from 'node:process'
import { sheets, authorized, squad, openBank } from './bank.mjs'

const root=fileURLToPath(new URL('../',import.meta.url))
const home=resolve(env.IELTS_BANK_HOME||resolve(root,'../.ielts-reading-bank'))
mkdirSync(home,{recursive:true,mode:0o700})
const bank=openBank(resolve(home,'reading.sqlite'))
const [action,file]=argv.slice(2)
if(action==='init'){
  console.log(bank.ingest(sheets))
  bank.close()
}else if(action==='import'){
  const bytes=readFileSync(file)
  const data=JSON.parse(bytes)
  const groups=Array.isArray(data)?authorized(data):squad(bytes)
  console.log(bank.ingest(groups))
  bank.close()
}else if(action==='serve'){
  bank.ingest(sheets)
  const port=Number(env.IELTS_BANK_PORT||4317)
  let host
  const dir=resolve(root,'node_modules/.ielts-reading-ui')
  const types={'.js':'text/javascript','.css':'text/css','.html':'text/html','.svg':'image/svg+xml'}
  const server=createServer(async(req,res)=>{
    function send(status,body,type='application/json'){
      res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store','X-Frame-Options':'DENY','X-Content-Type-Options':'nosniff'})
      res.end(type==='application/json'?JSON.stringify(body):body)
    }
    if(req.headers.host!==host)return send(403,{})
    const path=req.url.split('?')[0]
    if(path==='/reading-api'){
      if(req.method!=='POST'||req.headers.origin!=='http://'+host||req.headers['content-type']!=='application/json')return send(403,{})
      try {
        let raw=''
        req.setEncoding('utf8')
        for await(const chunk of req){ raw+=chunk;if(raw.length>256000)return send(413,{error:'请求过大'}) }
        send(200,bank.act(JSON.parse(raw)))
      }catch(err){send(400,{error:err.message})}
      return
    }
    const asset=/^\/assets\/[A-Za-z0-9_.-]+\.(js|css|svg)$/.test(path)
    if(!asset && path!=='/' && !/^\/ielts(\/[\w-]*)?$/.test(path))return send(404,{})
    const name=asset?path:'/index.html'
    try{send(200,readFileSync(dir+name),types[extname(name)])}catch{send(404,{})}
  })
  server.listen(port,'127.0.0.1',()=>{host='127.0.0.1:'+server.address().port;console.log('http://'+host+'/ielts/bank')})
}else throw Error('请使用 npm run bank 或 npm run bank:import -- 文件路径')
