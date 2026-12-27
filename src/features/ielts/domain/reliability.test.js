import { beforeEach, expect, test, vi } from 'vitest'
import { clearIeltsData, exportIeltsData, importIeltsData, saveIeltsSettings, loadIeltsSettings, flushCheckpoints } from '../../../services/storage/IeltsStore.js'
import { updateMistakeRecord } from '../../../services/storage/MistakesStore.js'
import { reviewRecurrence, saveReviewSummary, loadReviewSummaries } from '../storage.js'
import { firstListen, listenStats, mistakeList, dueMistakes } from './speedDictation.js'
import { completedCompanion, score, withAttemptIds } from '../questionBank/companionReview.js'
import { buildTestSetReports, buildBandTrend } from './testSets.js'
import { parseReview, saveReview } from './bulkReview.js'

const fixtures = {
  'irl-ielts-reviews': [{id:'one'}],
  'irl-ielts-dictation': {version:1,words:{}},
  'irl-speed-dictation-v1': {rows:[],words:{},runs:[]},
  'pair.subjects.v1': {active:'reading',reading:{index:0,mins:60,names:['A','B','C'],times:[2,0,0]}},
  'pair.jiufen.v1': {savedAt:1,note:'ok'},
  'ielts.mock.run': {paper:[],answers:{},done:true},
  'notes.Example.3': '复盘',
}
function seed(){
  for(const [key,value] of Object.entries(fixtures))localStorage.setItem(key,typeof value==='string'?value:JSON.stringify(value))
}
beforeEach(()=>localStorage.clear())
test('only one first listen counts per run, with a replay, timeout or skip counting as a miss',()=>{
  const row={id:'rain',word:'rain',mode:'练习',at:1,plays:1,finish:500,limit:1000,correct:true,clean:true}
  const tries=[{...row,clean:false,correct:false},{...row,plays:3},row]
  expect(firstListen(tries)).toMatchObject({correct:0,total:1})
  expect(listenStats({rows:tries,runs:[{offset:0},{offset:2}]})).toMatchObject({correct:1,total:2})
  expect(firstListen([{...row,plays:2},{...row,word:'sun',expired:true},{...row,word:'wind',skipped:true},{...row,word:'book',mode:'学习'}])).toEqual({total:3,correct:0,replays:1})
  const book=mistakeList([],{},[{...row,slow:true,finish:900}])
  expect(book[0]).toMatchObject({level:0,misses:0})
  expect(dueMistakes(book,86400001)).toHaveLength(1)
})
test('old companion records link their AI causes once across parts and never synthesize an exam date',()=>{
  const state={active:'reading',savedAt:50,reading:{names:['A','B','C'],times:[20,30,40],finished:true,
    exam:true,results:[{correct:8,total:13},{correct:9,total:13},{correct:10,total:14}]}}
  const linked=withAttemptIds(state)
  const id=linked.reading.attemptId
  expect(withAttemptIds(state).reading.attemptId).toBe(id)
  expect(completedCompanion(linked)).toHaveLength(0)
  linked.reading.finishedAt=51
  const entry={domain:'ielts',module:'reading',errorCause:'细节',metadata:{kind:'答案不同',bulk:true,attemptId:id}}
  const reports=buildTestSetReports(completedCompanion(linked,[entry,{...entry,module:'listening'},
    {...entry,metadata:{...entry.metadata,kind:'答案一致'}}]))
  expect(reports[0]).toMatchObject({total:40,correct:27,causeShares:[{cause:'细节',count:1,share:1}]})
})
test('only a unique legacy 40-question score is offered when switching to whole mode',()=>{
  const item={total:'40',correct:'30'}
  const run={scoreMode:'whole',results:[null,null,item]}
  expect(score(run)).toContain('30/40')
  expect(score({...run,whole:{total:'40',correct:''}})).not.toContain('30/40')
  expect(score({...run,results:[item,null,item]})).not.toContain('30/40')
})
test('a companion exercise needs explicit designation, finish and correct totals',()=>{
  const run={attemptId:'x',names:['A','B','C'],times:[10,10,10],results:[{total:'13',correct:'8'}],finishedAt:1,finished:true,whole:{correct:'30',total:'40'},scoreMode:'whole'}
  expect(score(run)).toContain('30/40')
  const trend=r=>buildBandTrend(buildTestSetReports(completedCompanion({reading:r})))
  expect(trend(run)).toHaveLength(0)
  expect(trend({...run,exam:true,finished:false})).toHaveLength(0)
  expect(trend({...run,exam:true})[0].raw).toBe(30)
})
test('portable learning data, free of service secrets and other domains, round-trips to an empty profile',()=>{
  seed()
  saveIeltsSettings({apiKey:'demo-private',ttsApiKey:'demo-private',baseUrl:'https://demo-private.invalid'})
  localStorage.setItem('irl-mistake-records',JSON.stringify({version:2,records:[{id:'not-IELTS',domain:'algorithm'},{id:'err',domain:'ielts'}]}))
  const file=JSON.parse(JSON.stringify(exportIeltsData()))
  expect(JSON.stringify(file)).not.toMatch(/demo-private|not-IELTS/)
  clearIeltsData()
  for(const key of Object.keys(fixtures))expect(localStorage.getItem(key)).toBeNull()
  importIeltsData(file)
  for(const [key,value] of Object.entries(fixtures))expect(localStorage.getItem(key)).toEqual(typeof value==='string'?value:JSON.stringify(value))
  expect(JSON.parse(localStorage.getItem('irl-mistake-records')).records.map(r=>r.id).sort()).toEqual(['err','not-IELTS'])
})
test('rejects damaged archived exercises, offsets and draft text before applying old partial backups',()=>{
  seed()
  const sessions=fixtures['pair.subjects.v1']
  const speed=fixtures['irl-speed-dictation-v1']
  for(const patch of [{sessions:{...sessions,readingHistory:[null]}},{speed:{...speed,runs:[{offset:-1}]}},{drafts:{draft:{text:7}}}]){
    expect(()=>importIeltsData({version:1,reviews:[],...patch})).toThrow()
  }
  expect(localStorage.getItem('irl-ielts-reviews')).toBe(JSON.stringify(fixtures['irl-ielts-reviews']))
})
test('restoring an older backup cannot change the destination of a configured service',()=>{
  saveIeltsSettings({apiKey:'local',targetBand:'6.5'})
  importIeltsData({version:1,settings:{baseUrl:'https://other.invalid',apiKey:'external',targetBand:'7.0+'}})
  expect(loadIeltsSettings()).toMatchObject({apiKey:'local',baseUrl:'https://api.deepseek.com/v1',targetBand:'7.0+'})
})
test('quota or damaged backup must never report success, or leave earlier sections overwritten',()=>{
  seed()
  const backup=exportIeltsData()
  localStorage.setItem('irl-ielts-reviews','[]')
  const original=Storage.prototype.setItem
  const spy=vi.spyOn(Storage.prototype,'setItem').mockImplementation(function(k,v){
    if(k==='pair.subjects.v1')throw Error('full')
    original.call(this,k,v)
  })
  localStorage.removeItem('pair.subjects.v1')
  try{expect(()=>importIeltsData(backup)).toThrow()}finally{spy.mockRestore()}
  expect(localStorage.getItem('irl-ielts-reviews')).toBe('[]')
  expect(()=>importIeltsData({...backup,reviews:[{id:'changed'}]})).toThrow()
  expect(()=>importIeltsData({version:1,reviews:{}})).toThrow()
  expect(localStorage.getItem('irl-ielts-reviews')).toBe('[]')
})
test('restored state wins over newer native checkpoint, even after a failed disk write',async()=>{
  seed()
  const file=exportIeltsData()
  const disk=new Map([['pair.subjects.v1','{"savedAt":999}']])
  const bridge={postMessage:vi.fn(async({key,text})=>{disk.set(key,text);return 'ok'})}
  vi.stubGlobal('webkit',{messageHandlers:{bank:bridge}})
  try{
    importIeltsData(file)
    bridge.postMessage.mockRejectedValueOnce(Error('full'))
    await expect(flushCheckpoints(bridge)).rejects.toThrow()
    await flushCheckpoints(bridge)
    expect(JSON.parse(disk.get('pair.subjects.v1'))).toEqual(fixtures['pair.subjects.v1'])
  }finally{vi.unstubAllGlobals()}
})
test('more than 100 reviews survive and unlabelled practice is not a full sitting',()=>{
  for(let i=0;i<101;i++)saveReviewSummary({id:'r'+i,source:'Test',module:'reading',total:13,correct:10})
  expect(loadReviewSummaries()).toHaveLength(101)
  expect(buildTestSetReports(loadReviewSummaries()).some(r=>r.completed)).toBe(false)
})
test('a redo must not rewrite an earlier 24/40 sitting or combine whole and partial scores',()=>{
  const parts=[13,13,14].map((total,i)=>({module:'reading',id:String(i),source:'Practice Passage '+(i+1),total,correct:8,attemptId:'original',partNumber:i+1,createdAt:10+i}))
  const reports=buildTestSetReports([...parts,{...parts[0],attemptId:'redo',id:'again',correct:13,createdAt:20}])
  expect(buildBandTrend(reports).map(x=>x.raw)).toEqual([24])
  expect(score({results:[{correct:'12',total:'13'},null,{correct:'30',total:'40'}]})).not.toContain('42/53')
})
test('AI imports keep an identity without inventing an exam score',()=>{
  for(const n of [1,2]){
    const {records}=parseReview('# 阅读复盘｜样例'+n+'\n## Q12\n- 问题：遗漏替换\n- 我的答案：one\n- 正确答案：two\n- 错因：同义替换没识别\n- 具体原因：没看懂','reading')
    saveReview(records)
  }
  const reviews=loadReviewSummaries()
  expect(reviews).toHaveLength(2)
  expect(reviews.every(r=>r.origin==='ai'&&r.total==null)).toBe(true)
  expect(buildTestSetReports(reviews)).toHaveLength(0)
  const errors=JSON.parse(localStorage.getItem('irl-mistake-records')).records
  // 只有已判分场次才能作为“未复发”的分母证据。
  const scored={module:'reading',id:'other',createdAt:Date.now()+100,questionTypes:['tfng'],total:13,correct:13,wrong:0,origin:'manual'}
  // AI 建议的错因不等于本人确认：只有模型建议时，任何个人复发率都不成立。
  expect(reviewRecurrence(errors,reviews)).toEqual([])
  updateMistakeRecord(errors[0].id,{causeSource:'user'})
  const confirmed=JSON.parse(localStorage.getItem('irl-mistake-records')).records
  // 本人确认后错因才成立；后续仍是 AI 建议的场次不提供证据。
  expect(reviewRecurrence(confirmed,reviews)[0]).toMatchObject({recurred:0,sessionsAfter:0,rate:null})
  const comparable={...scored,id:'same',questionTypes:[confirmed[0].type]}
  expect(reviewRecurrence(confirmed,[...reviews,scored,comparable])[0].rate).toBe(0)
  // 未知（未判分）场次即使有题型覆盖也不是干净证据，不能计入分母。
  const unscored={...scored,id:'unscored',createdAt:Date.now()+200,total:null,correct:null,wrong:null}
  expect(reviewRecurrence(confirmed,[...reviews,comparable,unscored])[0]).toMatchObject({recurred:0,sessionsAfter:1,rate:0})
})
