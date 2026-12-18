import {useState} from 'react'
import {methodPrompt,parseMethod,compareMethod,importLimit,similarMethod} from '../domain/methodImport.js'
import {loadMethods,saveMethod} from '../storage.js'
import {Button,TextArea} from './ui.jsx'

export default function MethodImport({onSaved}) {
  const [text,paste]=useState('')
  const [status,notify]=useState('')
  const [fallback,show]=useState('')
  let method,error
  if(text.trim()) {
    try { method=parseMethod(text) } catch(e) { error=e.message }
  }
  const limit=method&&importLimit(method)
  const similar=method&&!limit&&similarMethod(method,loadMethods())
  async function copy(module) {
    const prompt=methodPrompt(module)
    show('')
    try {
      const bridge=window.webkit?.messageHandlers?.bank
      if(bridge) {
        if(await bridge.postMessage({op:'copyTitle',text:prompt})!=='ok')throw Error()
      } else await navigator.clipboard.writeText(prompt)
      notify('已复制'+(module==='reading'?'阅读':'听力')+'方法提示词，发到原来的 AI 对话即可。')
    } catch { show(prompt);notify('请手动复制下方提示词。') }
  }
  function add() {
    const conflict=compareMethod(method,loadMethods())
    if(conflict||limit)return notify(conflict||limit)
    if(similar&&!window.confirm('和「'+similar.title+'」步骤相近。仍要另存为独立方法吗？'))return
    try {
      const id='custom-'+crypto.randomUUID()
      saveMethod({...method,id})
      if(!loadMethods().some(m=>m.id===id))throw Error()
      paste('');show('');notify('已添加「'+method.title+'」。可查看「当前使用」标记，切换时点「用这个方法」。')
      onSaved()
    } catch {notify('保存未确认，请检查本地存储。已保留粘贴内容。')}
  }
  return <section className="bulk-review">

    <p>复制到原对话，粘回 JSON。最多 5 步、3 个指标。</p>
    <div className="bulk-actions">
      <Button onClick={()=>copy('reading')}>复制阅读方法提示词</Button>
      <Button variant="ghost" onClick={()=>copy('listening')}>复制听力方法提示词</Button>
    </div>
    {fallback&&<TextArea readOnly value={fallback} rows={5} aria-label="方法提示词"/>}
    <TextArea rows={text?5:2} aria-label="粘贴方法 JSON" placeholder="粘贴 AI 返回的 JSON 代码块" value={text} onChange={e=>{paste(e.target.value);notify('')}}/>
    {error&&<p role="alert">{error}</p>}
    {method&&<div className="bulk-preview">
      {similar&&<p>与「{similar.title}」动作相近，请核对是否有新的条件或例外。</p>}
      <strong>{method.module==='reading'?'阅读':'听力'} · {method.title}</strong>
      <p>{method.summary}</p>
      <details><summary>{method.steps.length} 个步骤 · {method.fixes.length} 项改进 · {method.principles.length} 条原则 · {method.metrics.length} 个指标</summary>
        {method.steps.map((s,i)=><article key={i}><strong>{s.title}</strong>{s.points.map((p,j)=><p key={j}>{p}</p>)}</article>)}
        {method.fixes.map((f,i)=><p key={i}>{f.before} → {f.after}</p>)}
        {method.principles.map((p,i)=><p key={i}>{p}</p>)}
        {method.metrics.map(m=><p key={m.id}>{m.label} · {m.hint}</p>)}
      </details>
      {limit?<div role="alert"><p>请让原对话压缩后再粘贴。{limit}</p>
        <Button onClick={()=>copy(method.module)}>复制精简提示词</Button></div>:<Button onClick={add}>添加到方法库</Button>}
    </div>}
    {status&&<p role="status">{status}</p>}
  </section>
}
