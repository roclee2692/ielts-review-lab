// Only native picker metadata and approved fields enter the bank.
export function listening(raw,media) {
  const {title,license,choices,questions}=raw
  let {lines,cues}=raw
  if(!cues&&Array.isArray(raw.segments)){
    const segs=raw.segments.filter(s=>s.text?.trim()&&s.end>s.start)
    const norm=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
    if(!segs.length)throw Error('缺少带时间的转写片段')
    if(!lines){
      lines=segs.map(s=>s.text.trim())
      cues=segs.map(s=>s.start)
    }else{
      const words=segs.flatMap(s=>s.words?.length?s.words:[{word:s.text,start:s.start}])
      const tokens=words.flatMap(w=>norm(w.word).split(' ').map(t=>({t,start:w.start})))
      let cursor=0
      cues=lines.map((line,i)=>{
        const target=norm(line).split(' ')
        const len=Math.min(5,target.length)
        for(let j=cursor;j<=tokens.length-len;j++){
          if(target.slice(0,len).every((word,k)=>tokens[j+k].t===word)){
            cursor=j+len
            return tokens[j].start
          }
        }
        throw Error('第 '+(i+1)+' 句无法可靠对齐，请校对原文或提供 cues')
      })
    }
    cues.push(segs.at(-1).end)
  }
  if(raw.allowReuse!==true||!title?.trim()||!license?.trim()||!raw.source?.trim())throw Error('需要标题、来源、许可和重组授权')
  if(!Array.isArray(lines)||!lines.length||!lines.every(s=>typeof s==='string'&&s.trim())||
      !Array.isArray(cues)||cues.length!==lines.length+1||
      !cues.every((t,i)=>Number.isFinite(t)&&t>=0&&(!i||t>cues[i-1])))throw Error('每句需要递增的起始秒数，最后再加结束时间')
  if(!Array.isArray(choices)||choices.length<2||!choices.every(v=>/^[A-Z][. ]/.test(v))||
     new Set(choices.map(v=>v[0])).size!==choices.length)throw Error('选项需要唯一的大写字母编号')
  const values=choices.map(v=>v[0])
  if(!Array.isArray(questions)||!questions.length||questions.length>40)throw Error('每组需要 1–40 题')
  return {title,license,kind:'audio',source:raw.source,lines,cues,audio:media,passage:lines.join(' '),
    questions:questions.map(({prompt,key,line,explanation,anchor},index)=>{
      if(line==null&&anchor?.trim()){
        const find=s=>s.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim()
        const matches=lines.flatMap((s,i)=>(' '+find(s)+' ').includes(' '+find(anchor)+' ')?[i]:[])
        if(matches.length!==1)throw Error('第 '+(index+1)+' 题定位词缺失或重复，请指定 line')
        line=matches[0]
      }
      if(!prompt?.trim()||!values.includes(key)||!Number.isInteger(line)||!lines[line])throw Error('请检查题目、答案字母和句子序号')
      return {prompt,key,line,explanation:String(explanation||''),type:'matching',options:choices,values}
    })}
}
