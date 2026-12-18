// Memory hooks, not etymologies. Highlight only the changed span.
const hooks=new Map(Object.entries({
  audience:'AUDI(o) + (sil)ENCE · 观众保持安静',
  entrance:'ENTR(y) + (d)ANCE · 在入口跳舞',
  investor:'INVEST + OR · 投资还是存钱？Invest or save?',
  toaster:'TOAST + (butt)ER · 烤面包涂黄油',
  subscriptions:'SUB + SCRIPT + IONS · 用脚本取消订阅',
  determine:'DETER + MINE · 别人能劝阻我，决定权是我的',
  deter:'DE + T + ER · DEER 中间一棵树 T 挡路',
  fluctuate:'FLU + CT + (grad)UATE · 流感让体温波动，两个 U 夹着 CT'
}))
// Minimum cost over at most four exact pieces. Subproblems can be shared by
// different words, but only under the same vocabulary. One uncovered span at most.
const endings=new Set(['s','ed','er','ers','ing','ly','less','ful','ness','able','ment','tion','ions'])
const beginnings=new Set(['un','re','dis','pre','sub','mis'])
export function createPlanner(known,saved=[]){
  const anchors=new Set(known.map(w=>w.toLowerCase()).filter(w=>/^[a-z]{3,32}$/.test(w)))
  const cache=new Map()
  // A word's optimum depends only on familiar substrings of that word.
  const plans=new Map()
  if(Array.isArray(saved))for(const entry of saved.slice(-128)){
    if(Array.isArray(entry?.parts)&&entry.parts.length>=2&&entry.parts.length<=4&&
       entry.parts.every(part=>typeof part==='string'&&/^[a-z]{1,32}$/.test(part))&&
       entry.parts.join('')===entry.target&&typeof entry.signature==='string')
      plans.set(entry.target,entry)
  }
  function signature(target){
    const matches=[]
    for(let i=0;i<target.length;i++)for(let j=i+3;j<=target.length;j++){
      if(anchors.has(target.slice(i,j)))matches.push(i*33+j)
    }
    return matches.join('.')
  }
  function solve(rest,slots,rawAllowed,root){
    if(!rest)return {cost:0,parts:[],covered:0}
    if(!slots)return null
    const key=[rest,slots,+rawAllowed,+root].join(':')
    if(cache.has(key))return cache.get(key)
    let best=null
    for(let end=rest.length;end>0;end--){
      if(root&&end===rest.length)continue
      const part=rest.slice(0,end)
      const knownPart=anchors.has(part)
      const affix=(root&&beginnings.has(part))||(!root&&end===rest.length&&endings.has(part))
      const raw=!knownPart&&!affix
      if(raw&&(!rawAllowed||part.length>5))continue
      const tail=solve(rest.slice(end),slots-1,rawAllowed&&!raw,false)
      if(!tail)continue
      const cost=tail.cost+(knownPart?10:affix?13:18+part.length*7)
      if(!best||cost<best.cost)best={cost,parts:[part,...tail.parts],covered:tail.covered+(knownPart?part.length:0)}
    }
    if(cache.size>=2048)cache.delete(cache.keys().next().value)
    cache.set(key,best)
    return best
  }
  function planWord(target,start,right){
    if(!/^[a-z]{4,32}$/.test(target))return
    const previous=plans.get(target)
    if(previous&&previous.signature===signature(target)&&previous.parts.join('')===target)return previous.parts.join(' + ')
    const plan=solve(target,4,true,true)
    if(plan&&plan.covered>=Math.min(4,Math.ceil(target.length/2))){
      plans.delete(target)
      plans.set(target,{target,signature:signature(target),parts:plan.parts})
      if(plans.size>128)plans.delete(plans.keys().next().value)
      return plan.parts.join(' + ')
    }
    // Only borrow an ending if it actually contains the spelling error.
    for(let k=Math.min(6,target.length-2);k>=3&&right<k&&start>=target.length-k;k--){
      const suffix=target.slice(-k)
      for(const other of anchors){
        if(other!==target&&other.length>k&&other.length<=k+4&&other.endsWith(suffix))
          return target.slice(0,-k)+' + ('+other.slice(0,-k)+')'+suffix.toUpperCase()
      }
    }
  }
  planWord.snapshot=()=>Array.from(plans.values())
  return planWord
}
export function spellingHint(word,wrong,known=[]){
  const target=word.toLowerCase()
  const typed=(wrong==='未填写'?'':wrong||'').trim().toLowerCase()
  let i=0,j=0
  const n=Math.min(target.length,typed.length)
  while(i<n&&target[i]===typed[i])i++
  while(i+j<n&&target.at(-1-j)===typed.at(-1-j))j++
  const missing=target.slice(i,target.length-j)
  const extra=typed.slice(i,typed.length-j)
  const hook=hooks.get(target)??(typeof known==='function'?known:createPlanner(known))(target,i,j)
  return {left:word.slice(0,i),right:word.slice(word.length-j),change:word.slice(i,word.length-j),
    diff:!typed||typed===target?'':extra&&missing?extra+' → '+missing:extra?'去掉 '+extra:'补上 '+missing,hook}
}

// One retry per missed turn, then one blind check after coaching.
export function retry(items,cursor,item){
  const gap=Math.min(items.length-cursor,2+Math.floor(Math.random()*4))
  items.splice(cursor+gap,0,item)
}
