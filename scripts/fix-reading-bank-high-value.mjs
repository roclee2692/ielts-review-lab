// Curated P1-2 quality pass for HIGH-VALUE words (AWL + top frequency <= 3000) ONLY:
// - Resolves all 7 high-value `example-duplicate` entries (5 shared sentences)
// - Adds natural IELTS-register examples (+ Chinese gloss) for the 17 high-value
//   entries that lacked examples (15 AWL + 2 rank<=4500)
// Does NOT touch audit rules, thresholds, valid entries, or any of the 6,174 `needs-review` records.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { auditReadingBank } from '../src/features/ielts/domain/bankAudit.js'

const DATA_DIR = join(process.cwd(), 'src/features/ielts/data')
const BANK_PATH = join(DATA_DIR, 'readingBank.json')
const ROOTS_PATH = join(DATA_DIR, 'wordRoots.json')

const bank = JSON.parse(readFileSync(BANK_PATH, 'utf8'))
const roots = JSON.parse(readFileSync(ROOTS_PATH, 'utf8'))
const byW = new Map(bank.map(e => [e.w.toLowerCase(), e]))

const DUPLICATE_FIXES = [
  ['assessed', 0, {
    e: 'The damage to the coastal bridge was carefully assessed before traffic was allowed to resume.',
    z: '在恢复通车前，技术人员对沿海大桥的受损情况进行了仔细评估。',
  }],
  ['water', 1, {
    e: 'Clean drinking water should be treated as a basic public priority rather than a commercial luxury.',
    z: '清洁饮用水应被视为基本的公共优先事项，而非商业奢侈品。',
  }],
  ['raw', 1, {
    e: 'Many manufacturers rely heavily on raw materials imported from overseas suppliers each quarter.',
    z: '许多制造商每季度都高度依赖从海外供应商进口的原材料。',
  }],
  ['index', 0, {
    e: 'Economists regularly consult the consumer price index to track long-term changes in living costs.',
    z: '经济学家定期参考消费者价格指数，以追踪生活成本的长期变化。',
  }],
  ['dinosaur', 0, {
    e: 'School groups crowded around the dinosaur fossil display on the ground floor of the gallery.',
    z: '学生团体聚集在展厅一层的恐龙化石展区周围。',
  }],
  ['skeleton', 0, {
    e: 'Archaeologists uncovered a nearly complete skeleton beneath the floor of the Roman courtyard.',
    z: '考古学家在罗马庭院地板下发现了一具几乎完整的骨架。',
  }],
]

