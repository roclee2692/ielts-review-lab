import './studio.css'
import { useState, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useIelts } from './context/IeltsContext.jsx'
import { useExamSession } from './exam/useExamSession.js'

const NAV_ITEMS = [
  { href: '/ielts/exam', label: '模考', icon: 'M9 2h6M12 8v4l3 2M12 4a8 8 0 1 0 .01 0' },
  { href: '/ielts/cambridge', label: '本地练习', icon: 'M4 5h16v14H4zM8 9h8M8 13h5M16 13h.01' },
  { href: '/ielts/curated', label: '导入与组卷', icon: 'M4 6h16M4 12h16M4 18h10M18 16l2 2 3-3' },
  { href: '/ielts/companion', label: '伴随模式', icon: 'M12 7v5l3 2M9 2h6M12 4a9 9 0 1 0 .01 0' },
  ...(window.webkit?.messageHandlers?.bank?[{href:'/ielts/jiufen',label:'九分记录',icon: 'M3 11a9 9 0 1 1 2 7M3 5v6h6M12 7v5l4 2'}]:[]),
  { href: '/ielts/analysis', label: '学习分析', icon: 'M4 20V10h4v10zM10 20V4h4v16zM16 20V8h4v12z' },
  { href: '/ielts', label: '今日', icon: 'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z' },
  { href: '/ielts/bank', label: window.webkit?.messageHandlers?.bank ? '练习题库' : '阅读题库', icon: 'M4 4h16v16H4zM8 4v16M12 9h5M12 13h4' },
  { href: '/ielts/mock', label: '阅读分篇', icon: 'M5 3h14v18H5zM9 8h6M9 12h6M9 16h3' },
  { href: '/ielts/methods', label: '做题方法', icon: 'M9 18h6M10 21h4M9 15C-5 -1 29 -1 15 15Z' },
  { href: '/ielts/reading', label: '阅读复盘', icon: 'M2 5q5-2 10 1 5-3 10-1v15q-5-2-10 0-5-2-10 0zM12 6v14' },
  { href: '/ielts/listening', label: '听力复盘', icon: 'M3 16v-4a9 9 0 1 1 18 0v4M3 13h4v7H5q-2 0-2-2zM21 13h-4v7h2q2 0 2-2z' },
  { href: '/ielts/dictation', label: '听写训练', icon: 'M3 10v4M7 6v12M12 2v20M17 7v10M21 10v4' },
  { href: '/ielts/mistakes', label: '错题与弱点', icon: 'M5 3h14v18l-7-4-7 4zM12 7v3M12 13v.1' },
  { href: '/ielts/sets', label: '整套复盘', icon: 'M12 2 2 7l10 5 10-5zM2 12l10 5 10-5M2 17l10 5 10-5' },
  { href: '/ielts/review', label: '今日复习', icon: 'M3 5h18v16H3zM7 3v4M17 3v4M3 10h18M8 15l3 3 5-5' },
  { href: '/ielts/writing', label: '写作训练', icon: 'M4 16 17 3l4 4L8 20l-5 1zM14 6l4 4' },
  { href: '/ielts/speaking', label: '口语训练', icon: 'M9 6a3 3 0 0 1 6 0v6a3 3 0 1 1-6 0zM5 12a7 7 0 0 0 14 0M12 19v3' },
  { href: '/ielts/vocab', label: '词汇训练', icon: 'M4 4h16v16H4zM8 16l4-9 4 9M10 13h4' },
  { href: '/ielts/settings', label: '设置与数据', icon: 'M3 7h8m4 0h6M3 17h3m4 0h11M11 7a2 2 0 1 0 4 0 2 2 0 1 0-4 0M6 17a2 2 0 1 0 4 0 2 2 0 1 0-4 0' },
]

const groups=[
  ['练习',['cambridge','curated','companion','bank','mock','writing','speaking']],
  ['复盘',['reading','listening','review','jiufen','methods']],
  ['词汇',['dictation','vocab']],
  ['分析',['analysis','sets','mistakes']],
]
const byRoute=new Map(NAV_ITEMS.map(item=>[item.href,item]))
function RailLink({item,current,className}){
  return <Link to={item.href} title={item.label} aria-label={item.label} aria-current={item.href===current?'page':undefined} className={className?`rounded-xl ${className}`:'rounded-xl'}>
    <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.icon}/></svg>
    <span>{item.label}</span>
  </Link>
}

