// This code runs in the private JavaScriptCore context, never in WKWebView.
function execute(sql,params){
  const result=JSON.parse(globalThis.queryNative(sql,JSON.stringify(params)))
  if(result.error)throw Error(result.error)
  return result
}
export class DatabaseSync{
  exec(sql){for(const s of sql.split(';'))if(s.trim())execute(s,[])}
  prepare(sql){return {
    all:(...args)=>execute(sql,args).rows,
    get:(...args)=>execute(sql,args).rows[0],
    run:(...args)=>execute(sql,args)
  }}
}
export const randomUUID=()=>globalThis.uuidNative()
export const createHash=()=>({update:text=>({digest:()=>globalThis.hashNative(text)})})
