#!/usr/bin/env python3
"""Build src/features/ielts/data/listeningGloss.json from pinned MIT ECDICT.

Usage: python3 scripts/build-dictation-gloss.py --csv /path/to/ecdict.csv

Source: https://github.com/skywind3000/ECDICT (MIT), commit 39cfb9672c09.
The CSV is not opened until its git blob hash matches EXPECTED_BLOB and no
companion .aria2 download marker exists. Requires local git for hash-object.
"""

from __future__ import annotations

import argparse
import csv
import json
import re
import subprocess
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
WORDS_PATH = ROOT / "src/features/ielts/data/listeningWords.json"
OUT_PATH = ROOT / "src/features/ielts/data/listeningGloss.json"

ECDICT_REPO = "https://github.com/skywind3000/ECDICT"
PINNED_COMMIT = "39cfb9672c09"
EXPECTED_BLOB = "0e527e22e0e0d22f012b0ed251a8dddd5891773b"

CURATED = {
    "printers": "n. 打印机（复数）",
    "articles": "n. 文章；物品",
    "dried": "adj. 干的；晒干的",
    "rats": "n. 老鼠（复数）",
    "savings": "n. 储蓄；存款；积蓄",
    "documentation": "n. 文件；文档；证明文件",
    "desert": "n. 沙漠；荒地；v. 抛弃；遗弃",
    "decide against doing something": "决定不做某事；决定避免做某事",
    "dry": "adj. 干的；干燥的；v. 弄干",
    "café": "n. 咖啡馆",
    "cafe": "n. 咖啡馆",
    "abide by law": "遵守法律",
    "academic circles": "学术界",
    "academic journal": "学术期刊",
    "active lifestyle": "积极的生活方式",
    "advertising industry": "广告业",
    "advertising revenue": "广告收入",
    "advertising strategy": "广告策略",
    "affordable housing": "经济适用房",
    "all the family": "全家人",
    "animal protection": "动物保护",
    "animal welfare": "动物福利",
    "annual fee": "年费",
    "attack humans": "攻击人类",
    "best buy": "最划算的商品",
    "biology lesson": "生物课",
    "bottle tops": "瓶盖",
    "brand awareness": "品牌知名度",
    "building regulations": "建筑规范",
    "business cards": "名片",
    "business expansion": "业务扩张",
    "business owner": "企业主",
    "business plan": "商业计划",
    "business strategy": "商业策略",
    "business trip": "出差",
    "carbon emissions": "碳排放",
    "career development": "职业发展",
    "career path": "职业道路",
    "celebrity endorsement": "名人代言",
    "children's education": "儿童教育",
    "city gardens": "城市花园",
    "city resident": "城市居民",
    "clean energy": "清洁能源",
    "clear voice": "清晰的声音",
    "climate crisis": "气候危机",
    "climb the tower": "登塔",
    "cloud storage": "云存储",
    "coastal area": "沿海地区",
    "collect fees": "收费",
    "collect money": "收钱；筹款",
    "college dining room": "学院餐厅",
    "commercial area": "商业区",
    "commercial break": "广告插播",
    "communication breakdown": "沟通失败",
    "communication skills": "沟通技巧",
    "competitive sport": "竞技体育",
    "computer centre": "计算机中心",
    "computer skills": "计算机技能",
    "conference pack": "会议资料包",
    "consumer behaviour": "消费者行为",
    "consumer choice": "消费者选择",
    "creative industry": "创意产业",
    "crop production": "作物生产",
    "cultural diversity": "文化多样性",
    "cultural festival": "文化节",
    "cultural identity": "文化认同",
    "cultural tradition": "文化传统",
    "customer satisfaction": "顾客满意度",
    "cybersecurity": "n. 网络安全",
    "cycle path": "自行车道",
    "department stores": "百货商店",
    "dietary habit": "饮食习惯",
    "digital divide": "数字鸿沟",
    "digital literacy": "数字素养",
    "digital media": "数字媒体",
    "digital technology": "数字技术",
    "domestic tourism": "国内旅游",
    "early twenties": "二十出头",
    "economic development": "经济发展",
    "economic inequality": "经济不平等",
    "education system": "教育体系",
    "educational department": "教育部门",
    "emotional health": "情绪健康",
    "end of term": "学期末",
    "endangered animal": "濒危动物",
    "enforce laws": "执法",
    "environmental damage": "环境破坏",
    "environmental impact": "环境影响",
    "environmental policy": "环境政策",
    "extreme weather": "极端天气",
    "fake news": "假新闻",
    "family member": "家庭成员",
    "farmers market": "农贸市场",
    "financial problem": "财务问题",
    "fishing industry": "渔业",
    "flexible hours": "弹性工作时间",
    "food industry": "食品工业",
    "food miles": "食物里程",
    "food production": "食品生产",
    "food safety": "食品安全",
    "food security": "粮食安全",
    "food shortage": "粮食短缺",
    "food supply": "粮食供应",
    "fresh produce": "新鲜农产品",
    "full-time job": "全职工作",
    "gathering data": "收集数据",
    "gender equality": "性别平等",
    "green button": "绿色按钮",
    "green space": "绿地",
    "guided tours": "导览游览",
    "halls of residence": "学生宿舍",
    "health awareness": "健康意识",
    "health problems": "健康问题",
    "healthcare system": "医疗保健系统",
    "healthy eating": "健康饮食",
    "healthy food": "健康食品",
    "healthy lifestyle": "健康的生活方式",
    "historic building": "历史建筑",
    "historic site": "历史遗址",
    "historical building": "历史建筑",
    "home-cooked meal": "家常饭",
    "hospital treatment": "医院治疗",
    "hotel facilities": "酒店设施",
    "household budget": "家庭预算",
    "household waste": "生活垃圾",
    "housing costs": "住房成本",
    "housing demand": "住房需求",
    "housing shortage": "住房短缺",
    "hydroelectric power": "水力发电",
    "identity fraud": "身份欺诈",
    "illegal profits": "非法利润",
    "implement policies": "实施政策",
    "incineration plants": "垃圾焚烧厂",
    "individual consumers": "个体消费者",
    "individual customers": "个人客户",
    "individual sport": "个人运动",
    "indoor activity": "室内活动",
    "informal language": "非正式语言",
    "intensive farming": "集约化农业",
    "international tourism": "国际旅游",
    "internet access": "互联网接入",
    "internet connection": "互联网连接",
    "interpersonal skills": "人际交往能力",
    "job opportunity": "就业机会",
    "job security": "工作保障",
    "job vacancy": "职位空缺",
    "language course": "语言课程",
    "language skill": "语言技能",
    "lecture halls": "报告厅",
    "lecture rooms": "教室",
    "lecture theaters": "阶梯教室",
    "lecture theatres": "阶梯教室",
    "leisure activity": "休闲活动",
    "levy taxes": "征税",
    "lifelong learning": "终身学习",
    "listening skill": "听力技能",
    "live performance": "现场表演",
    "livestock farming": "畜牧业",
    "living conditions": "生活条件",
    "local amenities": "当地便利设施",
    "local community": "当地社区",
    "local craftsmen": "当地工匠",
    "local culture": "当地文化",
    "local economy": "当地经济",
    "local history": "当地历史",
    "local newspapers": "当地报纸",
    "local papers": "当地报纸",
    "local produce": "当地农产品",
    "local walking club": "当地徒步俱乐部",
    "low-risk investments": "低风险投资",
    "marine species": "海洋物种",
    "media bias": "媒体偏见",
    "media coverage": "媒体报道",
    "media influence": "媒体影响",
    "media literacy": "媒介素养",
    "media room": "媒体室",
    "medical appointment": "预约就诊",
    "modern art": "现代艺术",
    "national holidays": "国家法定假日",
    "natural habitat": "自然栖息地",
    "natural landscape": "自然景观",
    "nearest station": "最近的车站",
    "news programme": "新闻节目",
    "non-verbal communication": "非语言交流",
    "nutritional value": "营养价值",
    "obesity rate": "肥胖率",
    "office assistant": "办公室助理",
    "old clothes": "旧衣服",
    "older generation": "老一辈",
    "online advertising": "在线广告",
    "online banking": "网上银行",
    "online communication": "在线交流",
    "online course": "在线课程",
    "online learning": "在线学习",
    "online news": "网络新闻",
    "online payment": "在线支付",
    "online platform": "在线平台",
    "organic farming": "有机农业",
    "organic food": "有机食品",
    "organised crime": "有组织犯罪",
    "outdoor activity": "户外活动",
    "overdue books": "逾期图书",
    "pass a law": "通过法律",
    "passport photos": "护照照片",
    "permanent job": "固定工作",
    "personal data": "个人数据",
    "physical activity": "体育活动",
    "physical health": "身体健康",
    "pieces of string": "几段绳子",
    "poor sound quality": "音质差",
    "preschool education": "学前教育",
    "preventive care": "预防保健",
    "processed food": "加工食品",
    "production costs": "生产成本",
    "professional development": "专业发展",
    "professional sport": "职业体育",
    "public art": "公共艺术",
    "public facilities": "公共设施",
    "public safety": "公共安全",
    "public space": "公共空间",
    "public spending": "公共支出",
    "rail network": "铁路网",
    "reading skill": "阅读技能",
    "regular exercise": "定期锻炼",
    "reliable source": "可靠来源",
    "remote work": "远程办公",
    "renewable energy": "可再生能源",
    "rental property": "出租房产",
    "report writing": "报告写作",
    "research data": "研究数据",
    "research funding": "研究经费",
    "research method": "研究方法",
    "research question": "研究问题",
    "resources room": "资源室",
    "rising temperatures": "气温上升",
    "road network": "道路网",
    "safety rules": "安全规则",
    "sales figures": "销售数据",
    "scientific discovery": "科学发现",
    "scientific evidence": "科学证据",
    "screen time": "屏幕使用时间",
    "seat reservations": "座位预订",
    "sedentary lifestyle": "久坐的生活方式",
    "see the view": "看风景",
    "self-driving car": "自动驾驶汽车",
    "shift work": "轮班工作",
    "single-use plastic": "一次性塑料",
    "smart technology": "智能技术",
    "social change": "社会变革",
    "social interaction": "社交互动",
    "social isolation": "社会孤立",
    "social issue": "社会问题",
    "social media": "社交媒体",
    "social support": "社会支持",
    "speaking skill": "口语技能",
    "specialist knowledge": "专业知识",
    "specialized knowledge": "专业知识",
    "sports event": "体育赛事",
    "sports facility": "体育设施",
    "stress management": "压力管理",
    "student loan": "学生贷款",
    "student newspaper": "学生报纸",
    "student support": "学生支持服务",
    "studio theater": "演播剧场",
    "studio theatre": "演播剧场",
    "sunday afternoons": "周日下午",
    "supervise teams": "监督团队",
    "sustainable agriculture": "可持续农业",
    "sustainable transport": "可持续交通",
    "target audience": "目标受众",
    "teaching experience": "教学经验",
    "team leaders": "团队负责人",
    "technical problem": "技术问题",
    "technological advancement": "技术进步",
    "telephone interviews": "电话面试",
    "television programme": "电视节目",
    "temporary job": "临时工作",
    "think quickly": "快速思考",
    "too wide": "太宽",
    "tourism industry": "旅游业",
    "traditional culture": "传统文化",
    "transport infrastructure": "交通基础设施",
    "travel destination": "旅游目的地",
    "travel insurance": "旅行保险",
    "travelling to work": "通勤",
    "unhealthy diet": "不健康饮食",
    "units of measurement": "计量单位",
    "urban development": "城市发展",
    "urban growth": "城市扩张",
    "viewing shelter": "观景棚",
    "violent crime": "暴力犯罪",
    "visitor centre": "游客中心",
    "visual arts": "视觉艺术",
    "vocational course": "职业课程",
    "walking club": "徒步俱乐部",
    "waste collection": "垃圾收集",
    "waste management": "废物管理",
    "water shortage": "水资源短缺",
    "wednesday afternoons": "周三下午",
    "welfare system": "福利制度",
    "whole family": "全家人",
    "wild animal": "野生动物",
    "wildlife conservation": "野生动物保护",
    "wildlife habitat": "野生动物栖息地",
    "wireless network": "无线网络",
    "working parent": "在职父母",
    "writing skill": "写作技能",
    "written work": "书面作业",
    "young children": "幼儿",
    "young people": "年轻人",
    "younger children": "年幼的孩子",
    "academic": "adj. 学术的；学院的；学业的；n. 学者；大学教师",
    "academics": "n. 学术；学业；学者",
    "accommodation": "n. 住宿；膳宿；适应",
    "accuracy": "n. 准确性；精确度；精确",
    "character": "n. 性格；人物；角色",
    "shops": "n. 商店；店铺",
    "protection": "n. 保护；防护；保护措施",
    "coursework": "n. 课程作业；课业",
    "body language": "n. 身体语言；肢体语言",
    "social housing": "n. 社会住房；保障性住房",
    "identity theft": "n. 身份盗窃；身份盗用",
    "primary school": "n. 小学",
    "carbon footprint": "n. 碳足迹",
    "search engine": "n. 搜索引擎",
    "bed and breakfast": "n. 住宿加早餐旅馆",
    "wifi": "n. 无线网络；Wi-Fi",
    "device": "n. 设备；装置；仪器",
    "data": "n. 数据；资料",
    "socialize": "v. 社交；交往；使社会化",
    "urban": "adj. 城市的；都市的；市区的",
    "self-employed": "adj. 自营的；个体经营的",
    "tutorial": "n. 辅导课；教程；导师辅导",
    "major": "n. 专业；主修课；adj. 主要的；重要的",
    "secondary": "adj. 次要的；中等的；中学的",
    "internet": "n. 互联网；因特网",
    "online": "adj. 在线的；联网的",
    "laptop": "n. 笔记本电脑",
    "app": "n. 应用程序；应用",
    "broadband": "n. 宽带",
    "rainforest": "n. 雨林",
    "startup": "n. 初创企业；新兴公司",
    "fertiliser": "n. 肥料",
    "deregulate": "v. 放松管制",
    "artificial intelligence": "n. 人工智能",
    "virtual reality": "n. 虚拟现实",
    "machine learning": "n. 机器学习",
    "information technology": "n. 信息技术",
    "data protection": "n. 数据保护",
    "data security": "n. 数据安全",
    "data collection": "n. 数据收集",
    "digital device": "n. 数字设备",
    "adults": "n. 成年人；成人",
    "appointment": "n. 预约；约会；任命",
    "platform": "n. 平台；站台；讲台",
    "predator": "n. 捕食者；食肉动物；掠夺者",
}