const MISSING_EXAMPLES = {
  abortion: {
    e: 'Debates over abortion law often balance personal autonomy against ethical and medical concerns.',
    z: '关于堕胎立法的争论通常需要在个人自主权与伦理及医疗考量之间取得平衡。',
  },
  administrate: {
    e: 'A small independent committee was appointed to administrate the regional scholarship fund fairly.',
    z: '一个小型独立委员会被任命以公正地管理该地区的奖学金基金。',
  },
  append: {
    e: 'Researchers should append the full questionnaire and raw tables at the end of the report.',
    z: '研究人员应在报告末尾附上完整的问卷和原始数据表。',
  },
  automate: {
    e: 'Factories increasingly automate repetitive assembly tasks to reduce errors and improve output.',
    z: '工厂越来越多地将重复性装配任务自动化，以减少失误并提高产量。',
  },
  consequent: {
    e: 'Extended droughts and the consequent drop in harvests have pushed local food prices upward.',
    z: '持续干旱以及随之而来的收成下降推高了当地食品价格。',
  },
  convene: {
    e: 'Health ministers plan to convene next month to coordinate a response to rising air pollution.',
    z: '卫生部长们计划于下月召开会议，协调应对日益严重的空气污染。',
  },
  eventual: {
    e: 'Early investment in renewable grids reduces the eventual cost of phasing out fossil fuels.',
    z: '尽早投资可再生能源电网可降低逐步淘汰化石燃料的最终成本。',
  },
  implicate: {
    e: 'Recent findings implicate excessive screen time before bed in declining teenage sleep quality.',
    z: '近期研究显示，睡前过度使用屏幕与青少年睡眠质量下降有关。',
  },
  incorporate: {
    e: 'Modern primary curricula often incorporate practical digital literacy alongside core reading skills.',
    z: '现代小学课程通常在核心阅读技能之外融入实用的数字素养。',
  },
  invoke: {
    e: 'Courts may invoke emergency environmental powers when industrial waste threatens drinking supplies.',
    z: '当工业废料威胁饮用水供应时，法院可援引紧急环境权限。',
  },
  killer: {
    e: 'Airborne particulate pollution remains a silent killer in many rapidly industrialising cities.',
    z: '在许多快速工业化的城市中，空气颗粒物污染仍是隐形杀手。',
  },
  maximise: {
    e: 'Careful insulation allows households to maximise energy efficiency throughout the winter months.',
    z: '良好的保温措施使家庭能够在整个冬季最大限度地提高能源效率。',
  },
  minimise: {
    e: 'Clear labelling on packaging helps shoppers minimise household food waste every week.',
    z: '包装上的清晰标签有助于消费者每周尽量减少家庭食物浪费。',
  },
  predominant: {
    e: 'Private cars remain the predominant mode of commuting in suburbs with limited rail links.',
    z: '在铁路连接有限的郊区，私家车仍是主要的通勤方式。',
  },
  qualitative: {
    e: 'The team combined survey scores with qualitative interviews to capture residents’ concerns.',
    z: '研究团队将问卷分数与定性访谈相结合，以了解居民的担忧。',
  },
  suspend: {
    e: 'City officials decided to suspend outdoor construction while air quality remained hazardous.',
    z: '在空气质量处于危险水平期间，市政官员决定暂停户外施工。',
  },
  underlie: {
    e: 'Rising housing costs underlie many of the labour shortages reported in central districts.',
    z: '不断上涨的住房成本是中心城区劳动力短缺的深层原因之一。',
  },
}

let dupFixed = 0
for (const [word, idx, replacement] of DUPLICATE_FIXES) {
  const entry = byW.get(word)
  if (!entry || !Array.isArray(entry.ex) || !entry.ex[idx]) throw new Error(`Missing target ${word}[${idx}]`)
  entry.ex[idx] = replacement
  if (idx === 0 && entry.tat) delete entry.tat
  dupFixed += 1
}

let missingFilled = 0
for (const [word, ex] of Object.entries(MISSING_EXAMPLES)) {
  const entry = byW.get(word)
  if (!entry) throw new Error(`Missing word ${word}`)
  if (Array.isArray(entry.ex) && entry.ex.length > 0) continue
  entry.ex = [ex]
  missingFilled += 1
}

writeFileSync(BANK_PATH, JSON.stringify(bank), 'utf8')
const after = auditReadingBank(bank, roots)

const isHighVal = w => {
  const e = byW.get(String(w || '').toLowerCase())
  return e && (Boolean(e.awl) || (e.bnc > 0 && e.bnc <= 3000) || (e.frq > 0 && e.frq <= 3000))
}
const hvDupLeft = after.issues.filter(i => i.rule === 'example-duplicate' && isHighVal(i.word))
const hvMissingLeft = after.issues.filter(i => i.rule === 'integrity' && i.status === 'confirmed' && isHighVal(i.word))
const newMissingHw = after.issues.filter(i => i.rule === 'example-missing-headword')
const newExLen = after.issues.filter(i => i.rule === 'example-length')

console.log(JSON.stringify({
  dupFixed,
  missingFilled,
  afterSummary: after.summary,
  hvDupLeft: hvDupLeft.map(i => i.word),
  hvMissingLeft: hvMissingLeft.map(i => i.word),
  newMissingHwCount: newMissingHw.length,
  newExLenCount: newExLen.length,
}, null, 2))
