// 机考模考判分：客观题按正确答案键判分（含 “/” 分隔的可接受替选答案），
// 写作只做词数与完成度证据记录，不做 AI 自动点评（点评提示词由用户手动复制）。

// 题型名归一化：样卷 6 型（gap/matching/mcq/mcq-multi/tfng/ynng）保持原样；
// 常见变体名（来自导入器/旧卷）归一到同一判分路径，未列出的一律按原文匹配判分。
const TYPE_ALIASES = {
  heading: 'matching-headings',
  headings: 'matching-headings',
  'matching-heading': 'matching-headings',
  'match-headings': 'matching-headings',
  'list-of-headings': 'matching-headings',
  information: 'matching-information',
  'which-paragraph': 'matching-information',
  'locate-information': 'matching-information',
  feature: 'matching-features',
  features: 'matching-features',
  people: 'matching-features',
  'matching-people': 'matching-features',
  ending: 'matching-endings',
  endings: 'matching-endings',
  'sentence-endings': 'matching-endings',
  'matching-sentence-endings': 'matching-endings',
  sentence: 'sentence-completion',
  'complete-sentences': 'sentence-completion',
  'short-answers': 'short-answer',
  shortanswer: 'short-answer',
  'short answer': 'short-answer',
  note: 'note-completion',
  notes: 'note-completion',
  'notes-completion': 'note-completion',
  flowchart: 'flow-chart',
  'flow chart': 'flow-chart',
  'true-false-notgiven': 'tfng',
  'true-false-ng': 'tfng',
  'yes-no-notgiven': 'ynng',
  'yes-no-ng': 'ynng',
  'multiple-choice': 'mcq',
  'single-choice': 'mcq',
  'multiple-answers': 'mcq-multi',
  'multi-select': 'mcq-multi',
  multi: 'mcq-multi',
  'choose-two': 'mcq-multi',
}

export function normType(raw) {
  const s = String(raw ?? '').toLowerCase().trim()
  return TYPE_ALIASES[s] ?? s
}

export function normalizeText(value) {
  return String(value ?? '').trim().toLowerCase().replace(/\s+/g, ' ')
}

// 比较归一：仅把合法千分位中的逗号去掉（如 1,500 ≡ 1500、25,000,000 ≡ 25000000），
// 不做任何宽泛英文容错（不折叠单复数、不互换近义词、不忽略拼写差异）。
function normalizeForComparison(value) {
  return normalizeText(value).replace(
    /(?<![0-9,])\d{1,3}(?:,\d{3})+(?:\.\d+)?(?![0-9,])/g,
    (match) => match.replace(/,/g, ''),
  )
}

// 客观选项字母覆盖 A–Z（不止 A–E：matching/mcq 家族可扩展到更多选项）。
function lettersOf(value) {
  return String(value ?? '').toUpperCase().match(/[A-Z]/g) || []
}

function singleLetter(value) {
  const letters = lettersOf(value)
  return letters.length >= 1 ? letters[0] : ''
}

function sameLetterSet(picked, expected) {
  if (picked.length === 0 || expected.length === 0) return false
  const a = [...new Set(picked)].sort().join('')
  const b = [...new Set(expected)].sort().join('')
  return a === b
}

// 单题判定。question.key 约定：
// - gap/matching：'causeway'、'A'；多替选答案用 '12/twelve'、'BS8 4TL/BS84TL'
// - tfng/ynng：'TRUE' / 'FALSE' / 'NOT GIVEN' / 'YES' / 'NO'
// - mcq：'B'；mcq-multi：'B,D'（顺序不敏感）
export function isCorrectAnswer(question, rawAnswer) {
  if (rawAnswer == null || String(rawAnswer).trim() === '') return false
  const keys = String(question.key ?? '').split('/').map(part => part.trim()).filter(Boolean)
  if (keys.length === 0) return false
  const type = normType(question.type)
  if (type === 'tfng' || type === 'ynng') {
    const answer = String(rawAnswer).trim().toUpperCase()
    return keys.some(key => key.toUpperCase() === answer)
  }
  if (type === 'mcq') {
    const answer = singleLetter(rawAnswer)
    return answer !== '' && keys.some(key => singleLetter(key) === answer)
  }
  if (type === 'mcq-multi') {
    return sameLetterSet(lettersOf(rawAnswer), keys.flatMap(key => lettersOf(key)))
  }
  const answer = normalizeForComparison(rawAnswer)
  return answer !== '' && keys.some(key => normalizeForComparison(key) === answer)
}

