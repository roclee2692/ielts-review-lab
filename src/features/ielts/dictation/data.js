import listeningWords from '../data/listeningWords.json'
// IELTS Review Lab · 听写训练重设计：演示词库与训练语料。
// 词库只用于本地演示与练习；语音优先使用本机离线神经语音包，缺失时回退系统合成音，
// 不是真题原音，也不包含任何未授权录音。单词释义与助记均为原创整理。

export const DEFAULT_SETTINGS = {
  bankSize: 10,
  base: 10,
  perChar: 0.35,
  min: 7,
  max: 16,
  numberBase: 3,
  numberPerDigit: 1.2,
  slowRatio: 0.8,
  plannedReplays: 1,
  rate: 0.85,
  accent: 'en-US',
  randomAccent: false,
  shortcuts: true,
  nextStrategy: 'shrink',
  mixedNew: 3,
  mixedKnown: 3,
  dailyBudget: 20,
  contextBudget: 15,
  loopInterval: 2,
  followReps: 3,
}

export const WORDS = [
  { word: 'anniversary', meaning: '周年纪念日', parts: ['ANNIVERS', 'ARY'], note: '末尾是 ary，别写成 ery', confusable: ['ordinary'], band: 6.5 },
  { word: 'back', meaning: '背部；后面', parts: ['B', 'ACK'], note: '短元音 /æ/，不是 bake 的 /eɪ/', confusable: ['bake'] },
  { word: 'bake', meaning: '烘烤', parts: ['B', 'AKE'], note: 'a_e 发长音 /eɪ/，与 back 对比', confusable: ['back'] },
  { word: 'band', meaning: '乐队；带子', parts: ['B', 'AND'], note: '短元音 /æ/，与 bond 的 /ɒ/ 对比', confusable: ['bond'] },
  { word: 'bond', meaning: '纽带；债券', parts: ['B', 'OND'], note: '元音是 /ɒ/（美音常为 /ɑː/）', confusable: ['band'] },
  { word: 'bicycle', meaning: '自行车', parts: ['BI', 'CYCLE'], note: 'bi + cycle，中间两个 c 不要漏', confusable: [] },
  { word: 'ankle', meaning: '脚踝', parts: ['ANK', 'LE'], note: '开头是 /æŋ/，k 不单独发音', confusable: ['uncle'] },
  { word: 'uncle', meaning: '叔叔；舅舅', parts: ['UN', 'CLE'], note: '开头是 /ʌŋ/，与 ankle 对比', confusable: ['ankle'] },
  { word: 'ball', meaning: '球；舞会', parts: ['B', 'ALL'], note: '尾音 /l/ 要收住', confusable: ['bowl'] },
  { word: 'bowl', meaning: '碗', parts: ['B', 'OWL'], note: 'ow 在这里读 /əʊ/，不是 /aʊ/', confusable: ['ball'] },
  { word: 'though', meaning: '虽然；不过', parts: ['TH', 'OUGH'], note: '开头是 /ð/，gh 不发音', confusable: ['thought', 'through'] },
  { word: 'thought', meaning: '想法；think 的过去式', parts: ['TH', 'OUGHT'], note: '尾音 /t/ 要发出来，though 没有', confusable: ['though'] },
  { word: 'through', meaning: '穿过；通过', parts: ['THR', 'OUGH'], note: '开头是 /θr/，gh 不发音', confusable: ['though'] },
  { word: 'accommodation', meaning: '住宿；住处', parts: ['AC', 'COMMOD', 'ATION'], note: '双 c 双 m：a-cc-o-mm-odation', confusable: [] },
  { word: 'government', meaning: '政府', parts: ['GOVERN', 'MENT'], note: 'govern + ment，n 不要丢', confusable: [] },
  { word: 'environment', meaning: '环境', parts: ['EN', 'VIRON', 'MENT'], note: 'viron 中间是 o，不是 i', confusable: [] },
  { word: 'necessary', meaning: '必要的', parts: ['NE', 'CESS', 'ARY'], note: '一个 c，两个 s', confusable: [] },
  { word: 'definitely', meaning: '肯定地；确实', parts: ['DE', 'FINITE', 'LY'], note: 'finite 里有 e，不是 definately', confusable: [] },
  { word: 'restaurant', meaning: '餐馆', parts: ['REST', 'AUR', 'ANT'], note: '中间是 aur，不是 ar', confusable: [] },
  { word: 'Wednesday', meaning: '星期三', parts: ['WED', 'NES', 'DAY'], note: '第一个 d 不发音，但拼写要保留', confusable: [] },
  { word: 'February', meaning: '二月', parts: ['FEBR', 'UARY'], note: 'r 后面是 u：Feb-ru-ary', confusable: [] },
  { word: 'receipt', meaning: '收据', parts: ['RE', 'CEIPT'], note: 'e 后面接 i，结尾 pt；p 不发音', confusable: [] },
  { word: 'separate', meaning: '分开的；分开', parts: ['SEP', 'ARATE'], note: 'par 不是 per', confusable: [] },
  { word: 'recommend', meaning: '推荐；建议', parts: ['REC', 'OMM', 'END'], note: '一个 c，两个 m', confusable: [] },
  { word: 'foreign', meaning: '外国的；陌生的', parts: ['FORE', 'IGN'], note: 'g 不发音，拼写要保留', confusable: [] },
  { word: 'colleague', meaning: '同事', parts: ['COLL', 'EAGUE'], note: '双 l，结尾 eague', confusable: [] },
  { word: 'schedule', meaning: '日程；安排', parts: ['SCHED', 'ULE'], note: '英音常读 /ˈʃedjuːl/，美音常读 /ˈskedʒuːl/', confusable: [] },
  { word: 'available', meaning: '可用的；有空的', parts: ['AVAIL', 'ABLE'], note: 'avail + able，别漏掉第二个 a', confusable: [] },
  { word: 'questionnaire', meaning: '问卷', parts: ['QUE', 'STION', 'NAIRE'], note: '双 n，结尾 naire', confusable: [] },
  { word: 'pronunciation', meaning: '发音', parts: ['PRONUN', 'CIATION'], note: '不是 pronounciation，名词拼写里没有 o', confusable: [] },
  { word: 'library', meaning: '图书馆', parts: ['LIBR', 'ARY'], note: 'li-brar-y，中间两个 r', confusable: [] },
  { word: 'temperature', meaning: '温度；体温', parts: ['TEMPER', 'ATURE'], note: 'temper + ature，中间是 er', confusable: [] },
  { word: 'fourteen', meaning: '十四', parts: ['FOUR', 'TEEN'], note: '重音在 teen；与 forty 的结尾对比', confusable: ['forty'] },
  { word: 'forty', meaning: '四十', parts: ['FOR', 'TY'], note: '没有 u，结尾是 ty 不是 teen', confusable: ['fourteen'] },
  { word: 'twelve', meaning: '十二', parts: ['TWELVE'], note: 't-w-e-l-v-e，既有 w 也有 v', confusable: [] },
  { word: 'thirty', meaning: '三十', parts: ['THIR', 'TY'], note: 'thir + ty，没有 teen', confusable: ['thirteen'] },
  { word: 'thirteen', meaning: '十三', parts: ['THIR', 'TEEN'], note: '重音在 teen，与 thirty 对比', confusable: ['thirty'] },
  { word: 'address', meaning: '地址；演讲', parts: ['AD', 'DRESS'], note: '双 d 双 s：a-d-d-r-e-s-s', confusable: [] },
  { word: 'across', meaning: '穿过；在对面', parts: ['A', 'CROSS'], note: '双 s，中间是 o', confusable: [] },
  { word: 'quite', meaning: '相当；很', parts: ['QU', 'ITE'], note: '与 quiet 字母顺序相反', confusable: ['quiet'] },
  { word: 'quiet', meaning: '安静的', parts: ['QUI', 'ET'], note: 'qui + et，别写成 quite', confusable: ['quite'] },
  { word: 'reception', meaning: '前台；接待', parts: ['RECEP', 'TION'], note: 'recep + tion，中间没有 i', confusable: [] },
  { word: 'excursion', meaning: '远足；短途旅行', parts: ['EX', 'CUR', 'SION'], note: 'cur 里是 u，不是 er', confusable: [] },
  { word: 'itinerary', meaning: '行程；路线', parts: ['ITIN', 'ER', 'ARY'], note: 'itin 开头，结尾 erary', confusable: [] },
  { word: 'luggage', meaning: '行李', parts: ['LUGG', 'AGE'], note: '双 g，lug-gage', confusable: [] },
  { word: '0400 112 233', meaning: '电话号码（按位听写）', parts: ['0400', '112', '233'], note: '号码按位写；开头 0 不能漏，空格可省略', confusable: [], category: 'number' },
  { word: '0207 946 0018', meaning: '电话号码（按位听写）', parts: ['0207', '946', '0018'], note: '号码按位写；零读 zero 或 oh 都可能', confusable: [], category: 'number' },
]