function Navigation({current,pins}){
  const [open,setOpen]=useState(()=>groups.find(([,routes])=>routes.includes(current.split('/').at(-1)))?.[0]||'')
  const expandedRoutes=groups.find(([name])=>name===open)?.[1]||[]
  const shortcuts=pins.filter(path=>path!=='/ielts/exam'&&path!=='/ielts'&&!expandedRoutes.includes(path.split('/').at(-1)))
  const links=items=>items.filter(Boolean).map(item=><RailLink key={item.href} item={item} current={current} className={item.href==='/ielts/exam'?'rail-exam-cta':undefined}/>)
  return <nav className="flex gap-1 overflow-x-auto p-2" aria-label="雅思模块导航">
    {links([byRoute.get('/ielts/exam'),byRoute.get('/ielts')])}
    {groups.map(([label,routes])=>{
      const expanded=open===label
      return <div className="rail-group" key={label} data-open={expanded}>
        <button type="button" aria-expanded={expanded} onClick={()=>setOpen(expanded?'':label)}>{label}<span aria-hidden="true">⌄</span></button>
        <div>{links(routes.map(route=>byRoute.get('/ielts/'+route)))}</div>
      </div>
    })}
    {shortcuts.length>0&&<div className="rail-pins">
      <small>常用</small>
      {links(shortcuts.map(href=>byRoute.get(href)))}
    </div>}
    {links([byRoute.get('/ielts/settings')])}
  </nav>
}

const rail=56, minimum=132, maximum=280
const bound=n=>Math.round(Math.min(maximum,Math.max(minimum,n)))
function useSidebar(){
  const [size,setSize]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('lab-sidebar'))
      if(Number.isFinite(saved?.width))return {width:bound(saved.width),small:saved.small===true}
    }catch{ /* Preferences remain available in this window. */ }
    return {width:144,small:false}
  })
  const drag=useRef(null)
  const [dragging,setDragging]=useState(false)
  const width=size.small?rail:size.width
  useEffect(()=>{
    if(!dragging)try{localStorage.setItem('lab-sidebar',JSON.stringify(size))}catch{ /* Preferences remain available in this window. */ }
  },[size,dragging])
  const toggle=()=>setSize(old=>({...old,small:!old.small}))
  const resize=n=>setSize(old=>n<94?{...old,small:true}:{width:bound(n),small:false})
  function end(e){
    if(drag.current?.id!==e.pointerId)return
    drag.current=null
    setDragging(false)
  }
  const handle={
    onPointerDown(e){
      if(!e.isPrimary||e.button!==0)return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current={id:e.pointerId,x:e.clientX,width}
      setDragging(true)
    },
    onPointerMove(e){
      const start=drag.current
      if(start?.id===e.pointerId)resize(start.width+e.clientX-start.x)
    },
    onPointerUp:end,onLostPointerCapture:end,onPointerCancel:end,
    onDoubleClick:toggle,
    onKeyDown(e){
      if(e.key==='ArrowLeft')resize(width<=minimum?rail:width-12)
      else if(e.key==='ArrowRight')resize(size.small?size.width:width+12)
      else if(e.key==='Home')resize(rail)
      else if(e.key==='End')resize(maximum)
      else if(e.key==='Enter'||e.key===' ')toggle()
      else return
      e.preventDefault()
    }
  }
  return {width,small:size.small,dragging,toggle,handle}
}

