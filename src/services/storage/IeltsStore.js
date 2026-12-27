// Local-only persistence for the IELTS feature. The API key lives under a
// dedicated key and is never included by the generic data exporters.

import { MISTAKE_KEYS } from './MistakesStore.js'
import { readJson, writeJson, removeKey } from './JsonStore.js'
import { ALL_SEMANTIC_CACHE_KEYS } from '../../features/ielts/ai/semanticCache.js'
import { EXAM_SESSION_STORAGE_KEY } from '../../features/ielts/exam/ExamSessionEngine.js'
import { EXAM_RECORDS_STORAGE_KEY } from '../../features/ielts/exam/examRecord.js'
import { CAMBRIDGE_IMPORTS_STORAGE_KEY } from '../../features/ielts/cambridge/localImporter.js'
import { JIUFEN_INDEX_STORAGE_KEY } from '../../features/ielts/jiufenIndex/jiufenParser.js'
import { EXAM_SNAPSHOT_KEY, EXAM_HISTORY_KEY } from '../../features/ielts/fullExam/conductor.js'
import { STORAGE_KEY as DICTATION_LAB_KEY } from '../../features/ielts/dictation/store.js'

const LOCAL_AUXILIARY_CLEAR_KEYS = Object.freeze([
  EXAM_SESSION_STORAGE_KEY,
  'irl-cbt-writing-drafts-v1',
  'irl-cbt-progress-v1',
  CAMBRIDGE_IMPORTS_STORAGE_KEY,
  JIUFEN_INDEX_STORAGE_KEY,
])

const LOCAL_RESTORE_RESET_KEYS = Object.freeze([
  EXAM_SESSION_STORAGE_KEY,
  'irl-cbt-writing-drafts-v1',
  'irl-cbt-progress-v1',
])

export const IELTS_KEYS = Object.freeze({
  settings: 'irl-ielts-settings',
  reviews: 'irl-ielts-reviews',
  writing: 'irl-ielts-writing-progress',
  speaking: 'irl-ielts-speaking',
  speakingTopics: 'irl-ielts-speaking-topics',
  knowledge: 'irl-ielts-knowledge',
  vocab: 'irl-ielts-vocabulary',
  replacements: 'irl-ielts-replacements',
  reviewSchedule: 'irl-ielts-review-schedule',
  modelAudit: 'irl-ielts-model-audit',
  materials: 'irl-ielts-materials',
  methods: 'irl-ielts-methods',
  dictation: 'irl-ielts-dictation',
  speed: 'irl-speed-dictation-v1',
  sessions: 'pair.subjects.v1',
  pulse: 'pair.pulse.v1',
  jiufen: 'pair.jiufen.v1',
  progress: 'pair.done',
  legacyRun: 'pair.run',
  mock: 'ielts.mock.run',
  mockBank: 'ielts.mock.bank',
  mockUsed: 'ielts.mock.used',
  drafts: 'irl-writing-drafts',
  drills: 'irl-ielts-sentence-drills',
  examRecords: EXAM_RECORDS_STORAGE_KEY,
})

export const DEFAULT_IELTS_SETTINGS = Object.freeze({
  targetBand: '6.5',
  strictness: 'standard',
  provider: 'deepseek',
  apiKey: '',
  model: 'deepseek-chat',
  baseUrl: 'https://api.deepseek.com/v1',
  transport: 'direct',
  ttsProvider: 'browser',
  ttsApiKey: '',
  ttsBaseUrl: '',
})

export function loadIeltsSettings() {
  const saved = readJson(IELTS_KEYS.settings, {})
  return { ...DEFAULT_IELTS_SETTINGS, ...(saved && typeof saved === 'object' ? saved : {}) }
}

/** @param {Partial<typeof DEFAULT_IELTS_SETTINGS>} patch */
export function saveIeltsSettings(patch) {
  const next = { ...loadIeltsSettings(), ...patch }
  saveIeltsValue(IELTS_KEYS.settings, next)
  return next
}

