/**
 * 全长听力版（Full-Length Listening · 4 Parts · 40 题）— 原创合成，非真题。
 *
 * 与 cambridge/c14t1Sample.js 的关系：
 * - 题目（questions）、配图（Part 2 SVG 平面图）与答案键直接复用该样板，保证 40 题顺序与证据不变；
 * - 录音稿为全新扩写的全长考试版：Part 1/3 对话、Part 2 环导 + Part 4 讲座，
 *   保留原话题、说话人角色与答案句，加入自然干扰项与更正（如 8:30 → 8:15、ferry pier → boathouse）；
 * - 每部分开头含简短考试指令与预览时间（pauses 字段标注静音位置），无长时间空音、无重复灌水。
 *
 * 声明：不含任何剑桥大学出版社或雅思官方受版权内容；仅本地 Kokoro TTS 离线渲染（美/英声线，无澳式声线，C 级）。
 * 题目证据（explanation 中的事实）在录音稿中均有对应原句；cueTimestamps 的 quote 为本稿逐字引用，
 * 真实时间轴由 scripts/generate-listening-audio/render.py 渲染后写入 longAudioManifest.js。
 */

import { C14_T1_SAMPLE_EXAM } from '../cambridge/c14t1Sample.js'

const sampleListeningParts = C14_T1_SAMPLE_EXAM.listening.parts

function resolveAudioUrl(file) {
  const rel = `ielts-exam/full/${file}`
  // 与 Listening.jsx 同一规则：file:// 壳下 BASE_URL='/' 会指到文件系统根，须相对解析。
  if (typeof window !== 'undefined' && window.location?.protocol === 'file:') return rel
  const env = typeof import.meta !== 'undefined' && import.meta.env ? import.meta.env : null
  if (env && env.BASE_URL) {
    return `${env.BASE_URL.replace(/\/+$/, '')}/${rel}`
  }
  if (typeof document !== 'undefined' && document.baseURI) {
    return new URL(rel, document.baseURI).href
  }
  return rel
}

const audioUrl = (n) => resolveAudioUrl(`part${n}.m4a`)