export default function IeltsShell({ children }) {
  const sidebar=useSidebar()
  const { pathname } = useLocation()
  const route=pathname.replace(/\/$/,'')
  const item=byRoute.get(route)
  const [pins,setPins]=useState(()=>{
    try{
      const saved=JSON.parse(localStorage.getItem('lab-pins')||'null')
      if(Array.isArray(saved))return [...new Set(saved.filter(key=>byRoute.has(key)&&key!=='/ielts/exam'&&key!=='/ielts'))]
    }catch{ /* fall back to defaults */ }
    return ['/ielts/companion','/ielts/dictation']
  })
  const pinned=pins.includes(route)
  const togglePin=()=>{
    if(route==='/ielts/exam'||route==='/ielts')return
    const next=pinned?pins.filter(key=>key!==route):[...pins,route]
    setPins(next)
    try{localStorage.setItem('lab-pins',JSON.stringify(next))}catch{ /* session only */ }
  }
  const { hasKey, skipConfirm, resumeConfirm } = useIelts()
  const { state: examSession } = useExamSession()
  const [examActive, setExamActive] = useState(() => typeof document !== 'undefined' && document.documentElement.dataset.examActive === 'true')
  useEffect(() => {
    const onExamActive = event => setExamActive(Boolean(event?.detail?.active))
    // FullExamHome dispatches on document; the legacy ExamCenterPage workspace dispatches on window.
    window.addEventListener('ielts-exam-active', onExamActive)
    document.addEventListener('ielts-exam-active', onExamActive)
    return () => {
      window.removeEventListener('ielts-exam-active', onExamActive)
      document.removeEventListener('ielts-exam-active', onExamActive)
    }
  }, [])
  // Safety net: if the route leaves an exam page without a closing event, restore the chrome.
  useEffect(() => {
    setExamActive(active => active && route !== '/ielts/exam' && route !== '/ielts/cambridge' ? false : active)
  }, [route])
  const activeTimerBadge = (examSession.status === 'running' || examSession.status === 'paused') ? (() => {
    const prefix = examSession.subject === 'listening' ? 'L' : examSession.subject === 'writing' ? 'T' : 'R'
    const icon = examSession.status === 'paused' ? '⏸' : examSession.subject === 'listening' ? '🎧' : examSession.subject === 'writing' ? '✍️' : '📖'
    const totalSec = Math.max(0, Math.ceil((examSession.remainingMs || 0) / 1000))
    const mm = String(Math.floor(totalSec / 60)).padStart(2, '0')
    const ss = String(totalSec % 60).padStart(2, '0')
    return {
      text: `${icon} ${prefix}${examSession.currentSection + 1} ${mm}:${ss}`,
      // A running single-subject engine session belongs to the ExamWorkspace inside
      // ExamCenterPage; /ielts/exam only hosts full-exam runners and cannot resume it.
      href: examSession.environment === 'companion' ? '/ielts/companion' : '/ielts/cambridge',
    }
  })() : null
  const [appearance,setAppearance]=useState(()=>{
    try{
      const saved=localStorage.getItem('lab-appearance')
      if(['light','dark'].includes(saved))return saved
    }catch{ /* Preferences remain available in this window. */ }
    return 'system'
  })
  useEffect(()=>{
    const system=window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply=()=>{
      document.documentElement.dataset.theme=appearance==='system'?(system?.matches?'dark':'light'):appearance
    }
    apply()
    try{localStorage.setItem('lab-appearance',appearance)}catch{ /* Preferences remain available in this window. */ }
    if(appearance!=='system')return
    system?.addEventListener('change',apply)
    return ()=>system?.removeEventListener('change',apply)
  },[appearance])
  const [scale,resize]=useState(()=>{
    try{return Math.max(80,Math.min(150,Number(localStorage.getItem('lab-scale'))||100))}catch{return 100}
  })
  function adjust(step){resize(old=>step?Math.max(80,Math.min(150,old+step)):100)}
  useEffect(()=>{
    try{localStorage.setItem('lab-scale',String(scale))}catch{ /* Preferences remain available in this window. */ }
  },[scale])
  useEffect(()=>{
    const handle=e=>{
      if(!(e.metaKey||e.ctrlKey)||!['+','=','-','0'].includes(e.key))return
      e.preventDefault()
      adjust(e.key==='0'?0:e.key==='-'?-10:10)
    }
    window.addEventListener('keydown',handle)
    return ()=>window.removeEventListener('keydown',handle)
  },[])
  return (
    <div className="lab-shell min-h-screen bg-bg text-fg">
      {!examActive && <div className="lab-toolbar print:hidden">
        <div className="mx-auto flex max-w-[1440px] items-center justify-between gap-2 px-3 sm:px-5">
          <div className="flex items-center gap-3">
            <button type="button" className="rail-toggle" aria-controls="lab-nav" aria-expanded={!sidebar.small}
              aria-label={sidebar.small?'展开侧栏':'收起侧栏'} title={sidebar.small?'展开侧栏':'收起侧栏'} onClick={sidebar.toggle}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <rect x="2.5" y="4" width="19" height="16" rx="3"/><path d="M9 4v16"/><path d={sidebar.small?'m14 9 3 3-3 3':'m17 9-3 3 3 3'}/>
              </svg>
            </button>
            <Link to="/ielts" title="IELTS Lab · 题库与复习数据保存在本机" aria-label="IELTS Lab 首页" className="flex items-center gap-2 no-underline">
              <span className="grid size-6 place-items-center rounded-lg"><svg viewBox="0 0 32 32" width="17" height="17" stroke="currentColor" strokeWidth="3.2" strokeLinecap="round"><path d="M4 14v4m6-9v14m6-20v26m6-19v12m6-9v6"/></svg></span>
              <span className="hidden sm:block text-sm font-bold tracking-tight">IELTS Lab</span>
            </Link>
            {item&&route!=='/ielts'&&route!=='/ielts/exam'&&route!=='/ielts/settings'&&<button type="button" className="rail-pin-toggle" aria-pressed={pinned}
              title={pinned?'从常用移除':'固定到侧栏常用'} onClick={togglePin}>
              {pinned?'★':'☆'} {item.label}
            </button>}
          </div>
          <div className="flex items-center gap-2 text-xs">
            {activeTimerBadge && !examActive && (
              <Link
                to={activeTimerBadge.href}
                className="rounded-full border border-accent-border bg-accent-soft px-2.5 py-0.5 font-mono text-[11px] font-semibold text-accent no-underline"
                title="点击返回当前进行中的考试/伴随计时"
              >
                {activeTimerBadge.text}
              </Link>
            )}
            {skipConfirm && <button type="button" className="rounded-full border border-warning/40 bg-warning/10 px-2 py-0.5 text-[10px] font-semibold text-warning" onClick={resumeConfirm} title="点一下恢复每次发送前确认">{skipConfirm === 'mock' ? '直接用模拟反馈' : '直接发送中'} · 恢复询问</button>}
            <div className="zoom-bar">
              <button aria-label="缩小" disabled={scale<=80} onClick={()=>adjust(-10)}>−</button>
              <button aria-label="还原缩放" onClick={()=>adjust(0)}>{scale}%</button>
              <button aria-label="放大" disabled={scale>=150} onClick={()=>adjust(10)}>+</button>
            </div>
            <Link className="model-status" to="/ielts/settings" data-ready={hasKey}
              title={hasKey?'模型已配置 · 打开设置':'模型未配置 · 打开设置'}
              aria-label={hasKey?'模型已配置，打开设置':'模型未配置，打开设置'}>AI</Link>
            <select aria-label="界面外观" className="appearance" value={appearance} onChange={e=>setAppearance(e.target.value)}>
              <option value="system">◐ 跟随系统</option>
              <option value="light">☀ 晴湾</option>
              <option value="dark">☾ 夜航</option>
            </select>
          </div>
        </div>
      </div>}

      <div className="lab-frame mx-auto flex max-w-[1440px] flex-col" data-dragging={sidebar.dragging} data-exam-active={examActive ? 'true' : undefined}>
        {!examActive && <aside id="lab-nav" className="print:hidden" data-small={sidebar.small} style={{'--nav-width':sidebar.width+'px'}}>
          <div className="rail-content">
            <Navigation key={route} current={route} pins={pins}/>
          </div>
          <div className="rail-grip" role="separator" tabIndex={0} aria-orientation="vertical"
            aria-label="调整侧栏宽度" aria-controls="lab-nav" aria-valuenow={sidebar.width}
            aria-valuemin={rail} aria-valuemax={maximum} title="拖动调宽度，双击收起或展开" {...sidebar.handle}/>
        </aside>}
        <main style={{zoom:scale/100,'--page-scale':scale/100}} className="min-w-0 flex-1 px-4 py-5 print:p-0 sm:px-6 sm:py-7 lg:px-8">{children}</main>
      </div>
    </div>
  )
}
