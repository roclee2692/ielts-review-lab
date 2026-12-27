import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { HETERONYM_WORDS, auditReadingBank } from './bankAudit.js'

const makeEntry = (overrides = {}) => ({
  w: 'sample',
  atlas: 1,
  ipa: 'ˈsæmpəl',
  zh: '样本；示例',
  senses: [{ p: 'n.', z: '样本；示例', e: 'a small part' }],
  ex: [{ e: 'The researchers collected a representative sample from each region.', z: '研究者从各地区采集了样本。' }],
  ...overrides,
})

describe('HETERONYM_WORDS', () => {
  it('exports a clean ASCII English Set containing core heteronyms', () => {
    expect(HETERONYM_WORDS).toBeInstanceOf(Set)
    expect(HETERONYM_WORDS.size).toBeGreaterThan(100)
    for (const word of ['record', 'present', 'object', 'project', 'contract', 'content', 'minute', 'lead', 'live', 'wind', 'tear']) {
      expect(HETERONYM_WORDS.has(word)).toBe(true)
    }
    for (const word of HETERONYM_WORDS) {
      expect(word).toMatch(/^[a-z]+$/)
    }
  })
})

describe('auditReadingBank synthetic rules', () => {
  const opts = { expectedAwlCount: null }

  it('flags unlabeled US IPA only when non-atlas and ipaUs is absent', () => {
    const res = auditReadingBank([
      makeEntry({ w: 'alpha', atlas: undefined, ipa: 'ˈæɫfə', ipaUs: undefined }),
      makeEntry({ w: 'beta', atlas: 1, ipa: 'ˈbiːtə', ipaUs: undefined }),
      makeEntry({ w: 'gamma', atlas: undefined, ipa: 'ˈɡæmə', ipaUs: 'ˈɡæmə' }),
    ], [], opts)
    const hits = res.issues.filter(i => i.rule === 'ipa-accent-unlabeled-us')
    expect(hits.map(h => h.word)).toEqual(['alpha'])
    expect(hits[0].status).toBe('confirmed')
    expect(res.usOnlyIpaWords).toEqual(['alpha'])
  })

  it('detects mixed UK/US symbols without flagging triphthongs like aɪə or oʊə', () => {
    const res = auditReadingBank([
      makeEntry({ w: 'badmix', ipa: 'ˈpɹɒdʒəʊkt' }),
      makeEntry({ w: 'coalition', ipa: 'ˌkoʊəˈɫɪʃən' }),
      makeEntry({ w: 'trial', ipa: 'ˈtɹaɪəɫ' }),
    ], [], opts)
    const hits = res.issues.filter(i => i.rule === 'ipa-accent-mixed')
    expect(hits.map(h => h.word)).toEqual(['badmix'])
    expect(hits[0].severity).toBe('high')
  })

  it('catches stray slashes, non-IPA chars, empty IPA, missing stress, and separates ASCII g', () => {
    const res = auditReadingBank([
      makeEntry({ w: 'slashy', ipa: 'bəʊ/; /baʊ' }),
      makeEntry({ w: 'legacy', ipa: "kәm'bʌstibl" }),
      makeEntry({ w: 'emptyipa', ipa: '   ' }),
      makeEntry({ w: 'unstressed', ipa: 'abakadabra' }),
      makeEntry({ w: 'asciig', ipa: 'ˈɡʊd gɑːd' }),
    ], [], opts)
    const fmt = res.issues.filter(i => i.rule === 'ipa-format-suspect')
    expect(fmt.some(i => i.word === 'slashy' && i.evidence.includes('stray slash'))).toBe(true)
    expect(fmt.some(i => i.word === 'legacy' && i.severity === 'high')).toBe(true)
    expect(fmt.some(i => i.word === 'emptyipa' && i.severity === 'high')).toBe(true)
    expect(fmt.some(i => i.word === 'unstressed' && i.evidence.includes('missing primary stress'))).toBe(true)
    const asciiG = res.issues.filter(i => i.rule === 'ipa-ascii-g')
    expect(asciiG).toHaveLength(1)
    expect(asciiG[0].word).toBe('asciig')
    expect(asciiG[0].severity).toBe('low')
  })

  it('flags multi-POS heteronyms with single IPA and skips dual-IPA or single-POS entries', () => {
    const res = auditReadingBank([
      makeEntry({
        w: 'record',
        ipa: 'ˈrekɔːd',
        senses: [{ p: 'n.', z: '记录' }, { p: 'v.', z: '录制' }],
        ex: [{ e: 'The team decided to record every interview for later review.' }],
      }),
      makeEntry({
        w: 'present',
        ipa: 'ˈprezənt/; /prɪˈzent',
        senses: [{ p: 'n.', z: '礼物' }, { p: 'v.', z: '呈现' }],
      }),
      makeEntry({
        w: 'permit',
        ipa: 'ˈpɜːmɪt',
        senses: [{ p: 'n.', z: '许可证' }],
      }),
    ], [], opts)
    const hits = res.issues.filter(i => i.rule === 'heteronym-single-ipa')
    expect(hits.map(h => h.word)).toEqual(['record'])
    expect(hits[0].status).toBe('needs-review')
    expect(hits[0].evidence).toContain('ex[0] hint=v?')
  })

  it('checks missing headword, sentence length, informal Tatoeba examples, and duplicates', () => {
    const shared = 'Scientists observed the rare marine species in shallow water.'
    const res = auditReadingBank([
      makeEntry({
        w: 'orbit',
        ex: [
          { e: 'The planet completed a full revolution around the distant star.' },
          { e: 'Orbit works.' },
        ],
      }),
      makeEntry({
        w: 'planet',
        forms: 's:planets',
        tat: 1,
        ex: [{ e: "I don't think Tom saw that planet yesterday!" }],
      }),
      makeEntry({
        w: 'marine',
        ex: [{ e: shared }],
      }),
      makeEntry({
        w: 'species',
        ex: [{ e: shared }],
      }),
    ], [], opts)
    expect(res.issues.filter(i => i.rule === 'example-missing-headword').map(i => i.word)).toEqual(['orbit'])
    expect(res.issues.filter(i => i.rule === 'example-length').map(i => i.word)).toEqual(['orbit'])
    expect(res.issues.filter(i => i.rule === 'example-tatoeba-informal').map(i => i.word)).toEqual(['planet'])
    expect(res.issues.filter(i => i.rule === 'example-duplicate').map(i => i.word).sort()).toEqual(['marine', 'species'])
  })

  it('detects synonym sense/POS mismatch, multi-word, and rare synonyms', () => {
    const res = auditReadingBank([
      makeEntry({ w: 'alpha', zh: '快乐；愉悦', senses: [{ p: 'adj.', z: '快乐；愉悦' }], syn: ['stone', 'very glad', 'obscureword'] }),
      makeEntry({ w: 'stone', zh: '石头', senses: [{ p: 'n.', z: '石头' }], bnc: 1000 }),
      makeEntry({ w: 'obscureword', zh: '快乐', senses: [{ p: 'adj.', z: '快乐' }], bnc: 30000 }),
      makeEntry({ w: 'happy', zh: '高兴；快乐', senses: [{ p: 'adj.', z: '高兴；快乐' }], syn: ['alpha'], bnc: 500 }),
    ], [], opts)
    const hits = res.issues.filter(i => i.rule === 'synonym-sense-mismatch')
    expect(hits.some(i => i.word === 'alpha' && i.evidence.includes('zero CJK gloss overlap'))).toBe(true)
    expect(hits.some(i => i.word === 'alpha' && i.evidence.includes('multi-word synonym'))).toBe(true)
    expect(hits.some(i => i.word === 'alpha' && i.evidence.includes('rare synonym'))).toBe(true)
    expect(hits.some(i => i.word === 'happy')).toBe(false)
  })

  it('detects root formatting bugs and short-root mid-word coincidences', () => {
    const roots = [
      { r: '-ac', c: 'suffix', m: 'pertaining to', h: ['cardiac'], ex: ['cardiac'], f: 'The suffix -acattaches to bases.\r\n' + 'x'.repeat(200) },
      { r: 'an-', c: 'prefix', m: 'without', h: ['banana'], ex: ['banana'] },
      { r: 'empty', c: 'root', m: '', h: [] },
    ]
    const res = auditReadingBank([makeEntry()], roots, opts)
    const hits = res.issues.filter(i => i.rule === 'root-coincidence-suspect')
    expect(hits.some(i => i.word === '-ac' && i.evidence.includes('missing space / glued text'))).toBe(true)
    expect(hits.some(i => i.word === '-ac' && i.evidence.includes('raw line break'))).toBe(true)
    expect(hits.some(i => i.word === '-ac' && i.evidence.includes('truncated at'))).toBe(true)
    expect(hits.some(i => i.word === 'empty' && i.evidence.includes('missing or empty root meaning'))).toBe(true)
    expect(hits.some(i => i.word === 'an- -> banana' && i.status === 'needs-review')).toBe(true)
  })

  it('checks AWL count, sublist validity, and family prefix allowing derivational prefixes', () => {
    const res = auditReadingBank([
      makeEntry({ w: 'access', awl: 4, fam: ['inaccessible (adj.)'] }),
      makeEntry({ w: 'broken', awl: 12, fam: ['unrelated (n.)'] }),
    ], [], { expectedAwlCount: 570 })
    const hits = res.issues.filter(i => i.rule === 'awl-consistency')
    expect(hits.some(i => i.word === '*' && i.severity === 'high')).toBe(true)
    expect(hits.some(i => i.word === 'broken' && i.field === 'awl' && i.severity === 'high')).toBe(true)
    expect(hits.some(i => i.word === 'broken' && i.field === 'fam')).toBe(true)
    expect(hits.some(i => i.word === 'access' && i.field === 'fam')).toBe(false)
  })

  it('checks source-zh-conflict, pos-forms-conflict, cefr-frequency-mismatch, and integrity', () => {
    const res = auditReadingBank([
      makeEntry({
        w: ' Conflict ',
        zh: '苹果；水果 &amp;',
        senses: [{ p: 'n.', z: '香蕉' }, { p: 'n.', z: '西瓜' }],
        forms: 'p:conflicted/d:conflicted',
        cefr: 'A1',
        bnc: 25000,
      }),
      makeEntry({
        w: 'conflict',
        zh: '冲突；矛盾',
        senses: [{ p: 'n.', z: '冲突' }, { p: 'n.', z: '冲突' }],
        forms: '0:base/1:s',
        cefr: 'C2',
        frq: 400,
      }),
      makeEntry({
        w: 'chief',
        zh: '主要的；最高级别的；首领',
        senses: [{ p: 'adj.', z: '主要的；最高级别的' }, { p: 'n.', z: '首领' }],
      }),
      makeEntry({
        w: 'cages',
        zh: '笼子( cage的名词复数 )',
        senses: [{ p: 'n.', z: '笼子( cage的名词复数 )' }],
        ex: [],
      }),
    ], [], opts)
    expect(res.issues.some(i => i.rule === 'source-zh-conflict' && i.severity === 'high' && i.status === 'confirmed')).toBe(true)
    expect(res.issues.some(i => i.rule === 'source-zh-conflict' && i.evidence.includes('duplicate Chinese gloss'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'pos-forms-conflict' && i.evidence.includes('noun-only senses'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'pos-forms-conflict' && i.evidence.includes('0:base'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'cefr-frequency-mismatch' && i.evidence.includes('CEFR A1'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'cefr-frequency-mismatch' && i.evidence.includes('CEFR C2'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.evidence.includes('whitespace in headword'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.evidence.includes('non-lowercase headword'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.evidence.includes('duplicate headword'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.evidence.includes('HTML entity'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.word === 'cages' && i.evidence.includes('inflected-form description'))).toBe(true)
    expect(res.issues.some(i => i.rule === 'integrity' && i.word === 'chief' && i.evidence.includes('inflected-form description'))).toBe(false)
  })

  it('produces deterministic output ordering and IDs', () => {
    const sample = [
      makeEntry({ w: 'zeta', atlas: undefined, ipa: 'ˈzetə' }),
      makeEntry({ w: 'alpha', atlas: undefined, ipa: 'ˈæɫfə' }),
    ]
    const first = auditReadingBank(sample, [], opts)
    const second = auditReadingBank(sample, [], opts)
    expect(first.issues).toEqual(second.issues)
  })
})

describe('auditReadingBank real data smoke test', () => {
  it('audits readingBank.json and wordRoots.json in under 5s with expected invariants', () => {
    const dataDir = join(process.cwd(), 'src/features/ielts/data')
    const bank = JSON.parse(readFileSync(join(dataDir, 'readingBank.json'), 'utf8'))
    const roots = JSON.parse(readFileSync(join(dataDir, 'wordRoots.json'), 'utf8'))
    const t0 = performance.now()
    const res = auditReadingBank(bank, roots)
    const elapsed = performance.now() - t0

    expect(elapsed).toBeLessThan(5000)
    expect(res.summary.totalEntries).toBe(7452)
    expect(res.summary.totalRoots).toBe(611)
    expect(res.summary.awlCount).toBe(570)
    expect(res.summary.usOnlyIpaCount).toBe(1261)
    expect(res.summary.heteronymInBankCount).toBeGreaterThan(50)
    expect(res.summary.totalIssues).toBe(res.issues.length)
    expect(res.summary.byStatus.confirmed + res.summary.byStatus['needs-review']).toBe(res.issues.length)
    expect(res.summary.bySeverity.high + res.summary.bySeverity.medium + res.summary.bySeverity.low).toBe(res.issues.length)
    expect(res.issues.every(i => i.id && i.rule && i.severity && i.status && i.evidence)).toBe(true)
  })
})
