import { act, renderHook, cleanup } from '@testing-library/react'
import { afterEach, beforeEach, it, expect, vi } from 'vitest'
import { useDictationLab } from './useDictationLab.js'
import { readRhythm, writeRhythm } from './rhythm.js'

let clips
const words = ['printers','articles','savings'].map(word => ({word,id:word}))
const advance = ms => act(() => vi.advanceTimersByTime(ms))
const finish = () => act(() => clips.at(-1).onend())
function begin(mode = 'practice') {
  const {result} = renderHook(() => useDictationLab({ autoStart:false }))
  act(() => result.current.startFromShelf(words, mode))
  return () => result.current
}
beforeEach(() => {
  vi.useFakeTimers()
  localStorage.clear()
  clips = []
  vi.stubGlobal('SpeechSynthesisUtterance', class {constructor(text){this.text=text}})
  vi.stubGlobal('speechSynthesis', {
    speak(u){ clips.push(u); u.onstart() }, cancel(){},
    getVoices:()=>[{lang:'en-US', name:'Alex', localService:true}],
    addEventListener(){},removeEventListener(){}
  })
})
afterEach(() => {
  cleanup()
  vi.clearAllTimers()
  vi.useRealTimers()
  vi.unstubAllGlobals()
  localStorage.clear()
})
it('defaults to one second, permits zero, recovers invalid options', () => {
  expect(readRhythm()).toEqual({delay:1000,replay:'wrong',meanings:true})
  writeRhythm({ delay:0, replay:'invalid', meanings:false })
  expect(readRhythm()).toEqual({delay:0,replay:'wrong',meanings:false})
})
it('keeps the answer and freezes time, including on the last word', () => {
  const lab=begin()
  for (const [i,entry] of words.entries()) {
    finish()
    advance(400)
    act(()=>lab().changeDraft(entry.word))
    const answered=lab().activeRound.items[i]
    expect(answered.answerMs).toBe(400)
    expect(answered.timerRunning).toBe(false)
    advance(999)
    expect(lab().activeRound.cursor).toBe(i)
    advance(1)
    expect(lab().activeRound.cursor).toBe(i+1)
  }
  expect(lab().activeRound.stage).toBe('settled')
  expect(clips.map(c=>c.text)).toEqual(words.map(e=>e.word))
})
it('does not interrupt first clip, start next timer, or double count a feedback replay',()=>{
  writeRhythm({delay:500,replay:'always'})
  const lab=begin()
  act(()=>lab().changeDraft('printers'))
  advance(900)
  expect(clips).toHaveLength(1)
  finish()
  expect(clips.map(x=>x.text)).toEqual(['printers','printers'])
  expect(lab().activeRound.cursor).toBe(0)
  finish()
  expect(lab().activeRound.cursor).toBe(1)
  expect(lab().activeRound.items[0].plays).toBe(1)
  expect(lab().activeRound.items[1].timerRunning).toBe(false)
})
it('runs wait and audio concurrently, ignores stale callbacks after skipping a dwell',()=>{
  writeRhythm({delay:1000,replay:'always'})
  const lab=begin()
  finish()
  act(()=>lab().changeDraft('printers'))
  advance(800)
  finish()
  advance(200)
  expect(lab().activeRound.cursor).toBe(1)
  finish()
  act(()=>lab().changeDraft('articles'))
  const prev=clips.at(-1)
  act(()=>lab().continueAfterWrong())
  act(()=>prev.onend())
  advance(1800)
  expect(lab().activeRound.cursor).toBe(2)
  expect(clips.map(c=>c.text)).toEqual(['printers','printers','articles','articles','savings'])
})
it('pauses a dwell, then respects precisely its remaining duration',()=>{
  const lab=begin()
  finish()
  act(()=>lab().changeDraft('printers'))
  advance(380)
  act(()=>lab().pauseForPreview())
  advance(4000)
  expect(lab().activeRound.cursor).toBe(0)
  act(()=>lab().resumeCurrent())
  advance(619)
  expect(lab().activeRound.cursor).toBe(0)
  advance(1)
  expect(lab().activeRound.cursor).toBe(1)
})
it('manual dwell keeps the original error after correction; replay off skips feedback audio',()=>{
  writeRhythm({delay:-1,replay:'off'})
  const lab=begin()
  finish()
  act(()=>lab().changeDraft('printes'))
  act(()=>lab().submitEnter())
  expect(clips).toHaveLength(1)
  act(()=>lab().changeDraft('printers'))
  advance(60000)
  expect(lab().activeRound.cursor).toBe(0)
  act(()=>lab().continueAfterWrong())
  expect(lab().activeRound.items[0]).toMatchObject({firstCorrect:false,firstAnswer:'printes',corrected:true})
})
it('test mode never pauses to give feedback or replays the solution',()=>{
  writeRhythm({delay:-1,replay:'always'})
  const lab=begin('test')
  finish()
  act(()=>lab().changeDraft('printers'))
  expect(lab().activeRound.cursor).toBe(0)
  act(()=>lab().submitEnter())
  expect(lab().activeRound.cursor).toBe(1)
  expect(clips).toHaveLength(2)
})
