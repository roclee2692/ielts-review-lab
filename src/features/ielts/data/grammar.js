// Original grammar training items for IELTS reading/writing. Written for this
// project (no exam or textbook items are copied). Closed kinds are checked
// deterministically; 长难句分析 uses structured sub-questions plus a chunk
// breakdown so the learner can see how the sentence is built.

const choice = (id, topic, prompt, options, answer, explanation, rule) => ({
  id, topic, kind: 'choice', prompt, options, answer, explanation, rule,
})
const errorItem = (id, topic, stem, options, answer, explanation, rule) => ({
  id, topic, kind: 'error', prompt: stem, stem, options, answer, explanation, rule,
})
const cloze = (id, topic, prompt, accept, display, explanation, rule) => ({
  id, topic, kind: 'cloze', prompt, accept, display, explanation, rule,
})
const analysis = (id, sentence, steps, chunks, translation, explanation, rule) => ({
  id, topic: 'longsentence', kind: 'analysis', prompt: sentence, sentence, steps, chunks, translation, explanation, rule,
})

export const GRAMMAR_TOPICS = Object.freeze([
  {
    id: 'tense',
    title: '时态',
    description: '一般时、完成时、进行时与“过去的过去”；图表与时间状语是主要线索。',
    items: [
      choice('tense-01', 'tense', 'By the time the survey was published, the researchers ___ the data for three years.', ['collected', 'have collected', 'had been collecting', 'collect'], 2, '“By the time + 一般过去时”表示过去某时点之前已经开始并持续的动作，用过去完成进行时 had been collecting，强调持续了三年。', 'by the time + 过去时 → 主句过去完成（进行）时'),
      errorItem('tense-02', 'tense', 'When the government announced the new policy, it has already attracted widespread criticism.', ['announced', 'the new policy', 'has already attracted', 'widespread criticism'], 2, '政策受到批评发生在“宣布”之前，即“过去的过去”，应用过去完成时 had already attracted。', '过去某动作之前已完成 → had + 过去分词'),
      cloze('tense-03', 'tense', 'The museum ___ (receive) more than 20,000 visitors since it reopened last spring.', ['has received'], 'has received', 'since 引导的时间状语从句用一般过去时，主句表示从过去持续到现在的结果，用现在完成时 has received。', 'since + 一般过去时 → 主句现在完成时'),
      choice('tense-04', 'tense', 'In 2040, the proportion of people over 65 ___ to reach 25%.', ['is projected', 'was projected', 'has projected', 'projects'], 0, '“be projected to do”表示“预计将……”，描述未来预测用一般现在时的被动 is projected。', 'be projected / expected to do 表将来预测'),
      errorItem('tense-05', 'tense', 'By 2019, the company has opened five branches in rural areas.', ['By 2019', 'the company', 'has opened', 'five branches'], 2, 'By 2019 指过去某时点之前，应用过去完成时 had opened，而不是现在完成时 has opened。', 'by + 过去时间 → 过去完成时'),
      choice('tense-06', 'tense', 'While the number of cyclists rose steadily, car use ___ over the same period.', ['falls', 'has fallen', 'fell', 'is falling'], 2, '全句描述过去同一时期的两组数据，while 前后时态一致，均用一般过去时；rose 对应 fell。', '描述过去图表：一般过去时；while 前后并列一致'),
      choice('tense-07', 'tense', 'The library ___ open until 9 p.m. since the new timetable was introduced.', ['is', 'has been', 'was', 'had been'], 1, 'since 引导的时间状语从句用一般过去时，主句表示从过去持续到现在的状态，用现在完成时 has been open。', 'since + 过去时从句 → 主句现在完成时'),
      errorItem('tense-08', 'tense', 'Last year, the number of visitors to the museum was increased by 15%.', ['Last year', 'the number of visitors', 'was increased', 'by 15%'], 2, '表示数据“上升”时 increase 作不及物动词，用主动语态 increased；was increased 表示“被增加”，与语境不符。', '数据上升：increase 不及物，不用被动'),
      cloze('tense-09', 'tense', 'By the end of next year, the city ___ (build) three new bridges.', ['will have built'], 'will have built', '“by + 将来时间”表示到将来某时点之前完成的动作，用将来完成时 will have built。', 'by + 将来时间 → will have done'),
    ],
  },
  {
    id: 'agreement',
    title: '主谓一致',
    description: 'the number of / a number of、neither…nor、one of… 等高频考点。',
    items: [
      errorItem('agreement-01', 'agreement', 'The number of students who choose online courses have risen sharply in recent years.', ['The number of', 'who choose', 'have risen', 'in recent years'], 2, '主语中心词是 the number（……的数量），谓语用单数，应为 has risen；a number of students 才用复数谓语。', 'the number of + 复数名词 → 单数谓语'),
      choice('agreement-02', 'agreement', 'Neither the teachers nor the headmaster ___ willing to shorten the summer holiday.', ['were', 'was', 'have been', 'are'], 1, 'neither…nor… 连接并列主语时遵循就近原则，靠近谓语的 the headmaster 是单数，用 was。', 'neither A nor B → 谓语与 B 一致'),
      cloze('agreement-03', 'agreement', 'A growing number of cities ___ (be) investing in public transport.', ['are'], 'are', 'a (growing) number of + 复数名词作主语时谓语用复数，故填 are。', 'a number of + 复数名词 → 复数谓语'),
      choice('agreement-04', 'agreement', 'The data collected from the three schools ___ that attendance has improved.', ['suggest', 'suggests', 'is suggesting', 'was suggested'], 0, '在学术语境中 data 常作复数，谓语用 suggest；collected from… 是过去分词短语修饰 data。', 'data 学术语境常作复数；分词短语不改变主语'),
      errorItem('agreement-05', 'agreement', 'One of the main reasons for the decline in bird populations are the loss of natural habitats.', ['One of the main reasons', 'for the decline', 'are', 'the loss of'], 2, '主语中心词是 One，谓语用单数 is；of the main reasons 只是修饰成分。', 'one of + 复数名词 → 单数谓语'),
      choice('agreement-06', 'agreement', 'Every one of the participants ___ given a copy of the report before the discussion began.', ['were', 'was', 'have been', 'are'], 1, 'every one of + 复数名词作主语，谓语用单数 was。', 'every one / each of + 复数名词 → 单数谓语'),
      choice('agreement-07', 'agreement', 'The police ___ investigating the cause of the fire.', ['is', 'are', 'was', 'has been'], 1, 'police 是集合名词，指警方人员时谓语用复数 are。', 'police / people / cattle 作主语 → 复数谓语'),
      errorItem('agreement-08', 'agreement', 'Each of the students who attended the lecture were given a handout.', ['Each of the students', 'who attended', 'were given', 'a handout'], 2, '主语中心词是 Each，谓语用单数 was given；of the students 与 who 从句都只是修饰成分。', 'each of + 复数名词 → 单数谓语'),
      cloze('agreement-09', 'agreement', 'The percentage of households owning a car ___ (have) risen steadily since 2000.', ['has'], 'has', '主语中心词是 the percentage（……的比例），谓语用单数 has；of households 是修饰语。', 'the percentage of + 复数名词 → 单数谓语'),
    ],
  },
  {
    id: 'nonfinite',
    title: '非谓语动词',
    description: '不定式、动名词、分词作状语与 with 复合结构；先找逻辑主语。',
    items: [
      choice('nonfinite-01', 'nonfinite', '___ from the top of the hill, the town looks like a small garden.', ['Seeing', 'Seen', 'To see', 'Having seen'], 1, '主句主语 the town 与 see 是被动关系（城镇被从山顶看），用过去分词 Seen 作状语。', '过去分词作状语：主句主语被动承受动作'),
      errorItem('nonfinite-02', 'nonfinite', 'Encouraged by the early results, the team decided conducting a larger trial.', ['Encouraged', 'the early results', 'decided conducting', 'a larger trial'], 2, 'decide 后接不定式，应为 decided to conduct；encouraged by… 是过去分词短语作原因状语。', 'decide to do；manage to do；afford to do'),
      cloze('nonfinite-03', 'nonfinite', 'The new law aims ___ (reduce) the amount of plastic waste produced by supermarkets.', ['to reduce'], 'to reduce', 'aim 后接不定式 aim to do sth；produced by supermarkets 是过去分词短语修饰 waste。', 'aim to do sth'),
      choice('nonfinite-04', 'nonfinite', 'With so many people ___ to the city, housing prices have continued to rise.', ['move', 'moved', 'moving', 'to move'], 2, 'with + 名词 + 现在分词表示主动、正在进行的动作：people 主动迁入城市，用 moving。', 'with + 宾语 + doing（主动/进行）/ done（被动/完成）'),
      errorItem('nonfinite-05', 'nonfinite', 'Having finished his homework, the television was turned on by the boy.', ['Having finished', 'his homework', 'the television was turned on', 'by the boy'], 2, '分词短语 Having finished… 的逻辑主语必须与主句主语一致；主句主语应是人 the boy，而不是 the television。', '分词作状语：逻辑主语必须等于主句主语'),
      choice('nonfinite-06', 'nonfinite', 'The report recommends ___ the number of cars in the city centre by raising parking charges.', ['to reduce', 'reduce', 'reducing', 'reduced'], 2, 'recommend 后接动名词 recommend doing sth（也可接 that 从句），不接不定式。', 'recommend / suggest / avoid + doing'),
      choice('nonfinite-07', 'nonfinite', 'The company is considering ___ its headquarters to a smaller city.', ['to move', 'move', 'moving', 'moved'], 2, 'consider 后接动名词 consider doing sth，不接不定式。', 'consider / suggest / avoid / finish + doing'),
      errorItem('nonfinite-08', 'nonfinite', 'Not knowing what to say, there was an awkward silence in the room.', ['Not knowing', 'what to say', 'there was', 'an awkward silence'], 2, '分词短语 Not knowing… 的逻辑主语必须是人，不能是 there was；可改为 Not knowing what to say, the students fell silent. 或 The students did not know what to say, and there was an awkward silence.', '分词作状语：逻辑主语必须与主句主语一致'),
      cloze('nonfinite-09', 'nonfinite', 'The bridge, ___ (build) in 1890, is still used by local residents.', ['built'], 'built', 'bridge 与 build 是被动关系且动作已完成，用过去分词 built 作后置定语（= which was built）。', '过去分词作定语：被动 + 完成'),
    ],
  },
  {
    id: 'clause',
    title: '从句',
    description: '定语从句、名词性从句、状语从句与连词使用规则。',
    items: [
      choice('clause-01', 'clause', 'The book ___ I borrowed from the library was written in the 19th century.', ['which', 'who', 'whose', 'what'], 0, '先行词 the book 指物，关系代词在从句中作 borrowed 的宾语，用 which（或 that）。', '关系代词作宾语：which / that 可省'),
      errorItem('clause-02', 'clause', 'Although the cost of solar panels has fallen, but many households still cannot afford them.', ['Although', 'has fallen', 'but', 'cannot afford'], 2, 'although 与 but 不能同时使用；保留 Although 引导让步从句，去掉 but。', 'although / though 不与 but 连用'),
      cloze('clause-03', 'clause', 'The city has built a new cycling lane, ___ has encouraged more residents to commute by bike.', ['which'], 'which', '逗号后是非限制性定语从句，指代前面整件事或 cycling lane，用 which，不能用 that。', '逗号 + which 非限制性定语从句'),
      choice('clause-04', 'clause', '___ makes the scheme unusual is that it is run entirely by volunteers.', ['That', 'Which', 'What', 'It'], 2, '主语从句缺少主语成分，用 What 引导（What = the thing that）；that 引导主语从句时从句成分完整。', 'What 引导主语从句并在从句中作主语'),
      errorItem('clause-05', 'clause', 'The reason why many people fail to keep their resolutions is because they set unrealistic goals.', ['why', 'fail to keep', 'is because', 'unrealistic goals'], 2, 'The reason why… is that… 是固定结构，表语从句用 that，不用 because。', 'The reason why… is that…'),
      choice('clause-06', 'clause', 'The report does not say ___ the new tax will take effect.', ['that', 'what', 'when', 'which'], 2, '宾语从句成分完整，需要一个表示时间的连接词；when 引导宾语从句作 say 的宾语，表示“何时生效”。', '宾语从句按意义选连接词：when / whether / how'),
      choice('clause-07', 'clause', 'The village ___ we stayed last summer has changed a great deal.', ['which', 'where', 'that', 'when'], 1, '先行词 village 是地点，从句 we stayed 成分完整（不及物动词 stay），缺地点状语，用关系副词 where（= in which）。', '地点先行词 + 从句缺状语 → where'),
      errorItem('clause-08', 'clause', 'The teacher asked us that why we had not handed in our essays.', ['asked us', 'that why', 'we had not handed in', 'our essays'], 1, 'why 本身就能引导宾语从句，不能再与 that 连用，应为 asked us why…。', '疑问词引导宾语从句时不加 that'),
      cloze('clause-09', 'clause', '___ the new stadium will be completed on time depends on the weather.', ['whether'], 'Whether', '主语从句表示“是否……”，用 Whether 引导，位于句首不能用 if；谓语 depends 用单数。', '句首主语从句“是否”用 whether，不用 if'),
    ],
  },
  {
    id: 'article',
    title: '冠词',
    description: 'a/an/the 与零冠词；固定短语、泛指与特指、独一无二职位。',
    items: [
      choice('article-01', 'article', 'The number of people cycling to work has risen by ___ third over the past five years.', ['a', 'an', 'the', '/'], 0, '“a third”表示“三分之一”，用不定冠词 a。', 'a third / a quarter 表分数'),
      errorItem('article-02', 'article', 'The pollution is one of the most serious problems facing urban residents today.', ['The pollution', 'one of', 'the most serious', 'facing'], 0, 'pollution 是不可数抽象名词，泛指“污染”时不加 the，应为 Pollution is…。', '不可数抽象名词泛指用零冠词'),
      cloze('article-03', 'article', 'Playing ___ piano has been shown to improve concentration in young children.', ['the'], 'the', 'play 与乐器连用时加定冠词 the：play the piano；球类运动则不加冠词。', 'play the + 乐器；play + 球类'),
      choice('article-04', 'article', 'She was elected ___ chairperson of the committee at the age of 28.', ['a', 'an', 'the', '/'], 3, '表示独一无二的职位、头衔作补语或同位语时不加冠词：be elected chairperson。', '独一无二职位作补语：零冠词'),
      errorItem('article-05', 'article', 'A number of the students who joined the trip said they would recommend it to the others.', ['A number of', 'who joined', 'to the others', 'would recommend'], 2, '泛指“其他人”用 others，不加 the；the others 指“剩下的全部人”，与语境不符。', 'others 泛指；the others 特指剩余全部'),
      choice('article-06', 'article', '___ information you find online should always be checked against a reliable source.', ['An', 'The', 'A', '/'], 1, 'information 被 you find online 限定，表特指，用 The；且 information 不可数，不能用 a/an。', '被定语从句限定的不可数名词 → the'),
      choice('article-07', 'article', 'The survey found that ___ number of young people reading newspapers regularly has fallen.', ['a', 'an', 'the', '/'], 2, '“the number of + 复数名词”表示“……的数量”，谓语用单数 has fallen；a number of 意为“许多”，谓语用复数。', 'the number of … has；a number of … have'),
      errorItem('article-08', 'article', 'The children usually go to the school by bus in the morning.', ['The children', 'go to the school', 'by bus', 'in the morning'], 1, 'go to school 表示“去上学”这一功能，不加冠词；go to the school 指去学校这栋建筑。', 'go to school / go to bed / go to church 不加 the'),
      cloze('article-09', 'article', 'He is studying to become ___ engineer, and he hopes to work abroad.', ['an'], 'an', 'engineer 以元音音素 /e/ 开头，用不定冠词 an。', 'a / an 看发音首音素，不看首字母'),
    ],
  },
  {
    id: 'preposition',
    title: '介词',
    description: '动词/名词/形容词的固定搭配与常见误用。',
    items: [
      choice('preposition-01', 'preposition', 'The rise in obesity can be attributed ___ a combination of poor diet and lack of exercise.', ['to', 'for', 'with', 'by'], 0, 'attribute A to B（把 A 归因于 B）的被动形式是 be attributed to。', 'attribute A to B / be attributed to'),
      errorItem('preposition-02', 'preposition', 'Despite of the heavy rain, the outdoor concert continued as planned.', ['Despite of', 'the heavy rain', 'continued', 'as planned'], 0, 'despite 是介词，后面直接接名词，不能加 of；也可用 in spite of。', 'despite + 名词；in spite of + 名词'),
      cloze('preposition-03', 'preposition', 'The government has invested heavily ___ public transport in rural areas.', ['in'], 'in', 'invest in sth 表示“投资于……”，in 不可省略。', 'invest in / invest heavily in'),
      choice('preposition-04', 'preposition', 'The new regulations will come into effect ___ the beginning of next year.', ['at', 'on', 'in', 'by'], 0, '“在……开始时”用 at the beginning of；in the beginning 意为“起初”，不接 of 短语。', 'at the beginning of + 时间'),
      errorItem('preposition-05', 'preposition', 'The chart provides information of the changes in household spending between 2000 and 2020.', ['provides', 'information of', 'in household spending', 'between 2000 and 2020'], 1, '表示“关于……的信息”用 information about/on，不用 of。', 'information about / on sth'),
      choice('preposition-06', 'preposition', 'The seminar was postponed ___ the speaker’s sudden illness.', ['due to', 'although', 'despite', 'owing'], 0, 'due to 是介词短语，后接名词短语表原因；although 引导从句，despite 表让步，owing 必须与 to 连用。', 'due to / because of / owing to + 名词短语'),
      choice('preposition-07', 'preposition', 'The new policy has had a positive effect ___ the number of people cycling to work.', ['on', 'in', 'to', 'for'], 0, 'have an effect on sth 是固定搭配，表示“对……有影响”。', 'have an effect / impact / influence on'),
      errorItem('preposition-08', 'preposition', 'The government has taken measures for reducing air pollution in major cities.', ['has taken', 'measures for', 'reducing', 'in major cities'], 1, 'take measures to do sth 表示“采取措施做某事”，用不定式 to reduce，不用 for doing。', 'take measures / steps to do sth'),
      cloze('preposition-09', 'preposition', 'The museum is open ___ the public every day except Monday.', ['to'], 'to', 'be open to the public 表示“向公众开放”，介词用 to。', 'open to the public'),
    ],
  },
  {
    id: 'subjunctive',
    title: '虚拟语气',
    description: 'if 虚拟、wish、suggest/recommend + (should) do、It is essential that… 与倒装。',
    items: [
      choice('subjunctive-01', 'subjunctive', 'If the government ___ more in preventive healthcare, fewer people would need hospital treatment today.', ['invested', 'had invested', 'invests', 'would invest'], 1, '从句指过去（本应投资却没投），主句用 would need + today 指现在结果，属于混合虚拟：从句用 had invested。', '混合虚拟：从句与过去相反 had done；主句与现在相反 would do'),
      errorItem('subjunctive-02', 'subjunctive', 'The committee recommended that the new policy is implemented without delay.', ['recommended', 'that', 'is implemented', 'without delay'], 2, 'recommend 后的宾语从句用虚拟语气 (should) be implemented，should 可省略。', 'suggest / recommend / demand / insist + that + (should) do'),
      cloze('subjunctive-03', 'subjunctive', 'I wish I ___ (have) more time to prepare for the test yesterday.', ['had had'], 'had had', 'wish 后的从句表示与过去事实相反，用过去完成时 had had。', 'wish + 过去完成时（与过去相反）'),
      choice('subjunctive-04', 'subjunctive', '___ it not been for the volunteers, the festival could not have taken place.', ['If', 'Were', 'Had', 'Should'], 2, '省略 if 的虚拟倒装：Had it not been for… = If it had not been for…，表示“要不是……”。', 'Had it not been for… = If it had not been for…'),
      choice('subjunctive-05', 'subjunctive', 'It is essential that every applicant ___ the form in person.', ['submits', 'submitted', 'submit', 'will submit'], 2, 'It is essential/important/necessary that… 后用虚拟语气 (should) submit，should 可省略。', 'It is essential that + (should) do'),
      errorItem('subjunctive-06', 'subjunctive', 'If I would be you, I would accept the offer without hesitation.', ['would be', 'you', 'would accept', 'without hesitation'], 0, '与现在事实相反的虚拟条件句，从句谓语用过去式 were，不用 would be。', 'If + 主语 + were / 过去式，主句 would do'),
      choice('subjunctive-07', 'subjunctive', 'The manager insisted that the meeting ___ until the following week.', ['is postponed', 'be postponed', 'was postponed', 'postpones'], 1, 'insist 表示“坚持要求”时，后接宾语从句用虚拟语气 (should) be postponed。', 'insist（坚持要求）+ that + (should) do'),
      errorItem('subjunctive-08', 'subjunctive', 'If she studied harder last year, she would have passed the exam.', ['studied', 'harder', 'would have passed', 'the exam'], 0, '从句指去年（与过去事实相反），应用过去完成时 had studied；主句 would have passed 对应过去。', '与过去相反：If + had done，主句 would have done'),
      cloze('subjunctive-09', 'subjunctive', 'It is high time that the government ___ (take) action to reduce plastic waste.', ['took'], 'took', 'It is high time that… 后接虚拟语气，谓语用一般过去时 took（或 should take）。', 'It is high time that + 过去式'),
    ],
  },
  {
    id: 'parallel',
    title: '平行结构',
    description: 'and/or/but 连接成分要对称；比较对象与列举形式一致。',
    items: [
      errorItem('parallel-01', 'parallel', 'The course aims to help students improve their writing, build confidence and learning how to work in teams.', ['to help', 'improve their writing', 'learning how to', 'work in teams'], 2, 'and 连接的三个成分应与 improve、build 形式一致，用 learn how to work in teams。', 'A, B and C 并列：形式一致'),
      choice('parallel-02', 'parallel', 'The new library is not only spacious but also ___.', ['it is well lit', 'well lit', 'has good lighting', 'lighting is good'], 1, 'not only… but also… 连接两个并列的形容词，spacious 对应 well lit。', 'not only A but also B：词性/结构对称'),
      errorItem('parallel-03', 'parallel', 'Walking to work is cheaper than to take the bus every morning.', ['Walking to work', 'cheaper than', 'to take the bus', 'every morning'], 2, '比较对象要平行：Walking to work 与 taking the bus 对应，应为 than taking the bus。', '比较结构：动名词与动名词对应'),
      choice('parallel-04', 'parallel', 'The role requires patience, attention to detail and ___.', ['being able to work in a team', 'the ability to work in a team', 'able to work in a team', 'to work in a team'], 1, 'and 前面是名词短语 patience、attention to detail，后面也应用名词短语 the ability to work in a team。', '列举并列：名词短语对名词短语'),
      errorItem('parallel-05', 'parallel', 'She is responsible for planning the schedule, organising the venue and to contact the speakers.', ['responsible for', 'planning the schedule', 'organising the venue', 'to contact the speakers'], 3, '介词 for 后的并列宾语用动名词：planning, organising and contacting the speakers。', '介词后的并列：doing, doing and doing'),
      choice('parallel-06', 'parallel', 'The policy benefits not only low-income families but also ___.', ['it helps small businesses', 'small businesses', 'for small businesses', 'helping small businesses'], 1, 'not only 后接名词短语 low-income families，but also 后也接名词短语 small businesses。', 'not only + 名词，but also + 名词'),
      errorItem('parallel-07', 'parallel', 'The survey asked respondents about their age, income and how much they exercised.', ['asked respondents', 'about their age', 'income', 'how much they exercised'], 3, '介词 about 后的并列宾语应为名词短语：their age, income and exercise habits；how much they exercised 是从句，与名词不平行。', '介词后的并列：名词短语对名词短语'),
      choice('parallel-08', 'parallel', 'The new system is faster, cheaper and ___ than the old one.', ['more reliable', 'it is more reliable', 'reliability', 'relying more'], 0, 'and 前是形容词比较级 faster、cheaper，后面也应为比较级 more reliable。', '并列比较级：faster, cheaper and more reliable'),
      errorItem('parallel-09', 'parallel', 'She spends her weekends either reading novels or she goes hiking in the mountains.', ['spends her weekends', 'either reading novels', 'or she goes hiking', 'in the mountains'], 2, 'either… or… 连接并列成分：either reading novels or hiking（与 reading 同为动名词），不能换成完整句子。', 'either doing A or doing B'),
    ],
  },
  {
    id: 'longsentence',
    title: '长难句分析',
    description: '先找主句主谓，再切分从句与修饰成分，最后确定逻辑与指代。',
    items: [
      analysis(
        'long-01',
        'Although the researchers acknowledged that the sample was small, they argued that the findings were still significant because similar patterns had been observed in three earlier studies.',
        [
          { prompt: '主句的核心主谓是什么？', options: ['the researchers acknowledged', 'they argued', 'the findings were still significant', 'similar patterns had been observed'], answer: 1, explanation: 'Although 引导让步从句；逗号后 they argued 才是主句主谓，后面 that 引导宾语从句。' },
          { prompt: '“that the findings were still significant” 在句中作什么成分？', options: ['定语从句', '宾语从句', '状语从句', '同位语'], answer: 1, explanation: 'argued 后接 that 引导的宾语从句，说明研究者论证的内容。' },
          { prompt: '“because similar patterns…” 表达什么逻辑？', options: ['让步', '原因', '条件', '对比'], answer: 1, explanation: 'because 引导原因状语从句，解释为什么 findings 仍然 significant。' },
        ],
        [
          { text: 'Although the researchers acknowledged that the sample was small', role: '让步状语从句（内含宾语从句 that the sample was small）', meaning: '尽管研究人员承认样本较小' },
          { text: 'they argued', role: '主句主谓', meaning: '他们主张' },
          { text: 'that the findings were still significant', role: '宾语从句', meaning: '这些发现仍然意义重大' },
          { text: 'because similar patterns had been observed in three earlier studies', role: '原因状语从句（被动语态）', meaning: '因为在此前三项研究中已经观察到类似的模式' },
        ],
        '尽管研究人员承认样本较小，但他们认为这些发现仍然意义重大，因为在此前三项研究中已经观察到类似的模式。',
        '先抓让步 + 主句 + 原因三层；had been observed 是过去完成时被动，表示发生在 argued 之前。',
        'Although 让步 → 主句 → that 宾语 → because 原因',
      ),
      analysis(
        'long-02',
        'The report, which was published by a team of economists at the University of Manchester, suggests that investing in early childhood education can produce benefits that far outweigh its costs.',
        [
          { prompt: '主句的谓语动词是哪一个？', options: ['was published', 'suggests', 'can produce', 'outweigh'], answer: 1, explanation: '两个逗号之间是 which 引导的非限制性定语从句，去掉后主句为 The report suggests that…。' },
          { prompt: '“which was published by a team of economists” 修饰什么？', options: ['The report', 'a team of economists', 'early childhood education', 'benefits'], answer: 0, explanation: 'which 指代先行词 The report，在从句中作主语。' },
          { prompt: '“that far outweigh its costs” 修饰什么？', options: ['investing', 'benefits', 'education', 'report'], answer: 1, explanation: 'that 引导定语从句修饰 benefits；its 指代 investing in early childhood education。' },
        ],
        [
          { text: 'The report', role: '主语', meaning: '这份报告' },
          { text: 'which was published by a team of economists at the University of Manchester', role: '非限制性定语从句（插入成分）', meaning: '由曼彻斯特大学的一组经济学家发表' },
          { text: 'suggests', role: '主句谓语', meaning: '表明' },
          { text: 'that investing in early childhood education can produce benefits', role: '宾语从句（动名词短语作主语）', meaning: '投资幼儿教育能带来好处' },
          { text: 'that far outweigh its costs', role: '定语从句修饰 benefits', meaning: '远远超过其成本' },
        ],
        '这份由曼彻斯特大学一组经济学家发表的报告表明，投资幼儿教育能带来远远超过其成本的好处。',
        '先跳过两个逗号之间的插入定语从句找到主句 The report suggests；宾语从句里 investing… 是动名词作主语；句末 that 从句修饰 benefits。',
        '主语 + 插入定语从句 + suggests + that 宾语从句 + that 定语从句',
      ),
      analysis(
        'long-03',
        'What makes the scheme different from earlier attempts is that it gives local residents a direct say in how the money is spent.',
        [
          { prompt: '“What makes the scheme different from earlier attempts” 是什么成分？', options: ['主语从句', '宾语从句', '定语从句', '状语从句'], answer: 0, explanation: 'What 引导主语从句，整个从句作句子的主语；What 在从句中作 makes 的主语。' },
          { prompt: '主句的系动词是哪一个？', options: ['makes', 'is', 'gives', 'spent'], answer: 1, explanation: '主句结构是“主语从句 + is + 表语从句”。' },
          { prompt: '“how the money is spent” 作什么成分？', options: ['介词 in 的宾语从句', '定语从句修饰 money', '时间状语从句', '主语从句'], answer: 0, explanation: 'how 引导的从句作介词 in 的宾语，表示“钱如何花掉”。' },
        ],
        [
          { text: 'What makes the scheme different from earlier attempts', role: '主语从句', meaning: '使该方案不同于以往尝试的地方' },
          { text: 'is', role: '系动词', meaning: '是' },
          { text: 'that it gives local residents a direct say', role: '表语从句', meaning: '它让当地居民拥有直接发言权' },
          { text: 'in how the money is spent', role: '介词 in + 宾语从句', meaning: '在钱如何花掉这件事上' },
        ],
        '该方案与以往尝试的不同之处在于，它让当地居民对资金的使用拥有直接发言权。',
        '主语从句 What… 作主语，is 后接 that 引导的表语从句；句末 in how… 是“介词 + 宾语从句”。',
        'What 主语从句 + is + that 表语从句 + in how 宾语从句',
      ),
      analysis(
        'long-04',
        'Cities that invest in reliable public transport tend to be more productive, partly because workers can reach a wider range of jobs without spending hours in traffic.',
        [
          { prompt: '主句的主谓结构是什么？', options: ['Cities … tend to be', 'invest in', 'workers can reach', 'spending hours'], answer: 0, explanation: 'that invest in reliable public transport 是修饰 Cities 的定语从句，主句为 Cities tend to be more productive。' },
          { prompt: '“that invest in reliable public transport” 修饰什么？', options: ['Cities', 'public transport', 'workers', 'jobs'], answer: 0, explanation: '关系代词 that 指代先行词 Cities，在从句中作主语。' },
          { prompt: '“without spending hours in traffic” 在句中作什么？', options: ['原因状语', '方式/伴随状语', '定语', '宾语'], answer: 1, explanation: 'without + 动名词表示方式或伴随情况：工人无需在路上堵几个小时就能到达工作地点。' },
        ],
        [
          { text: 'Cities', role: '主语', meaning: '城市' },
          { text: 'that invest in reliable public transport', role: '定语从句修饰 Cities', meaning: '投资可靠公共交通的' },
          { text: 'tend to be more productive', role: '谓语 + 表语（系表结构）', meaning: '往往更有生产力' },
          { text: 'partly because workers can reach a wider range of jobs', role: '原因状语从句', meaning: '部分原因是工人能获得更广泛的工作机会' },
          { text: 'without spending hours in traffic', role: '介词短语作方式/伴随状语', meaning: '无需在路上耗费数小时' },
        ],
        '投资可靠公共交通的城市往往更有生产力，部分原因是工人无需在路上耗费数小时就能获得更广泛的工作机会。',
        '先找主句 Cities tend to be…；that 从句修饰 Cities；partly because 给原因；without spending 表方式。',
        '主语 + that 定语从句 + tend to be + because 原因从句 + without doing',
      ),
      analysis(
        'long-05',
        'While it is true that online learning offers greater flexibility, it would be a mistake to assume that it can replace face-to-face teaching altogether.',
        [
          { prompt: '“While it is true that…” 的功能是什么？', options: ['让步承认', '原因', '举例', '结论'], answer: 0, explanation: 'While it is true that… 先承认对方观点合理，是典型的让步结构，主句再提出不同看法。' },
          { prompt: '主句真正的主语是哪一个？', options: ['it', 'online learning', 'to assume that it can replace face-to-face teaching altogether', 'teaching'], answer: 2, explanation: '主句中 it 是形式主语，真正的主语是不定式 to assume that…。' },
          { prompt: '“that it can replace face-to-face teaching altogether” 是什么从句？', options: ['定语从句', '宾语从句', '同位语从句', '状语从句'], answer: 1, explanation: 'that 引导 assume 的宾语从句；it 指代 online learning。' },
        ],
        [
          { text: 'While it is true that online learning offers greater flexibility', role: '让步状语从句（it 为形式主语，that 从句为真正主语）', meaning: '诚然，在线学习提供了更大的灵活性' },
          { text: 'it would be a mistake', role: '主句（it 为形式主语）', meaning: '那将是一个错误' },
          { text: 'to assume that it can replace face-to-face teaching altogether', role: '真正的主语（不定式短语，内含宾语从句）', meaning: '认为它能完全取代面对面教学' },
        ],
        '诚然，在线学习提供了更大的灵活性，但认为它能完全取代面对面教学则是一个错误。',
        'While it is true that… 让步；主句 it would be a mistake to assume… 中 it 是形式主语；assume 后的 that 从句里 it 指 online learning。',
        'While 让步 + it is a mistake + to assume + that 宾语从句',
      ),
      analysis(
        'long-06',
        'The assumption that consumers will always choose the cheapest product is challenged by a growing body of research showing that brand image influences purchasing decisions.',
        [
          { prompt: '主句的谓语动词是哪一个？', options: ['is challenged', 'will choose', 'showing', 'influences'], answer: 0, explanation: '主句是 The assumption … is challenged by …；that consumers will… 是同位语从句，showing… 是分词短语作定语。' },
          { prompt: '“that consumers will always choose the cheapest product” 是什么从句？', options: ['定语从句', '同位语从句', '宾语从句', '状语从句'], answer: 1, explanation: '该从句说明 assumption 的具体内容，是同位语从句；that 不作成分但不能省略。' },
          { prompt: '“showing that brand image influences purchasing decisions” 修饰什么？', options: ['a growing body of research', 'consumers', 'the assumption', 'the cheapest product'], answer: 0, explanation: '现在分词短语作后置定语修饰 research，其中 that 引导 showing 的宾语从句。' },
        ],
        [
          { text: 'The assumption', role: '主语', meaning: '这一假设' },
          { text: 'that consumers will always choose the cheapest product', role: '同位语从句，说明 assumption 的内容', meaning: '消费者总会选择最便宜的产品' },
          { text: 'is challenged', role: '主句谓语（被动语态）', meaning: '正受到质疑' },
          { text: 'by a growing body of research', role: '方式/施动者状语', meaning: '被越来越多的研究' },
          { text: 'showing that brand image influences purchasing decisions', role: '现在分词短语作定语修饰 research（内含宾语从句）', meaning: '这些研究表明品牌形象会影响购买决定' },
        ],
        '“消费者总会选择最便宜的产品”这一假设，正受到越来越多研究的质疑；这些研究表明，品牌形象会影响购买决定。',
        '先找主干 The assumption is challenged by research；that 从句是同位语；showing 短语修饰 research。',
        '主语 + 同位语从句 + is challenged + by research + showing 定语',
      ),
      analysis(
        'long-07',
        'Not only does regular exercise reduce the risk of heart disease, but it also improves mood and sleep quality, which in turn can raise productivity at work.',
        [
          { prompt: '句子以 “Not only does…” 开头的原因是什么？', options: ['否定词置于句首引起部分倒装', '主语是一个从句', '这是强调句型', '这是被动语态'], answer: 0, explanation: 'Not only 置于句首时，前一分句用部分倒装：助动词 does 提到主语 regular exercise 之前，谓语还原为 reduce。' },
          { prompt: '前一分句的主语是什么？', options: ['regular exercise', 'heart disease', 'mood', 'productivity'], answer: 0, explanation: 'does 是助动词，真正的主语是 regular exercise，谓语是 reduce。' },
          { prompt: '“which in turn can raise productivity at work” 指代什么？', options: ['仅指 sleep quality', '仅指 regular exercise', '锻炼改善情绪和睡眠质量这件事', 'heart disease'], answer: 2, explanation: '逗号后的 which 指代前面整个分句“it also improves mood and sleep quality”。' },
        ],
        [
          { text: 'Not only does regular exercise reduce the risk of heart disease', role: '前一分句（Not only 置句首引起部分倒装）', meaning: '规律锻炼不仅能降低患心脏病的风险' },
          { text: 'but it also improves mood and sleep quality', role: '后一分句（but also 并列；it 指 regular exercise）', meaning: '还能改善情绪和睡眠质量' },
          { text: 'which in turn can raise productivity at work', role: '非限制性定语从句，指代前面整件事', meaning: '而这反过来又能提高工作效率' },
        ],
        '规律锻炼不仅能降低患心脏病的风险，还能改善情绪和睡眠质量，而这反过来又能提高工作效率。',
        'Not only 置句首 → 前一分句部分倒装 does … reduce；but also 并列后一分句；which 指代“改善情绪和睡眠”这件事。',
        'Not only 倒装 + but also 并列 + which 非限制性定语从句',
      ),
    ],
  },
  {
    id: 'logic',
    title: '逻辑关系',
    description: '因果、转折、让步、递进、举例的衔接词选择与误用。',
    items: [
      choice('logic-01', 'logic', 'The number of private cars has risen sharply; ___, air quality in the city centre has deteriorated.', ['however', 'as a result', 'for example', 'in contrast'], 1, '前句是因、后句是果（私家车增加 → 空气质量恶化），用 as a result。', '因果：as a result / therefore / consequently'),
      choice('logic-02', 'logic', '___ the high cost of installation, solar panels are becoming increasingly popular among homeowners.', ['Because of', 'Despite', 'In addition to', 'Instead of'], 1, '“成本高”与“越来越受欢迎”是让步关系，用 Despite + 名词短语。', '让步：despite / in spite of + 名词短语'),
      errorItem('logic-03', 'logic', 'The museum was closed for renovation; moreover, visitors were unable to see the new exhibition.', ['was closed', 'for renovation', 'moreover', 'unable to see'], 2, '前后是因果关系而非递进：博物馆闭馆装修，因此游客看不到新展览，应用 as a result / therefore。', 'moreover 表递进，不表因果'),
      cloze('logic-04', 'logic', '___ the weather was unusually cold, the outdoor market attracted large crowds throughout the weekend.', ['although', 'though', 'even though', 'while'], 'Although', '前后为让步关系，用 Although / Though / Even though 引导让步状语从句；注意句首大写。', '让步从句：although / though / even though'),
      choice('logic-05', 'logic', 'The two studies reached similar conclusions; ___, their research methods were quite different.', ['therefore', 'moreover', 'however', 'similarly'], 2, '“结论相似”与“方法不同”构成转折，用 however。', '转折：however / nevertheless / in contrast'),
      errorItem('logic-06', 'logic', 'Because the sample was small, so the results should be interpreted with caution.', ['Because', 'the sample was small', 'so', 'should be interpreted'], 2, 'because 与 so 不能同时引导同一组因果；去掉 so 或改用 As a result 单独成句。', 'because 与 so 不连用'),
      choice('logic-07', 'logic', 'The new bridge reduced journey times by 20%; ___, it was expected to cost far more than the original estimate.', ['therefore', 'however', 'for instance', 'similarly'], 1, '“缩短通行时间”与“成本远超预期”构成转折，用 however。', '转折：however / nevertheless / in contrast'),
      errorItem('logic-08', 'logic', 'The hotel was cheap; therefore, it was located far from the beach.', ['was cheap', 'therefore', 'was located', 'far from the beach'], 1, '“便宜”与“离海滩远”是转折关系，不是因果关系，应用 however / nevertheless。', 'therefore 表结果，不表转折'),
      cloze('logic-09', 'logic', 'The new library is more spacious than the old one; ___, it has twice as many computers.', ['moreover', 'in addition', 'furthermore', 'besides'], 'moreover', '后句补充同方向的优点（更宽敞 → 电脑也更多），用 moreover / in addition / furthermore / besides 表递进。', '递进：moreover / in addition / furthermore'),
    ],
  },
  {
    id: 'reference',
    title: '指代',
    description: '代词、which 从句与 this/they 的先行词判断；写作中避免指代不明。',
    items: [
      choice('reference-01', 'reference', 'The government’s new housing plan has been criticised by local councils. They argue that it ignores the needs of rural areas. 句中 They 指代什么？', ['The government', 'local councils', 'the needs', 'rural areas'], 1, 'They 指代前一句的复数名词 local councils；it 指代 the new housing plan。', '代词通常回指最近的、意义相符的先行词'),
      choice('reference-02', 'reference', 'When researchers compared the two groups, they found that the second group performed better. 句中 they 指代什么？', ['the two groups', 'researchers', 'the second group', 'researchers and groups'], 1, 'they 指代主句动作 compared 的发出者 researchers；the second group 是单数，不能用 they 指代。', '主从句主语一致时，从句中的 they 常回指主句主语'),
      choice('reference-03', 'reference', 'The report warns that the river is heavily polluted, which poses a serious threat to public health. 句中 which 指代什么？', ['The report', 'the river', 'the fact that the river is heavily polluted', 'public health'], 2, '逗号后的 which 指代前面整个主句所陈述的事实（河流被严重污染），而不是单个名词。', '逗号 + which 可指代整个前句'),
      choice('reference-04', 'reference', 'The manager told the assistant that his report was late. 这句话的主要问题是什么？', ['his 指代不明，可能指经理也可能指助理', 'report 是单数，谓语用错了', 'that 不能引导宾语从句', 'late 应改为 lately'], 0, 'his 可能指 the manager 也可能指 the assistant，造成歧义；写作中应改为 the manager’s report 或 the assistant’s report。', '写作避免歧义：把代词换成明确的名词'),
      choice('reference-05', 'reference', 'In some countries, young people leave home earlier than in others. This is partly because housing is more affordable there. 句中 there 指代什么？', ['some countries', 'others', 'home', 'young people'], 0, 'there 指代前一句中“年轻人更早离家”的那些国家（some countries），与 in others 形成对比。', 'there 回指前文提到的地点'),
      choice('reference-06', 'reference', 'When the new library opened, it attracted thousands of visitors, which surprised even the mayor. 句中 which 指代什么？', ['the new library', 'thousands of visitors', 'the fact that it attracted thousands of visitors', 'the mayor'], 2, 'which 指代前面整个主句“新图书馆吸引了数千名访客”这件事，而不是 library 本身。', '非限制性 which 指代整句内容'),
      choice('reference-07', 'reference', 'The council plans to plant 2,000 trees along the main roads. This will help to reduce air pollution and noise. 句中 This 指代什么？', ['The council', 'planting 2,000 trees along the main roads', 'the main roads', 'air pollution'], 1, 'This 指代前一句整件事“在主干道种 2,000 棵树”，而不是某个名词。', '句首 This 常指代前句整件事'),
      choice('reference-08', 'reference', 'Students who read regularly tend to perform better in exams, but they also need enough sleep. 句中 they 指代什么？', ['exams', 'students who read regularly', 'teachers', 'parents'], 1, 'they 指代主句主语 students who read regularly；exams 是复数名词但意义不符。', '按意义与主谓一致判断代词先行词'),
      choice('reference-09', 'reference', 'The manager asked the designer to present her ideas to the board, but she was not available that day. 这句话的问题是什么？', ['her 和 she 指代不明，可能指经理或设计师', 'asked 后不能接 to present', 'that day 应改为 today', 'board 是单数，谓语用错了'], 0, 'her 与 she 都可能指 the manager 或 the designer，造成歧义；应改为 the designer’s ideas 和 the designer was not available。', '写作避免歧义：把代词换成明确的名词'),
    ],
  },
])

export const ALL_GRAMMAR = Object.freeze(GRAMMAR_TOPICS.flatMap(topic => (
  topic.items.map(item => ({ ...item, topicTitle: topic.title }))
)))

export const GRAMMAR_BY_ID = Object.freeze(Object.fromEntries(ALL_GRAMMAR.map(item => [item.id, item])))

export const GRAMMAR_KIND_LABEL = Object.freeze({
  choice: '选择', error: '找错', cloze: '填空', analysis: '长难句',
})
