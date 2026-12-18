import {it,expect} from 'vitest'
import {parseMethod,methodPrompt} from './methodImport.js'
import {loadMethods,saveMethod,getActiveMethod} from '../storage.js'
const example={module:'reading',title:'关系核验',summary:'回查',steps:[{title:'识别',points:['找动作']}],metrics:[{label:'漏读',hint:'每次'}],fixes:[{before:'看名词',after:'看动词'}],principles:['核对']}
it('imports both fenced and bare methods and preserves current selection',()=>{
  for(const module of ['reading','listening']){
    const json=JSON.stringify({...example,module})
    const item=parseMethod('```json\n'+json+'\n```')
    expect(item).toEqual(parseMethod(json))
    expect(methodPrompt(module)).toContain('"module":"'+module+'"')
    const prior=getActiveMethod(module)
    saveMethod({...item,id:'test-'+module})
    expect(loadMethods().find(m=>m.id==='test-'+module)).toMatchObject(item)
    if(prior)expect(getActiveMethod(module).id).toBe(prior.id)
  }
})
it('rejects unknown keys, missing content and conflicting metrics',()=>{
  for(const change of [{id:'parallel-reading'},{steps:[]},{title:'<方法名>'},{module:'x'},{metrics:[...example.metrics,...example.metrics]}])
    expect(()=>parseMethod(JSON.stringify({...example,...change}))).toThrow()
})

import {compareMethod,importLimit,similarMethod} from './methodImport.js'
import {examView} from '../data/methods.js'
it('catches renamed copies, flags similar actions and limits long imports',()=>{
  const m=parseMethod(JSON.stringify(example))
  const copy={...m,title:'换个名字',steps:[{title:'换标题',points:['找动作。']}]}
  expect(compareMethod(copy,[m])).toContain('重复')
  expect(compareMethod({...copy,module:'listening'},[m])).toBe('')
  expect(similarMethod({...copy,steps:[{points:['找动作词']}]},[m])).toBe(m)
  expect(importLimit({...m,steps:Array(6).fill(m.steps[0])})).toContain('5步')
  expect(importLimit({...m,metrics:Array(4).fill(m.metrics[0])})).toContain('3个指标')
  expect(importLimit(m)).toBe('')
})
it('shows one listening checklist while preserving the original and metric ids',()=>{
  const titles=['地图','改口','连续定位','拼写止损','预判']
  const m={...example,module:'listening',steps:Array.from({length:30},(_,i)=>({title:titles[i%5],points:['例']})),
    metrics:['时间','上一题拖累下一题次数','转折与改口误判次数','定位丢失次数'].map((label,i)=>({label,id:'m'+i}))}
  expect(examView(m).steps).toHaveLength(4)
  expect(examView(m).metrics.map(x=>x.id)).toEqual(['m1','m3','m2'])
  expect(m.steps).toHaveLength(30)
  expect(m.metrics).toHaveLength(4)
})