const PART1_TRANSCRIPT = [
  'Announcer (GB): You will hear a conversation between a volunteer coordinator at a river-cleanup charity and a student who would like to join one of the weekend teams. First, you have some time to look at questions one to six.',
  'Coordinator (GB): Good morning, Avon Estuary Volunteer Desk — this is Colin speaking. How can I help you today?',
  'Applicant (AU): Hi Colin. My name is Freya. I walked past your poster on the harbour notice board this morning, the one about the weekend river-cleanup teams, and I would really like to sign up.',
  'Coordinator (GB): That is brilliant news, Freya — we never have enough hands on the water at this time of year. Let me take a few details first, if I may. Could I have your surname, please?',
  'Applicant (AU): Of course. It is Aldridge — A-L-D-R-I-D-G-E.',
  'Coordinator (GB): Let me read that back: A for Alpha, L, D, R, I, D, G, E. So that is Aldridge, spelled A-L-D-R-I-D-G-E. Lovely.',
  'And what postcode will you be travelling from? We organise lift-shares by area, so it makes arranging the pickups much simpler.',
  'Applicant (AU): I am over in the harbour quarter, so the postcode is BS8 4TL. That is B, S, eight, then four T L.',
  'Coordinator (GB): BS8 4TL, noted. And which day of the weekend suits you better? The Saturday crews clear floating plastic out of the main channel, while the Sunday crews cut back the invasive reeds along the towpath.',
  'Applicant (AU): Honestly, Saturday works best for me, because I work Sunday mornings at a bakery and I cannot get away before noon.',
  'Coordinator (GB): Saturday it is. The boats leave the pontoon at eight thirty sharp, but we ask every first-time volunteer to arrive fifteen minutes earlier for the safety briefing — so 8:15 for you, not 8:30.',
  'Applicant (AU): Got it: 8:15 for the briefing. Do I need to bring anything special, like boots or gloves?',
  'Coordinator (GB): The society lends out heavy gauntlet gloves and long-handled litter pickers, so please do not buy anything. All we ask you to bring from home is waterproof boots and a refillable bottle — the sun on open water is stronger than people expect.',
  'Applicant (AU): Boots and a bottle — easy. Who actually runs the boats on the day?',
  'Coordinator (GB): Each crew has a qualified skipper, and your team captain will be Rosa, a marine biologist who has volunteered with us for nine years. She pairs every newcomer with an experienced buddy, so you are never working alone in the channel.',
  'Applicant (AU): That is reassuring. Is there a registration fee for the insurance?',
  'Coordinator (GB): Your first three taster sessions are completely free. After that, if you decide to stay with us, there is an annual seasonal pass, and that is twelve pounds for the whole year — twelve for the year, not per month.',
  'Applicant (AU): Twelve pounds for the whole year is very reasonable.',
  'Announcer (GB): Before you hear the rest of the conversation, you have some time to look at questions seven to ten.',
  'Now listen carefully and answer questions seven to ten.',
  'Coordinator (GB): Right — where were we? Ah yes, the meeting point. On Saturday we gather outside the old brick boathouse, right beside the footbridge.',
  'Please do not wait at the ferry pier — we moved away from that meeting point last month because of the renovation works, and it is a ten-minute walk along the towpath from the pier to the boathouse.',
  'Applicant (AU): Good thing I asked! So what actually happens to all the rubbish we haul out? Does it just end up in landfill?',
  'Coordinator (GB): Not at all. Everything is sorted on the pontoon before we dock. Bottles and cans go straight to the city recycling depot, and the rest is weighed and logged, because the council gives us a small grant based on tonnage.',
  'Applicant (AU): I had no idea it was that organised. One more thing I should mention — I have got a mild shellfish allergy, just in case lunch is provided.',
  'Coordinator (GB): Thanks for flagging that up. Everything we serve is completely seafood-free: hot vegetable soup with fresh bread rolls, so you will be perfectly safe with us.',
  'Applicant (AU): That is a relief. And if the weather turns rough overnight, how will I know whether the shift has been cancelled?',
  'Coordinator (GB): We send a text message by seven o clock on the Saturday morning. We used to rely on email, but too many volunteers checked their inbox too late, so we switched to texts.',
  'Applicant (AU): A text by seven — understood. Actually, could my older brother come along this weekend as well? He is over from Perth for a fortnight and he loves being on the water.',
  'Coordinator (GB): He would be very welcome, but every single volunteer has to register online beforehand, and that includes family members. The safety boat needs the exact headcount before it leaves the pontoon — that is a harbour authority rule, not our choice.',
  'Applicant (AU): Fair enough — I will send him the link tonight. Thanks, Colin, you have been really helpful.',
  'Coordinator (GB): A pleasure. We will see you at the boathouse on Saturday — and bring your enthusiasm; the herons will thank you for it.',
]

