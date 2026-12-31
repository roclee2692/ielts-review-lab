const KEY='irl-dictation-rhythm-v1',DELAYS=[0,500,1000,2000,-1],REPLAYS=['wrong','always','off'],DEFAULT={delay:1000,replay:'wrong',meanings:true};
const clean=v=>({delay:DELAYS.includes(v?.delay)?v.delay:DEFAULT.delay,replay:REPLAYS.includes(v?.replay)?v.replay:DEFAULT.replay,meanings:typeof v?.meanings==='boolean'?v.meanings:DEFAULT.meanings});
export const RHYTHM_EVENT='irl-rhythm-change';

let volatile
export function readRhythm() {
  if (volatile) return { ...volatile }
  try { return clean(JSON.parse(globalThis.localStorage?.getItem(KEY) || 'null')) }
  catch { return { ...DEFAULT } }
}
export function writeRhythm(value) {
  const next = clean(value)
  try {
    globalThis.localStorage.setItem(KEY, JSON.stringify(next))
    volatile = undefined
  } catch { volatile = next }
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent(RHYTHM_EVENT,{detail:next}))
  return !volatile
}
