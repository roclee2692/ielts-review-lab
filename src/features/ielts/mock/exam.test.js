import {describe,it,expect} from 'vitest'
import sample from './sample.json'
import {passage,compose,randomSet,start,change,grade,duration} from './exam.js'
const pool=sample.map(passage)
describe('reading mock',()=>{
  it('uses distinct passages, title-independent identity and contiguous numbers',()=>{
    const paper=compose(randomSet(pool))
    expect(paper.flatMap(p=>p.questions.map(q=>+q.number))).toEqual(Array.from({length:40},(_,i)=>i+1))
    expect(()=>compose([pool[0],pool[0],pool[2]])).toThrow()
    expect(()=>randomSet(pool,[pool[1].passage])).toThrow()
    expect(()=>compose([...pool.slice(0,2),{...pool[2],questions:[]}])).toThrow()
  })
  it('rejects answers arriving at the deadline, including after restore',()=>{
    const s=change(start(pool,0),{part:1},12000)
    expect(()=>grade(s)).toThrow()
    const done=change(JSON.parse(JSON.stringify(s)),{answers:{p0q1:'FALSE'}},duration+500)
    expect(done.times).toEqual([12000,duration-12000,0])
    expect(done.expired).toBe(true)
    expect(grade(done).correct).toBe(0)
    expect(change(done,{part:2})).toBe(done)
  })
  it('grades every sample question using the review engine',()=>{
    const s=start(pool,0)
    const answers=Object.fromEntries(s.paper.flatMap(p=>p.questions.map(q=>[q.id,q.key])))
    const result=grade(change(s,{done:true,answers},3400000))
    expect(result.correct).toBe(40)
    expect(result.band).toBe(9)
  })
  it('accepts paste input and rejects missing keys',()=>{
    const row={title:'A',passage:'Test',questionsText:'1 A statement',answersText:'1 TRUE'}
    expect(passage(row).questions[0].type).toBe('tfng')
    expect(()=>passage({...row,answersText:''})).toThrow()
  })
})