const PART2_TRANSCRIPT = [
  'Announcer (GB): You will hear a guide talking to a group of visitors at a wetland nature reserve. Before you listen, you have some time to look at questions eleven to seventeen.',
  'Now listen carefully and answer questions eleven to seventeen.',
  'Reserve Guide (GB): Welcome, everyone, to Northfen Wetland Reserve — my name is Margaret and I will be your guide this morning. Before we set off, please take out the leaflet and look at the visitor map while I explain how the reserve is laid out.',
  'We are standing at the Main Gate, in the bottom-left corner of the map. From here, walk straight north along the main footpath until you pass the junction, and keep going all the way to the top-left corner of the reserve. That square timber building in the corner is the Bird Hide — location A on your map — where binoculars can be borrowed free of charge. A few people assume the hide is a café, but food is only sold back at the gate.',
  'Just to the east of the Bird Hide, still along the northern boundary and before you reach the canal, there is a long, low glass building — the Seed Nursery, marked B, where our staff raise native marsh grasses from seed for the winter planting.',
  'Now turn back south towards the main horizontal footpath. On the north side of that path, immediately south of the Seed Nursery, you will find the Solar Glasshouse — location C — where we dry reed cuttings for the roof-thatching displays.',
  'Directly across the footpath from the Solar Glasshouse, on the south side and just before you come to the Timber Bridge, is the Picnic Lawn with its sheltered benches — that is D. Some older leaflets still place the picnic area beside the Main Gate, but it was moved across the path two years ago, so trust the map in front of you.',
  'Once you cross the Timber Bridge over Reed Canal, turn right and follow the bank south. The building closest to the east bank of the canal is the Boat Shed — location E — where the canoes and the punts are stored.',
  'Further east along the same southern row sits the Volunteer Workshop — F. From the path the two sheds look almost identical, so remember: canal bank, Boat Shed; one row further east, the Workshop.',
  'And north of the bridge, right beside the canal bank, you can see our tall Weather Mast — location G — which feeds the automatic station recording wind and rainfall for the regional weather service.',
  'Announcer (GB): Before the guide continues, you have some time to look at questions eighteen to twenty.',
  'Now listen and answer questions eighteen to twenty.',
  'Reserve Guide (GB): Right, a few practical reminders before you explore on your own. First, opening times: the reserve gates open at seven o clock every morning, all year round. However, the café counter does not start serving hot meals until eleven, so do not arrive hungry at half eight expecting a full breakfast.',
  'Second, please bear with us while improvement works continue. The wooden boardwalk that circles North Pond is currently closed for plank replacement — the pond itself can still be viewed from the viewing mound. And the canoe dock stays shut every Monday for hull checks, so kayakers, please plan your week accordingly.',
  'Third, a safety point. If you intend to attempt the outer marsh trail, you must carry two mandatory items: a printed trail card, which you collect from reception before you set out, and an emergency whistle. Mobile signal drops out completely near the reed beds, so a phone on its own is not enough.',
  'Now, some background for those who are interested. This site was a working gravel quarry until 1984, when the pits flooded and the county trust began the restoration you see today. The first avocets nested on the scrape in 1991, and water voles were reintroduced along Reed Canal five years later.',
  'Reed Canal itself was dug in the 1890s to carry peat barges down to the kilns; it silted up after the railway reached the valley, and the trust re-flooded it during the restoration. The reedbeds along its banks are cut on a three-year rotation — mechanical cutting in autumn only, because nesting birds hold the banks from early spring onwards.',
  'If you want to make the most of the wildlife, come at dawn: herons fish the Reed Canal shallows in the early morning light, and kingfishers hunt from the Timber Bridge railings just after sunrise.',
  'If anyone needs a wheelchair or a mobility scooter for the gravel paths, reception keeps a small fleet — there is no charge, though a donation box sits by the till — and the hide ramp was rebuilt last spring to the same gentle gradient as the Main Gate approach.',
  'Two small requests before I hand you over to the self-guided trail. Please keep to the marked paths at all times — the marsh edges look solid, but the peat gives way without warning, and the ground-nesting birds depend on us staying out of the tall vegetation. And if you photograph anything you cannot identify, the volunteers at the information desk will happily name it for you; they keep a running species list by the door, and this year tally already includes a moth recorded here for the very first time.',
  'Finally, an invitation. The friends-of-the-reserve group meets on the third Saturday of each month, and no experience is needed for the hedgelaying and wildlife-survey teams — training and tools are provided, and the nest boxes we built last winter are already occupied.',
]

