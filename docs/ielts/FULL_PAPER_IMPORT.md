# Full Paper Import — Cambridge 11–14 (local authorized, jobs F2/F3)

`src/features/ielts/fullExam/` adds an end-user importer that turns ONE locally
owned, legally obtained structured JSON file plus four local audio files into a
launchable unified full test for `ExamWorkspace` (Listening → Reading → Writing).

Files (all owned by F2/F3):

| File | Role |
| --- | --- |
| `fullExam/FullPaperImport.jsx` | Default-exported React component (Chinese UI), used as `FullPaperImport({ onSelect, resumeId })` from `FullExamHome`. Also named-exports `buildTemplateJson()`. |
| `fullExam/fullPaperImport.js` | Pure validation / id / manifest / IndexedDB logic (no React). |
| `fullExam/fullPaperImport.test.js` | Vitest suite over synthetic fixtures (23 tests). |
| `fullExam/fullPaperImport.css` | Compact collapsible UI styles (`.fpi` prefix). |

## Resume contract (F3)

- `conductor.loadSnapshot()` returns ONE state `{ version: 1, phase:
  'running' | 'finished', examId, stageIndex, data, ... }`.
- `FullExamHome` resumes **both** phases on reload: `running` reopens the exam
  (known sample directly, imported paper via `resumeId` to `FullPaperImport`);
  `finished` remounts `ExamRunner` for the same `examId`, which restores the
  snapshot and shows the results page — never a new attempt.
- An unresolvable `examId` (imported paper not currently stored) is surfaced as
  an explicit recoverable-selection prompt with the exact id; there is no
  fallback to any other paper.
- After 返回选卷 from results, the home does not re-run the snapshot lookup
  (mount-only effect), so there is no auto-loop; the next start clears the
  snapshot and begins cleanly.

## Audio URL lifetime (F3)

Blob URLs created by `loadImportedPaper` belong to the exam session once handed
off via `onSelect`. `FullPaperImport` never revokes on unmount — audio may still
be playing; revocation stays with explicit replacement flows only.

## Usage contract

- `onSelect(exam)` is called with a canonical exam object (`exam.reading.passages`
  with `part:1..3`, `exam.listening.parts` with `part:1..4` and per-part
  `audioUrl` blob URLs, `exam.writing.task1`/`task2`, `exam.audioManifest`).
- `resumeId`: on mount the component looks up the imported paper by **exact**
  `exam.id` and reopens it. A missing id shows an explicit error — there is no
  silent fallback to another paper.

## Input format

Single structured JSON matching the `c14t1Sample.js` shape, plus `book` (11–14)
and `test` (1–4):

- `listening.parts`: exactly 4 parts (`part: 1..4`), 10 questions each,
  numbered **1..40 continuously** across parts.
- `reading.passages`: exactly 3 passages, questions totaling exactly 40,
  numbered 1..40 continuously (e.g. 13/13/14).
- `writing.task1` + `writing.task2`, both with non-empty prompts **and
  non-null, unique `id`s** (W1 ≠ W2, and no clash with question ids).
- Question types supported: `gap`, `mcq`, `mcq-multi`, `matching`, `tfng`,
  `ynng`. Every question needs a non-empty prompt, a valid key for its type, a
  unique non-empty `id` across the whole paper, and (for `mcq`/`mcq-multi`/
  `matching`) at least two non-empty `options`.
- `durationMinutes` (optional): if present, `reading` and `writing` must be
  exactly **60** — custom short durations (e.g. 1 minute) are strictly rejected
  on imported papers; `listening`, when present, must be a positive number.
- Optional SVG visuals (`listening.parts[].diagramSvg`,
  `writing.task1.chartSvg`) must be fully self-contained: no external URLs, no
  scripts, no event handlers, no `javascript:`/`url()` references. The SVG
  `xmlns` namespace declaration is allowed.
- **Audio**: four local files named with `L1`, `L2`, `L3`, `L4` fragments
  (e.g. `c14t1-L2.m4a`); extensions `mp3` / `m4a` / `wav`. Each file is
  actually decoded (Web Audio `decodeAudioData`) at import time; corrupt or
  mislabeled files fail with an actionable message naming the file.

The "下载模板 JSON（原创模板 · 非真题）" button exports `buildTemplateJson()`:
the original synthetic `C14_T1_SAMPLE_EXAM` plus a Chinese `readme`, a
`requiredAudioFiles: ['L1','L2','L3','L4']` list and a standard
`durationMinutes`. The template passes the current `validateStructuredJson`
gates and shows the 4 listening parts L1–L4. It is an original template, not
real Cambridge content, and must be replaced field by field. All import UI
labels and error messages are concise Chinese; 本地导入 and the template/example
download stay separate.

## Validation & persistence guarantees

- All structural checks run **before** anything is persisted; errors are
  collected and shown as a concise Chinese list with concrete fixes (which
  part, which question number, what is missing).
- `exam.id` is `fp-c{book}-t{test}-{16-hex FNV-1a digest}` over the question
  content — immutable per content. Re-importing identical content dedupes: the
  existing record is kept, never overwritten.
- Metadata **and** audio Blobs are written in one IndexedDB transaction
  (`irl-fullpaper-import` / store `exams`). Audio never touches localStorage.
- On load, blob URLs are created per part (`listening.parts[].audioUrl`).
  URLs are revoked only when superseded/revoked explicitly
  (`revokeExamAudioUrls`); a handed-off exam session keeps its URLs.
- `audioManifest` ships `reviewSeconds: 120` and `parts: [{part, file,
  durationSec, cues: []}]` (cues left empty because imported recordings carry
  no verified cue timeline).
- `exam.isSyntheticSample` is `false` for imports; the template itself remains
  the sample. No official-quality or provenance claims are made anywhere; the
  importer performs no PDF parsing and no network access.

## Scope notes

- The existing `cambridge/localImporter.js` per-section importer is untouched;
  `FullPaperImport` is additive and does not modify `FullExamHome.jsx` or any
  other file outside the F2 ownership list.
- Test evidence: `npx vitest run src/features/ielts/fullExam/fullPaperImport.test.js src/features/ielts/fullExam/FullExamHome.test.jsx`
  → 33 passed (23 + 10); ESLint clean on all owned files.