IRREGULAR = {
    "children": "child", "people": "person", "men": "man", "women": "woman",
    "teeth": "tooth", "feet": "foot", "mice": "mouse", "geese": "goose",
    "went": "go", "gone": "go", "did": "do", "done": "do", "was": "be",
    "were": "be", "been": "be", "is": "be", "are": "be", "am": "be",
    "had": "have", "has": "have", "made": "make", "said": "say", "paid": "pay",
    "took": "take", "taken": "take", "gave": "give", "given": "give",
    "saw": "see", "seen": "see", "came": "come", "ran": "run", "ate": "eat",
    "eaten": "eat", "better": "good", "best": "good", "worse": "bad", "worst": "bad",
}

INVARIANT = {
    "news", "series", "species", "means", "clothes", "lens", "mathematics",
    "physics", "politics", "economics", "ethics", "statistics", "athletics",
    "gymnastics", "headquarters",
}

CJK_RE = re.compile(r"[\u3400-\u9fff]")
ASCII_WORD_RE = re.compile(r"^[a-z]+(?:'[a-z]+)?$")
POS_NAMES = r"n|v|vt|vi|a|adj|ad|adv|prep|conj|pron|num|art|int|interj|aux|abbr|pl|det|modal|un|na"
POS_PREFIX_RE = re.compile(r"^((?:" + POS_NAMES + r")\.)\s*", re.I)
POS_ALIASES = {"a": "adj", "ad": "adv", "na": "n", "un": "n", "pl": "n"}
MORPH_WORDS = (
    r"名词复数|动词过去式|动词过去分词|动词现在分词|动词第三人称单数|"
    r"形容词比较级|形容词最高级|副词比较级|副词最高级|第三人称单数|"
    r"过去分词|现在分词|过去时|过去式|比较级|最高级|复数"
)
MORPH_TAIL = r"(?:" + MORPH_WORDS + r")(?:形式)?"
LEMMA_MORPH_RE = re.compile(
    r"([A-Za-z][A-Za-z' -]*?)\s*的?\s*" + MORPH_TAIL, re.I
)
PAREN_MORPH_RE = re.compile(
    r"[（(]\s*(?:[A-Za-z][A-Za-z' -]*?\s*的?\s*)?" + MORPH_TAIL + r"\s*[）)]", re.I
)
ORPHAN_FORM_RE = re.compile(r"[（(]\s*形式\s*[）)]")
EMPTY_PARENS_RE = re.compile(r"[（(]\s*[）)]")
BRACKET_TAG_RE = re.compile(r"[\[【][^\]】]{1,16}[\]】]")
PAREN_TEXT_RE = re.compile(r"[（(][^）)]*[）)]")
SPECIALIST_HINT_RE = re.compile(r"DOS内部命令|内部命令|参见[:：]|详见", re.I)