const PART3_TRANSCRIPT = [
  'Announcer (GB): You will hear a university tutor discussing a coastal research project with two of his students, Maya and Liam. First, you have some time to look at questions twenty-one to twenty-six.',
  'Now listen carefully and answer questions twenty-one to twenty-six.',
  'Tutor (GB): Come in, come in — thanks for making the early start, Maya and Liam. So, where have we got to with the coastal tide-gauge study?',
  'Maya (US): Better than last week, Professor. Originally we planned to install ultrasonic sensors at six piers around the harbour, but during the February trials the saltwater spray kept distorting the reflections — two pilot runs came out as complete nonsense. So we have switched to pressure transducers submerged in stilling wells, which the spray simply cannot reach.',
  'Liam (AU): And as a bonus, the transducers survived last weekend without a scratch, which the ultrasonic heads never would have done.',
  'Tutor (GB): Good — and what did the harbour archive give you, Liam? I believe you spent two weeks in there.',
  'Liam (AU): The biggest surprise of the project so far. Tucked behind the plan chests we discovered handwritten logbooks covering 1954 to 1978 that nobody had ever digitised. They fill a twenty-year gap in the electronic record — the digital series does not begin until decades later — so the archive has effectively doubled our usable timeline.',
  'Tutor (GB): How are you handling the handwriting? Nineteenth-century harbour clerks were not famous for their penmanship.',
  'Liam (AU): That took a while. We photographed every page at high resolution, then two of us transcribed independently and compared versions — where we disagreed, the page went to the county records office for a third reading. The tide heights themselves turned out to be surprisingly neat; it is only the marginal notes that fight back.',
  'Tutor (GB): That is a genuine find. Now, have you checked whether the pier benchmark shifted after the 1966 storm repairs?',
  'Maya (US): Yes — we compared the stone brass bolt against the inland railway survey mark on the old viaduct. It has dropped fourteen millimetres since the benchmark was cut, so we applied a uniform datum offset to the whole series before plotting any trends. Otherwise the long-term record would show a false subsidence signal.',
  'Tutor (GB): And did the harbour authority raise any objection to mounting hardware on their piers?',
  'Maya (US): Surprisingly little. Their engineer asked us to keep everything below deck level and to use removable brackets, so we designed a clamp that grips the existing ladder rungs. The trade-off is that the sensor sits in about a metre of water, which is exactly why the stilling well matters — without it, surface chop would corrupt the short-period signal.',
  'Tutor (GB): Exactly the right instinct. And where have you landed on sampling intervals? I know you two were not agreed last time.',
  'Liam (AU): We argued about it for a fortnight, honestly. I wanted one-minute bursts to catch the leading edge of each surge, but Maya pointed out the battery pack would die before the spring-tide peak — the packs only last three weeks. So we have settled on five-minute averages, with a burst mode we can trigger remotely when a storm warning is issued.',
  'Tutor (GB): A sensible compromise. Now, for the methodology chapter I want two specific appendices: the sensor calibration curve and the raw gap-filling script. Not the construction photographs, not the council minutes — those two documents, exactly as produced.',
  'Maya (US): Understood. We will also drop the wind-speed section from Chapter three altogether: the rooftop anemometer has been shielded by the new grain silo since March, so the readings after that date are worthless.',
  'Liam (AU): We did wonder about re-reporting wind from the airport station instead, but the exposure there is completely different, so we agreed it was cleaner to leave wind out and state why in the limitations.',
  'Tutor (GB): Good — and put that reasoning in a footnote, not just an appendix, so the review panel sees a considered choice rather than an omission.',
  'Tutor (GB): Agreed — better a shorter chapter you can defend than a longer one with contaminated data. Right, let us divide up the next milestones.',
  'Announcer (GB): Before the discussion continues, you have some time to look at questions twenty-seven to thirty.',
  'Now listen and answer questions twenty-seven to thirty.',
  'Tutor (GB): Maya — keep the digitised ledger audit. You have already spotted the ink-smudge errors in the 1962 volume, and I do not want that work handed over now. Liam — the storm-surge filter needs rebuilding from scratch; once it is done, re-run the cross-validation plot so we can see whether the outliers settle.',
  'The limitation note for the coastal council briefing is a joint task: both of you will co-write it — one voice, not two — because the council will quote it directly.',
  'Liam (AU): And the sediment cores? The lab technician mentioned the rig might still be available if we book early.',
  'Tutor (GB): Do not bother. Neither of you needs to collect new sediment cores — the geology lab published theirs last spring and the dataset is open access, so duplicating that work would burn a month you do not have.',
  'Maya (US): That is a relief, actually. Then Liam and I can spend that month on the council figures instead.',
  'Tutor (GB): Exactly. Send me the draft timetable by Friday, and Maya — good catch on the silo. That is precisely the kind of detail the review panel rewards.',
  'Maya (US): One scheduling question — the council briefing date moved forward a week, did it not?',
  'Tutor (GB): It did, hence the timetable. Draft the limitation note first and polish the plots afterwards; the council can read a table even while a figure is still labelled preliminary.',
  'Liam (AU): We will set up a shared folder as an audit trail, so every change to the dataset is dated.',
  'Tutor (GB): Perfect. Same time next fortnight — and bring the calibration plot, because I want to see the transducer drift with my own eyes before I sign anything.',
]

