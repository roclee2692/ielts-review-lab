import {it,expect} from 'vitest'
import {resumeSession,score,report,searchTerm} from './companionReview.js'
it('stops at the last matching checkpoint, including a crash during part two',()=>{
  const state={active:'reading',reading:{since:1000,times:[10,2],mins:1,index:1}}
  const recovered=resumeSession(state,{since:1000,at:6500})
  expect(recovered.reading.times).toEqual([10,7.5])
  expect(recovered.reading.since).toBe(0)
  expect(resumeSession(state,{since:500,at:9000}).reading.times).toEqual([10,2])
  expect(resumeSession(state,{since:1000,at:999999}).reading.times).toEqual([10,50])
})
it('counts only valid scores, keeping version labels and Chinese-only titles',()=>{
  const run={mins:60,times:[5,2],names:['Example V2 示例','示例'],results:[{correct:'0',total:'5'},{correct:'4',total:'3'}]}
  expect(score(run)).toContain('0/5')
  expect(searchTerm(run.names[1])).toBe('示例')
  expect(report(run,{label:'阅读',prefix:'P'})).toContain('搜索词：IELTS 阅读 Example V2\n')
})
