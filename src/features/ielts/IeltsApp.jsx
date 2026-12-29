import JiufenHistory from './questionBank/JiufenHistory.jsx'
import PracticePlan from './questionBank/PracticePlan.jsx'
import BankPage from './questionBank/BankPage.jsx'
import MockPage from './mock/MockPage.jsx'
import FullExamHome from './fullExam/FullExamHome.jsx'
import OnlineRoom from './cambridge/OnlineRoom.jsx'
import { useLocation } from 'react-router-dom'
import { IeltsProvider } from './context/IeltsContext.jsx'
import IeltsShell from './IeltsShell.jsx'
import DashboardPage from './pages/DashboardPage.jsx'
import ReadingPage from './pages/ReadingPage.jsx'
import ListeningPage from './pages/ListeningPage.jsx'
import MistakesPage from './pages/MistakesPage.jsx'
import SetsPage from './pages/SetsPage.jsx'
import ReviewPage from './pages/ReviewPage.jsx'
import WritingPage from './pages/WritingPage.jsx'
import SpeakingPage from './pages/SpeakingPage.jsx'
import VocabPage from './pages/VocabPage.jsx'
import SettingsPage from './pages/SettingsPage.jsx'
import MethodsPage from './pages/MethodsPage.jsx'
import DictationPage from './pages/DictationPage.jsx'
import { EmptyState } from './components/ui.jsx'

import TodayPage from './pages/TodayPage.jsx'
import ExamCenterPage from './pages/ExamCenterPage.jsx'

const PAGES = {
  '/ielts/exam': FullExamHome,
  '/ielts/cambridge': ExamCenterPage,
  '/ielts/online': OnlineRoom,
  '/ielts/curated': ExamCenterPage,
  '/ielts/jiufen': JiufenHistory,
  '/ielts/companion': PracticePlan,
  '/ielts/bank': BankPage,
  '/ielts/mock': MockPage,
  '/ielts': TodayPage,
  '/ielts/analysis': DashboardPage,
  '/ielts/reading': ReadingPage,
  '/ielts/listening': ListeningPage,
  '/ielts/mistakes': MistakesPage,
  '/ielts/sets': SetsPage,
  '/ielts/review': ReviewPage,
  '/ielts/writing': WritingPage,
  '/ielts/speaking': SpeakingPage,
  '/ielts/vocab': VocabPage,
  '/ielts/settings': SettingsPage,
  '/ielts/methods': MethodsPage,
  '/ielts/dictation': DictationPage,
}
export default function IeltsApp() {
  const { pathname } = useLocation()
  const normalized = pathname.length > 1 ? pathname.replace(/\/$/, '') : pathname
  const Page = PAGES[normalized]
  return (
    <IeltsProvider>
      <IeltsShell>
        {Page ? <Page /> : <EmptyState icon="404" title="没有这个雅思页面">请从左侧导航选择阅读、听力、写作口语、词块或设置。</EmptyState>}
      </IeltsShell>
    </IeltsProvider>
  )
}
