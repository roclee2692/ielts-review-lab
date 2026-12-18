import json,re
from pathlib import Path
def keys(f):
 s=Path(f+'.txt').read_text().replace('\f','')
 s=re.sub(r'(READING PASSAGE|SECTION) \d','',s)
 s=re.sub(r'\s+',' ',s)
 rows=re.split(r'\b(\d+)(?:\s*&\s*\d+)?\. ',s)[1:]
 out=[]
 for i,k in zip(rows[::2],rows[1::2]):
  assert int(i)==len(out)+1,(i,k)
  if 'EITHER' in k: out.extend([x.strip() for x in re.split(', | - ',k.split(':',1)[1].strip().lstrip('- '))])
  else:out.append(k.strip().split(' / '))
 assert len(out)==40,len(out)
 return out
r=keys('57');l=keys('64')

read='''开头说人们很少先想到自然界，与题干的经常相反。
防弹衣是专业服装的具体实例，蜘蛛丝是材料。
渔民只能证明咬合力，文中没有数量变化数据。
全身只有颚坚硬，反推其他部位柔软。
硬度超过许多塑料，满足题干的部分塑料更弱。
清洁水域也测得近似锌含量，不能改成更少。
强度与重量构成反差，very 后需要形容词。
找用来比较的另一种坚硬身体结构，保留复数。
X 射线揭示缺少的是形成矿物的过程，而非金属。
定位与锌结合的氨基酸，不要重复填锌。
问移动器官，别与下一题攻击部位混淆。
攻击时伸出的尖锐部位，题干问复数。
锁定 NASA 的最终应用产品，不填材料名称。
首段同时提及科学分析与创造性想象。
研究文字史料不等于每个人都必须会翻译古文。
电影被用来对比虚构与现实，留意转折。
作者比较学科研究对象，没有比较难度。
公元前 3000 年指西亚，题干把地区换成了欧洲。
学科为了研究方便被细分，另一空找进化研究。
体质人类学研究身体特征如何演变，与上一空顺序不限。
由居所结构推断原因，注意题干问研究任务。
不同社会如何制造和使用器物是民族考古学观察对象。
与书面资料并列的口头资料，名词要用复数。
研究目的是理解人类，故归入人文研究。
研究对象是人类过去，故也属于历史学科。
从物证建立假设再验证，类比的是科学工作者。
Penna 把最终目标拆成一系列小目标，对应目标与过程。
Penna 用已充分准备的自我提醒增强信心。
Freeman 把动机分为追求成功和逃避失败。
Perry 主张练习应对恐惧，定位比赛前焦虑。
Freeman 举降低参赛级别的例子，说明有人只做有把握的事。
Bond 强调主动接触训练者与资源。
Perry 的焦点在当下的应对而非预想结果。
B 段的滑雪运动员在受伤后重新聚焦可控动作。
G 段开头给出连续失利的体育术语。
E 段的顺序词引出自我对话的操作步骤。
F 段列举面试、考评与约会时的身体反应。
Freeman 讨论维持动力的难度，注意不是比较两类人数量。
动机类型影响面对挑战的方式，与上一空顺序不限。
全文把运动心理学经验迁移到生活，商业或挫折单独作标题都太窄。'''.splitlines()
listen='''问书架分类，不是书名或爱好。高尔夫是示例。
书名前已有冠词，只补后面的单数名词。
听免费附送的物品，不填书本身。
找姐姐喜欢的户外活动，注意动名词形式。
New 已给出，补书店分区的复数名词。
区分书名修饰词与烘焙主题，Cakes 已给出。
Sports 前缺季节限定词，别重复运动类别。
Samuel 是名，听后面的姓氏，按字母拼读确认。
书店名已印出前半部分，只补末尾一个词。
与门牌号分开，按两组四位数核对电话。
关注导师是否反馈进度，批改速度和作业数量只是相近话题。
压力来自时间不足，不要把陌生环境当作这一题的原因。
国际学生远离原有支持网络，并非不会交朋友。
危机的具体例子是亲密关系中断，区别于学习时间长。
自尊受损对应未能完成课程，不要只听见课程一词就选转课。
锁定不适应当地饮食，范围比一般健康问题窄。
抓住款项的具体用途是买书，别扩大成学费。
第二种资助对应家具，区分一次性采购和日常开销。
区分服务人数与学校总人数，注意两百四十和两百一十四。
结论看让步后的评价，人员不足不等于服务无效。
题目比较两种收集资料的方法，不能只写研究领域。
这一数字属于第一部分论文，不要套用最后报告的字数。
至少多少名研究对象，注意下限。
报告字数是区间，必须写两个端点。
问卷可能收不到足够回复，回收率与回收速度不同。
预设问题限制意外发现，和上一题顺序不限。
此空要作者姓氏，听拼写，不能填书名。
作者 Bell 已给，补完整的两词书名。
此处问出版方，不是下一本书的出版单位。
最后一本书要年份，不要误填前一本书的年份。
先确定行为让谁受益，不能只按参与人数判断。
题干有否定词，雇员偷公司的财物时公司是受害方。
电影是该传播渠道的例子，注意上位概念。
与大众传播并列的是学术群体，保留复数。
犯罪更复杂导致需要专业知识，注意两词限制。
受害者没有意识到损失，空格需要形容词。
单个消费者感受的损失小，不能把主体换成公司。
小额损失聚合成企业的非法收益，保留性质限定词。
油轮案例强调漠视风险，不能推成蓄意制造爆炸。
区分造成悲剧后果和主观故意，两个字母顺序不限。'''.splitlines()
assert len(read)==len(listen)==40
segments=json.load(open('65.json'))['segments']
# Manual fixes below apply only to this exact local transcription.
import hashlib
assert hashlib.sha256(Path('65.json').read_bytes()).hexdigest()=='de33cb97c8cac547043cfffa2b0fe73f32d1facc8242bb2b55623ade5e0f4d81', 'Transcript changed; review anchors before building.'
# First occurrence of each semantic anchor after the preceding answer. Segment padding for context.
anchors='call people|the tree|a poster|enjoy camping|new books|party cakes|winter sports|samuel brown|reading corner|double 3|proper feedback|deadline|social contacts|interrupted personal|self-esteem|dietitian|buy books|furniture|240|understaffed|collecting data|1500|five subjects|4,000|response rate|unexpected|by meter|survey research|london university|1988|good of the company|theft by employees|mass media|ignored in academic|specialist knowledge|unaware|individual customers|illegal pro|indifference|tragic'.split('|')
reviewed=[41,49,51,56,60,68,78,155,160,163,207,211,213,216,258,264,266,271,274,277,324,325,328,331,345,349,394,397,398,400,445,447,454,457,462,467,475,477,497,498]
cursor=0;auto=0
for j,(term,idx) in enumerate(zip(anchors,reviewed)):
 hit=next((i for i in range(cursor,len(segments)) if term in segments[i]['text'].lower()),None)
 if hit!=idx:print('review',term,hit,idx)
 else:auto+=1;reviewed[j]=hit
 cursor=idx+1
