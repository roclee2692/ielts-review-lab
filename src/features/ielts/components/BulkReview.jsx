import {useMemo,useState} from 'react'
import {Link} from 'react-router-dom'
import {useIelts} from '../context/IeltsContext.jsx'
import {reviewPrompt,parseReview,planImport,reviewTerms,saveReview} from '../domain/bulkReview.js'
import {Button,TextArea} from './ui.jsx'

export default function BulkReview({module,attemptId,compact=false}){
  const {allRecords:records,refreshRecords}=useIelts()
  const [notes,change]=useState('')
  const [text,paste]=useState('')
  const [status,setStatus]=useState('')
  const [receipt,show]=useState('')
  const prompt=reviewPrompt(module,notes)
  const {records:parsed,errors}=useMemo(()=>{
    const batch=parseReview(text,module)
    if(!attemptId)return batch
    batch.records=batch.records.map(r=>({...r,id:attemptId+':'+r.id,metadata:{...r.metadata,attemptId}}))
    return batch
  },[text,module,attemptId])
  const {fresh,duplicates,conflicts}=planImport(parsed,records)
  const terms=reviewTerms(fresh)
  const typos=terms.filter(w=>w.errors).length
  const detailed=fresh.filter(r=>'loss' in r.metadata)
  const counts=new Map()
  for(const r of fresh)counts.set(r.metadata.kind,(counts.get(r.metadata.kind)||0)+1)
  async function copy(){
    try{
      const bridge=window.webkit?.messageHandlers?.bank
      if(bridge){
        if(await bridge.postMessage({op:'copyTitle',text:prompt})!=='ok')throw Error()
      }else await navigator.clipboard.writeText(prompt)
      setStatus('已复制。把提示词发给 AI，再把回复整段贴到下方。')
    }catch{setStatus('复制失败，请展开提示词手动复制。')}
  }
  function commit(){
    try{
      const saved=saveReview(parsed)
      refreshRecords()
      show('已保存 '+saved.length+' 条复盘，关联 '+terms.length+' 个单词或短语。')
      paste('');change('');setStatus('')
    }catch{show('保存未完成。请检查本机存储或重新核对重复记录。')}
  }
  return <section className="bulk-review">
    <header><h2>整篇复盘</h2><span>Markdown 导入</span></header>
    {!compact&&<><p>① 复制提示词，发到聊过这几轮题的 AI 对话。② 复制回复的整个代码块，粘到下面。③ 核对预览，确认入库。</p>
    <TextArea rows={2} aria-label="整篇反思" value={notes} onChange={e=>{change(e.target.value);setStatus('')}} placeholder={'补充反思（选填，聊过可留空） '+(module==='reading'?'例如：第二段读到定位词却没认出同义替换，反复回读，最后两题没时间。':'例如：听到了复数词尾，写的时候漏了 s。第三题跟着第一个报价走，没听到改口。')}/>
    <div className="bulk-actions"><Button onClick={copy}>复制 AI 复盘提示词</Button>
      <details><summary>查看提示词</summary><pre>{prompt}</pre></details>
    </div>
    {status&&<p role="status">{status}</p>}</>}
    <TextArea rows={text?7:3} aria-label="粘贴 AI 复盘 Markdown" value={text} onChange={e=>{paste(e.target.value);show('')}} placeholder="把 AI 的 Markdown 回复整段粘贴到这里，自动预览。"/>
    {text.trim()&&<div className="bulk-preview">
      {errors.length>0?<div role="alert">{errors.slice(0,5).map((msg,i)=><p key={i}>{msg}</p>)}{errors.length>5&&<p>另有 {errors.length-5} 处需要修改。</p>}</div>:<>
        <b>{parsed[0]?.source} · 新增 {fresh.length} 条 · 错拼 {typos} 个 · 补练 {terms.length-typos} 个</b>
        <p>{[...counts].map(([name,n])=>name+' '+n).join(' ')}</p>
        {detailed.length?<p>新增记录中已注明的首轮失分 {detailed.reduce((n,r)=>n+(r.metadata.loss??0),0)} 分 · 未计分 {detailed.filter(r=>r.metadata.loss===null).length} 条。按粘贴内容统计，重做不追加。</p>:<p>仅“答案不同”进入错题统计。其余保留在复盘档案，题组不折算分数。所有词汇可听写。</p>}
        <Button disabled={!fresh.length||!!conflicts.length} onClick={commit}>确认入库 · {fresh.length} 条</Button>

        {duplicates.length>0&&<p>已保存的 {duplicates.length} 条将跳过。</p>}
        {conflicts.length>0&&<p role="alert">{conflicts.map(r=>r.metadata.questionId).join('、')} 已有不同记录。请核对内容，不同场次请在标题加日期或场次。</p>}
        <details open={fresh.length<=3}><summary>逐条核对 · {fresh.length}</summary>
        {fresh.map(r=><article key={r.id}>
          <p>{r.metadata.article}</p>
          <strong>〔{r.metadata.kind}〕{r.questionSummary}</strong> {r.errorCause}
          <p>作答 {r.userAnswer||'—'} 参考答案 {r.correctAnswer||'—'}</p>
          <p className="whitespace-pre-line">{r.explanationSummary}</p>
          {r.reflection&&<p>我的反思：{r.reflection}</p>}
          {r.metadata.terms.map(t=><span key={t.say}>{t.mistake&&t.mistake+' → '}{t.say} {t.meaning}</span>)}
        </article>)}
        </details>
        <p>AI 分析未经核实。可直接改上方文字，删除不想练的错词行。仅保存解析后的条目，不保留输入草稿。</p>
      </>}
    </div>}
    {receipt&&<div role="status">{receipt} <Link to="/ielts/mistakes">查看错题与弱点</Link> <Link to="/ielts/dictation">去听写</Link></div>}
  </section>
}