class VerificationError(RuntimeError):
    pass


def canon(text):
    return unicodedata.normalize("NFC", str(text or "").strip()).lower()


def fold(text):
    decomposed = unicodedata.normalize("NFD", canon(text))
    return "".join(ch for ch in decomposed if unicodedata.category(ch) != "Mn")


def strip_morph_refs(text):
    out = PAREN_MORPH_RE.sub("", str(text or ""))
    out = LEMMA_MORPH_RE.sub("", out)
    out = ORPHAN_FORM_RE.sub("", out)
    return EMPTY_PARENS_RE.sub("", out)


def has_semantic(text):
    cleaned = strip_morph_refs(text)
    return any(ch != "的" for ch in cleaned if CJK_RE.match(ch))


def placeholder_lemmas(text):
    return [canon(m.group(1)) for m in LEMMA_MORPH_RE.finditer(str(text or "")) if m.group(1).strip()]


def normalize_pos(pos):
    key = str(pos or "").strip().lower().rstrip(".")
    if not key:
        return ""
    return POS_ALIASES.get(key, key) + "."


def pos_from_field(value):
    m = re.match(r"^\s*(" + POS_NAMES + r")\s*[:.]", str(value or ""), re.I)
    return normalize_pos(m.group(1)) if m else ""


def split_senses(text):
    parts = []
    buf = []
    depth = 0
    for ch in str(text or ""):
        if ch in "（(":
            depth += 1
        elif ch in "）)":
            depth = max(0, depth - 1)
        if depth == 0 and ch in ",，;；、":
            part = "".join(buf).strip()
            if part:
                parts.append(part)
            buf = []
        else:
            buf.append(ch)
    part = "".join(buf).strip()
    if part:
        parts.append(part)
    return parts


