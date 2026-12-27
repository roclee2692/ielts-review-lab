import { useLocation } from 'react-router-dom'
import ClassicDictationPage from './ClassicDictationPage.jsx'
import DictationLab from '../dictation/DictationLab.jsx'

/**
 * 拼写听写 → 听写训练重设计（Dictation Lab）。
 * TodayPage 的「隔日盲测」入口（?drill=due）走经典听写页的到期专用盲测面板；
 * 其余路径仍是 Dictation Lab，旧版经典听写也仍可从「经典听写模式」进入。
 */
export default function DictationPage() {
  const due = new URLSearchParams(useLocation().search).get('drill') === 'due'
  return due ? <ClassicDictationPage /> : <DictationLab />
}