const PART4_TRANSCRIPT = [
  'Announcer (GB): You will hear the first part of a lecture on the acoustic ecology of urban canals. You have some time to look at questions thirty-one to forty.',
  'Now listen carefully and answer questions thirty-one to forty.',
  'Lecturer (GB): Good morning, everyone. Today we turn to a field most people have never heard of, even though they walk past it every day: the acoustic world beneath urban canals. Last spring a maintenance engineer in Rotterdam complained to our team about a mysterious hum in the canal beside his depot — and that phone call is, honestly, how this research programme began.',
  'The engineer hum, by the way, turned out to have a perfectly ordinary cause — a corroded pump bearing two lock gates away. But tracking it down took an underwater microphone, a boat and a very patient doctoral student, and along the way we recorded a soundscape far richer than anyone had expected. That is really the theme of this morning: the water beneath a city is not silent, and treating it as silent carries real costs.',
  'The first thing to understand is that sound behaves very differently underwater. Because water transmits it roughly four times faster than air — not twice, as many people guess, but four times — even a narrow industrial waterway is a busy, crowded soundscape, and sounds carry for hundreds of metres along it.',
  'How do we measure this? Historically, canal managers judged water quality through chemical tests: dissolved oxygen, nitrate levels, that kind of thing. Those tests remain valuable, but bottle sampling misses everything biological. Listening underwater with a waterproof microphone — called a hydrophone — reveals patterns that no bottle can catch.',
  'In our three-year survey across four northern European cities, the dominant low-frequency noise turned out to come not from canal barges, as almost everyone assumes, but from road bridges vibrating overhead. The traffic loads the bridge deck, the deck behaves like a drumhead, and the whole structure hums into the water below.',
  'Barges deserve a mention here, if only because one early reviewer insisted we had mislabelled our files. A passing barge does produce spectacular noise, but it goes by in ninety seconds, while a bridge vibrates from six in the morning until ten at night. Duration, not loudness, is what makes the bridges the dominant source — and you can feel the difference yourselves: stand on any footbridge during the evening rush and the handrail buzzes under your palm.',
  'That rumble sits below two hundred hertz, which is precisely inside the hearing band of freshwater perch and carp. When bridge vibration spikes during the weekday rush hours, the young fish abandon the open channel and crowd into brick recesses along the bank, where the masonry absorbs some of the vibration. On quiet Sundays they spread out again.',
  'Fortunately, the canal geometry itself also offers shelter. Submerged aquatic plants trap tiny gas bubbles on their leaves, and those bubbles scatter the sound waves, cutting the noise intensity by up to nine decibels. A canal with dense weed beds can be, acoustically, a completely different habitat from a dredged concrete channel just fifty metres away.',
  'Where plant cover is too sparse, engineers have tested porous concrete tiles mounted along the vertical quay walls. Unlike smooth steel pilings, which reflect the noise straight back into the channel, the rough tiles absorb mid-range echoes — and the fish seem to approve: our cameras logged twice as many juveniles beside the tiled sections.',
  'The recordings also picked up something none of us expected: a seasonal chorus. In late May, male water boatmen — small aquatic insects barely a centimetre long — rub ridges on their legs to produce clicking calls loud enough to register ten metres away. For two weeks each spring, the whole canal system sings.',
  'What intrigues us most is what the chorus is actually for. The leading hypothesis is that the clicks help the insects find one another in water so murky that visibility ends a few centimetres ahead — sound is simply the only channel left open. And because these insects are sensitive to pollution, a strong chorus doubles as an early-warning sign that a canal water quality has genuinely recovered.',
  'Now, why should city councils care about any of this? Practicality, mostly. A single moored listening unit can log continuous data for sixty days without a technician ever visiting the site, which makes it cheaper per day than almost any water-quality instrument in the council cupboard.',
  'The raw audio files are enormous, of course, so our team trained lightweight classifiers to flag unusual events automatically — unauthorised pump discharges, for example, or collapsing embankment timber — and alert the duty officer the same morning instead of months later.',
  'The same classifiers, incidentally, have become cheap enough for school projects — a hobby recorder, a waterproof case and an ordinary laptop will do. Two of the unusual events in our dataset were first flagged by a secondary school in Amsterdam, which pleased their physics teacher enormously and us only slightly less.',
  'Looking ahead, planners are beginning to integrate underwater quiet zones into waterfront redesigns, much as we already protect quiet corners in city parks. The lesson of the last three years is simple: acoustic comfort matters below the surface just as much as it does along the towpath. Thank you — next week we move from canals to harbour piers.',
]

const cue = (q, speaker, accent, quote) => ({ q, speaker, accent, quote })

