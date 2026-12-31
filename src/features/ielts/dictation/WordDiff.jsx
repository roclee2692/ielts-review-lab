import { diffParts } from './core.js'

function DiffPart({ text, changed }) {
  if (!text) return null
  return changed
    ? <mark className="dlab-diff-mark">{text}</mark>
    : <span className="dlab-diff-same">{text}</span>
}

export default function WordDiff({ word, typed, className = '', ariaLabel }) {
  const safeWord = String(word ?? '')
  const safeTyped = String(typed ?? '')
  const d = diffParts(safeWord, safeTyped)
  return (
    <span className={`dlab-diff${className ? ` ${className}` : ''}`} aria-label={ariaLabel || `正确拼写 ${safeWord}`}>
      <s className="dlab-diff-got">
        {safeTyped.trim()
          ? (
              <>
                <DiffPart text={d.left} />
                <DiffPart text={d.got} changed />
                <DiffPart text={d.right} />
              </>
            )
          : '（空）'}
      </s>
      <span className="dlab-diff-arrow" aria-hidden="true"> → </span>
      <strong className="dlab-diff-want">
        <DiffPart text={d.left} />
        <DiffPart text={d.want} changed />
        <DiffPart text={d.right} />
      </strong>
    </span>
  )
}
