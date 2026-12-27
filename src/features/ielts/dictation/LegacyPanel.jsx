import {useState} from 'react';
const P=30;
export default function LegacyPanel({entries,rows=[],runs=[],onTrain,onPlay}){
const [t,setT]=useState(0),[q,setQ]=useState(''),[pg,setPg]=useState(1);
const all=entries||[],M=all.filter(e=>e.wrong),U=all.filter(e=>e.pending);
const tabs=['全部','错词','待练','记录','轮次'];
const n=[all.length,M.length,U.length,rows.length,runs.length];
const isE=t<3;
const s=q.trim().toLowerCase();
const base=isE?(t===0?all:t===1?M:U):[];
const filtered=isE?base.filter(e=>(e.word+' '+e.meaning).toLowerCase().includes(s)):[];
const list=isE?filtered:t===4?runs:rows.filter(r=>String(r.word).toLowerCase().includes(s));
const pages=Math.max(1,Math.ceil(list.length/P));
const cur=Math.min(pg,pages);

const d=(x,i)=>new Date(x).toLocaleString()+' #'+(i+1);
const view=isE?list.slice((cur-1)*P,cur*P).map((e,i)=>{const k=(cur-1)*P+i;return <div style={{padding:8,borderBottom:"1px solid #8883"}} key={e.id??k}><button className="dlab-btn" onClick={()=>onPlay(e.word)}>▶ {e.word}</button> {e.meaning} {e.mistake && <del>{e.mistake}</del>} {e.pending?'待练':e.wrong?'曾错':''}</div>}):t===3?list.slice((cur-1)*P,cur*P).map((r,i)=><div style={{padding:8,borderBottom:"1px solid #8883"}} key={i}>{r.word} {r.value} {r.correct?'对':'错'} {d(r.at,i)} 听{r.plays}次</div>):list.slice((cur-1)*P,cur*P).map((r,i)=><div style={{padding:8,borderBottom:"1px solid #8883"}} key={i}>{d(r.at,i)} {r.mode} {r.count}次</div>);
return <div><div>{tabs.map((x,i)=><button key={x} className="dlab-btn" aria-pressed={t===i} onClick={()=>{setPg(1);setT(i)}}>{x}({n[i]})</button>)}</div><input hidden={t===4} value={q} onChange={e=>{setPg(1);setQ(e.target.value)}} placeholder="搜索"/>{(t===0||t===1||t===2)&&<button className="dlab-btn" onClick={()=>onTrain(filtered)}>练习筛选结果 · 最多 10 词</button>}<div>{view}</div>{pages>1&&<div><button className="dlab-btn" disabled={cur<=1} onClick={()=>setPg(cur-1)}>上页</button>{cur}/{pages}<button className="dlab-btn" disabled={cur>=pages} onClick={()=>setPg(cur+1)}>下页</button></div>}</div>}