def clean_sense(text):
    part = BRACKET_TAG_RE.sub("", str(text or ""))
    part = PAREN_TEXT_RE.sub("", part)
    part = ORPHAN_FORM_RE.sub("", part)
    part = re.sub(r"\s+", " ", part).strip(" \t\r\n。.;；:：,，、")
    part = part.replace("...", "…")
    if not part or len(part) > 18:
        return ""
    if SPECIALIST_HINT_RE.search(part) or re.search(r"[A-Za-z]{3,}", part):
        return ""
    return part if has_semantic(part) else ""


def clean_translation(raw, pos_field="", allowed_pos=None):
    raw_text = str(raw or "")
    if not has_semantic(raw_text):
        return ""
    text = raw_text.replace("\\n", "\n").replace("\r\n", "\n").replace("\r", "\n")
    text = PAREN_MORPH_RE.sub("", text)
    text = LEMMA_MORPH_RE.sub("", text)
    common_lines = []
    tagged_lines = []
    for raw_line in text.split("\n"):
        raw_line = raw_line.strip()
        if not raw_line:
            continue
        tag = BRACKET_TAG_RE.search(raw_line)
        if tag:
            prefix = raw_line[:tag.start()].strip()
            if prefix and has_semantic(prefix):
                common_lines.append(prefix)
            else:
                tagged_lines.append(BRACKET_TAG_RE.sub("", raw_line).strip())
        else:
            common_lines.append(raw_line)
    lines = common_lines if any(has_semantic(x) for x in common_lines) else tagged_lines
    groups = []
    seen_pos = set()
    seen_senses = set()
    for line in lines:
        line = line.strip()
        if not line:
            continue
        m = POS_PREFIX_RE.match(line)
        pos = normalize_pos(m.group(1)) if m else pos_from_field(pos_field)
        body = line[m.end():] if m else line
        if not body.strip() or (allowed_pos and pos not in allowed_pos):
            continue
        if pos and pos in seen_pos:
            continue
        parts = []
        for piece in split_senses(body):
            sense = clean_sense(piece)
            if not sense:
                continue
            key = re.sub(r"[\s，。；;、（）()…\.“”\"'：:]", "", sense)
            if not key or key in seen_senses:
                continue
            seen_senses.add(key)
            parts.append(sense)
            if len(parts) >= 3:
                break
        if not parts:
            continue
        if pos:
            seen_pos.add(pos)
        groups.append((pos, parts))
        if len(groups) >= 2:
            break
    if not groups:
        return ""
    if len(groups) > 1:
        groups = [(pos, parts[:2]) for pos, parts in groups]
    result = "；".join(
        ((pos + " ") if pos else "") + "；".join(parts)
        for pos, parts in groups
    )
    result = re.sub(r"\s+", " ", result).strip("； ")
    return result if has_semantic(result) else ""


