import { useEffect, useState } from 'react'
import { useIelts } from '../context/IeltsContext.jsx'
import { diffText } from './core.js'
import { WORD_BY_ID } from './data.js'
import { pastWrongs } from './uiHelpers.js'
import { SettingsLink } from '../components/ui.jsx'

function splitWord(word, parts) {
  const clean = String(word || '').toLowerCase().replace(/[^a-z]/g, '')
  if (Array.isArray(parts) && parts.length) {
    const joined = parts.join('').toLowerCase().replace(/[^a-z]/g, '')
    if (joined === clean) return parts.map(part => String(part))
  }
  if (clean.length <= 4) return [clean]
  const chunks = []
  let index = 0
  while (index < clean.length) {
    const size = clean.length - index > 5 ? Math.ceil((clean.length - index) / 2) : Math.min(3, clean.length - index)
    chunks.push(clean.slice(index, index + size))
    index += size
  }
  return chunks
}

/** Match simple prefixes/suffixes/roots from wordRoots.json against one word (offline hint). */
function rootHints(roots, word) {
  const clean = String(word || '').toLowerCase().replace(/[^a-z]/g, '')
  if (!clean || !roots) return []
  const hints = []
  for (const item of roots) {
    const keys = String(item.r || '').toLowerCase().split(/[,\s/]+/).map(key => key.replace(/^-+|-+$/g, '')).filter(key => key.length >= 3 && /^[a-z]+$/.test(key))
    for (const key of keys) {
      const kind = item.c === 'prefix' ? '前缀' : item.c === 'root' ? '词根' : '后缀'
      const hit = kind === '前缀' ? clean.startsWith(key) : kind === '后缀' ? clean.endsWith(key) && clean.length > key.length : clean.includes(key) && clean.length > key.length
      if (!hit) continue
      if (hints.some(existing => existing.r === item.r)) break
      hints.push({ r: item.r, kind, meaning: item.m, origin: item.o || '' })
      break
    }
    if (hints.length >= 2) break
  }
  return hints
}

export default function MnemonicPanel({ lab, item, onClose }) {
  const { settings, requestModel } = useIelts()
  const [roots, setRoots] = useState(null)
  const [ai, setAi] = useState({ busy: false, data: null, mock: false, error: '' })
  const entry = WORD_BY_ID[item.wordId] || {}
  const word = item.word || entry.word || item.wordId
  const parts = Array.isArray(item.parts) && item.parts.length ? item.parts : (entry.parts || [])
  const chunks = splitWord(word, parts)
  const wrongs = pastWrongs(lab.state.rounds, item.wordId, lab.activeRound?.id)
  const wrongNow = item.firstAnswer && String(item.firstAnswer).trim() && String(item.firstAnswer).trim().toLowerCase() !== String(word).toLowerCase() ? String(item.firstAnswer).trim() : ''
  const note = item.note || entry.note || ''
  const similar = entry.confusable || []
  const hints = rootHints(roots, word)

  useEffect(() => {
    let alive = true
    import('../data/wordRoots.json').then(mod => { if (alive) setRoots(mod.default) }).catch(() => { if (alive) setRoots([]) })
    return () => { alive = false }
  }, [])

  const askAi = async () => {
    setAi({ busy: true, data: null, mock: false, error: '' })
    try {
      const reply = await requestModel('ielts.spelling.mnemonic', {
        word,
        meaning: item.meaning || entry.meaning || '',
        wrong: wrongNow || wrongs.slice(-1)[0]?.text || '',
        parts: chunks.join('-'),
        strictness: settings.strictness,
      })
      if (!reply) setAi({ busy: false, data: null, mock: false, error: '' })
      else setAi({ busy: false, data: reply.data, mock: !!reply.meta.mock, error: '' })
    } catch (error) {
      setAi({ busy: false, data: null, mock: false, error: error.message || '请求失败' })
    }
  }

  return (
    <section className="mnemonic-panel" aria-label={`${word} 的拼写助记`}>
      <div className="mnemonic-head">
        <h4>拼写助记 · {word}</h4>
        <button type="button" className="mnemonic-close" onClick={onClose} aria-label="关闭助记">收起</button>
      </div>

      <div className="mnemonic-row">
        <span className="mnemonic-cap">音节 / 词块拆分</span>
        <div className="mnemonic-chips">
          {chunks.map((chunk, index) => <span key={`${chunk}-${index}`} className="mnemonic-chip">{chunk}</span>)}
        </div>
      </div>

      {(wrongNow || wrongs.length > 0) && (
        <div className="mnemonic-row">
          <span className="mnemonic-cap">对比你的错拼</span>
          <p className="mnemonic-compare">
            {wrongNow && <><s>{wrongNow}</s><span aria-hidden="true"> → </span></>}
            <strong>{word}</strong>
            {wrongNow && <span className="mnemonic-diff">差异：{diffText(String(word).toLowerCase(), wrongNow.toLowerCase())}</span>}
          </p>
          {wrongs.length > 0 && <p className="mnemonic-history">历史错拼：{wrongs.slice(-3).map(h => h.text).join('、')}</p>}
        </div>
      )}

      {(note || similar.length > 0) && (
        <div className="mnemonic-row">
          <span className="mnemonic-cap">记忆要点</span>
          {note && <p className="mnemonic-note">{note}</p>}
          {similar.length > 0 && <p className="mnemonic-note">易混词：{similar.map(id => WORD_BY_ID[id]?.word || id).join('、')}</p>}
        </div>
      )}

      <div className="mnemonic-row">
        <span className="mnemonic-cap">词根词缀提示</span>
        {hints.length > 0 ? (
          <ul className="mnemonic-roots">
            {hints.map(hint => <li key={hint.r}><b>{hint.r}</b>（{hint.kind}）{hint.origin ? ` · ${hint.origin}` : ''}：{hint.meaning}</li>)}
          </ul>
        ) : (
          <p className="mnemonic-note">{roots ? '词根词缀表里没有直接匹配，按上面的音节拆分记忆即可。' : '正在载入词根词缀表…'}</p>
        )}
      </div>

      <div className="mnemonic-ai">
        {settings.apiKey ? (
          <button type="button" className="dlab-btn subtle" onClick={askAi} disabled={ai.busy}>{ai.busy ? '生成中…' : '用 AI 生成助记'}</button>
        ) : (
          <p className="mnemonic-note">离线拆分与词根提示已可用；在设置里配置自己的模型 API 后可生成 AI 联想助记。<SettingsLink /></p>
        )}
        {ai.error && <p className="ctx-warning" role="alert">{ai.error}</p>}
        {ai.data && (
          <div className="mnemonic-ai-card">
            <div className="mnemonic-ai-head">
              <b>AI 助记</b>
              <span className={`mnemonic-badge${ai.mock ? ' mock' : ''}`}>{ai.mock ? '模拟反馈（未调用模型）' : '真实模型反馈'}</span>
            </div>
            {ai.data.breakdown?.length > 0 && <p><b>拆分：</b>{ai.data.breakdown.join(' · ')}</p>}
            {ai.data.mnemonic && <p><b>联想：</b>{ai.data.mnemonic}</p>}
            {ai.data.similar?.length > 0 && <p><b>易混：</b>{ai.data.similar.join('、')}</p>}
            {ai.data.example && <p><b>例句：</b>{ai.data.example}</p>}
            {ai.data.note && <p className="mnemonic-note">{ai.data.note}</p>}
          </div>
        )}
      </div>
    </section>
  )
}