print('auto',auto)
l[9].append('33894261');l[23].extend(['3000-4000','3000 - 4000','3000 to 4000'])
original=Path('55.txt').read_text().replace('\f','')
lines=[x.strip() for x in original.splitlines() if x.strip() and not x.strip().isdigit()]
points=[26,31,39,45,48,65,74,75,83,101,95,96,111,127,130,146,151,222,170,175,205,203,235,238,239,246,334,318,285,352,302,375,348,290,360,323,341,283,286,275]
import hashlib
def paper(audio):
 keys_,notes,pairs=(l,listen,[25,39]) if audio else (r,read,[19,21,24,38])
 title='IELTS · Listening' if audio else 'IELTS · Academic Reading'
 q=[]
 for i,(k,note) in enumerate(zip(keys_,notes),1):
  item=dict(type='gap',key=k,prompt=title+' · Q'+str(i),explanation=note)
  for pair in pairs:
   if i in [pair,pair+1]:item['pair']=pair
  if audio:
   a=reviewed[i-1]
   item.update(line=a-(2 if i in [16,36,40] else 1),last=a+1)
  else:
   line=points[i-1]-1
   text=original.splitlines()[line].strip()
   if text in lines:item.update(line=lines.index(text),quote=text)
  q.append(item)
 kind='paperL' if audio else 'paperR'
 data=dict(id=kind+'-2024-v1',kind=kind,title=title,license='IELTS Partners · Cambridge University Press & Assessment 2024 · Modified Large Print · 仅个人练习',questions=q)
 if audio:
  data.update(audio='65.mp3',lines=[v['text'].strip() for v in segments],cues=[v['start'] for v in segments]+[2782.16],ends=[min(v['end']+.35,2782.16) for v in segments])
 else:data.update(passage='\n'.join(lines))
 return data
papers=[paper(False),paper(True)]

for p,f,breaks in zip(papers,['56','63'],[[6,10,13,18,20,22,26,30,35,39,40],[5,7,10,14,19,20,24,26,30,34,38,40]]):
 p['pages']=Path(f+'.txt').read_text().split('\f')[3:3+len(breaks)]
 for i,q in enumerate(p['questions']):
  q['page']=next(j for j,v in enumerate(breaks) if v>i)
  if f=='56' and i in (2,14,16):q.pop('quote',None);q.pop('line',None)
Path('papers.json').write_text(json.dumps(papers,ensure_ascii=False))