def rule_bases(word):
    w = canon(word)
    if w in INVARIANT or not ASCII_WORD_RE.fullmatch(w):
        return []
    out = []

    def add(base):
        if base and len(base) >= 2 and base != w and base not in out:
            out.append(base)

    def undouble(stem):
        return stem[:-1] if len(stem) > 2 and stem[-1] == stem[-2] else ""

    if w.endswith("ies") and len(w) > 3:
        add(w[:-3] + "y")
    if w.endswith("ying") and len(w) > 4:
        add(w[:-4] + "ie")
    if w.endswith("ves") and len(w) > 3:
        add(w[:-3] + "f")
        add(w[:-3] + "fe")
    if w.endswith("s") and not w.endswith("ss") and len(w) > 2:
        add(w[:-1])
    if w.endswith("es") and len(w) > 2:
        add(w[:-2])
    if w.endswith("ied") and len(w) > 3:
        add(w[:-3] + "y")
    if w.endswith("ed") and len(w) > 2:
        add(w[:-1])
        add(w[:-2])
        add(undouble(w[:-2]))
    if w.endswith("ing") and len(w) > 3:
        add(w[:-3])
        add(w[:-3] + "e")
        add(undouble(w[:-3]))
    if w.endswith("ier") and len(w) > 3:
        add(w[:-3] + "y")
    if w.endswith("iest") and len(w) > 4:
        add(w[:-4] + "y")
    if w.endswith("er") and len(w) > 2:
        add(w[:-1])
        add(w[:-2])
        add(undouble(w[:-2]))
    if w.endswith("est") and len(w) > 3:
        add(w[:-2])
        add(w[:-3])
        add(undouble(w[:-3]))
    if w.endswith("ily") and len(w) > 3:
        add(w[:-3] + "y")
    if w.endswith("ly") and len(w) > 2:
        add(w[:-2])
    if w in IRREGULAR:
        add(IRREGULAR[w])
    return out