export function clearIeltsSettings() {
  removeKey(IELTS_KEYS.settings)
}

/** @param {string} key @param {any} fallback */
export function loadIeltsValue(key, fallback) {
  return readJson(key, fallback)
}

/** @param {string} key @param {any} value */
export function saveIeltsValue(key, value) {
  if (!writeJson(key, value)) throw new Error('本机保存失败，请检查存储空间。')
  return true
}

// Only portable preferences may cross devices. Never replace the service routing
// attached to an existing credential with an address from an imported file.
const portable = ['strictness', 'targetBand']
const object = v => !!v && typeof v === 'object' && !Array.isArray(v)
const fields = Object.entries(IELTS_KEYS).filter(([name]) => name !== 'settings')
  .map(([name,key]) => [name === 'vocab' ? 'vocabulary' : name, key])
const lists = new Set(['reviews','speaking','speakingTopics','replacements','materials','modelAudit','mockBank','mockUsed','examRecords'])
const optionalV2Fields = new Set(['examRecords', 'fullExam', 'dictationLab'])
// Newer v2 fields are exported additively and restored missing-only: a live local
// attempt or dictation lab state always wins over anything in the archive file.
const fullExamHistoryRecord = r =>
  object(r) && typeof r.attemptId === 'string' && r.attemptId && object(r.results)
export const checkpointKeys = [IELTS_KEYS.sessions, IELTS_KEYS.pulse, IELTS_KEYS.jiufen]
const pending = 'irl-restore-pending'
const noteKey = key => /^notes\..+\.\d+$/.test(key)
const noteKeys = storage => Array.from({length: storage.length}, (_,i)=>storage.key(i)).filter(noteKey)
const fail = () => { throw new Error('备份不完整或格式异常，未覆盖本机记录。') }
function parsed(storage,key){
  const text=storage.getItem(key)
  if(text===null)return null
  try{return JSON.parse(text)}catch{throw new Error('本机记录损坏，请保留原始数据。')}
}
function preferenceValues(values){
  return Object.fromEntries(portable.filter(k=>typeof values?.[k]==='string').map(k=>[k,values[k]]))
}
function mistakes(storage){
  const store=parsed(storage,MISTAKE_KEYS.unified)??{version:2,records:[],algorithmScores:{}}
  if(store.version!==2||!Array.isArray(store.records))fail()
  return store
}

// Detect accidental truncation or edits. This is not an authenticity signature.
function checksum(value){
  const s=JSON.stringify(value)
  let n=2166136261
  for(let i=0;i<s.length;i++)n=Math.imul(n^s.charCodeAt(i),16777619)
  return (n>>>0).toString(16).padStart(8,'0')
}
export function exportIeltsData(storage=window.localStorage){
  const payload={version:2,exportedAt:new Date().toISOString(),
    settings:preferenceValues({...DEFAULT_IELTS_SETTINGS,...parsed(storage,IELTS_KEYS.settings)}),
    mistakes:{version:2,records:mistakes(storage).records.filter(r=>r.domain==='ielts')},
    notes:Object.fromEntries(noteKeys(storage).map(key=>[key,storage.getItem(key)]))}
  for(const [name,key] of fields)payload[name]=parsed(storage,key)
  // Full-exam snapshot/history and native dictation lab state live outside
  // IELTS_KEYS so clearIeltsData scope is untouched; they only ride along in exports.
  const fullHistory=parsed(storage,EXAM_HISTORY_KEY)
  payload.fullExam={
    snapshot:parsed(storage,EXAM_SNAPSHOT_KEY),
    history:Array.isArray(fullHistory)?fullHistory.filter(fullExamHistoryRecord):[],
  }
  payload.dictationLab=parsed(storage,DICTATION_LAB_KEY)
  const file={...payload,checksum:checksum(payload)}
  validateBackup(file)
  return file
}

