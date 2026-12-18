import DictationLab from '../dictation/DictationLab.jsx'

/**
 * 拼写听写 → 听写训练重设计（Dictation Lab）。
 * 旧的 SpeedDictation 保留为经典实现与回归对象，但 /ielts/dictation 进入新实验页：
 * 首屏默认进入列表练习；练习 / 测试 / 结算 / 跟写 / 换声复测共用同一份本机记录。
 */
export default function DictationPage() {
  return <DictationLab />
}
