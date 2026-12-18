import test from 'node:test'
import assert from 'node:assert/strict'
import { openBank, authorized, sheets, squad } from './bank.mjs'

test('Official cards: no keys before grading, supported variants and stable resubmission',()=>{
  const bank=openBank(':memory:')
  assert.equal(bank.ingest(sheets).total,32)
  assert.equal(bank.ingest(sheets).duplicates,7)
  const ids=bank.act({op:'list'}).items.map(m=>m.id)
  const paper=bank.act({op:'start',ids,kind:'official'})
  assert.doesNotMatch(JSON.stringify(paper),/"key"|"reference"|"explanation"|thorium|theropods/)
  const answers=Object.fromEntries(sheets.flatMap(m=>m.questions).map((q,i)=>['q'+(i+1),Array.isArray(q.key)?q.key.at(-1):q.key]))
  const request={id:paper.id,answers,revision:0}
  bank.act({...request,op:'save'})
  assert.throws(()=>bank.act({...request,op:'save'}))
  const result=bank.act({...request,op:'submit',revision:1})
  assert.equal(result.parts.reduce((n,p)=>n+p.correct,0),32)
  assert.deepEqual(bank.act({...request,op:'submit',answers:{}}),result)
  assert.throws(()=>bank.act({op:'start',ids,kind:'official',unseen:true}))
  bank.close()
})

test('Authorized import validates provenance, rolls back conflicts, and never fills shortages',()=>{
  const bank=openBank(':memory:')
  const raw={title:'fixture',source:'test',license:'fixture',allowReuse:true,passage:'Sample text.',questions:[{prompt:'First word?',key:'Sample'}]}
  assert.throws(()=>authorized([{...raw,allowReuse:false}]))
  assert.throws(()=>squad('invalid'))
  const items=authorized([raw])
  bank.ingest(items)
  assert.throws(()=>bank.ingest([{...items[0],passage:'other'},{...items[0],questions:[]}]))
  assert.equal(bank.act({op:'list'}).items.length,1)
  assert.throws(()=>bank.act({op:'start',ids:'full',kind:'own'}))
  bank.close()
})

test('Server deadline ignores late changes',t=>{
  t.mock.timers.enable({apis:['Date'],now:1000})
  const bank=openBank(':memory:')
  bank.ingest([sheets[0]])
  const s=bank.act({op:'start',kind:'official',minutes:1})
  bank.act({op:'save',id:s.id,revision:0,answers:{q1:'FALSE'}})
  t.mock.timers.tick(61000)
  const end=bank.act({op:'submit',id:s.id,revision:1,answers:{q1:'TRUE'}})
  assert.equal(end.done,61000)
  assert.equal(end.parts[0].correct,1)
  bank.close()
})