const existing = new Set(WORDS.map(item => item.word.toLowerCase()))
for (const word of Object.keys(listeningWords)) {
  const id = word.trim().toLowerCase()
  if (!existing.has(id) && /^[a-z]+(?:[ '-][a-z]+)*$/.test(id)) {
    existing.add(id)
    WORDS.push({ word: word.trim(), meaning: '', parts: [], note: '', confusable: [] })
  }
}

export const WORD_BY_ID = Object.fromEntries(WORDS.map(w => [w.word.toLowerCase(), { ...w, id: w.word.toLowerCase() }]))

export const PAIRS = [
  { id: 'ankle-uncle', a: 'ankle', b: 'uncle', ipaA: '/ˈæŋkəl/', ipaB: '/ˈʌŋkəl/', note: '先比开头 /æ/ 与 /ʌ/，再听 /ŋ/ 后面接不接 /k/ 的过渡。' },
  { id: 'band-bond', a: 'band', b: 'bond', ipaA: '/bænd/', ipaB: '/bɒnd/（美 /bɑːnd/）', note: '部分口音里这两个元音会合并；若盲听无法区分，系统会提示改用句子语境。' },
  { id: 'ball-bowl', a: 'ball', b: 'bowl', ipaA: '/bɔːl/', ipaB: '/bəʊl/（美 /boʊl/）', note: '先比元音，再听结尾 /l/ 是否收住。' },
  { id: 'though-thought', a: 'though', b: 'thought', ipaA: '/ðəʊ/', ipaB: '/θɔːt/', note: '起音 /ð/ 与 /θ/，以及词尾有没有 /t/。' },
]

// 训练模拟句：由系统合成音朗读，明确标为 synthetic，不是真题原句。
export const SENTENCES = [
  { id: 's14', text: 'We booked fourteen rooms, but only twelve were needed.', blanks: ['fourteen', 'twelve'], tags: ['连读与辅音连接', '弱读与功能词弱化'], note: '两个数字都听出来了，还要听清最终需要的房间数是 twelve；第一个空写对也要继续听第二个。', synthetic: true },
  { id: 's-wed', text: 'The library is closed on Wednesday afternoon, so we will meet in the restaurant instead.', blanks: ['Wednesday', 'restaurant'], tags: ['词尾辅音', '重音与节奏'], note: 'Wednesday 的 d 不发音；restaurant 中间是弱读的 aur。', synthetic: true },
  { id: 's-acc', text: 'Accommodation near the campus is usually more expensive in September.', blanks: ['Accommodation', 'September'], tags: ['多音节长词', '弱读与功能词弱化'], note: '长词重音在第一个音节后的主重音位置，双 c 双 m 靠拼写印象补全。', synthetic: true },
  { id: 's-gov', text: 'The government has promised to improve the environment around the railway station.', blanks: ['government', 'environment'], tags: ['省音', '弱读与功能词弱化'], note: 'government 常被读成 gov-ment 的感觉，但拼写里的 n 不能丢。', synthetic: true },
  { id: 's-table', text: 'I would like to book a table for eight o clock, please.', blanks: ['table'], tags: ['连读与辅音连接', '爆破音弱化或不完全爆破'], note: 'book a table 的 /k/ 与 /ə/ 连读，table 的 /b/ 不要听丢。', synthetic: true },
  { id: 's-sep', text: 'She recommended a separate questionnaire for foreign colleagues.', blanks: ['separate', 'questionnaire'], tags: ['词尾辅音', '重音与节奏'], note: 'recommended、separate、questionnaire、foreign、colleagues 都在这一句里；先抓重读音节。', synthetic: true },
  { id: 's-gap', text: '', blanks: [], audioGap: true, tags: ['句音缺口'], note: '这个练习位尚未绑定你有权使用的录音和原文。没有合法句音时不自动合成冒充真题原音；导入自己的录音后再练。', synthetic: false },
]

export const CAUSES = ['听错了', '拼错了', '手滑', '句中漏听', '不确定', '音频可疑']

export const SCHEDULE_ACTIONS = [
  { id: 'today', label: '现在再练' },
  { id: 'tomorrow', label: '明天' },
  { id: 'plus3', label: '三天后' },
  { id: 'custom', label: '自定日期' },
  { id: 'pause', label: '暂停' },
  { id: 'remove', label: '移出并撤销' },
]
