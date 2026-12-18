import {useState} from 'react'

export const regular=w=>!w.category||w.category==='词汇'
export const initial=w=>w.say.trim()[0]?.toUpperCase()
export function Segment({items,value,change,label}){
  return <div role="group" aria-label={label} className="segments" style={{'--n':items.length,'--i':items.indexOf(value)}}>
    {items.map(x=><button type="button" key={x} aria-pressed={value===x} onClick={()=>change(x)}>{x}</button>)}
  </div>
}
export function Atlas({words,letter,select}){
  const cards=new Map()
  for(const w of words){
    const l=initial(w)
    const c=cards.get(l)||{yes:0,no:0,total:0}
    c.total++
    if(w.passed===true)c.yes++
    if(w.passed===false)c.no++
    cards.set(l,c)
  }
  if(!cards.size)return null
  const correct=words.filter(w=>w.passed).length
  const missed=words.filter(w=>w.passed===false).length
  return <section className="atlas">
    <header><h3>错词分布 <small>{words.length} 词</small></h3>
    <span>按最近一次作答 <b className="good">● 对 {correct}</b> <b className="bad">● 错 {missed}</b></span>
    {letter&&<button onClick={()=>select('')}>清除 {letter} ×</button>}</header>
    <div className="letter-grid">{[...cards].sort(([a,x],[b,y])=>y.no-x.no||a.localeCompare(b)).map(([l,c])=>
      <button key={l} onClick={()=>select(letter===l?'':l)} aria-pressed={letter===l} aria-label={l+' 组 · 对 '+c.yes+' 错 '+c.no} title={l+' · '+c.total+' 词'}>
        <strong>{l}</strong>
        <span><i style={{width:100*c.yes/c.total+'%'}}/><i style={{width:100*c.no/c.total+'%'}}/></span>
        <em>{c.no} <small>/ {c.total}</small></em>
      </button>)}</div></section>
}

export function WordTable({words,listen,playing,train,stars,toggle,letters,letter,setLetter,category,setCategory}){
  const [query,search]=useState('')
  const [status,setStatus]=useState('全部状态')
  const [sort,setSort]=useState('字母顺序')
  const [page,jump]=useState(0)
  const visible=words.filter(w=>
    (category==='全部'||(category==='常规'?regular(w):category===w.category))&&
    (!letter||initial(w)===letter)&&
    (status==='全部状态'||(status==='只看收藏'?stars.includes(w.id):status==='上次拼错'?w.passed===false:
      status==='曾经错过'?w.misses>0:status==='未考核'?w.passed==null:w.passed===true))&&
    [w.say,w.meaning,w.wrong].some(x=>x?.toLowerCase().includes(query.trim().toLowerCase())))
    .sort((a,b)=>(sort==='考频优先'?b.count-a.count:sort==='错误优先'?b.misses-a.misses:0)||a.say.localeCompare(b.say,'en'))
  const pages=Math.max(1,Math.ceil(visible.length/40))
  const index=Math.min(page,pages-1)
  return <section className="word-table">
    <div className="filters">
      <input type="search" aria-label="搜索词表" placeholder="搜索单词、释义或错拼" value={query} onChange={e=>{search(e.target.value);jump(0)}}/>
      <select aria-label="分类" value={category} onChange={e=>{setCategory(e.target.value);setLetter('');jump(0)}}>
        {['全部','常规','号码','专名','数量','时间','词组','例题'].map(c=><option key={c} value={c}>{c} · {words.filter(w=>c==='全部'||(c==='常规'?regular(w):w.category===c)).length}</option>)}
      </select>
      <select aria-label="状态" value={status} onChange={e=>{setStatus(e.target.value);jump(0)}}>{['全部状态','上次拼错','曾经错过','已答对','未考核','只看收藏'].map(s=><option key={s}>{s}</option>)}</select>
      <select aria-label="排序" value={sort} onChange={e=>{setSort(e.target.value);jump(0)}}>{['字母顺序','考频优先','错误优先'].map(s=><option key={s}>{s}</option>)}</select>
    </div>
    {category==='常规'&&<div className="alphabet">{['',...letters].map(l=><button key={l} aria-pressed={letter===l} onClick={()=>{setLetter(l);jump(0)}}>{l||'全部'}</button>)}</div>}
    <div className="filters"><b>{visible.length} 词</b><button className="launch" disabled={!visible.length} onClick={()=>train(visible)}>听写筛选结果 →</button>
      <button disabled={!index} onClick={()=>jump(index-1)}>上一页</button>{index+1} / {pages}<button disabled={index+1===pages} onClick={()=>jump(index+1)}>下一页</button></div>
    <div className="scroll-list"><table><thead><tr>{['发音','单词','释义','考察','练习记录','收藏'].map(x=><th key={x}>{x}</th>)}</tr></thead>
      <tbody>{visible.slice(index*40,index*40+40).map(w=><tr key={w.id}>
        <td><button className="speaker" aria-label={'朗读 '+w.say} aria-pressed={playing===w.id} onClick={()=>listen(w)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9h4l5-4v14l-5-4H3z M16 9q3 3 0 6 M19 6q6 6 0 12"/></svg>
        </button></td><td><strong>{w.say}</strong>{w.wrong&&<small className="bad block">曾写成 {w.wrong}</small>}</td>
        <td>{w.meaning||'—'}</td><td>{w.parts}<small className="block">{w.count?w.count+' 篇':''}</small></td>
        <td><span className={w.passed?'good':w.passed===false?'bad':''}>{w.passed?'已答对':w.passed===false?'未答对':'未考核'}</span>{w.misses>0&&<small className="bad block">错 {w.misses} 次</small>}</td>
        <td><button className="star" aria-label={'收藏 '+w.say} aria-pressed={stars.includes(w.id)} onClick={()=>toggle(w.id)}>{stars.includes(w.id)?'★':'☆'}</button></td>
      </tr>)}</tbody></table>{!visible.length&&<p className="py-6">没有匹配的词，请调整筛选条件。</p>}</div>
  </section>
}
