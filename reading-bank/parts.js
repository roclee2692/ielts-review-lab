// These offsets refer only to the 2024 accessible IELTS sample booklets.
export function splitSample(paper) {
  const listening=paper.id==='paperL-2024-v1'
  if(!listening&&paper.id!=='paperR-2024-v1')return []
  const names=listening?['Family Presents','Counselling Service','Social Science Research','Corporate Crime']:
    ['Rags to Riches','The Nature and Aims of Archaeology','Winning with Our Minds']
  const boundaries=listening?[0,194,312,429,paper.lines.length]:[7,96,213,327]
  const offsets=listening?[0,10,20,30,40]:[0,13,26,40]
  return names.map((name,i)=>{
    const a=boundaries[i],b=boundaries[i+1],offset=offsets[i]
    const pages=[]
    const questions=paper.questions.slice(offset,offsets[i+1]).map(q=>{
      const item={...q}
      for(const key of ['line','last'])if(Number.isInteger(item[key]))item[key]-=a
      if(item.pair)item.pair-=offset
      const page=paper.pages[q.page]
      if(!pages.includes(page))pages.push(page)
      item.page=pages.indexOf(page)
      return item
    })
    const content=listening?{
      lines:paper.lines.slice(a,b),cues:paper.cues.slice(a,b+1),ends:paper.ends.slice(a,b),
      clipStart:paper.cues[a],clipEnd:paper.cues[b]
    }:{passage:paper.passage.split('\n').slice(a,b).join('\n')}
    return {...paper,...content,id:paper.id+'-'+(i+1),part:i+1,kind:listening?'partL':'partR',
      title:(listening?'S':'P')+(i+1)+' · '+name,pages,questions}
  })
}