function validateBackup(file){
  if(!object(file)||![1,2].includes(file.version))fail()
  if(file.version===2){
    const {checksum:expected,...payload}=file
    if(checksum(payload)!==expected||!object(file.settings)||!object(file.notes)||!object(file.mistakes))fail()
    for(const [name] of fields)if(!optionalV2Fields.has(name)&&!Object.hasOwn(file,name))fail()
  }
  if(file.settings!==undefined&&!object(file.settings))fail()
  if(file.notes!==undefined&&(!object(file.notes)||Object.entries(file.notes).some(([k,v])=>!noteKey(k)||typeof v!=='string')))fail()
  if(file.mistakes!==undefined&&(!Array.isArray(file.mistakes?.records)||!file.mistakes.records.every(object)))fail()
  for(const [name] of fields){
    const value=file[name]
    if(value==null)continue
    if(lists.has(name)?!Array.isArray(value):!object(value))fail()
  }
  if(file.speed && (!Array.isArray(file.speed.rows)||!Array.isArray(file.speed.runs)||!object(file.speed.words)
    ||file.speed.rows.some(r=>typeof r?.word!=='string')||file.speed.runs.some((r,i,all)=>
      !Number.isInteger(r?.offset)||r.offset<0||r.offset>file.speed.rows.length||(i>0&&r.offset<all[i-1].offset))))fail()
  if(file.sessions){
    const subjects=['reading','listening','writing']
    if(!subjects.includes(file.sessions.active)||!file.sessions[file.sessions.active])fail()
    for(const subject of subjects){
      const history=file.sessions[subject+'History']??[]
      if(!Array.isArray(history))fail()
      const active=file.sessions[subject]
      for(const row of active?[active,...history]:history){
        if(!object(row)||!Array.isArray(row.names)||!Array.isArray(row.times)||row.names.length!==row.times.length||
          !row.names.every(s=>typeof s==='string')||!row.times.every(t=>Number.isFinite(t)&&t>=0)||
          !Number.isInteger(row.index)||!Number.isFinite(row.mins)||row.index<0||row.index>=row.names.length||
          (row.results!=null&&!Array.isArray(row.results)))fail()
      }
    }
  }
  if(file.mock&&(!Array.isArray(file.mock.paper)||!object(file.mock.answers)))fail()
  if(file.reviews&&!file.reviews.every(object))fail()
  if(file.dictation&&!object(file.dictation.words))fail()
  if(file.vocabulary&&(!Array.isArray(file.vocabulary.favorites)||!Array.isArray(file.vocabulary.custom)))fail()
  if(file.writing&&(!Array.isArray(file.writing.completed)||!object(file.writing.submissions)))fail()
  if(file.writing?.history&&(!object(file.writing.history)||Object.values(file.writing.history).some(entries=>
    !Array.isArray(entries)||!entries.every(object))))fail()
  if(file.drafts&&Object.values(file.drafts).some(d=>!object(d)||
    (d.text!=null&&typeof d.text!=='string')||(d.customPrompt!=null&&typeof d.customPrompt!=='string')))fail()
  if(file.fullExam!=null){
    const fe=file.fullExam
    if(!object(fe)||!Array.isArray(fe.history)||(fe.snapshot!=null&&!object(fe.snapshot))
      ||!fe.history.every(fullExamHistoryRecord))fail()
  }
  if(file.dictationLab!=null&&!object(file.dictationLab))fail()
}

// No partial success on storage quota errors. Read back every write and restore
// exact previous bytes in reverse order if the browser fails or ignores a write.
function commit(storage,changes){
  const undo=[]
  function put(key,value){
    if(value===null)storage.removeItem(key)
    else storage.setItem(key,value)
    if(storage.getItem(key)!==value)throw Error('校验失败')
  }
  try{
    for(const [key,value] of changes){
      const previous=storage.getItem(key)
      if(previous===value)continue
      undo.push([key,previous])
      put(key,value)
    }
  }catch{
    let failed=false
    for(const [key,previous] of undo.reverse()){
      try{if(storage.getItem(key)!==previous)put(key,previous)}catch{failed=true}
    }
    throw Error(failed?'回滚未完成，请保留备份，勿继续修改。':'存储失败，已撤销本次更改。请检查可用空间。')
  }
}

