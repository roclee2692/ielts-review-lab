import {expect,it} from 'vitest'
import {decks,limitMs,evaluate,append,sample,library,pronounce} from './speedDictation.js'
const item={id:'rain',say:'rain',key:'rain'}
const row={item,first:300,value:'rain',edits:0,finish:1200}
it('uses distinct volumes and samples without replacement',()=>{
  const pools=decks({},[],{})
  expect(library.length).toBe(1932)
  expect(pools['听力填空']).toHaveLength(1106)
  expect(pools['跨册重复']).toHaveLength(233)
  expect(new Set(sample(library,20).map(r=>r.id)).size).toBe(20)
  expect(limitMs('town')).toBeLessThan(limitMs('newspaper'))
})
it('distinguishes slow correct from edited, missing, and untimed trials',()=>{
  const slow=evaluate({...row,finish:3500},'限时')
  expect(slow).toMatchObject({correct:true,slow:true,clean:true,review:true})
  expect(evaluate({...row,edits:1},'连续')).toMatchObject({correct:true,clean:false,review:true})
  expect(evaluate({...row,value:'',first:null,finish:null},'限时')).toMatchObject({clean:false,correct:false,review:true})
  expect(evaluate({...row,finish:50000},'学习')).toMatchObject({slow:false,clean:false})
  const a=append({words:{},rows:[]},slow)
  expect(decks({},[],a.words)['复习队列']).toHaveLength(1)
  expect(append(a,evaluate(row,'限时')).words.rain.review).toBe(false)
})
it('does not confuse a single pass with a three-answer streak',()=>{
  const a=decks({sun:{streak:3}},[],{},[{...item,passed:true,errors:1}])
  expect(a['已掌握抽测'].map(w=>w.id)).toEqual(['sun'])
  expect(a['曾错后答对']).toHaveLength(1)
  expect(a['已答对复测']).toHaveLength(1)
})
it('keeps leading zeros, separate groups, repeated digits and letter O',()=>{
  const item={category:'号码',say:'003 333 77 O',key:'00333377O'}
  expect(pronounce(item,'连读')).toBe('double oh three, triple three, double seven, letter O')
  expect(pronounce(item,'逐位')).toBe('zero zero three, three three three, seven seven, letter O')
  expect(evaluate({...row,item,value:'003 333 77 o'},'限时').correct).toBe(true)
  expect(evaluate({...row,item,value:'003333770'},'限时').correct).toBe(false)
  expect(evaluate({...row,item,value:'333377O'},'限时').correct).toBe(false)
})
it('keeps separate category records and does not count untested as wrong',()=>{
  const a={id:'时间:6',say:'6',key:'6',category:'时间',passed:null}
  const b={...a,id:'数量:6',category:'数量',passed:false}
  const pools=decks({},[],{},[a,b])
  expect(pools['未考核']).toEqual([a])
  expect(pools['最近错拼']).toEqual([b])
  expect(sample(pools['个人全部'],2)).toHaveLength(1)
  expect(append({rows:[],words:{}},evaluate({...row,item:b},'限时')).words[b.id].review).toBe(true)
})
it('accepts alternative spellings but not a missing word',()=>{
  const item={say:'course advisor',key:'course advisor/course adviser'}
  expect(evaluate({...row,item,value:'course adviser'},'限时').correct).toBe(true)
  expect(evaluate({...row,item,value:'advisor'},'限时').correct).toBe(false)
})
it('reads quantities as numbers and preserves decimal places',()=>{
  for(const [say,spoken] of Object.entries({
    '13':'thirteen','30':'thirty','10,000':'ten thousand','15.75':'fifteen point seven five',
    '16.50':'sixteen point five zero','1.3%':'one point three percent','3.6 million':'three point six million',
    '125':'one hundred and twenty five','12.5 degrees':'twelve point five degrees',
    '10:15':'10:15','1860s':'1860s','15 October':'15 October'
  }))expect(pronounce({say})).toBe(spoken)
})
it('groups phones without dropping repeated digits or converting letters to numbers',()=>{
  expect(pronounce({say:'0800 555 18000'},'连读')).toBe('oh eight double oh, triple five, one eight triple oh')
  expect(pronounce({category:'号码',say:'01234567890'},'逐位')).toBe('zero one two three, four five six, seven eight nine zero')
  expect(pronounce({category:'号码',say:'A80O'},'逐位')).toBe('letter A eight zero letter O')
})

import {mistakeList,practiceLimit} from './speedDictation.js'
it('keeps past mistakes and advances only fluent timed notebook answers',()=>{
  const past={...item,passed:true,errors:1}
  const missed={id:'blue',say:'blue',passed:false,errors:2}
  const log={rows:[],words:{}}
  const list=()=>mistakeList([past,missed,{id:'new',say:'new'}],{},log.rows)
  expect(list().map(w=>w.id)).toEqual(['blue','rain'])
  expect(practiceLimit({say:'example'},10)).toBe(10000)
  expect(practiceLimit(item,10)).toBeLessThan(10000)
  expect(practiceLimit({say:'vegetarian'},10)).toBeGreaterThan(10000)
  const trial=evaluate({...row,limit:10000,finish:7000},'练习')
  expect(trial).toMatchObject({clean:true,slow:false,limit:10000})
  log.rows.push({...trial,book:true})
  expect(list().find(w=>w.id==='rain').level).toBe(1)
  log.rows.push({...trial,book:true,slow:true})
  expect(list().find(w=>w.id==='rain').level).toBe(1)
  log.rows.push({...trial,correct:false,clean:false,book:true,value:'ran'})
  expect(list().find(w=>w.id==='rain')).toMatchObject({level:0,wrong:'ran'})
})
import {dueMistakes} from './speedDictation.js'
it('offers a delayed check only after 24 hours, with fragile words first',()=>{
  const list=[{last:0},{last:1,level:5},{last:2,level:1,needsCheck:false},{last:3,level:0,needsCheck:true}]
  expect(dueMistakes(list,86400001)).toEqual([])
  expect(dueMistakes(list,86400003)).toEqual([list[3],list[2]])
})
