import { useEffect, useRef, useState } from 'react';
import { readRhythm, writeRhythm, RHYTHM_EVENT } from './rhythm.js';
import './rhythm.css';
const TIME={'-1':'手动',0:'关',500:'0.5秒',1000:'1秒',2000:'2秒'};
export function RhythmControls(){
const [r,setR]=useState(readRhythm);
const [fail,setFail]=useState(false);
const box=useRef(null);
useEffect(()=>{
const sync=e=>setR(e.detail&&typeof e.detail==='object'?e.detail:readRhythm());
window.addEventListener(RHYTHM_EVENT,sync);
return()=>window.removeEventListener(RHYTHM_EVENT,sync);
},[]);
useEffect(()=>{
const outside=e=>{if(box.current?.open&&!box.current.contains(e.target))box.current.open=false};
const esc=e=>{if(e.key==='Escape'&&box.current?.open){box.current.open=false;box.current.querySelector('summary')?.focus()}};
document.addEventListener('click',outside);
document.addEventListener('keydown',esc);
return()=>{document.removeEventListener('click',outside);document.removeEventListener('keydown',esc)};
},[]);
const change=patch=>{const next={...r,...patch};setR(next);setFail(!writeRhythm(next))};
return (
<details className='irl-rhythm' ref={box}>
<summary>节奏 · {TIME[r.delay]??TIME[1000]}</summary>
<div className='irl-rhythm-pop'>
<label className='irl-rhythm-row'>
<span>答后停留</span>
<select value={r.delay} onChange={e=>change({delay:Number(e.target.value)})}>
<option value={0}>关</option>
<option value={500}>0.5秒</option>
<option value={1000}>1秒</option>
<option value={2000}>2秒</option>
<option value={-1}>手动</option>
</select>
</label>
<label className='irl-rhythm-row'>
<span>答后复读</span>
<select value={r.replay} onChange={e=>change({replay:e.target.value})}>
<option value='wrong'>仅错词</option>
<option value='always'>每词</option>
<option value='off'>关闭</option>
</select>
</label>
<label className='irl-rhythm-check'>
<input type='checkbox' checked={r.meanings} onChange={e=>change({meanings:e.target.checked})}/>
<span>显示中文释义</span>
</label>
<p className='irl-rhythm-note'>仅练习生效</p>
{fail&&<p className='irl-rhythm-err' role='alert'>保存失败，仅本次有效</p>}
</div>
</details>
);
}
