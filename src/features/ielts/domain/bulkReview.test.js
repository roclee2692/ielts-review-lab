import {expect,it} from 'vitest'
import {parseReview,reviewTerms,reviewPrompt,planImport,saveReview} from './bulkReview.js'
import {decks} from './speedDictation.js'
import {buildDictationList} from './dictation.js'

const report=`# 阅读复盘｜模拟练习一
## Q12
- **问题**：错把数字当声誉
- 我的答案：eight stories
- 正确答案：reputation
- 错因：同义替换没识别
- 具体原因：没有把 solidify 和 consolidate 对应起来
- 错词：living expenses｜living expences｜生活费
- 错词：reputation｜—｜名声
## 问题1
- 问题：反复回读
- 具体原因：每道题都从头找
- 错词：Reputation | — | 声誉`
it('imports the full review and deduplicates speech items without guessing answers',()=>{
  const {errors,records}=parseReview(report,'reading')
  expect(errors).toEqual([])
  expect(records).toHaveLength(2)
  expect(records[1].correctAnswer).toBe('')
  expect(buildDictationList(records)).toEqual([])
  const words=reviewTerms(records)
  expect(words).toHaveLength(2)
  const personal=[{id:'p1',say:'reputation',passed:true}]
  const d=decks({},words,{},personal)
  expect(d.错题本).toHaveLength(1)
  expect(d['AI 复盘词汇'][1]).toMatchObject({id:'p1',errors:0,passed:true})
  expect(personal[0].passed).toBe(true)
})
it('keeps listening separate and rejects partial or confused reports',()=>{
  expect(reviewPrompt('listening','听漏').includes('听漏')).toBe(true)
  expect(parseReview(report,'listening').records).toEqual([])
  for(const bad of ['\n- 错词：NOT GIVEN','\n## Q12','\n- 未知字段：错误','\n## Q4\n- 问题：漏听']){
    expect(parseReview(report+bad,'reading').records).toEqual([])
  }
  const r=parseReview(report.replace('阅读','听力').replace('同义替换没识别','漏听'),'listening')
  expect(r.records[0].module).toBe('listening')
})
it('makes a single write, rejects conflicts, preserves prior rows and surfaces quota failure',()=>{
  let data=JSON.stringify({version:2,records:[{id:'old'}]})
  const db={getItem:()=>data,setItem:(_,s)=>{data=s}}
  const records=parseReview(report,'reading').records
  saveReview(records,db)
  const old=JSON.parse(data).records
  expect(old).toHaveLength(3)
  expect(planImport(records,old).duplicates).toHaveLength(2)
  expect(()=>saveReview(records,db)).toThrow()
  expect(planImport(parseReview(report.replace('从头','重复'),'reading').records,old).conflicts).toHaveLength(1)
  expect(()=>saveReview(records,{getItem:()=>null,setItem:()=>{throw Error('quota')}})).toThrow('quota')
  expect(JSON.parse(data).records).toEqual(old)
})

it('accepts a fenced multi-passage report without mixing attempts or scoring grouped answers',()=>{
  const block=(name,ref='Q12',answer='A')=>'## '+ref+'\n- 问题：《'+name+'》定位\n- 我的答案：'+answer+'\n- 正确答案：B\n- 具体原因：只看名词'
  const text=['```markdown','# 阅读复盘｜多篇',block('Alpha'),block('Beta','Q12','B'),block('Beta','Q20–21'),'- 错词：make a plan for a new project｜—｜计划','```'].join('\n')
  const r=parseReview(text,'reading')
  expect(r.errors).toEqual([])
  expect(r.records.map(x=>x.metadata.kind)).toEqual(['答案不同','答案一致','题组待核'])
  expect(new Set(r.records.map(x=>x.id)).size).toBe(3)
  expect(parseReview(text+'\n'+block('Beta','Q21'),'reading').errors.length).toBeGreaterThan(0)
  expect(reviewTerms(r.records)[0].errors).toBe(0)
  expect(reviewPrompt('reading')).toContain('```markdown')
})

function diagnostic(extra={},ref='Q3'){
  const fields={'题目来源':'Example','题型':'判断题','结果状态':'重做已纠正','依据状态':'明确事实','失分数':'1','问题':'忽略限定','我的答案':'TRUE','重做答案':'FALSE','正确答案':'FALSE','主错因':'限定条件遗漏','次错因':'修饰对象误判、局部匹配未验证','具体原因':'只看到了主语','独立诊断':'应检查范围','验证状态':'已在重做中纠正',...extra}
  const template=reviewPrompt('reading').split('## <Q12、Q20–21 或 问题1>')[1].split('- 错词：')[0]
  const rows=template.trim().split('\n').map(row=>{
    const name=row.slice(2).split('：')[0]
    return '- '+name+'：'+(fields[name]||'—')
  })
  return parseReview(['```markdown','# 阅读复盘｜诊断','## '+ref,...rows,'```'].join('\n'),'reading')
}
it('imports the actual reading prompt template with original and retry evidence',()=>{
  const result=diagnostic()
  expect(result.errors).toEqual([])
  expect(result.records[0]).toMatchObject({userAnswer:'TRUE',metadata:{loss:1,fields:{重做答案:'FALSE'}}})
  expect(result.records[0].explanationSummary).toContain('应检查范围')
  expect(diagnostic({结果状态:'确认失分',题型:'多选题',我的答案:'A、D',正确答案:'B、D',重做答案:'—'},'Q20–21').records[0].metadata.loss).toBe(1)
  expect(diagnostic({结果状态:'题目存疑',依据状态:'存在争议',失分数:'—'}).records[0].metadata.loss).toBeNull()
  expect(diagnostic({结果状态:'整体策略问题',失分数:'0'},'问题1').records[0].metadata.loss).toBe(0)
})
it('rejects double counting and unknown causes',()=>{
  for(const patch of [{失分数:'2'},{结果状态:'题目存疑'},{结果状态:'答对但不确定'},{主错因:'随便'},{次错因:'词汇不认识、定位失败、漏答'}])
    expect(diagnostic(patch).records).toHaveLength(0)
})
