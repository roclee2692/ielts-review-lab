/**
 * Cambridge 14 · Test 1 结构样板（100% 原创合成，非真题）。
 *
 * 声明：
 * - 本文件不包含任何剑桥大学出版社或雅思官方的受版权保护文本、题干、答案、图表或录音。
 * - 所有文章、听力脚本、40 道阅读题、40 道听力题、2 道写作题与 SVG 图表均为原创教学样板，
 *   仅用于按 IELTS Academic 真实结构跑通 Listening → Reading → Writing 全流程机考体验。
 * - 固定标记 `isSyntheticSample: true`, `tier: 'sample'`, `qualityStatus: 'sample'`, `audioGrade: 'C'`，
 *   严禁计入已核验真题套数或 A 级原声模考成绩。
 */

const LISTENING_PART2_MAP_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 380" width="640" height="380" role="img" aria-label="Northfen Wetland Reserve orientation map">
  <rect x="0" y="0" width="640" height="380" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2" />
  <text x="24" y="30" font-family="sans-serif" font-size="16" font-weight="700" fill="#0F172A">Northfen Wetland Reserve — Visitor Map (Original Sample)</text>
  <text x="580" y="32" font-family="sans-serif" font-size="13" font-weight="700" fill="#334155">N ↑</text>
  <rect x="24" y="48" width="592" height="308" fill="#FFFFFF" stroke="#94A3B8" stroke-width="1.5" />
  <!-- Reed Canal & North Pond -->
  <ellipse cx="470" cy="145" rx="95" ry="52" fill="#E0F2FE" stroke="#0284C7" stroke-width="1.5" />
  <text x="435" y="150" font-family="sans-serif" font-size="12" font-weight="600" fill="#0369A1">North Pond</text>
  <path d="M 320 48 L 320 356" stroke="#38BDF8" stroke-width="14" opacity="0.45" />
  <text x="330" y="295" font-family="sans-serif" font-size="11" fill="#0369A1">Reed Canal</text>
  <!-- Main Footpath & Bridge -->
  <path d="M 70 356 L 70 210 L 555 210" fill="none" stroke="#64748B" stroke-width="4" stroke-dasharray="7 5" />
  <rect x="305" y="198" width="30" height="24" fill="#FEF3C7" stroke="#B45309" stroke-width="1.5" />
  <text x="292" y="238" font-family="sans-serif" font-size="11" fill="#92400E">Timber Bridge</text>
  <!-- Visitor Entrance -->
  <rect x="42" y="330" width="112" height="26" fill="#F1F5F9" stroke="#334155" stroke-width="1.5" />
  <text x="56" y="347" font-family="sans-serif" font-size="11" font-weight="700" fill="#0F172A">Main Gate (Start)</text>
  <!-- Labeled Locations A - G -->
  <g font-family="sans-serif" font-size="12" font-weight="700" fill="#0F172A">
    <rect x="52" y="74" width="64" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="79" y="97">A</text>
    <rect x="165" y="74" width="76" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="198" y="97">B</text>
    <rect x="165" y="150" width="76" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="198" y="173">C</text>
    <rect x="165" y="250" width="76" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="198" y="273">D</text>
    <rect x="378" y="250" width="76" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="411" y="273">E</text>
    <rect x="515" y="250" width="76" height="36" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="548" y="273">F</text>
    <rect x="360" y="64" width="66" height="34" rx="4" fill="#F8FAFC" stroke="#0F172A" stroke-width="1.5" />
    <text x="388" y="86">G</text>
  </g>
</svg>`

const WRITING_TASK1_CHART_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 360" width="640" height="360" role="img" aria-label="Renewable electricity share in three coastal cities 2015 to 2025">
  <rect x="0" y="0" width="640" height="360" fill="#FFFFFF" stroke="#CBD5E1" stroke-width="2" />
  <text x="24" y="30" font-family="sans-serif" font-size="15" font-weight="700" fill="#0F172A">Share of Electricity from Renewable Sources (%), 2015–2025 (Original Sample)</text>
  <!-- Axes -->
  <line x1="72" y1="60" x2="72" y2="286" stroke="#334155" stroke-width="1.5" />
  <line x1="72" y1="286" x2="596" y2="286" stroke="#334155" stroke-width="1.5" />
  <!-- Horizontal Grid & Y labels (0 to 80%) -->
  <g font-family="sans-serif" font-size="11" fill="#475569">
    <line x1="72" y1="230" x2="596" y2="230" stroke="#E2E8F0" /><text x="36" y="234">20%</text>
    <line x1="72" y1="174" x2="596" y2="174" stroke="#E2E8F0" /><text x="36" y="178">40%</text>
    <line x1="72" y1="118" x2="596" y2="118" stroke="#E2E8F0" /><text x="36" y="122">60%</text>
    <line x1="72" y1="62" x2="596" y2="62" stroke="#E2E8F0" /><text x="36" y="66">80%</text>
    <text x="44" y="290">0%</text>
  </g>
  <!-- Group 1: Harbourton (2015: 22%, 2020: 41%, 2025: 68%) -->
  <rect x="112" y="224" width="32" height="62" fill="#94A3B8" /><text x="117" y="219" font-family="sans-serif" font-size="10" fill="#334155">22%</text>
  <rect x="148" y="171" width="32" height="115" fill="#0EA5E9" /><text x="153" y="166" font-family="sans-serif" font-size="10" fill="#0369A1">41%</text>
  <rect x="184" y="96" width="32" height="190" fill="#0F766E" /><text x="189" y="91" font-family="sans-serif" font-size="10" fill="#0F766E">68%</text>
  <text x="128" y="308" font-family="sans-serif" font-size="12" font-weight="600" fill="#0F172A">Harbourton</text>
  <!-- Group 2: Cliffbay (2015: 34%, 2020: 48%, 2025: 59%) -->
  <rect x="286" y="191" width="32" height="95" fill="#94A3B8" /><text x="291" y="186" font-family="sans-serif" font-size="10" fill="#334155">34%</text>
  <rect x="322" y="152" width="32" height="134" fill="#0EA5E9" /><text x="327" y="147" font-family="sans-serif" font-size="10" fill="#0369A1">48%</text>
  <rect x="358" y="121" width="32" height="165" fill="#0F766E" /><text x="363" y="116" font-family="sans-serif" font-size="10" fill="#0F766E">59%</text>
  <text x="316" y="308" font-family="sans-serif" font-size="12" font-weight="600" fill="#0F172A">Cliffbay</text>
  <!-- Group 3: Saltmarsh (2015: 14%, 2020: 29%, 2025: 54%) -->
  <rect x="460" y="247" width="32" height="39" fill="#94A3B8" /><text x="465" y="242" font-family="sans-serif" font-size="10" fill="#334155">14%</text>
  <rect x="496" y="205" width="32" height="81" fill="#0EA5E9" /><text x="501" y="200" font-family="sans-serif" font-size="10" fill="#0369A1">29%</text>
  <rect x="532" y="135" width="32" height="151" fill="#0F766E" /><text x="537" y="130" font-family="sans-serif" font-size="10" fill="#0F766E">54%</text>
  <text x="484" y="308" font-family="sans-serif" font-size="12" font-weight="600" fill="#0F172A">Saltmarsh</text>
  <!-- Legend -->
  <g font-family="sans-serif" font-size="11" fill="#334155">
    <rect x="195" y="328" width="14" height="10" fill="#94A3B8" /><text x="215" y="337">2015</text>
    <rect x="275" y="328" width="14" height="10" fill="#0EA5E9" /><text x="295" y="337">2020</text>
    <rect x="355" y="328" width="14" height="10" fill="#0F766E" /><text x="375" y="337">2025</text>
  </g>
</svg>`

