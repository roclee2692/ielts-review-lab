import { describe, test, expect, beforeEach, vi } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import StudyText, { StudyLexicon } from './StudyText.jsx'

const GLOSSARY = {
  harbour: ['港口', 'ˈhɑːbə', 2],
  sustainable: ['可持续的', 'səˈsteɪnəbl', 2],
  cat: ['猫', 'kæt', 1],
}
const TEXT = 'The sustainable harbour welcomed a cat.'

beforeEach(() => { cleanup(); localStorage.clear() })

describe('StudyText', () => {
  test('click glossed word (plural/case tolerant) shows Chinese + IPA + favorite/known controls, stops propagation', () => {
    const onParent = vi.fn()
    render(<div onClick={onParent}><StudyText text="Sustainable HARBOURS welcomed cats." glossary={GLOSSARY} markWords /></div>)
    fireEvent.click(screen.getByText(/HARBOURS/))
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByRole('dialog').textContent).toContain('港口')
    expect(screen.getByRole('dialog').textContent).toContain('ˈhɑːbə')
    expect(onParent).not.toHaveBeenCalled()
  })

  test('hover shows tooltip without click; markWords dots only band>=2', () => {
    render(<StudyText text={TEXT} glossary={GLOSSARY} markWords />)
    const harbour = document.querySelector('[data-study-word="harbour"]')
    const cat = document.querySelector('[data-study-word="cat"]')
    expect(harbour.className).toContain('is-marked')
    expect(cat.className).not.toContain('is-marked')
    fireEvent.mouseOver(cat)
    expect(screen.getByRole('dialog').textContent).toContain('猫')
  })

  test('markWords=false renders no dotted marks', () => {
    render(<StudyText text={TEXT} glossary={GLOSSARY} />)
    expect(document.querySelector('[data-study-word="harbour"]').className).not.toContain('is-marked')
  })

  test('favorite persists and known removes dotted mark; Escape closes', () => {
    render(<StudyText text={TEXT} glossary={GLOSSARY} markWords />)
    fireEvent.click(document.querySelector('[data-study-word="sustainable"]'))
    fireEvent.click(screen.getByRole('button', { name: /收藏/ }))
    fireEvent.click(screen.getByRole('button', { name: /^已认识/ }))
    expect(document.querySelector('[data-study-word="sustainable"]').className).toContain('is-known')
    expect(document.querySelector('[data-study-word="sustainable"]').className).not.toContain('is-marked')
    expect(JSON.parse(localStorage.getItem('irl-ielts-vocabulary')).reading.favorites).toContain('sustainable')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('focusText highlights robustly across case/punctuation', () => {
    render(<StudyText text="The Sustainable, HARBOUR lights guided ships." glossary={GLOSSARY} markWords focusText="sustainable harbour" />)
    const marks = [...document.querySelectorAll('mark')].map(m => m.textContent)
    expect(marks.join(' ').toLowerCase()).toContain('sustainable')
    expect(marks.join(' ').toLowerCase()).toContain('harbour')
  })

  test('drag selection (pointer move) does not pin tooltip', () => {
    render(<StudyText text={TEXT} glossary={GLOSSARY} />)
    const el = document.querySelector('[data-study-word="harbour"]')
    fireEvent.pointerDown(el, { clientX: 10, clientY: 10 })
    fireEvent.click(el, { clientX: 120, clientY: 12 })
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  test('no glossary: plain text, no tooltip targets', () => {
    render(<StudyText text="plain synthetic sentence here" glossary={{}} />)
    expect(document.querySelectorAll('[data-study-word]').length).toBe(0)
  })
})

describe('StudyLexicon', () => {
  test('lists recently saved words, toggles known partially, removes favorite', () => {
    localStorage.setItem('irl-ielts-vocabulary', JSON.stringify({
      reading: { version: 2, favorites: ['sustainable'], autoQueued: [], paused: {}, marks: {}, items: { sustainable: { w: 'sustainable', zh: '可持续的', ipa: 'səˈsteɪnəbl' } }, history: {} },
    }))
    render(<StudyLexicon glossary={GLOSSARY} />)
    expect(screen.getByText('sustainable')).toBeTruthy()
    expect(screen.getByText('可持续的')).toBeTruthy()
    const checkbox = screen.getByRole('checkbox', { name: /已认识 sustainable/ })
    fireEvent.click(checkbox)
    expect(JSON.parse(localStorage.getItem('irl-ielts-vocabulary')).reading.marks.sustainable.level).toBe('known')
    fireEvent.click(screen.getByRole('button', { name: /移除收藏 sustainable/ }))
    expect(screen.queryByText('sustainable')).toBeNull()
  })
  test('empty state is accessible', () => {
    render(<StudyLexicon glossary={GLOSSARY} />)
    expect(screen.getByLabelText('生词本')).toBeTruthy()
    expect(screen.getByText(/尚未收藏/)).toBeTruthy()
  })
})

describe('StudyText exam annotations', () => {
  test('anchors exact repeated occurrence, keeps focus/gloss independent and opens compact note', () => {
    const text = 'The harbour rests. The harbour works.'
    const secondHarbour = text.lastIndexOf('harbour')
    const rests = text.indexOf('rests')
    render(
      <StudyText
        text={text}
        glossary={GLOSSARY}
        markWords
        focusText="harbour works"
        annotations={[
          { kind: 'mark', key: 'm-rests', start: rests, end: rests + 5, color: '#fde68a' },
          { kind: 'mark', key: 'm-second', start: secondHarbour, end: secondHarbour + 7, color: '#bfdbfe' },
          { kind: 'note', key: 'n-1', start: secondHarbour, end: text.length, note: '重点比较第二处港口' },
        ]}
      />,
    )
    const root = document.querySelector('.studytext')
    // No layout-bearing text is injected by annotations/note button.
    expect(root.textContent).toBe(text)

    const words = [...root.querySelectorAll('[data-study-word="harbour"]')]
    expect(words).toHaveLength(2)
    expect(words[0].closest('[data-study-annot]')).toBeNull()
    expect(words[1].closest('[data-study-annot="mark"]')).toBeTruthy()
    // Gloss dotted underline class stays intact on annotated word.
    expect(words[1].className).toContain('is-marked')

    const markWraps = [...root.querySelectorAll('[data-study-annot="mark"]')]
    const restsMark = markWraps.find((el) => el.textContent === 'rests')
    const secondMark = markWraps.find((el) => el.textContent === 'harbour')
    expect(restsMark.className).toContain('is-mark')
    expect(restsMark.className).not.toContain('is-focus')
    expect(restsMark.style.getPropertyValue('--study-ann-color')).toBe('#fde68a')
    // Overlapping answer-focus slice keeps gold mark and gets an independent annotation underline.
    expect(secondMark.className).toContain('is-focus')
    const focusMarks = [...root.querySelectorAll('mark.studytext-focus[data-focus="1"]')]
    expect(focusMarks.map((m) => m.textContent).join('')).toBe('harbour works')
    expect(secondMark.querySelector('mark.studytext-focus[data-focus="1"]')).toBeTruthy()

    // Meaning lookups still work on annotated words.
    fireEvent.click(words[1])
    expect(screen.getByRole('dialog').textContent).toContain('港口')
    fireEvent.keyDown(document, { key: 'Escape' })

    const noteBtn = screen.getByRole('button', { name: '查看标注笔记' })
    fireEvent.click(noteBtn)
    expect(document.querySelector('.studytext-note-pop')?.textContent).toContain('重点比较第二处港口')
    fireEvent.keyDown(document, { key: 'Escape' })
    expect(document.querySelector('.studytext-note-pop')).toBeNull()
  })

  test('ignores invalid or out-of-range annotations', () => {
    render(
      <StudyText
        text={TEXT}
        glossary={GLOSSARY}
        annotations={[
          { kind: 'mark', key: 'bad-range', start: 999, end: 1005, color: '#fde68a' },
          { kind: 'mark', key: 'bad-color', start: 0, end: 3, color: 'red' },
          { kind: 'unknown', key: 'bad-kind', start: 0, end: 3, color: '#fde68a' },
        ]}
      />,
    )
    expect(document.querySelector('[data-study-annot]')).toBeNull()
    expect(document.querySelector('.studytext-note-btn')).toBeNull()
  })
})