function replaceLearningData(file,storage,clear){
  const updates=new Map()
  const restored=[]
  for(const [name,key] of fields){
    if(!clear&&!Object.hasOwn(file,name))continue
    updates.set(key,clear||file[name]==null?null:JSON.stringify(file[name]))
    if(file[name]!=null)restored.push(name)
  }
  if(clear||file.settings){
    const key=IELTS_KEYS.settings
    updates.set(key,clear?null:JSON.stringify({...parsed(storage,key),...preferenceValues(file.settings)}))
    restored.push('settings')
  }
  if(clear||file.mistakes){
    const old=mistakes(storage)
    const own=clear?[]:file.mistakes.records.filter(r=>r.domain==='ielts')
    const other=old.records.filter(r=>r.domain!=='ielts')
    updates.set(MISTAKE_KEYS.unified,JSON.stringify({...old,records:[...own,...other]}))
    restored.push('mistakes')
  }
  if(clear||file.notes){
    for(const key of noteKeys(storage))updates.set(key,null)
    for(const [k,v] of Object.entries(file.notes||{}))updates.set(k,v)
    restored.push('notes')
  }
  if(!updates.size)fail()
  // Missing records only: archived full-exam history and dictation lab state
  // never replace live local progress. Fixed keys only — no key injection.
  if(!clear&&file.fullExam){
    const {snapshot,history}=file.fullExam
    if(history.length){
      const local=parsed(storage,EXAM_HISTORY_KEY)
      const localHistory=Array.isArray(local)?local:[]
      const known=new Set(localHistory.map(r=>object(r)&&r.attemptId).filter(Boolean))
      const merged=[...localHistory,...history.filter(r=>!known.has(r.attemptId))]
      updates.set(EXAM_HISTORY_KEY,JSON.stringify(merged))
      restored.push('fullExam')
    }
    if(snapshot&&!storage.getItem(EXAM_SNAPSHOT_KEY)){
      updates.set(EXAM_SNAPSHOT_KEY,JSON.stringify(snapshot))
      restored.push('fullExam')
    }
  }
  if(!clear&&file.dictationLab&&!storage.getItem(DICTATION_LAB_KEY)){
    updates.set(DICTATION_LAB_KEY,JSON.stringify(file.dictationLab))
    restored.push('dictationLab')
  }
  for(const cacheKey of ALL_SEMANTIC_CACHE_KEYS)updates.set(cacheKey,null)
  for(const auxKey of (clear ? LOCAL_AUXILIARY_CLEAR_KEYS : LOCAL_RESTORE_RESET_KEYS))updates.set(auxKey,null)
  if(typeof window!=='undefined'&&window.webkit?.messageHandlers?.bank && checkpointKeys.some(key=>updates.has(key))){
    updates.set(pending,'1')
  }
  commit(storage,updates)
  return restored
}

export function importIeltsData(file,storage=window.localStorage){
  validateBackup(file)
  return replaceLearningData(file,storage,false)
}
export function clearIeltsData(storage=window.localStorage){
  replaceLearningData({},storage,true)
}

// On macOS the mirror can contain a *newer* timestamp. During a deliberate
// restore, replay all three local values before comparing timestamps on boot.
export async function flushCheckpoints(bridge,storage=window.localStorage){
  if(!bridge||!storage.getItem(pending))return
  for(const key of checkpointKeys){
    const text=storage.getItem(key)??'null'
    if(await bridge.postMessage({op:'checkpoint',key,text})!=='ok')throw Error('磁盘同步失败')
  }
  storage.removeItem(pending)
}
