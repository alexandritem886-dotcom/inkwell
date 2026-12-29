import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { activeProvider } from '../ai/providers';
import { AssistantChat } from '../components/AssistantChat';
import { PageIntro, Select, cx } from '../components/ui';

export default function ChatPage() {
  const { projectId } = useParams();
  const { projects, settings, aiStatus } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading } = useWorkspace(projectId);
  const [chapterId, setChapterId] = useState('none');

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const provider = activeProvider(settings, aiStatus);
  const chapter = chapterId === 'none' ? null : chapters.find((c) => c.id === chapterId) ?? null;
  const chatChapter = chapter ? { id: chapter.id, title: chapter.title } : null;
  const cloudModel = settings.ai.model || aiStatus.models[0] || aiStatus.provider || 'cloud';

  return (
    <div className="page-wrap chat-page">
      <PageIntro
        kicker="Writing assistant"
        title="Talk to the AI"
        description="Ask questions, test ideas, untangle a scene or paste a passage in quotes for a rewrite. Chat never edits your manuscript — it only talks back."
        actions={
          <label className="chat-context-pick">
            <span className="field-label">Talking about</span>
            <Select
              value={chapter ? chapter.id : 'none'}
              onChange={(e) => setChapterId(e.target.value)}
              aria-label="Chapter in context"
            >
              <option value="none">Whole story (no chapter)</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </label>
        }
      />

      <div className="chat-page-card">
        <div className="chat-page-engine">
          <span className={cx('provider-dot', provider === 'cloud' && 'cloud')} />
          <span className="chat-page-engine-text">
            {provider === 'cloud' ? (
              <>
                Cloud · <strong>{cloudModel}</strong>
              </>
            ) : (
              <>
                Offline engine · <strong>no network, nothing leaves this device</strong>
              </>
            )}
          </span>
          <Link to="/settings" className="assistant-provider-link">
            AI settings
          </Link>
        </div>
        <AssistantChat
          key={chatChapter?.id ?? 'none'}
          project={project}
          data={data}
          chapter={chatChapter}
          settings={settings}
          aiStatus={aiStatus}
          provider={provider}
        />
      </div>
    </div>
  );
}