const LISTENING_PARTS = Object.freeze([
  Object.freeze({
    part: 1,
    section: 'L1',
    title: 'Part 1 · Community River-Cleanup Volunteer Registration',
    audioGrade: 'C',
    audioNotice: '当前未关联 A 级正版原声，仅提供原创脚本与本地 Kokoro TTS（美/英声线，无澳式声线，C 级）临时练习。',
    accents: Object.freeze(['GB', 'AU']),
    speakers: Object.freeze([
      { role: 'Coordinator', accent: 'GB' },
      { role: 'Applicant', accent: 'AU' },
    ]),
    transcript: [
      'Coordinator (GB): Good morning, Avon Estuary Volunteer Desk. How can I help you today?',
      'Applicant (AU): Hi! I saw your poster about the weekend river-cleanup teams and I would like to sign up.',
      'Coordinator (GB): Lovely. Let me take a few details. Could I have your surname first, please?',
      'Applicant (AU): Sure, it is Aldridge — spelled A-L-D-R-I-D-G-E.',
      'Coordinator (GB): Thank you, Ms Aldridge. And what postcode are you travelling from? We group lift-shares by area.',
      'Applicant (AU): I live in the harbour quarter, postcode BS8 4TL.',
      'Coordinator (GB): Great. Which day suits you better? Saturday teams clear floating plastic, while Sunday teams trim invasive reeds.',
      'Applicant (AU): Saturday works best for me because I work on Sunday mornings.',
      'Coordinator (GB): Noted. We start at half past eight, though we ask new volunteers to arrive fifteen minutes earlier for the briefing — so 8:15.',
      'Applicant (AU): Got it, 8:15. Do I need to bring boots or gloves?',
      'Coordinator (GB): We lend heavy gloves and litter pickers, so you only need waterproof boots and a refillable bottle.',
      'Applicant (AU): Easy. Is there a small registration fee for insurance?',
      'Coordinator (GB): Not for first-time volunteers. If you join the seasonal pass later, that is twelve pounds for the whole year.',
      'Applicant (AU): Twelve pounds is very reasonable. Where exactly do we meet?',
      'Coordinator (GB): Outside the old brick boathouse next to the footbridge. Do not wait at the ferry pier — we moved from there last month.',
      'Applicant (AU): Good thing I asked! Also, I have a mild allergy to shellfish, just in case lunch is provided.',
      'Coordinator (GB): Thanks for letting us know. We serve hot vegetable soup and bread rolls, completely free of seafood.',
      'Applicant (AU): Wonderful. And how will you confirm if bad weather cancels the shift?',
      'Coordinator (GB): We send a text message by seven o clock on Saturday morning. We used to email, but people missed emails on the bus.',
      'Applicant (AU): One last thing — can my brother join without booking ahead?',
      'Coordinator (GB): Every person has to register online beforehand so our safety boat has the exact headcount.',
    ].join('\n'),
    cueTimestamps: Object.freeze([
      { q: 1, startSec: 16, endSec: 26, speaker: 'Applicant', accent: 'AU', quote: 'spelled A-L-D-R-I-D-G-E' },
      { q: 2, startSec: 32, endSec: 41, speaker: 'Applicant', accent: 'AU', quote: 'postcode BS8 4TL' },
      { q: 3, startSec: 46, endSec: 56, speaker: 'Applicant', accent: 'AU', quote: 'Saturday works best for me' },
      { q: 4, startSec: 58, endSec: 70, speaker: 'Coordinator', accent: 'GB', quote: 'arrive fifteen minutes earlier for the briefing — so 8:15' },
      { q: 5, startSec: 74, endSec: 84, speaker: 'Coordinator', accent: 'GB', quote: 'waterproof boots and a refillable bottle' },
      { q: 6, startSec: 88, endSec: 98, speaker: 'Coordinator', accent: 'GB', quote: 'twelve pounds for the whole year' },
      { q: 7, startSec: 102, endSec: 114, speaker: 'Coordinator', accent: 'GB', quote: 'Outside the old brick boathouse' },
      { q: 8, startSec: 118, endSec: 132, speaker: 'Coordinator', accent: 'GB', quote: 'hot vegetable soup and bread rolls' },
      { q: 9, startSec: 136, endSec: 150, speaker: 'Coordinator', accent: 'GB', quote: 'send a text message by seven o clock' },
      { q: 10, startSec: 154, endSec: 168, speaker: 'Coordinator', accent: 'GB', quote: 'register online beforehand so our safety boat has the exact headcount' },
    ]),
    questions: Object.freeze([
      { id: 'c14s-l1', number: 1, type: 'gap', prompt: 'Applicant surname: ______', instruction: 'ONE WORD ONLY', key: 'Aldridge', explanation: 'Applicant spells surname as A-L-D-R-I-D-G-E.' },
      { id: 'c14s-l2', number: 2, type: 'gap', prompt: 'Postcode for lift-share grouping: ______', instruction: 'NO MORE THAN TWO WORDS AND/OR A NUMBER', key: 'BS8 4TL/BS84TL', explanation: 'Applicant gives postcode BS8 4TL.' },
      { id: 'c14s-l3', number: 3, type: 'gap', prompt: 'Preferred cleanup day: ______', instruction: 'ONE WORD ONLY', key: 'Saturday', explanation: 'Applicant chooses Saturday due to Sunday morning work.' },
      { id: 'c14s-l4', number: 4, type: 'gap', prompt: 'Arrival time for new volunteers: ______', instruction: 'ONE WORD AND/OR A NUMBER', key: '8:15', explanation: 'New volunteers arrive 15 minutes before 8:30, i.e., 8:15.' },
      { id: 'c14s-l5', number: 5, type: 'gap', prompt: 'Volunteers must bring waterproof boots and a refillable ______.', instruction: 'ONE WORD ONLY', key: 'bottle', explanation: 'Coordinator states gloves and pickers are lent; bring boots and a refillable bottle.' },
      { id: 'c14s-l6', number: 6, type: 'gap', prompt: 'Annual seasonal pass fee: £______', instruction: 'ONE WORD AND/OR A NUMBER', key: '12/twelve', explanation: 'The optional seasonal pass costs twelve pounds per year.' },
      { id: 'c14s-l7', number: 7, type: 'gap', prompt: 'Current meeting point: outside the old brick ______.', instruction: 'ONE WORD ONLY', key: 'boathouse', explanation: 'Meeting point moved from the ferry pier to the old brick boathouse.' },
      { id: 'c14s-l8', number: 8, type: 'mcq', prompt: 'What food is provided during the break?', options: ['A. Cold seafood sandwiches', 'B. Hot vegetable soup and rolls', 'C. Packed pasta salads'], instruction: 'Choose ONE letter A–C', key: 'B', explanation: 'Coordinator confirms hot vegetable soup and bread rolls with no seafood.' },
      { id: 'c14s-l9', number: 9, type: 'mcq', prompt: 'How are weather cancellations announced?', options: ['A. By email the evening before', 'B. By text message at 7:00 am', 'C. By phone call at 8:00 am'], instruction: 'Choose ONE letter A–C', key: 'B', explanation: 'Coordinator replaced email with a 7:00 am text message.' },
      { id: 'c14s-l10', number: 10, type: 'mcq', prompt: 'Why must every volunteer book online in advance?', options: ['A. To reserve free rubber boots', 'B. To arrange bus discounts', 'C. To give the safety boat an exact headcount'], instruction: 'Choose ONE letter A–C', key: 'C', explanation: 'Exact headcount is required for the safety boat.' },
    ]),
  }),
  Object.freeze({
    part: 2,
    section: 'L2',
    title: 'Part 2 · Orientation Tour of Northfen Wetland Reserve',
    audioGrade: 'C',
    audioNotice: '当前未关联 A 级正版原声，含原创 SVG 平面图与本地 Kokoro TTS（美/英声线，无澳式声线，C 级）脚本。',
    accents: Object.freeze(['GB']),
    speakers: Object.freeze([{ role: 'Reserve Guide', accent: 'GB' }]),
    diagramSvg: LISTENING_PART2_MAP_SVG,
    transcript: [
      'Reserve Guide (GB): Welcome everyone to Northfen Wetland Reserve. Before we set off, please look at the reserve map on your leaflet.',
      'We are standing at the Main Gate in the bottom-left corner. Walk straight north along the footpath until you reach the junction, then keep going all the way to the top-left corner — that square timber building is the Bird Hide, where binoculars can be borrowed.',
      'Just to the east of the Bird Hide, still along the northern boundary before the canal, sits the Seed Nursery where staff grow native marsh grasses.',
      'Now come back south toward the main horizontal footpath. On the north side of the path, immediately south of the Seed Nursery, is the Solar Glasshouse.',
      'Directly across the footpath from the Solar Glasshouse, on the south side before you reach the bridge, you will spot our Picnic Lawn with sheltered benches.',
      'Once you cross the Timber Bridge over Reed Canal, turn right and follow the bank south: the building closest to the east bank of the canal is the Boat Shed.',
      'Further east along the same southern row is the Volunteer Workshop, while north of the bridge beside the canal bank is our Weather Mast.',
      'Now, a few practical reminders for your visit. First, the reserve opens daily at seven, except the café counter does not start serving hot meals until eleven.',
      'Second, please note that the wooden boardwalk around North Pond is currently closed for plank replacement, and the canoe dock also stays shut every Monday for hull checks.',
      'Third, for visitors attempting the outer marsh trail, you must carry two mandatory items: a printed trail card from reception and an emergency whistle, since mobile signal drops near the reed beds.',
    ].join('\n'),
    cueTimestamps: Object.freeze([
      { q: 11, startSec: 18, endSec: 32, speaker: 'Reserve Guide', accent: 'GB', quote: 'top-left corner — that square timber building is the Bird Hide' },
      { q: 12, startSec: 34, endSec: 46, speaker: 'Reserve Guide', accent: 'GB', quote: 'east of the Bird Hide, still along the northern boundary before the canal, sits the Seed Nursery' },
      { q: 13, startSec: 48, endSec: 60, speaker: 'Reserve Guide', accent: 'GB', quote: 'immediately south of the Seed Nursery, is the Solar Glasshouse' },
      { q: 14, startSec: 62, endSec: 74, speaker: 'Reserve Guide', accent: 'GB', quote: 'Directly across the footpath from the Solar Glasshouse ... Picnic Lawn' },
      { q: 15, startSec: 76, endSec: 90, speaker: 'Reserve Guide', accent: 'GB', quote: 'cross the Timber Bridge ... closest to the east bank of the canal is the Boat Shed' },
      { q: 16, startSec: 92, endSec: 102, speaker: 'Reserve Guide', accent: 'GB', quote: 'Further east along the same southern row is the Volunteer Workshop' },
      { q: 17, startSec: 104, endSec: 116, speaker: 'Reserve Guide', accent: 'GB', quote: 'north of the bridge beside the canal bank is our Weather Mast' },
      { q: 18, startSec: 120, endSec: 134, speaker: 'Reserve Guide', accent: 'GB', quote: 'café counter does not start serving hot meals until eleven' },
      { q: 19, startSec: 138, endSec: 154, speaker: 'Reserve Guide', accent: 'GB', quote: 'boardwalk around North Pond is currently closed ... canoe dock also stays shut every Monday' },
      { q: 20, startSec: 158, endSec: 174, speaker: 'Reserve Guide', accent: 'GB', quote: 'a printed trail card from reception and an emergency whistle' },
    ]),
    questions: Object.freeze([
      { id: 'c14s-l11', number: 11, type: 'matching', prompt: 'Map label for the Bird Hide', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'A', explanation: 'Top-left corner building is location A.' },
      { id: 'c14s-l12', number: 12, type: 'matching', prompt: 'Map label for the Seed Nursery', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'B', explanation: 'East of A along the northern boundary before the canal is B.' },
      { id: 'c14s-l13', number: 13, type: 'matching', prompt: 'Map label for the Solar Glasshouse', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'C', explanation: 'Immediately south of B on the north side of the main footpath is C.' },
      { id: 'c14s-l14', number: 14, type: 'matching', prompt: 'Map label for the Picnic Lawn', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'D', explanation: 'Directly across the footpath south of C is D.' },
      { id: 'c14s-l15', number: 15, type: 'matching', prompt: 'Map label for the Boat Shed', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'E', explanation: 'Cross the Timber Bridge and head south beside the east canal bank to E.' },
      { id: 'c14s-l16', number: 16, type: 'matching', prompt: 'Map label for the Volunteer Workshop', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'F', explanation: 'Further east along the same southern row is F.' },
      { id: 'c14s-l17', number: 17, type: 'matching', prompt: 'Map label for the Weather Mast', options: ['A', 'B', 'C', 'D', 'E', 'F', 'G'], instruction: 'Choose the correct letter A–G', key: 'G', explanation: 'North of the bridge beside the east canal bank is G.' },
      { id: 'c14s-l18', number: 18, type: 'mcq', prompt: 'When does the reserve café begin serving hot meals?', options: ['A. 7:00 am', 'B. 9:30 am', 'C. 11:00 am'], instruction: 'Choose ONE letter A–C', key: 'C', explanation: 'Reserve opens at 7, while hot meals start at 11.' },
      { id: 'c14s-l19', number: 19, type: 'mcq-multi', prompt: 'Which TWO facilities are unavailable on Mondays?', options: ['A. Main Gate', 'B. North Pond boardwalk', 'C. Bird Hide', 'D. Canoe dock', 'E. Seed Nursery'], instruction: 'Choose TWO letters A–E', key: 'B,D', explanation: 'Both the North Pond boardwalk (repairs) and canoe dock (Monday hull checks) are closed.' },
      { id: 'c14s-l20', number: 20, type: 'mcq-multi', prompt: 'Which TWO items are mandatory on the outer marsh trail?', options: ['A. Printed trail card', 'B. Portable tripod', 'C. Waterproof notebook', 'D. Folding stool', 'E. Emergency whistle'], instruction: 'Choose TWO letters A–E', key: 'A,E', explanation: 'Guide specifies a printed trail card and an emergency whistle due to weak phone signal.' },
    ]),
  }),
  Object.freeze({
    part: 3,
    section: 'L3',
    title: 'Part 3 · Seminar Discussion on Coastal Tide-Gauge Dissertation',
    audioGrade: 'C',
    audioNotice: '当前未关联 A 级正版原声，仅提供原创学术对话脚本与本地 Kokoro TTS（美/英声线，无澳式声线，C 级）。',
    accents: Object.freeze(['GB', 'US', 'AU']),
    speakers: Object.freeze([
      { role: 'Tutor', accent: 'GB' },
      { role: 'Maya', accent: 'US' },
      { role: 'Liam', accent: 'AU' },
    ]),
    transcript: [
      'Tutor (GB): Thanks for coming in, Maya and Liam. How is the coastal tide-gauge study progressing?',
      'Maya (US): Better than last week. Originally we planned to install ultrasonic sensors at six piers, but saltwater spray distorted two trials, so we switched to pressure transducers submerged in stilling wells.',
      'Liam (AU): The biggest surprise in the harbour archive was discovering handwritten logbooks from 1954 to 1978 that had never been digitised. They fill a twenty-year gap in the electronic record.',
      'Tutor (GB): Have you checked whether the pier benchmark shifted after the 1966 storm repairs?',
      'Maya (US): Yes, we compared the stone brass bolt against the inland railway survey mark. It dropped by fourteen millimetres, so we applied a uniform datum offset before plotting trends.',
      'Liam (AU): We still disagree on sampling intervals. I wanted one-minute bursts, but Maya pointed out the battery pack would die before the spring-tide peak. So we settled on five-minute averages.',
      'Tutor (GB): Sensible compromise. For your methodology chapter, make sure you include two specific appendices: the sensor calibration curve and the raw gap-filling script.',
      'Maya (US): Right, we will also drop the wind-speed section from Chapter 3 because the rooftop anemometer was shielded by a new grain silo.',
      'Tutor (GB): Let us quickly divide your next milestones. Maya, keep the digitised ledger audit — you already spotted the ink smudge errors. Liam, you should rebuild the storm-surge filter and re-run the cross-validation plot. Both of you need to co-write the limitation note for the coastal council briefing, and neither of you needs to collect new sediment cores since the geology lab already published theirs.',
    ].join('\n'),
    cueTimestamps: Object.freeze([
      { q: 21, startSec: 12, endSec: 28, speaker: 'Maya', accent: 'US', quote: 'saltwater spray distorted two trials, so we switched to pressure transducers' },
      { q: 22, startSec: 30, endSec: 44, speaker: 'Liam', accent: 'AU', quote: 'handwritten logbooks from 1954 to 1978 ... fill a twenty-year gap' },
      { q: 23, startSec: 48, endSec: 64, speaker: 'Maya', accent: 'US', quote: 'compared the stone brass bolt against the inland railway survey mark' },
      { q: 24, startSec: 66, endSec: 82, speaker: 'Liam', accent: 'AU', quote: 'battery pack would die ... settled on five-minute averages' },
      { q: 25, startSec: 84, endSec: 98, speaker: 'Tutor', accent: 'GB', quote: 'sensor calibration curve and the raw gap-filling script' },
      { q: 26, startSec: 100, endSec: 112, speaker: 'Maya', accent: 'US', quote: 'rooftop anemometer was shielded by a new grain silo' },
      { q: 27, startSec: 115, endSec: 124, speaker: 'Tutor', accent: 'GB', quote: 'Maya, keep the digitised ledger audit' },
      { q: 28, startSec: 125, endSec: 134, speaker: 'Tutor', accent: 'GB', quote: 'Liam, you should rebuild the storm-surge filter' },
      { q: 29, startSec: 135, endSec: 144, speaker: 'Tutor', accent: 'GB', quote: 'Both of you need to co-write the limitation note' },
      { q: 30, startSec: 145, endSec: 156, speaker: 'Tutor', accent: 'GB', quote: 'neither of you needs to collect new sediment cores' },
    ]),
    questions: Object.freeze([
      { id: 'c14s-l21', number: 21, type: 'mcq', prompt: 'Why did the students abandon ultrasonic sensors?', options: ['A. They exceeded the department budget', 'B. Saltwater spray distorted their readings', 'C. The harbour authority banned pier mounts'], instruction: 'Choose ONE letter A–C', key: 'B', explanation: 'Maya notes saltwater spray distorted two ultrasonic trials.' },
      { id: 'c14s-l22', number: 22, type: 'mcq', prompt: 'What was most valuable about the harbour archive logbooks?', options: ['A. They recorded ship traffic counts', 'B. They listed original sensor prices', 'C. They filled a twenty-year gap in electronic data'], instruction: 'Choose ONE letter A–C', key: 'C', explanation: 'Handwritten records from 1954 to 1978 filled a 20-year electronic gap.' },
      { id: 'c14s-l23', number: 23, type: 'mcq', prompt: 'How did Maya verify the pier benchmark shift?', options: ['A. By comparing it with an inland railway survey mark', 'B. By using satellite radar imagery', 'C. By interviewing retired harbour engineers'], instruction: 'Choose ONE letter A–C', key: 'A', explanation: 'She checked the brass bolt against the inland railway survey mark.' },
      { id: 'c14s-l24', number: 24, type: 'mcq', prompt: 'Why did they choose five-minute averaging instead of one-minute bursts?', options: ['A. Five-minute files were easier to email', 'B. Shorter intervals drained the battery before spring tide', 'C. The tutor requested fewer data points'], instruction: 'Choose ONE letter A–C', key: 'B', explanation: 'One-minute bursts would exhaust the battery before the spring-tide peak.' },
      { id: 'c14s-l25', number: 25, type: 'mcq-multi', prompt: 'Which TWO appendices does the tutor require in the methodology chapter?', options: ['A. Pier construction photos', 'B. Sensor calibration curve', 'C. Council meeting minutes', 'D. Raw gap-filling script', 'E. Weather forecast clippings'], instruction: 'Choose TWO letters A–E', key: 'B,D', explanation: 'Tutor asks for the sensor calibration curve and the raw gap-filling script.' },
      { id: 'c14s-l26', number: 26, type: 'mcq', prompt: 'Why is the wind-speed section being removed?', options: ['A. The anemometer was blocked by a new grain silo', 'B. The wind files were accidentally deleted', 'C. Wind speed is unrelated to tides'], instruction: 'Choose ONE letter A–C', key: 'A', explanation: 'A new grain silo shielded the rooftop anemometer.' },
      { id: 'c14s-l27', number: 27, type: 'matching', prompt: 'Digitised ledger audit', options: ['A. Maya only', 'B. Liam only', 'C. Both students', 'D. Dropped / not required'], instruction: 'Choose A–D', key: 'A', explanation: 'Tutor assigns Maya to keep the digitised ledger audit.' },
      { id: 'c14s-l28', number: 28, type: 'matching', prompt: 'Rebuild storm-surge filter and cross-validation plot', options: ['A. Maya only', 'B. Liam only', 'C. Both students', 'D. Dropped / not required'], instruction: 'Choose A–D', key: 'B', explanation: 'Tutor assigns Liam to rebuild the storm-surge filter.' },
      { id: 'c14s-l29', number: 29, type: 'matching', prompt: 'Write limitation note for the coastal council briefing', options: ['A. Maya only', 'B. Liam only', 'C. Both students', 'D. Dropped / not required'], instruction: 'Choose A–D', key: 'C', explanation: 'Both students will co-write the limitation note.' },
      { id: 'c14s-l30', number: 30, type: 'matching', prompt: 'Collect new sediment cores', options: ['A. Maya only', 'B. Liam only', 'C. Both students', 'D. Dropped / not required'], instruction: 'Choose A–D', key: 'D', explanation: 'Geology lab already published cores, so neither student needs to collect them.' },
    ]),
  }),
  Object.freeze({
    part: 4,
    section: 'L4',
    title: 'Part 4 · Lecture on Acoustic Ecology of Urban Canals',
    audioGrade: 'C',
    audioNotice: '当前未关联 A 级正版原声，仅提供原创讲座脚本与本地 Kokoro TTS（美/英声线，无澳式声线，C 级）。',
    accents: Object.freeze(['GB']),
    speakers: Object.freeze([{ role: 'Lecturer', accent: 'GB' }]),
    transcript: [
      'Lecturer (GB): Today we turn to a surprisingly overlooked habitat: the acoustic world beneath urban canals. Because water transmits sound roughly four times faster than air, even narrow industrial waterways are busy soundscapes.',
      'Historically, canal managers measured water quality mainly through chemical tests such as dissolved oxygen and nitrate levels. Yet listening underwater with a waterproof microphone — called a hydrophone — reveals biological patterns that bottle sampling misses.',
      'In our three-year study across four northern European cities, the dominant low-frequency noise came not from canal barges, as many assume, but from road bridges vibrating overhead.',
      'This constant rumble sits below two hundred hertz, right inside the hearing band of freshwater perch and carp. When bridge vibration spikes during weekday rush hours, young fish abandon open channels and crowd into brick recesses along the bank.',
      'Fortunately, canal geometry also offers natural shelter. Submerged aquatic plants trap tiny gas bubbles on their leaves, which scatter sound waves and reduce noise intensity by up to nine decibels.',
      'Where plant cover is sparse, engineers have tested porous concrete tiles mounted along vertical quay walls. Unlike smooth steel pilings that reflect noise back into the channel, rough tiles absorb mid-range echoes.',
      'Our recordings also picked up an unexpected seasonal chorus. In late May, male water boatmen — small aquatic insects — rub ridges on their legs to produce clicks loud enough to register ten metres away.',
      'Acoustic monitoring brings practical advantages for city councils. A single moored unit can log continuous data for sixty days without needing a technician on site.',
      'However, raw audio files are huge, so our team trained lightweight classifiers to flag unusual events like unauthorised pump discharges or collapsing embankment timber.',
      'Looking ahead, planners are integrating underwater quiet zones into waterfront redesigns, proving that acoustic comfort matters below the surface just as much as along the towpath.',
    ].join('\n'),
    cueTimestamps: Object.freeze([
      { q: 31, startSec: 12, endSec: 22, speaker: 'Lecturer', accent: 'GB', quote: 'roughly four times faster than air' },
      { q: 32, startSec: 32, endSec: 44, speaker: 'Lecturer', accent: 'GB', quote: 'waterproof microphone — called a hydrophone' },
      { q: 33, startSec: 52, endSec: 64, speaker: 'Lecturer', accent: 'GB', quote: 'road bridges vibrating overhead' },
      { q: 34, startSec: 70, endSec: 84, speaker: 'Lecturer', accent: 'GB', quote: 'crowd into brick recesses along the bank' },
      { q: 35, startSec: 90, endSec: 102, speaker: 'Lecturer', accent: 'GB', quote: 'trap tiny gas bubbles on their leaves' },
      { q: 36, startSec: 108, endSec: 120, speaker: 'Lecturer', accent: 'GB', quote: 'tested porous concrete tiles' },
      { q: 37, startSec: 124, endSec: 134, speaker: 'Lecturer', accent: 'GB', quote: 'smooth steel pilings that reflect noise' },
      { q: 38, startSec: 140, endSec: 152, speaker: 'Lecturer', accent: 'GB', quote: 'small aquatic insects — rub ridges on their legs' },
      { q: 39, startSec: 158, endSec: 168, speaker: 'Lecturer', accent: 'GB', quote: 'continuous data for sixty days' },
      { q: 40, startSec: 174, endSec: 188, speaker: 'Lecturer', accent: 'GB', quote: 'unauthorised pump discharges or collapsing embankment timber' },
    ]),
    questions: Object.freeze([
      { id: 'c14s-l31', number: 31, type: 'gap', prompt: 'Sound travels approximately ______ times faster in water than in air.', instruction: 'ONE WORD AND/OR A NUMBER', key: 'four/4', explanation: 'Lecturer states water transmits sound roughly four times faster than air.' },
      { id: 'c14s-l32', number: 32, type: 'gap', prompt: 'Researchers record underwater sound using a waterproof microphone known as a ______.', instruction: 'ONE WORD ONLY', key: 'hydrophone', explanation: 'Defined directly as a hydrophone.' },
      { id: 'c14s-l33', number: 33, type: 'gap', prompt: 'The main source of low-frequency canal noise was overhead road ______.', instruction: 'ONE WORD ONLY', key: 'bridges', explanation: 'Dominant low-frequency noise came from road bridges vibrating overhead.' },
      { id: 'c14s-l34', number: 34, type: 'gap', prompt: 'During busy rush hours, young fish shelter inside brick ______ along the canal edge.', instruction: 'ONE WORD ONLY', key: 'recesses', explanation: 'Young fish crowd into brick recesses along the bank.' },
      { id: 'c14s-l35', number: 35, type: 'gap', prompt: 'Underwater leaves reduce sound intensity because they hold small gas ______.', instruction: 'ONE WORD ONLY', key: 'bubbles', explanation: 'Submerged plants trap tiny gas bubbles on their leaves.' },
      { id: 'c14s-l36', number: 36, type: 'gap', prompt: 'Where vegetation is scarce, engineers fit porous concrete ______ onto quay walls.', instruction: 'ONE WORD ONLY', key: 'tiles', explanation: 'Engineers tested porous concrete tiles on vertical quay walls.' },
      { id: 'c14s-l37', number: 37, type: 'gap', prompt: 'Smooth ______ pilings worsen noise because they bounce echoes into the water.', instruction: 'ONE WORD ONLY', key: 'steel', explanation: 'Smooth steel pilings reflect noise back into the channel.' },
      { id: 'c14s-l38', number: 38, type: 'gap', prompt: 'In late May, male water boatmen generate clicks by rubbing ridges on their ______.', instruction: 'ONE WORD ONLY', key: 'legs', explanation: 'Male water boatmen rub ridges on their legs.' },
      { id: 'c14s-l39', number: 39, type: 'gap', prompt: 'A single moored recorder can operate continuously for ______ days unattended.', instruction: 'ONE WORD AND/OR A NUMBER', key: 'sixty/60', explanation: 'One moored unit logs continuous data for sixty days.' },
      { id: 'c14s-l40', number: 40, type: 'gap', prompt: 'Automated audio classifiers help detect illegal discharges or failing embankment ______.', instruction: 'ONE WORD ONLY', key: 'timber', explanation: 'Classifiers flag unauthorised pump discharges or collapsing embankment timber.' },
    ]),
  }),
])