// 词数统计：逗号千分位（1,000）与小数（3.5）算一个词；
// 连字符/撇号连接（state-of-the-art、don't）算一个词；
// 独立标点（—、…、"。"）不计入。
export function countWords(text) {
  const matches = String(text ?? '').match(/[A-Za-z0-9]+(?:['’.,-][A-Za-z0-9]+)*/g)
  return matches ? matches.length : 0
}

export function scoreSection(questions, answers) {
  const list = Array.isArray(questions) ? questions : []
  const items = list.map(question => {
    const answer = answers?.[question.id] ?? ''
    return {
      id: question.id,
      number: question.number,
      type: question.type,
      prompt: question.prompt,
      answer,
      key: question.key,
      answerGroup: typeof question.answerGroup === 'string' && question.answerGroup.trim() !== '' ? question.answerGroup.trim() : '',
      correct: isCorrectAnswer(question, answer),
      explanation: question.explanation || '',
    }
  })

  // answerGroup 镜像对：同一组内各题（常见为相邻两题）在各自答案集合内
  // 任意顺序作答都算对，每题 1 分，但同一答案不得重复得分。
  // 用二部图最大匹配实现：左部为作答槽位，右部为组内各题的答案键（含 "/" 替选），
  // 左槽位的作答能匹配某右部键即连边；最大匹配保证一键至多被一题占用。
  const groups = new Map()
  items.forEach((item, index) => {
    if (!item.answerGroup) return
    if (!groups.has(item.answerGroup)) groups.set(item.answerGroup, [])
    groups.get(item.answerGroup).push(index)
  })

  for (const indices of groups.values()) {
    if (indices.length < 2) continue
    const adjacency = indices.map(itemIndex =>
      indices
        .map((expectedIndex, expectedPos) => (
          isCorrectAnswer(list[expectedIndex], items[itemIndex].answer) ? expectedPos : -1
        ))
        .filter(pos => pos !== -1),
    )
    const matchRightToLeft = new Array(indices.length).fill(-1)
    const matchLeftToRight = new Array(indices.length).fill(-1)

    const tryAssign = (leftPos, visited) => {
      for (const rightPos of adjacency[leftPos]) {
        if (visited[rightPos]) continue
        visited[rightPos] = true
        if (matchRightToLeft[rightPos] === -1 || tryAssign(matchRightToLeft[rightPos], visited)) {
          matchRightToLeft[rightPos] = leftPos
          matchLeftToRight[leftPos] = rightPos
          return true
        }
      }
      return false
    }

    indices.forEach((_, leftPos) => {
      tryAssign(leftPos, new Array(indices.length).fill(false))
    })

    indices.forEach((itemIndex, leftPos) => {
      items[itemIndex].correct = matchLeftToRight[leftPos] !== -1
    })
  }

  return {
    total: items.length,
    correct: items.filter(item => item.correct).length,
    items,
  }
}

// 写作证据：每篇任务的词数、最低词数与是否达标（含原文，供结果页与导出使用）。
export function writingEvidence(writing, answers) {
  const tasks = [writing?.task1, writing?.task2].filter(Boolean)
  return tasks.map(task => {
    const text = String(answers?.[task.id] ?? '')
    const words = countWords(text)
    return {
      id: task.id,
      taskNumber: task.taskNumber,
      title: task.title,
      prompt: task.prompt,
      text,
      words,
      minWords: task.minWords,
      met: words >= task.minWords,
    }
  })
}