export const LONG_LISTENING_PARTS = Object.freeze([
  Object.freeze({
    part: 1,
    section: 'L1',
    title: 'Part 1 · Community River-Cleanup Volunteer Registration (Full-Length Edition)',
    isFullLength: true,
    basedOn: 'sample-c14-t1-template',
    audioGrade: 'C',
    audioNotice: '全长原创合成版：本地 Kokoro TTS（美/英声线，无澳式声线） 离线渲染（C 级），非剑桥真题原声；题目与答案键复用 c14t1Sample.js。',
    accents: Object.freeze(['GB', 'AU']),
    speakers: Object.freeze([
      { role: 'Announcer', accent: 'GB' },
      { role: 'Coordinator', accent: 'GB' },
      { role: 'Applicant', accent: 'AU' },
    ]),
    transcript: PART1_TRANSCRIPT.join('\n'),
    pauses: Object.freeze([
      Object.freeze({ afterLine: 0, sec: 8, label: 'preview questions 1-6' }),
      Object.freeze({ afterLine: 18, sec: 7, label: 'preview questions 7-10' }),
    ]),
    cueTimestamps: Object.freeze([
      cue(1, 'Coordinator', 'GB', 'spelled A-L-D-R-I-D-G-E'),
      cue(2, 'Applicant', 'AU', 'the postcode is BS8 4TL'),
      cue(3, 'Applicant', 'AU', 'Saturday works best for me'),
      cue(4, 'Coordinator', 'GB', 'arrive fifteen minutes earlier for the safety briefing — so 8:15'),
      cue(5, 'Coordinator', 'GB', 'waterproof boots and a refillable bottle'),
      cue(6, 'Coordinator', 'GB', 'twelve pounds for the whole year'),
      cue(7, 'Coordinator', 'GB', 'outside the old brick boathouse'),
      cue(8, 'Coordinator', 'GB', 'hot vegetable soup with fresh bread rolls'),
      cue(9, 'Coordinator', 'GB', 'text message by seven o clock'),
      cue(10, 'Coordinator', 'GB', 'register online beforehand'),
    ]),
    questions: sampleListeningParts[0].questions,
    audioUrl: audioUrl(1),
  }),
  Object.freeze({
    part: 2,
    section: 'L2',
    title: 'Part 2 · Orientation Tour of Northfen Wetland Reserve (Full-Length Edition)',
    isFullLength: true,
    basedOn: 'sample-c14-t1-template',
    audioGrade: 'C',
    audioNotice: '全长原创合成版：含复用 SVG 平面图与本地 Kokoro TTS（美/英声线，无澳式声线）（C 级），非剑桥真题原声。',
    accents: Object.freeze(['GB']),
    speakers: Object.freeze([
      { role: 'Announcer', accent: 'GB' },
      { role: 'Reserve Guide', accent: 'GB' },
    ]),
    diagramSvg: sampleListeningParts[1].diagramSvg,
    transcript: PART2_TRANSCRIPT.join('\n'),
    pauses: Object.freeze([
      Object.freeze({ afterLine: 0, sec: 8, label: 'preview questions 11-17' }),
      Object.freeze({ afterLine: 10, sec: 7, label: 'preview questions 18-20' }),
    ]),
    cueTimestamps: Object.freeze([
      cue(11, 'Reserve Guide', 'GB', 'That square timber building in the corner is the Bird Hide'),
      cue(12, 'Reserve Guide', 'GB', 'the Seed Nursery, marked B'),
      cue(13, 'Reserve Guide', 'GB', 'immediately south of the Seed Nursery'),
      cue(14, 'Reserve Guide', 'GB', 'Directly across the footpath from the Solar Glasshouse'),
      cue(15, 'Reserve Guide', 'GB', 'the Boat Shed — location E'),
      cue(16, 'Reserve Guide', 'GB', 'the Volunteer Workshop — F'),
      cue(17, 'Reserve Guide', 'GB', 'Weather Mast — location G'),
      cue(18, 'Reserve Guide', 'GB', 'does not start serving hot meals until eleven'),
      cue(19, 'Reserve Guide', 'GB', 'canoe dock stays shut every Monday'),
      cue(20, 'Reserve Guide', 'GB', 'printed trail card, which you collect from reception'),
    ]),
    questions: sampleListeningParts[1].questions,
    audioUrl: audioUrl(2),
  }),
  Object.freeze({
    part: 3,
    section: 'L3',
    title: 'Part 3 · Seminar Discussion on Coastal Tide-Gauge Dissertation (Full-Length Edition)',
    isFullLength: true,
    basedOn: 'sample-c14-t1-template',
    audioGrade: 'C',
    audioNotice: '全长原创合成版：本地 Kokoro TTS（美/英声线，无澳式声线） 离线渲染（C 级），非剑桥真题原声；题目与答案键复用 c14t1Sample.js。',
    accents: Object.freeze(['GB', 'US', 'AU']),
    speakers: Object.freeze([
      { role: 'Announcer', accent: 'GB' },
      { role: 'Tutor', accent: 'GB' },
      { role: 'Maya', accent: 'US' },
      { role: 'Liam', accent: 'AU' },
    ]),
    transcript: PART3_TRANSCRIPT.join('\n'),
    pauses: Object.freeze([
      Object.freeze({ afterLine: 0, sec: 8, label: 'preview questions 21-26' }),
      Object.freeze({ afterLine: 20, sec: 7, label: 'preview questions 27-30' }),
    ]),
    cueTimestamps: Object.freeze([
      cue(21, 'Maya', 'US', 'saltwater spray kept distorting the reflections'),
      cue(22, 'Liam', 'AU', 'handwritten logbooks covering 1954 to 1978'),
      cue(23, 'Maya', 'US', 'compared the stone brass bolt against the inland railway survey mark'),
      cue(24, 'Liam', 'AU', 'battery pack would die before the spring-tide peak'),
      cue(25, 'Tutor', 'GB', 'the sensor calibration curve and the raw gap-filling script'),
      cue(26, 'Maya', 'US', 'shielded by the new grain silo'),
      cue(27, 'Tutor', 'GB', 'keep the digitised ledger audit'),
      cue(28, 'Tutor', 'GB', 'storm-surge filter needs rebuilding'),
      cue(29, 'Tutor', 'GB', 'both of you will co-write it'),
      cue(30, 'Tutor', 'GB', 'Neither of you needs to collect new sediment cores'),
    ]),
    questions: sampleListeningParts[2].questions,
    audioUrl: audioUrl(3),
  }),
  Object.freeze({
    part: 4,
    section: 'L4',
    title: 'Part 4 · Lecture on Acoustic Ecology of Urban Canals (Full-Length Edition)',
    isFullLength: true,
    basedOn: 'sample-c14-t1-template',
    audioGrade: 'C',
    audioNotice: '全长原创合成版：本地 Kokoro TTS（美/英声线，无澳式声线） 离线渲染（C 级），非剑桥真题原声；题目与答案键复用 c14t1Sample.js。',
    accents: Object.freeze(['GB']),
    speakers: Object.freeze([
      { role: 'Announcer', accent: 'GB' },
      { role: 'Lecturer', accent: 'GB' },
    ]),
    transcript: PART4_TRANSCRIPT.join('\n'),
    pauses: Object.freeze([
      Object.freeze({ afterLine: 0, sec: 10, label: 'preview questions 31-40' }),
    ]),
    cueTimestamps: Object.freeze([
      cue(31, 'Lecturer', 'GB', 'roughly four times faster than air'),
      cue(32, 'Lecturer', 'GB', 'waterproof microphone — called a hydrophone'),
      cue(33, 'Lecturer', 'GB', 'road bridges vibrating overhead'),
      cue(34, 'Lecturer', 'GB', 'crowd into brick recesses along the bank'),
      cue(35, 'Lecturer', 'GB', 'trap tiny gas bubbles on their leaves'),
      cue(36, 'Lecturer', 'GB', 'porous concrete tiles'),
      cue(37, 'Lecturer', 'GB', 'smooth steel pilings'),
      cue(38, 'Lecturer', 'GB', 'rub ridges on their legs'),
      cue(39, 'Lecturer', 'GB', 'continuous data for sixty days'),
      cue(40, 'Lecturer', 'GB', 'unauthorised pump discharges'),
    ]),
    questions: sampleListeningParts[3].questions,
    audioUrl: audioUrl(4),
  }),
])

export const LONG_LISTENING_TOTAL_QUESTIONS = 40
