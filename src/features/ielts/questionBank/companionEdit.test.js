import {it,expect} from 'vitest'
import {cleanTitle,parseTitleGroup,firstTitleLine,archiveRun,hasMeaningfulWork} from './companionEdit.js'

const SOLAR='Solar Garden Workshop 晴园工作坊'
const RIVER='River Lantern Festival 河灯庆典游行'
const MARKET='Market Stall Stories'
const HARBOR='Harbor Seal Survey'

it('cleans P/Task/number prefixes and tab-separated titles, preserving bilingual names',()=>{
  expect(cleanTitle('P1 '+SOLAR)).toBe(SOLAR)
  expect(cleanTitle('P2\t'+RIVER)).toBe(RIVER)
  expect(cleanTitle('3. '+MARKET)).toBe(MARKET)
  expect(cleanTitle('Task 2 '+HARBOR)).toBe(HARBOR)
  expect(cleanTitle('  '+SOLAR+'  ')).toBe(SOLAR)
})

it('parses a plain 4-line group and rejects wrong counts',()=>{
  expect(parseTitleGroup([SOLAR,RIVER,MARKET,HARBOR].join('\n'),4)).toEqual({ok:true,titles:[SOLAR,RIVER,MARKET,HARBOR]})
  const bad=parseTitleGroup([SOLAR,RIVER].join('\n'),4)
  expect(bad.ok).toBe(false)
  expect(bad.error).toContain('恰好 4 条')
  expect(parseTitleGroup('   ',3).ok).toBe(false)
})

it('parses prefixed/tab-separated lines and single-line tab fields',()=>{
  const text='P1 '+SOLAR+'\nP2\t'+RIVER+'\n3. '+MARKET
  expect(parseTitleGroup(text,3)).toEqual({ok:true,titles:[SOLAR,RIVER,MARKET]})
  expect(parseTitleGroup([SOLAR,RIVER,HARBOR].join('\t'),3).titles).toEqual([SOLAR,RIVER,HARBOR])
})

it('firstTitleLine takes only the first cleaned line',()=>{
  expect(firstTitleLine('P1 '+SOLAR+'\nP2 '+RIVER)).toBe(SOLAR)
  expect(firstTitleLine('P1\t'+SOLAR)).toBe(SOLAR)
  expect(firstTitleLine('')).toBe('')
})

it('archives deduped by attemptId and detects meaningful work',()=>{
  const entry={attemptId:'pair-a',names:[SOLAR]}
  const once=archiveRun([],entry)
  expect(archiveRun(once,entry)).toBe(once)
  expect(hasMeaningfulWork({names:['',''],times:[0,0]})).toBe(false)
  expect(hasMeaningfulWork({names:[SOLAR],times:[0,0]})).toBe(true)
  expect(hasMeaningfulWork({names:[''],notes:'x'})).toBe(true)
  expect(hasMeaningfulWork({names:[''],times:[5,0]})).toBe(true)
})
