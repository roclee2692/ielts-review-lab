export function methodPrompt(module) {
  const label = module === 'reading' ? '阅读' : '听力'
  return `直接整理我们现有对话里已经讨论过的雅思${label}做题方法。不要让我重贴材料。综合多轮讨论，保留仍适用的方法和例外，以最近明确修正为准。按实际做题顺序写清触发条件、具体动作、核验标准、卡住时如何切换。区分试行建议和已验证结论，不编造成绩、时间或我没说过的经历。不输出逐题复盘、原文或个人信息。
只输出一个以三个反引号加 json 开始、以三个反引号结束的代码块。块外无文字。块内是一个合法 JSON 对象，使用英文双引号，不写注释或尾逗号，不增加或遗漏字段，不生成 id。严格使用以下结构，替换所有尖括号内容。
{"module":"${module}","title":"<方法名>","summary":"<适用场景和核心思路>","steps":[{"title":"<步骤名>","points":["<具体动作>"]}],"fixes":[{"before":"<过去的做法>","after":"<现在怎么做>"}],"principles":["<判断原则>"],"metrics":[{"label":"<可计数指标名>","hint":"<发生什么才记一次>"}]}
只交一张考前能扫完的行动清单。title 最多20字，summary 最多50字。steps 只写1至5步，每步标题最多14字，points 仅1至2条，每条最多50字。按触发条件合并同一动作，保留最新适用条件和例外，不按题型重复写。不附历史、例题、课后计划或长篇理论。fixes 和 principles 各最多2项，不复述步骤。metrics 最多3项，只选下一次需要手动计数、能影响决策的行为，不列系统可自动计算的总分和正确率。每个改进字段、原则和指标说明最多50字。fixes、principles、metrics 无依据时用空数组 []。指标名不能重复。所有文本非空、单行。若没有任何相关方法，输出同一代码块内的 null。输出前检查能否被 JSON.parse 解析。`
}

export function parseMethod(input) {
  const raw = input.trim()
  if (raw.length > 40000) throw Error('内容过长，请一次只导入一个方法。')
  const fence = raw.match(/^```(?:json)?\s*\n([\s\S]*?)\n\s*```$/i)
  let item
  try { item = JSON.parse(fence ? fence[1] : raw) }
  catch { throw Error('请只复制一个完整的 JSON 代码块，检查引号、逗号和括号。') }
  if (item === null) throw Error('对话中未提取到方法，请检查科目或原对话。')
  function check(obj, keys, name) {
    if (!obj || typeof obj !== 'object' || Array.isArray(obj) ||
        Object.keys(obj).length !== keys.length || keys.some(k => !Object.hasOwn(obj,k))) {
      throw Error(name+' 需要且仅允许这些字段：'+keys.join('、'))
    }
  }
  function line(value,name) {
    if (typeof value !== 'string' || !value.trim() || /[\r\n]|<[^>]+>/.test(value)) throw Error(name+' 需要填写实际的单行文字。')
    return value.trim()
  }
  function list(value,name) {
    if (!Array.isArray(value)) throw Error(name+' 必须是数组。')
    return value
  }
  check(item,['module','title','summary','steps','fixes','principles','metrics'],'方法')
  if (!['reading','listening'].includes(item.module)) throw Error('module 必须为 reading 或 listening。')
  if (!list(item.steps,'steps').length) throw Error('至少需要一个步骤。')
  const labels = new Set()
  return {
    module:item.module, title:line(item.title,'方法名'), summary:line(item.summary,'简介'),
    steps:item.steps.map((step,i)=>{
      const name='步骤 '+(i+1)
      check(step,['title','points'],name)
      if (!list(step.points,name).length) throw Error(name+' 至少要有一个要点。')
      return {title:line(step.title,name),points:step.points.map(p=>line(p,name))}
    }),
    fixes:list(item.fixes,'fixes').map(f=>{
      check(f,['before','after'],'改进')
      return {before:line(f.before,'原做法'),after:line(f.after,'新做法')}
    }),
    principles:list(item.principles,'principles').map(p=>line(p,'原则')),
    metrics:list(item.metrics,'metrics').map((m,i)=>{
      check(m,['label','hint'],'指标')
      const label=line(m.label,'指标名')
      if (labels.has(label)) throw Error('指标名重复：'+label)
      labels.add(label)
      return {id:'metric-'+i+'-'+label,label,hint:line(m.hint,'指标说明')}
    })
  }
}


const canonical = text=>text.normalize('NFKC').toLowerCase().replace(/[，。！？、；：,!?;:\s]/gu,'').replace(/\.$/,'')
function instructions(m) {
  return m.steps.flatMap(s=>s.points.map(p=>canonical(p))).filter(Boolean)
}
export function compareMethod(item, methods) {
  const actions=instructions(item)
  const sameModule=methods.filter(m=>m.module===item.module)
  const name=sameModule.find(m=>canonical(m.title)===canonical(item.title))
  if(name)return '本科目已有同名方法。请在原方法中编辑。'
  for(const m of sameModule){
    const prior=instructions(m)
    if(actions.length && JSON.stringify(actions)===JSON.stringify(prior) &&
      JSON.stringify([item.fixes,item.principles,item.metrics.map(x=>[x.label,x.hint])])===
      JSON.stringify([m.fixes,m.principles,m.metrics.map(x=>[x.label,x.hint])]))
      return '步骤和补充内容与「'+m.title+'」重复，已保留原方法。'
  }
  return ''
}

export function importLimit(m){
  const issues=[]
  if(m.title.length>20||m.summary.length>50)issues.push('标题最多20字、简介最多50字')
  if(m.steps.length>5||m.steps.some(s=>s.points.length>2||s.title.length>14||s.points.some(p=>p.length>50)))issues.push('最多5步，每步标题14字、要点2条、每条50字')
  if(m.metrics.length>3)issues.push('最多3个指标')
  if(m.fixes.length>2||m.principles.length>2)issues.push('改进、原则各最多2项')
  if([...m.principles,...m.fixes.flatMap(f=>[f.before,f.after]),...m.metrics.flatMap(t=>[t.label,t.hint])].some(x=>x.length>50))issues.push('补充字段每项最多50字')
  if(new Set(instructions(m)).size<instructions(m).length)issues.push('合并重复动作')
  return issues.join('。')
}

// Compare shared phrases locally. Rewording or changed conditions need a human decision.
export function similarMethod(item, methods) {
  function grams(method) {
    const out=new Set()
    for(const line of instructions(method)){
      for(let i=0;i+1<line.length;i++)out.add(line.slice(i,i+2))
    }
    return out
  }
  const incoming=grams(item)
  if(!incoming.size)return null
  let best=null,score=0.65
  for(const prior of methods.filter(m=>m.module===item.module)){
    const other=grams(prior)
    const shared=[...incoming].filter(g=>other.has(g)).length
    const ratio=2*shared/(incoming.size+other.size)
    if(ratio>score){best=prior;score=ratio}
  }
  return best
}
