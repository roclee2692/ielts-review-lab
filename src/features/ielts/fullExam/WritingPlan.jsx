// 写作计划面板（fullExam/WritingPlan）：动笔前先列结构，再切换到正文写作。
// 字段取向与既有写作训练知识库（data/writingKnowledge.js）一致：
// Task 1 抓 Overview、主体分组与关键数据（t1-*-overview / t1-*-body 卡）；
// Task 2 改写题目、明确立场、两条论证链（中心→解释→例子→回扣，t2-outline 卡）、
// 回应另一方观点（t2-concession 卡）与可选结尾（t2-conclusion 卡）。
// 图表类型（动态/静态/流程/地图）未知时只给通用分组入口，不预设某一类方法，
// 也不宣称这是用户既有方法。strict 模式只提供中性的空白草稿便笺：
// 无字段提示、无占位提示、无拼写检查。
import { useId } from 'react'

export const WRITING_PLAN_FIELDS_TASK1 = Object.freeze([
  {
    id: 'overview',
    label: '结构与 Overview',
    placeholder: '开头改写一句 + 总体特征（先写最显著的整体趋势或差异，不逐点列数字）…',
    rows: 2,
  },
  {
    id: 'groups',
    label: '比较分组',
    placeholder: '如何分组再比较：按趋势方向 / 类别大小 / 阶段推进，如上升组、下降组、最大值与最小值…',
    rows: 2,
  },
  {
    id: 'data',
    label: '关键数据与单位',
    placeholder: '每组关键起点、终点、峰值或交叉点，以及单位（% / 人数 / 金额等）…',
    rows: 2,
  },
])

export const WRITING_PLAN_FIELDS_TASK2 = Object.freeze([
  {
    id: 'paraphrase',
    label: '改写题目（问题）',
    placeholder: '用自己的话复述题目在问什么，圈出关键词与限定词…',
    rows: 2,
  },
  {
    id: 'position',
    label: '我的立场',
    placeholder: '直接回答题目要求：同意 / 不同意 / 部分同意，并写清条件…',
    rows: 1,
  },
  {
    id: 'chain1',
    label: '论证链 1',
    placeholder: '中心句 → 解释机制（因果） → 例子或对比 → 回扣题目…',
    rows: 2,
  },
  {
    id: 'chain2',
    label: '论证链 2',
    placeholder: '中心句 → 解释机制（因果） → 例子或对比 → 回扣题目…',
    rows: 2,
  },
  {
    id: 'otherView',
    label: '回应另一方观点',
    placeholder: '先承认对方合理之处，再回应担忧或限定成立范围…',
    rows: 2,
  },
  {
    id: 'conclusion',
    label: '结尾（可选）',
    placeholder: '重述立场 + 主要理由，不引入新观点…',
    rows: 1,
  },
])

// strict 的中性空白便笺：单个无提示字段，记录键固定为 scratch。
export const WRITING_PLAN_FIELDS_STRICT = Object.freeze([
  { id: 'scratch', label: '草稿便笺', placeholder: '', rows: 3 },
])

/** 按任务号取计划字段；strict 时只给空白草稿便笺。 */
export function getWritingPlanFields(taskNumber, strict = false) {
  if (strict) return WRITING_PLAN_FIELDS_STRICT
  return Number(taskNumber) === 2 ? WRITING_PLAN_FIELDS_TASK2 : WRITING_PLAN_FIELDS_TASK1
}

/**
 * 受控计划面板：只负责渲染字段与转发输入事件，持久化与恢复由外层
 * Writing 以 data.plans 的 patch 语义托管（不计入作文词数、复制或 AI 材料）。
 * open=false 时不渲染任何字段内容；收起按钮回调 onClose 切回正文模式。
 */
export default function WritingPlan({
  taskNumber = 1,
  strict = false,
  paused = false,
  value = {},
  open = true,
  onChange,
  onBlur,
  onClose,
  onCompositionStart,
  onCompositionEnd,
}) {
  const fields = getWritingPlanFields(taskNumber, strict)
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, '')
  if (!open) return null
  return (
    <section className="exam-writing-plan" aria-label={strict ? '草稿' : '写作计划'} data-strict={strict ? 'true' : undefined}>
      <div className="exam-writing-plan-head">
        <span className="exam-writing-plan-title">{strict ? '草稿' : '写作计划'}</span>
        <button
          type="button"
          className="exam-writing-plan-collapse"
          aria-label="收起写作计划"
          aria-expanded="true"
          onClick={() => onClose?.()}
        >
          收起
        </button>
      </div>
      <div className="exam-writing-plan-fields">
        {fields.map(field => {
          const inputId = `exam-writing-plan-${uid}-${field.id}`
          return (
            <div className="exam-writing-plan-field" key={field.id}>
              {strict ? (
                <label className="exam-writing-plan-sr" htmlFor={inputId}>{field.label}</label>
              ) : (
                <label className="exam-writing-plan-label" htmlFor={inputId}>{field.label}</label>
              )}
              <textarea
                id={inputId}
                className="exam-writing-plan-input"
                rows={field.rows ?? 2}
                value={String(value?.[field.id] ?? '')}
                placeholder={strict ? '' : field.placeholder}
                spellCheck={!strict}
                autoCorrect={strict ? 'off' : 'on'}
                autoCapitalize={strict ? 'off' : 'sentences'}
                autoComplete="off"
                readOnly={paused}
                onChange={event => onChange?.(field.id, event.target.value)}
                onBlur={() => onBlur?.(field.id)}
                onCompositionStart={() => onCompositionStart?.(field.id)}
                onCompositionEnd={() => onCompositionEnd?.(field.id)}
              />
            </div>
          )
        })}
      </div>
    </section>
  )
}
