import {useState} from 'react'
import data from '../data/pronunciation.json'

const {topics,queries}=data
const count=t=>t.sections.reduce((sum,s)=>sum+s.rows.length,0)
const total=topics.reduce((sum,t)=>sum+count(t),0)
const youtube=q=>'https://www.youtube.com/results?search_query='+encodeURIComponent(q)

export function pronunciationItem(row,accent){
  const label=row[0].split(/[（\u4e00-\u9fff]/)[0].trim()
  const [uk,us]=label.split(' / ')
  const say=accent==='en-US'&&us?us:uk
  return {say,key:say,id:say.toLowerCase(),reference:row.slice(1).join(' · ')}
}

export default function Pronunciation({index,select,train,accent,listen,playing,ready,rows}){
  const [query,search]=useState('')
  const [blind,hide]=useState(false)
  const [reveals,reveal]=useState([])
  const [part,filter]=useState('')
  const text=query.trim().toLowerCase()
  const topic=topics[index]
  const sections=topics.flatMap((t,i)=>t.sections.map(section=>({...section,topic:t,index:i,
    rows:section.rows.filter(row=>text?row.join(' ').toLowerCase().includes(text):index===i&&(!part||section.label===part))
  }))).filter(s=>s.rows.length)
  const items=[...new Map(sections.flatMap(s=>s.rows.map(r=>{
    const w=pronunciationItem(r,accent)
    return [w.id,w]
  }))).values()]
  const attempts=rows.filter(r=>r.soundTopic===topic.title&&r.mode!=='学习')
  const links=text?[...new Set(sections.flatMap(s=>s.topic.links))]:topic.links
  function reset(){search('');filter('');reveal([])}
  return <section className="sounds">
    <div className="sound-filters">
      <h2>发音专项 <small>{topics.length} 类 · {total} 条对照</small></h2>
      <input type="search" aria-label="搜索全部发音" placeholder="搜单词、短语或音标" value={query} onChange={e=>{search(e.target.value);reveal([])}}/>
      <button aria-pressed={blind} onClick={()=>{hide(!blind);reveal([])}}>{blind?'显示拼写':'遮住拼写'}</button>
    </div>
    <div className="sound-topics">
      {topics.map((t,i)=><button key={t.title} aria-pressed={!text&&index===i} onClick={()=>{select(i);reset()}}>
        <span>{String(i+1).padStart(2,'0')}</span>{t.title}<small>{count(t)}</small>
      </button>)}
    </div>
    <div className="sound-body">
      <div className="sound-filters">
        <h3>{text?'跨类搜索':topic.title}</h3>
        {!text&&topic.sections.length>1&&<select aria-label="发音小组" value={part} onChange={e=>filter(e.target.value)}>
          <option value="">全部小组</option>{topic.sections.map(s=><option key={s.label}>{s.label}</option>)}
        </select>}
        {!text&&attempts.length>0&&<small>本类限时首拼 {attempts.filter(r=>r.clean).length}/{attempts.length}</small>}
        <button className="launch" disabled={!items.length||!ready} onClick={()=>train(items,text?'搜索结果':topic.title)}>去限时听写 · {items.length} 词</button>
      </div>
      {!text&&<p className="sound-note">{topic.note}</p>}
      <p>音标来自你的学习笔记，未逐词核验。系统朗读用于练拼写，可能读出其他变体。下方链接可检索真人示范。</p>
      <div className="sound-links">
        {links.map(i=><a key={i} target="_blank" rel="noreferrer" title={queries[i][1]} href={youtube(queries[i][1])}>{queries[i][0]} ↗</a>)}
        {sections.some(s=>s.index===0)&&!blind&&<a target="_blank" rel="noreferrer" href="https://easyenglishwithjames.com/pronounce/dictionary/">James · dictionary ↗</a>}
      </div>
      {!items.length&&<p>没找到这个词。试试英文拼写或音标中的一部分。</p>}
      {sections.map(s=><section key={s.label}>
        <h4>{text&&s.topic.title+' / '}{s.label} · {s.rows.length}</h4>
        <div className="overflow-x-auto"><table><thead><tr>{s.columns.map(c=><th key={c}>{c}</th>)}<th>系统音</th></tr></thead>
        <tbody>{s.rows.map(row=>{
          const item=pronunciationItem(row,accent)
          const id=s.label+row[0]
          const covered=blind&&!reveals.includes(id)
          return <tr key={id}><td>{covered?<button onClick={()=>reveal([...reveals,id])}>查看拼写</button>:<strong>{row[0]}</strong>}</td>
            {row.slice(1).map((v,i)=><td key={i}>{v}</td>)}
            <td><button disabled={!ready} aria-label={covered?'试听隐藏词':'试听 '+item.say} onClick={()=>listen(item)}>{playing===item.id?'停止':'试听'}</button></td>
          </tr>
        })}</tbody></table></div>
      </section>)}
    </div>
  </section>
}