const READING_PASSAGES = Object.freeze([
  Object.freeze({
    part: 1,
    section: 'R1',
    title: 'The Quiet Revival of Tidal Mills',
    passage: [
      'A   Long before steam boilers reshaped European industry, coastal communities along the Atlantic rim harnessed the twice-daily rhythm of the sea. A tidal mill operated on a deceptively simple principle: as the incoming tide rose, seawater flowed through one-way sluice gates into an artificial pond. Once the tide turned and began to ebb, the gates swung shut automatically under water pressure, trapping a shallow reservoir behind a stone causeway.',
      'B   Millers waited two to three hours until the outer estuary fell low enough to create a useful drop, known as the head. Only then did they raise the inner hatch, directing trapped seawater onto an undershot wooden wheel. Because the lunar cycle advances by roughly fifty minutes each day, tidal millers never kept standard daytime hours. A shift that began at dawn on Monday might start in the dark before midnight by the following weekend.',
      'C   Archival deeds from Brittany, Devon and southern Ireland reveal that medieval tidal mills were expensive to construct but remarkably durable. Stone embankments required periodic repointing with lime mortar, yet unlike river mills, tidal sites rarely suffered from summer drought or frozen streams. Grain barges could moor right beneath the mill loft at high water, allowing sacks of wheat to be hoisted indoors without road transport.',
      'D   The decline of tidal milling in the nineteenth century owed less to mechanical unreliability than to market timing. Roller-milling factories driven by coal could guarantee steady daily output to urban bakeries regardless of the moon. One by one, coastal ponds silted up or were converted into ornamental lakes. By 1930, fewer than a dozen working tidal mills remained across Britain and northern France.',
      'E   Over the past decade, however, coastal heritage engineers have reopened several historic sites for small-scale educational milling and micro-generation. At Eling Creek and Moulin du Prat, restored oak gears grind heritage spelt flour while modern sensors track bearing wear and silt accumulation. Engineers note that the low-speed wheels pose minimal risk to migrating eels compared with high-velocity turbine blades.',
      'F   Contemporary energy planners do not expect restored stone causeways to replace offshore wind farms. Even a large historic pond produces only a few kilowatts during each four-hour ebb window. Yet hydrologists value these sites as living laboratories: centuries-old tidal records carved on sluice walls offer baseline measurements of sea-level change that predate modern electronic gauges by generations.',
    ].join('\n\n'),
    questions: Object.freeze([
      { id: 'c14s-r1', number: 1, type: 'tfng', prompt: 'Sluice gates in a tidal mill had to be locked manually every time the tide began to fall.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'FALSE', paragraph: 'A', quote: 'the gates swung shut automatically under water pressure', explanation: 'Paragraph A explains that water pressure shut the one-way gates automatically.' },
      { id: 'c14s-r2', number: 2, type: 'tfng', prompt: 'Tidal millers worked shifts that started at the same hour throughout the week.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'FALSE', paragraph: 'B', quote: 'Because the lunar cycle advances by roughly fifty minutes each day, tidal millers never kept standard daytime hours.', explanation: 'Paragraph B states working hours shifted by ~50 minutes daily.' },
      { id: 'c14s-r3', number: 3, type: 'tfng', prompt: 'Medieval tidal mills were less vulnerable to dry summer weather than river mills.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'TRUE', paragraph: 'C', quote: 'unlike river mills, tidal sites rarely suffered from summer drought or frozen streams.', explanation: 'Paragraph C contrasts tidal mills favourably with river mills during drought.' },
      { id: 'c14s-r4', number: 4, type: 'tfng', prompt: 'Millers in southern Ireland earned higher profits than those in Brittany.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'NOT GIVEN', paragraph: 'C', quote: 'Archival deeds from Brittany, Devon and southern Ireland reveal that medieval tidal mills were expensive to construct', explanation: 'Paragraph C mentions both regions but never compares their profits.' },
      { id: 'c14s-r5', number: 5, type: 'tfng', prompt: 'Coal-powered mills outperformed tidal mills mainly because they could operate on a predictable schedule.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'TRUE', paragraph: 'D', quote: 'Roller-milling factories driven by coal could guarantee steady daily output to urban bakeries regardless of the moon.', explanation: 'Paragraph D links decline to predictable daily market timing rather than reliability.' },
      { id: 'c14s-r6', number: 6, type: 'tfng', prompt: 'Restored historic tidal mills now supply enough electricity to power entire coastal towns.', instruction: 'TRUE, FALSE, or NOT GIVEN', key: 'FALSE', paragraph: 'F', quote: 'Even a large historic pond produces only a few kilowatts during each four-hour ebb window.', explanation: 'Paragraph F stresses they generate only a few kilowatts and cannot replace wind farms.' },
      { id: 'c14s-r7', number: 7, type: 'gap', prompt: 'Trapped seawater was held in an artificial pond behind a stone ______.', instruction: 'ONE WORD ONLY', key: 'causeway', paragraph: 'A', quote: 'trapping a shallow reservoir behind a stone causeway.', explanation: 'Paragraph A names the retaining structure as a stone causeway.' },
      { id: 'c14s-r8', number: 8, type: 'gap', prompt: 'The height difference between trapped water and the falling estuary is called the ______.', instruction: 'ONE WORD ONLY', key: 'head', paragraph: 'B', quote: 'create a useful drop, known as the head.', explanation: 'Paragraph B defines this drop as the head.' },
      { id: 'c14s-r9', number: 9, type: 'gap', prompt: 'Stone embankments were periodically repaired using lime ______.', instruction: 'ONE WORD ONLY', key: 'mortar', paragraph: 'C', quote: 'Stone embankments required periodic repointing with lime mortar', explanation: 'Paragraph C specifies lime mortar for repointing.' },
      { id: 'c14s-r10', number: 10, type: 'gap', prompt: 'At high tide, grain ______ could dock directly underneath the mill loft.', instruction: 'ONE WORD ONLY', key: 'barges', paragraph: 'C', quote: 'Grain barges could moor right beneath the mill loft at high water', explanation: 'Paragraph C mentions grain barges mooring beneath the loft.' },
      { id: 'c14s-r11', number: 11, type: 'gap', prompt: 'Slowly turning wooden wheels are relatively safe for migrating ______.', instruction: 'ONE WORD ONLY', key: 'eels', paragraph: 'E', quote: 'pose minimal risk to migrating eels compared with high-velocity turbine blades.', explanation: 'Paragraph E notes minimal risk to migrating eels.' },
      { id: 'c14s-r12', number: 12, type: 'gap', prompt: 'At restored mills, electronic sensors monitor bearing wear and the build-up of ______.', instruction: 'ONE WORD ONLY', key: 'silt', paragraph: 'E', quote: 'modern sensors track bearing wear and silt accumulation.', explanation: 'Paragraph E cites bearing wear and silt accumulation.' },
      { id: 'c14s-r13', number: 13, type: 'gap', prompt: 'Historic marks carved into ______ walls provide long-term sea-level baselines.', instruction: 'ONE WORD ONLY', key: 'sluice', paragraph: 'F', quote: 'centuries-old tidal records carved on sluice walls offer baseline measurements', explanation: 'Paragraph F highlights records carved on sluice walls.' },
    ]),
  }),
  Object.freeze({
    part: 2,
    section: 'R2',
    title: 'Passive Water Harvesting: From Desert Beetles to Cloud Nets',
    passage: [
      'A   In hyper-arid coastal deserts such as the Atacama and the Namib, measurable rainfall may not arrive for years, yet cold ocean currents regularly push thick banks of fog ashore before sunrise. Long before modern pipelines existed, desert organisms evolved surface geometries capable of coaxing drinkable droplets from drifting mist without expending metabolic energy.',
      'B   The best-known biological model is the Namib darkling beetle, whose wing cases combine water-attracting bumps with waxy, water-repelling troughs. Microscopic fog droplets coalesce on the hydrophilic peaks until gravity overcomes surface tension; each heavy bead then rolls cleanly down the hydrophobic channel directly toward the insect mouthparts. Laboratory trials show that reproducing this dual-wetting pattern raises capture efficiency by nearly a third compared with smooth metal plates.',
      'C   Engineers translating biology into village infrastructure face an obstacle beetles never encounter: wind loads and dust. Early polypropylene fog nets installed on Chilean ridges tore apart during winter gales or clogged with fine mineral grit within a single season. Later designs introduced double-layer stainless-steel meshes tensioned with flexible springs, allowing the frame to spill sudden gusts while shaking loose dry dust.',
      'D   Placement matters as much as weave geometry. Field campaigns in Morocco demonstrated that two identical nets erected just four hundred metres apart yielded vastly different volumes because a local ridge accelerated airflow over one site while leaving the other in a calm eddy. Consequently, hydrologists now deploy inexpensive cylindrical mist gauges for a full year before pouring concrete foundations.',
      'E   Even when capture rates are promising, fog water brings social and maintenance dilemmas. Because daily yields fluctuate sharply with sea-surface temperatures, communities cannot rely on nets as their sole drinking supply without insulated storage cisterns. Moreover, projects handed over without a local repair fund often fell silent once UV light weakened guy ropes or cattle grazed beneath unprotected troughs.',
      'F   Recent hybrid prototypes pair passive mesh collectors with radiative cooling panels that chill below ambient night air by radiating infrared heat toward clear skies. While these surfaces cannot rival industrial desalination plants in megacities, researchers see them as resilient supplements for remote clinics, tree nurseries and mountaintop weather stations where diesel transport is prohibitively costly.',
    ].join('\n\n'),
    questions: Object.freeze([
      { id: 'c14s-r14', number: 14, type: 'matching', prompt: 'An explanation of why two nearby collectors can produce sharply different yields', options: ['A', 'B', 'C', 'D', 'E', 'F'], instruction: 'Which paragraph A–F contains this information?', key: 'D', paragraph: 'D', quote: 'two identical nets erected just four hundred metres apart yielded vastly different volumes', explanation: 'Paragraph D describes the Moroccan ridge airflow effect.' },
      { id: 'c14s-r15', number: 15, type: 'matching', prompt: 'A description of how alternating surface textures move droplets to a single point', options: ['A', 'B', 'C', 'D', 'E', 'F'], instruction: 'Which paragraph A–F contains this information?', key: 'B', paragraph: 'B', quote: 'combine water-attracting bumps with waxy, water-repelling troughs.', explanation: 'Paragraph B explains the beetle wing-case hydrophilic/hydrophobic channels.' },
      { id: 'c14s-r16', number: 16, type: 'matching', prompt: 'Reasons why completed community water installations sometimes stop functioning', options: ['A', 'B', 'C', 'D', 'E', 'F'], instruction: 'Which paragraph A–F contains this information?', key: 'E', paragraph: 'E', quote: 'projects handed over without a local repair fund often fell silent', explanation: 'Paragraph E cites missing repair funds, UV rope wear and livestock damage.' },
      { id: 'c14s-r17', number: 17, type: 'matching', prompt: 'How mechanical modifications helped fog collectors survive harsh weather', options: ['A', 'B', 'C', 'D', 'E', 'F'], instruction: 'Which paragraph A–F contains this information?', key: 'C', paragraph: 'C', quote: 'double-layer stainless-steel meshes tensioned with flexible springs', explanation: 'Paragraph C details spring-tensioned stainless meshes resisting gales and dust.' },
      { id: 'c14s-r18', number: 18, type: 'matching', prompt: 'Examples of small isolated facilities well suited to hybrid water collectors', options: ['A', 'B', 'C', 'D', 'E', 'F'], instruction: 'Which paragraph A–F contains this information?', key: 'F', paragraph: 'F', quote: 'resilient supplements for remote clinics, tree nurseries and mountaintop weather stations', explanation: 'Paragraph F lists remote clinics, tree nurseries and weather stations.' },
      { id: 'c14s-r19', number: 19, type: 'mcq', prompt: 'What happens once fog droplets grow heavy on the beetle wing bumps?', options: ['A. They evaporate into the desert breeze', 'B. They roll down waxy channels toward the mouth', 'C. They are absorbed directly through the shell', 'D. They freeze overnight into frost'], instruction: 'Choose ONE letter A–D', key: 'B', paragraph: 'B', quote: 'each heavy bead then rolls cleanly down the hydrophobic channel directly toward the insect mouthparts.', explanation: 'Paragraph B explains droplets roll down hydrophobic troughs to the mouthparts.' },
      { id: 'c14s-r20', number: 20, type: 'mcq', prompt: 'Why did early polypropylene nets fail in Chile?', options: ['A. Their mesh holes were too wide for fog', 'B. They were stolen for fishing', 'C. Strong winter winds tore them and dust blocked them', 'D. Rust corroded the plastic threads'], instruction: 'Choose ONE letter A–D', key: 'C', paragraph: 'C', quote: 'tore apart during winter gales or clogged with fine mineral grit within a single season.', explanation: 'Paragraph C attributes failure to winter gales and mineral dust.' },
      { id: 'c14s-r21', number: 21, type: 'mcq', prompt: 'What step do hydrologists take before building permanent fog-net foundations?', options: ['A. Run twelve months of tests with cylindrical mist gauges', 'B. Plant coastal bushes to slow the wind', 'C. Measure underground aquifer depth', 'D. Import beetle specimens for lab calibration'], instruction: 'Choose ONE letter A–D', key: 'A', paragraph: 'D', quote: 'deploy inexpensive cylindrical mist gauges for a full year before pouring concrete foundations.', explanation: 'Paragraph D states gauges are run for a full year first.' },
      { id: 'c14s-r22', number: 22, type: 'mcq', prompt: 'How do radiative cooling panels lower their temperature at night?', options: ['A. By pumping cold seawater through pipes', 'B. By sending infrared heat out toward clear skies', 'C. By burning small amounts of diesel', 'D. By spinning fans powered by wind'], instruction: 'Choose ONE letter A–D', key: 'B', paragraph: 'F', quote: 'chill below ambient night air by radiating infrared heat toward clear skies.', explanation: 'Paragraph F describes radiative infrared cooling toward clear skies.' },
      { id: 'c14s-r23', number: 23, type: 'mcq-multi', prompt: 'Which TWO conditions help explain why fog forms along coastal deserts like the Namib?', options: ['A. Cold ocean currents', 'B. Heavy monsoon storms', 'C. Morning onshore mist banks', 'D. High mountain glaciers', 'E. Dense forest transpiration'], instruction: 'Choose TWO letters A–E', key: 'A,C', paragraph: 'A', quote: 'cold ocean currents regularly push thick banks of fog ashore before sunrise.', explanation: 'Paragraph A links cold ocean currents and pre-sunrise fog banks.' },
      { id: 'c14s-r24', number: 24, type: 'mcq-multi', prompt: 'Which TWO issues complicate relying exclusively on fog nets for village drinking water?', options: ['A. High electricity consumption', 'B. Variable daily output linked to sea temperatures', 'C. Excessive mineral hardness', 'D. Ongoing rope degradation and repair costs', 'E. Noise pollution near homes'], instruction: 'Choose TWO letters A–E', key: 'B,D', paragraph: 'E', quote: 'daily yields fluctuate sharply with sea-surface temperatures', explanation: 'Paragraph E cites fluctuating yields and maintenance/UV rope degradation.' },
      { id: 'c14s-r25', number: 25, type: 'gap', prompt: 'Dual-wetting lab surfaces improve droplet capture by nearly a third over smooth ______ plates.', instruction: 'ONE WORD ONLY', key: 'metal', paragraph: 'B', quote: 'raises capture efficiency by nearly a third compared with smooth metal plates.', explanation: 'Paragraph B compares the dual-wetting surface against smooth metal plates.' },
      { id: 'c14s-r26', number: 26, type: 'gap', prompt: 'Communities need insulated storage ______ to buffer uneven fog yields.', instruction: 'ONE WORD ONLY', key: 'cisterns', paragraph: 'E', quote: 'cannot rely on nets as their sole drinking supply without insulated storage cisterns.', explanation: 'Paragraph E specifies insulated storage cisterns.' },
    ]),
  }),
  Object.freeze({
    part: 3,
    section: 'R3',
    title: 'Measuring Attention in Algorithmic Newsrooms',
    passage: [
      'A   For most of the twentieth century, newspaper editors knew remarkably little about how readers moved through an issue. Circulation figures revealed how many copies left the newsstand, yet whether subscribers lingered over a foreign dispatch or skipped straight to the crossword remained largely guesswork. Digital analytics overturned that opacity overnight, replacing intuition with real-time dashboards that count every scroll, click and pause.',
      'B   Early web newsrooms treated raw page views as a proxy for journalistic impact, a habit that media scholar Hannah Lindholm argues quietly reshaped editorial priorities. When bonuses or story placement depend on click volume, headlines drift toward ambiguity and emotional provocation rather than clarity. In Lindholm’s view, optimising for clicks measures curiosity before reading, not satisfaction afterward.',
      'C   In response, several subscription publishers adopted "engaged time" — tracking cursor movement and active browser tabs to estimate how many seconds a reader genuinely spent on an article. Yet behavioural economist Dev Patel cautions that dwell time can reward confusion just as easily as depth. A convoluted tax explainer that forces readers to re-read three paragraphs logs a longer session than a crisp summary that answers their question in forty seconds.',
      'D   Others have experimented with lightweight post-reading prompts asking a random sample of visitors whether a piece taught them something new. Sociologist Nadia Okafor found that stories scoring modestly on traffic dashboards often ranked highest on perceived usefulness, particularly local council reporting and consumer guides. However, survey fatigue limits how often readers will click feedback buttons, leaving large gaps among casual visitors.',
      'E   Adding another layer of complexity, automated recommendation engines now curate homepages individually for each visitor. Computer scientist Tomas Novak warns that when an algorithm feeds readers only topics they previously clicked, analytics dashboards report rising short-term retention while disguising a steady narrowing of civic awareness. Novak advocates reserving at least a quarter of prominent slots for editor-selected public-interest reporting regardless of predicted click probability.',
      'F   Taken together, these critiques do not imply that newsrooms should discard data altogether. Rather, measurement becomes destructive only when a single convenient metric masquerades as editorial value. Combining transparent quantitative indicators with human judgement — and periodically auditing what audiences choose to pay for rather than merely tap — offers a steadier compass than chasing any solitary number on a wall screen.',
    ].join('\n\n'),
    questions: Object.freeze([
      { id: 'c14s-r27', number: 27, type: 'ynng', prompt: 'Twentieth-century print editors had precise data on which individual articles subscribers read thoroughly.', instruction: 'YES, NO, or NOT GIVEN', key: 'NO', paragraph: 'A', quote: 'whether subscribers lingered over a foreign dispatch or skipped straight to the crossword remained largely guesswork.', explanation: 'Paragraph A states editors had to rely largely on guesswork beyond circulation figures.' },
      { id: 'c14s-r28', number: 28, type: 'ynng', prompt: 'According to the writer, relying on a single audience metric is harmful when mistaken for overall editorial worth.', instruction: 'YES, NO, or NOT GIVEN', key: 'YES', paragraph: 'F', quote: 'measurement becomes destructive only when a single convenient metric masquerades as editorial value.', explanation: 'Paragraph F explicitly expresses this view.' },
      { id: 'c14s-r29', number: 29, type: 'ynng', prompt: 'Subscription newsrooms now earn more revenue from local council guides than from national news.', instruction: 'YES, NO, or NOT GIVEN', key: 'NOT GIVEN', paragraph: 'D', quote: 'stories scoring modestly on traffic dashboards often ranked highest on perceived usefulness, particularly local council reporting', explanation: 'Paragraph D discusses perceived usefulness, not comparative revenue.' },
      { id: 'c14s-r30', number: 30, type: 'ynng', prompt: 'The writer recommends completely removing quantitative analytics from modern newsrooms.', instruction: 'YES, NO, or NOT GIVEN', key: 'NO', paragraph: 'F', quote: 'these critiques do not imply that newsrooms should discard data altogether.', explanation: 'Paragraph F rejects discarding data altogether and argues for combining metrics with judgement.' },
      { id: 'c14s-r31', number: 31, type: 'ynng', prompt: 'Checking which stories readers are willing to pay for can provide useful feedback alongside tap counts.', instruction: 'YES, NO, or NOT GIVEN', key: 'YES', paragraph: 'F', quote: 'periodically auditing what audiences choose to pay for rather than merely tap', explanation: 'Paragraph F endorses auditing willingness to pay alongside click metrics.' },
      { id: 'c14s-r32', number: 32, type: 'matching', prompt: 'Long reading times may reflect unclear writing rather than high quality.', options: ['A. Hannah Lindholm', 'B. Dev Patel', 'C. Nadia Okafor', 'D. Tomas Novak'], instruction: 'Match each statement with the correct researcher A–D', key: 'B', paragraph: 'C', quote: 'behavioural economist Dev Patel cautions that dwell time can reward confusion just as easily as depth.', explanation: 'Paragraph C attributes this critique to Dev Patel.' },
      { id: 'c14s-r33', number: 33, type: 'matching', prompt: 'Click counts capture initial curiosity instead of post-reading value.', options: ['A. Hannah Lindholm', 'B. Dev Patel', 'C. Nadia Okafor', 'D. Tomas Novak'], instruction: 'Match each statement with the correct researcher A–D', key: 'A', paragraph: 'B', quote: 'In Lindholm’s view, optimising for clicks measures curiosity before reading, not satisfaction afterward.', explanation: 'Paragraph B cites Hannah Lindholm.' },
      { id: 'c14s-r34', number: 34, type: 'matching', prompt: 'A fixed share of top homepage space should be protected for editor-chosen public-interest stories.', options: ['A. Hannah Lindholm', 'B. Dev Patel', 'C. Nadia Okafor', 'D. Tomas Novak'], instruction: 'Match each statement with the correct researcher A–D', key: 'D', paragraph: 'E', quote: 'Novak advocates reserving at least a quarter of prominent slots for editor-selected public-interest reporting', explanation: 'Paragraph E cites Tomas Novak.' },
      { id: 'c14s-r35', number: 35, type: 'matching', prompt: 'Low-traffic local reporting frequently scores well when readers rate practical usefulness.', options: ['A. Hannah Lindholm', 'B. Dev Patel', 'C. Nadia Okafor', 'D. Tomas Novak'], instruction: 'Match each statement with the correct researcher A–D', key: 'C', paragraph: 'D', quote: 'Sociologist Nadia Okafor found that stories scoring modestly on traffic dashboards often ranked highest on perceived usefulness', explanation: 'Paragraph D cites Nadia Okafor.' },
      { id: 'c14s-r36', number: 36, type: 'mcq', prompt: 'Why does the writer mention a tax explainer in Paragraph C?', options: ['A. To prove readers prefer financial journalism', 'B. To illustrate how confusing prose inflates dwell time', 'C. To show why newsrooms charge subscriptions', 'D. To argue against short news summaries'], instruction: 'Choose ONE letter A–D', key: 'B', paragraph: 'C', quote: 'A convoluted tax explainer that forces readers to re-read three paragraphs logs a longer session', explanation: 'It illustrates how unclear writing artificially boosts engaged time.' },
      { id: 'c14s-r37', number: 37, type: 'mcq', prompt: 'What limitation of post-reading feedback prompts is highlighted in Paragraph D?', options: ['A. They slow down page loading on phones', 'B. Survey fatigue leaves casual readers underrepresented', 'C. Journalists manipulate the scores', 'D. Prompts cannot be translated across languages'], instruction: 'Choose ONE letter A–D', key: 'B', paragraph: 'D', quote: 'survey fatigue limits how often readers will click feedback buttons, leaving large gaps among casual visitors.', explanation: 'Paragraph D points to survey fatigue and missing casual-visitor responses.' },
      { id: 'c14s-r38', number: 38, type: 'mcq', prompt: 'What hidden risk does personalised homepage curation create according to Paragraph E?', options: ['A. Short-term retention falls immediately', 'B. Editorial servers run out of memory', 'C. Civic awareness narrows while retention metrics look healthy', 'D. Subscribers cancel automatically'], instruction: 'Choose ONE letter A–D', key: 'C', paragraph: 'E', quote: 'report rising short-term retention while disguising a steady narrowing of civic awareness.', explanation: 'Paragraph E explains rising retention can mask narrowing civic awareness.' },
      { id: 'c14s-r39', number: 39, type: 'gap', prompt: 'Incentivising raw clicks pushes headlines toward emotional provocation and ______.', instruction: 'ONE WORD ONLY', key: 'ambiguity', paragraph: 'B', quote: 'headlines drift toward ambiguity and emotional provocation rather than clarity.', explanation: 'Paragraph B uses the exact word ambiguity.' },
      { id: 'c14s-r40', number: 40, type: 'gap', prompt: 'Tomas Novak suggests keeping at least a ______ of prominent homepage slots under human editorial choice.', instruction: 'ONE WORD ONLY', key: 'quarter', paragraph: 'E', quote: 'reserving at least a quarter of prominent slots for editor-selected public-interest reporting', explanation: 'Paragraph E specifies at least a quarter of prominent slots.' },
    ]),
  }),
])

export const C14_T1_SAMPLE_EXAM = Object.freeze({
  id: 'sample-c14-t1-template',
  isSyntheticSample: true,
  tier: 'sample',
  qualityStatus: 'sample',
  audioGrade: 'C',
  examModule: 'Academic',
  title: 'Cambridge 14 · Test 1 结构样板（原创合成，非真题）',
  subtitle: '按 IELTS Academic 真实机考结构构建的 100% 原创全科样板（听力 40 题 + 阅读 40 题 + 写作 2 篇）',
  disclaimer: '本套样板为原创合成内容，不包含任何剑桥真题文本、题目或正版录音；不计入已核验真题套数，C 级 Kokoro TTS 听力仅用于流程体验与练习。',
  license: 'Original Synthetic Sample — MIT (Non-Cambridge)',
  durationMinutes: Object.freeze({
    listening: 30,
    reading: 60,
    writing: 60,
  }),
  listening: Object.freeze({
    totalQuestions: 40,
    audioGrade: 'C',
    parts: LISTENING_PARTS,
  }),
  reading: Object.freeze({
    totalQuestions: 40,
    passages: READING_PASSAGES,
  }),
  writing: Object.freeze({
    task1: Object.freeze({
      id: 'sample-c14-t1-w1',
      section: 'W1',
      taskNumber: 1,
      minWords: 150,
      recommendedMinutes: 20,
      title: 'Writing Task 1 · Renewable Electricity Share in Three Coastal Cities (2015–2025)',
      prompt: 'The bar chart below shows the percentage of total electricity generated from renewable sources in three coastal cities — Harbourton, Cliffbay and Saltmarsh — in 2015, 2020 and 2025. Summarise the information by selecting and reporting the main features, and make comparisons where relevant. Write at least 150 words.',
      chartSvg: WRITING_TASK1_CHART_SVG,
      chartData: Object.freeze({
        caption: '原创结构样板数据，非剑桥真题',
        unit: '% of total electricity generation',
        columns: Object.freeze(['City', '2015', '2020', '2025']),
        rows: Object.freeze([
          Object.freeze(['Harbourton', '22%', '41%', '68%']),
          Object.freeze(['Cliffbay', '34%', '48%', '59%']),
          Object.freeze(['Saltmarsh', '14%', '29%', '54%']),
        ]),
      }),
      checklist: Object.freeze([
        '首段用自己的话改写题干，不照抄原句。',
        '必须包含清晰 Overview（总体均上升、Harbourton 增幅最大并反超 Cliffbay、Saltmarsh 起点最低但后期追赶迅速）。',
        '主体段按趋势与对比分组引用关键百分比，至少 150 词。',
      ]),
    }),
    task2: Object.freeze({
      id: 'sample-c14-t1-w2',
      section: 'W2',
      taskNumber: 2,
      minWords: 250,
      recommendedMinutes: 40,
      essayType: 'opinion',
      title: 'Writing Task 2 · Digital Archives vs Neighbourhood Public Libraries',
      prompt: 'Some people argue that municipalities with limited cultural budgets should invest primarily in expanding free online digital archives rather than maintaining small neighbourhood library buildings. To what extent do you agree or disagree? Give reasons for your answer and include any relevant examples from your own knowledge or experience. Write at least 250 words.',
      checklist: Object.freeze([
        '开头明确表达立场（完全同意 / 部分同意 / 不同意），不模棱两可。',
        '主体段围绕数字可及性与社区实体空间（老人、儿童、安静学习环境）展开因果论证与具体例子。',
        '结尾收束核心观点，不引入全新论点，至少 250 词。',
      ]),
    }),
  }),
})
