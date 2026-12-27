/**
 * 完整模考 · 海岸与城市 —— 长版阅读（全原创合成，非剑桥真题）。
 *
 * 在 c14t1Sample.js 三篇原创学术阅读的基础上，为每篇追加四段全新内容（G–J），
 * 使三篇正文合计达到 2200–2600 英文词，模拟完整 IELTS Academic 阅读篇幅。
 *
 * 一致性保证：
 * - 原有 A–F 段、40 道题目、答案、定位段落与解析完全沿用 c14t1Sample.js，不做任何改动；
 * - 新增段落只提供真实连贯的延展情节与干扰信息，不覆盖任何既有题目的答案证据，
 *   也不改变 NOT GIVEN 题目的判断基础。
 * 全部内容为原创教学样板（isSyntheticSample 体系），不包含剑桥真题材料。
 */

import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'

const BASE_PASSAGES = C14_T1_SAMPLE_EXAM.reading.passages

const EXTRA_PARAGRAPHS = Object.freeze({
  R1: [
    'G   Restored mills have also become outdoor classrooms. Each spring, secondary-school groups spend a week at Eling Creek measuring flow with graduated buckets and hand-held timers, then plotting their own discharge curves on graph paper. Teachers report that the slow, visible mechanics of a water wheel make abstract ideas about energy conversion tangible in a way that classroom diagrams rarely achieve. Several former millers families now volunteer as guides, passing on trade vocabulary — terms for gear teeth, pond levels and grain grades — that survives nowhere else in print.',
    'H   Caring for the wooden machinery itself demands patience. Replacement wheel paddles cannot simply be bought; conservation teams must season green oak for two full years before it is stable enough to hold its shape in permanently damp air. Joints are cut by hand so that neighbouring planks can be swapped individually when rot appears, rather than dismantling an entire wheel. Even the iron fastenings follow historical practice: they are deliberately left slightly loose, allowing timber to swell after heavy rain without splitting along the grain.',
    'I   The villages surrounding working mills have noticed an economic ripple. Weekend visitors who come to watch the grinding demonstrations linger in craft workshops, farm shops and tea rooms nearby, and one parish council credits its reopened post office to the extra footfall. Local historians caution against overstating the sums involved, yet the pattern is consistent: heritage milling rarely makes anyone wealthy, but it reliably keeps small coastal businesses open through the shoulder seasons when beach tourism fades. The café adjoining the mill grounds now employs weekend staff year-round, a modest but welcome steadiness for a village of barely four hundred residents.',
    'J   Preservation has meanwhile gone digital. Survey teams have laser-scanned every accessible chamber of four restored complexes, producing millimetre-accurate three-dimensional models that reveal hidden distortions in walls long assumed to be straight. Archivists are pairing these scans with oral-history recordings from the last generation who worked the machinery, creating a reference package that future restorers can consult before touching a single stone. The first complete model was publicly released last autumn and has already been downloaded by engineering faculties on three continents.',
  ].join('\n\n'),
  R2: [
    'G   Where fog harvesting has taken root, day-to-day management usually rests with a village water committee. Members keep a simple logbook of litres collected, rotate the unglamorous chore of rinsing collectors, and send monthly samples to a regional laboratory for basic quality screening. In several Andean settlements these committees evolved out of existing irrigation associations, so the habit of shared record-keeping already existed. Researchers observing the scheme note that communities with an active committee detect and fix small faults within days, while villages without one may wait a full season for a visiting technician to pass through.',
    'H   Farmers have quietly become the technology keenest adopters. Captured fog water is rarely plentiful enough for staple crops, but it suits delicate nursery work: seedlings of quinoa, olives and native algarrobo trees tolerate sparse, cool irrigation, and a single modest collector array can sustain several thousand planting tubes through the driest months. Reforestation projects in the Chilean foothills now raise their stock this way, avoiding the cost of trucking water up rutted mountain tracks, and a few vineyard owners have begun experimenting with fog-fed windbreak hedges.',
    'I   Scientific collaboration around the technique has grown unusually open. Research groups across three continents now publish their monthly capture figures in a shared online registry, using a common reporting template so that results from Morocco, Chile and Oman can be compared directly. The registry has exposed an awkward truth as well as useful patterns: early published claims sometimes relied on unusually favourable sites, and the median real-world yield is roughly half what enthusiastic conference presentations once implied. Contributors argue that this honesty is accelerating better siting decisions.',
    'J   Fog science is also seeping into schoolrooms. A regional education office has distributed classroom kits containing miniature mesh frames, so pupils can mist the surfaces with a spray bottle and weigh the runoff on kitchen scales. The exercise doubles as practice in controlling variables, since students must keep nozzle distance and spray duration identical between trials. Teachers in desert towns say the lesson carries a message beyond physics: children who watched their own experiment yield a tablespoon of water began asking sharper questions about where their household water actually came from. One head teacher credited the kits with a measurable rise in girls volunteering for the regional science fair.',
  ].join('\n\n'),
  R3: [
    'G   Inside news organisations, the analytics era has quietly created a new role: the audience editor. These staff sit between the data dashboards and the reporters, translating raw engagement figures into morning story meetings. Veteran journalists initially resented the position, suspecting it would press them toward safe, crowd-pleasing topics. In practice, several audience editors interviewed for this article describe their most valuable work as defensive, flagging when a genuinely important investigation is being strangled by an unfashionable headline and persuading the desk to reframe it rather than bury it.',
    'H   Trust has become the newest quantity under measurement. A cluster of publishers now print a corrections box beside prominent articles, log every amendment publicly, and even annotate exactly what was changed and why. Early internal reviews suggest the practice costs little and occasionally wins back readers who had drifted away after an error. Some editors remain uneasy, admitting privately that visible mea culpas feel risky, yet the publishers doing it report no measurable loss of authority — and, in a handful of cases, letters of appreciation from readers who had never contacted the paper before.',
    'I   Multilingual editions complicate the picture further. A story that thrives in one language market may fall flat when translated, because idiom, local relevance and even reading habits differ sharply between audiences. Analytics teams that pool all languages into a single global ranking risk quietly punishing the smaller-language desks, whose audiences are loyal but modest in number. A few international publishers now weight each language edition separately, an adjustment that smaller bureaux describe as the single fairest change made to how their work is judged in a decade.',
    'J   Funding structures shape the numbers as much as any dashboard. Philanthropically supported outlets, which must justify grants rather than chase advertising, often fix their attention on depth-of-engagement and policy citations instead of raw traffic; one nonprofit described deliberately deleting page-view targets from its newsroom software. Advertising-funded competitors enjoy no such freedom, which helps explain why identical stories can be treated so differently across the industry. Media economists observing this split argue that who pays for the journalism quietly determines which numbers anybody bothers to look at.',
  ].join('\n\n'),
})

export const LONG_READING_PASSAGES = Object.freeze(
  BASE_PASSAGES.map((base) =>
    Object.freeze({
      ...base,
      passage: `${base.passage}\n\n${EXTRA_PARAGRAPHS[base.section]}`,
    }),
  ),
)