def parse_exchange(value):
    parsed = {}
    for chunk in str(value or "").split("/"):
        chunk = chunk.strip()
        if ":" not in chunk:
            continue
        tag, rhs = chunk.split(":", 1)
        values = [v.strip() for v in rhs.split(",") if v.strip()]
        if tag.strip() and values:
            parsed.setdefault(tag.strip(), []).extend(values)
    return parsed


def verify_relation(target, base, target_row, base_row):
    tc = canon(target)
    bc = canon(base)
    tex = parse_exchange(target_row.get("exchange"))
    bex = parse_exchange(base_row.get("exchange"))
    if any(canon(v) == bc for v in tex.get("0", [])):
        return True
    for tag, values in bex.items():
        if tag in ("0", "1"):
            continue
        if any(canon(v) == tc for v in values):
            return True
    for tag in ("p", "d", "i", "3", "s", "r", "t"):
        if any(canon(v) == bc for v in tex.get(tag, [])):
            return True
    if bc in placeholder_lemmas(target_row.get("translation")) and base in rule_bases(tc):
        return True
    return False


def find_base(target, row, rows):
    candidates = []
    for value in parse_exchange(row.get("exchange")).get("0", []):
        candidates.append(canon(value))
    candidates.extend(placeholder_lemmas(row.get("translation")))
    candidates.extend(rule_bases(target))
    seen = set()
    for base in candidates:
        if not base or base == canon(target) or base in seen:
            continue
        seen.add(base)
        base_row = lookup_row(base, rows)
        if base_row is not None and verify_relation(target, base, row, base_row):
            return base
    return ""


