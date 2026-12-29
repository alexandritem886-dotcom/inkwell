import { Navigate, Route, Routes } from 'react-router-dom';
import { useApp } from './context/AppContext';
import { ProjectLayout } from './components/AppShell';
import { EmptyState } from './components/ui';
import LibraryPage from './pages/LibraryPage';
import EditorPage from './pages/EditorPage';
import ChatPage from './pages/ChatPage';
import ChaptersPage from './pages/ChaptersPage';
import StoryArchitectPage from './pages/StoryArchitectPage';
import ContinuityPage from './pages/ContinuityPage';
import StoryLabPage from './pages/StoryLabPage';
import ResearchPage from './pages/ResearchPage';
import GoalsPage from './pages/GoalsPage';
import HistoryPage from './pages/HistoryPage';
import SettingsPage from './pages/SettingsPage';
import NotFoundPage from './pages/NotFoundPage';

export default function App() {
  const { status, error } = useApp();

  if (status === 'loading') {
    return (
      <div className="splash">
        <div className="splash-mark">IW</div>
        <div className="splash-name">INKWELL</div>
        <div className="spinner-ring" />
      </div>
    );
  }

  if (status === 'error') {
    return (
      <div className="full-center">
        <EmptyState
          title="INKWELL could not open local storage"
          text={
            error
              ? `${error} Check that your browser allows IndexedDB and site storage, then reload.`
              : 'Check that your browser allows IndexedDB and site storage, then reload.'
          }
        />
      </div>
    );
  }

  return (
    <Routes>
      <Route path="/" element={<LibraryPage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/project/:projectId" element={<ProjectLayout />}>
        <Route index element={<Navigate to="write" replace />} />
        <Route path="write" element={<EditorPage />} />
        <Route path="chat" element={<ChatPage />} />
        <Route path="chapters" element={<ChaptersPage />} />
        <Route path="story" element={<StoryArchitectPage />} />
        <Route path="continuity" element={<ContinuityPage />} />
        <Route path="lab" element={<StoryLabPage />} />
        <Route path="research" element={<ResearchPage />} />
        <Route path="goals" element={<GoalsPage />} />
        <Route path="history" element={<HistoryPage />} />
      </Route>
      <Route path="*" element={<NotFoundPage />} />
    </Routes>
  );
}