def lookup_row(word, rows):
    w = canon(word)
    return rows.get(w) or rows.get(fold(w))


def plural_base(target, row, rows):
    exchange = parse_exchange(row.get("exchange"))
    lemma = next(
        (canon(v) for v in exchange.get("0", []) if canon(v) and canon(v) != canon(target)),
        "",
    )
    if not lemma:
        return ""
    raw = str(row.get("translation") or "")
    tags = [canon(v) for v in exchange.get("1", [])]
    plural_hint = any("s" in tag for tag in tags) or any(
        hint in raw for hint in ("的复数", "复数形式", "名词复数", "（形式）", "( 形式 )")
    )
    if not plural_hint:
        return ""
    base_row = lookup_row(lemma, rows)
    if base_row is None or not verify_relation(target, lemma, row, base_row):
        return ""
    return lemma


def resolve_gloss(target, rows, overrides=None, depth=0):
    overrides = CURATED if overrides is None else overrides
    if target in overrides:
        return overrides[target]
    row = lookup_row(target, rows)
    if row is None:
        return ""
    base = plural_base(target, row, rows) if depth == 0 else ""
    if base:
        if base in overrides:
            inherited = overrides[base]
        else:
            base_row = lookup_row(base, rows)
            inherited = clean_translation(
                base_row.get("translation"), base_row.get("pos"), allowed_pos={"n."}
            )
        if inherited and has_semantic(inherited):
            return inherited
    gloss = clean_translation(row.get("translation"), row.get("pos"))
    if gloss:
        return gloss
    if depth >= 2:
        return ""
    base = find_base(target, row, rows)
    if not base:
        return ""
    inherited = resolve_gloss(base, rows, overrides, depth + 1)
    return inherited if has_semantic(inherited) else ""


def verify_pinned_csv(path):
    path = Path(path)
    marker = path.with_name(path.name + ".aria2")
    if path.name.endswith(".aria2") or marker.exists():
        raise VerificationError(
            f"refusing to read {path}: .aria2 download marker exists"
        )
    if not path.is_file():
        raise VerificationError(f"CSV not found: {path}")
    try:
        proc = subprocess.run(
            ["git", "hash-object", str(path)],
            capture_output=True,
            text=True,
            check=False,
        )
    except OSError as exc:
        raise VerificationError(f"could not run git hash-object: {exc}") from exc
    actual = proc.stdout.strip()
    if proc.returncode != 0 or actual != EXPECTED_BLOB:
        detail = proc.stderr.strip() or f"got {actual or 'no digest'}"
        raise VerificationError(
            f"CSV blob mismatch for {path}: expected {EXPECTED_BLOB}; {detail}"
        )
    if path.name.endswith(".aria2") or marker.exists():
        raise VerificationError(
            f"refusing to read {path}: .aria2 download marker exists"
        )


def load_targets():
    with WORDS_PATH.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    targets = []
    for key in data:
        if not isinstance(key, str):
            continue
        word = canon(key)
        if word and not CJK_RE.search(word) and re.search(r"[A-Za-z]", word):
            targets.append(word)
    return sorted(set(targets))


def store_row(store, key, row):
    old = store.get(key)
    if old is None:
        store[key] = row
    elif not has_semantic(old.get("translation")) and has_semantic(row.get("translation")):
        store[key] = row


def read_rows(csv_path, targets):
    csv_path = Path(csv_path)
    target_set = set(targets) | {canon(key) for key in CURATED}
    wanted = set()
    for word in target_set:
        wanted.add(word)
        wanted.add(fold(word))
    csv.field_size_limit(10 * 1024 * 1024)
    with csv_path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        fields = set(reader.fieldnames or [])
        required = {"word", "translation", "pos", "exchange"}
        if not required.issubset(fields):
            raise ValueError("ECDICT CSV is missing columns: " + ", ".join(sorted(required - fields)))
        first = {}
        for row in reader:
            word = canon(row.get("word"))
            if word in wanted:
                store_row(first, word, row)
        extra = set()
        for row in first.values():
            for values in parse_exchange(row.get("exchange")).values():
                for value in values:
                    base = canon(value)
                    if base:
                        extra.add(base)
                        extra.add(fold(base))
            for lemma in placeholder_lemmas(row.get("translation")):
                extra.add(lemma)
                extra.add(fold(lemma))
        for word in target_set:
            for base in rule_bases(word):
                extra.add(base)
                extra.add(fold(base))
        extra -= set(first)
        handle.seek(0)
        reader = csv.DictReader(handle)
        second = {}
        for row in reader:
            word = canon(row.get("word"))
            if word in extra:
                store_row(second, word, row)
    rows = second
    rows.update(first)
    return rows


def build_gloss(targets, rows, overrides=None):
    overrides = CURATED if overrides is None else overrides
    out = {}
    all_keys = sorted(set(targets) | {canon(key) for key in overrides})
    for word in all_keys:
        gloss = resolve_gloss(word, rows, overrides)
        if gloss and has_semantic(gloss):
            out[word] = gloss
    return out


def main(argv=None):
    parser = argparse.ArgumentParser(description="Build compact dictation Chinese glosses from pinned ECDICT.")
    parser.add_argument("--csv", required=True, type=Path, help="path to pinned ecdict.csv")
    args = parser.parse_args(argv)

    try:
        verify_pinned_csv(args.csv)
    except VerificationError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    try:
        targets = load_targets()
        rows = read_rows(args.csv, targets)
    except (OSError, ValueError, csv.Error) as exc:
        print(f"error: could not read verified CSV: {exc}", file=sys.stderr)
        return 2

    glosses = build_gloss(targets, rows)
    missing = sorted(word for word in targets if word not in glosses)
    if missing:
        print(
            f"error: missing Chinese glosses for {len(missing)} listeningWords entries; "
            "no output written. Review and add curated overrides:",
            file=sys.stderr,
        )
        for word in missing:
            print(f"  {word}", file=sys.stderr)
        return 1

    ordered = {word: glosses[word] for word in sorted(glosses)}
    OUT_PATH.write_text(
        json.dumps(ordered, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )
    print(f"wrote {len(ordered)} glosses ({len(targets)} listeningWords entries) to {OUT_PATH}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
