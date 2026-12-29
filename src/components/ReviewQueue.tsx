import { useEffect, useState } from 'react';
import { Check, Eye, History, Trash2 } from 'lucide-react';
import { AI_ACTIONS, type Chapter, type Suggestion } from '../types';
import { formatDateTime } from '../lib/text';
import { DiffView } from './DiffView';
import { Badge, Button, EmptyState, Modal } from './ui';

interface Props {
  open: boolean;
  onClose: () => void;
  suggestions: Suggestion[];
  chapters: Chapter[];
  activeChapterId: string | null;
  onApply: (s: Suggestion) => Promise<boolean>;
  onDiscard: (s: Suggestion) => Promise<void>;
}

export function ReviewQueue({ open, onClose, suggestions, chapters, activeChapterId, onApply, onDiscard }: Props) {
  const [expanded, setExpanded] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) {
      setExpanded(null);
      setBusyId(null);
    }
  }, [open]);

  const pending = suggestions.filter((s) => s.status === 'pending');
  const chapterExists = (id: string) => chapters.some((c) => c.id === id);

  const apply = async (s: Suggestion) => {
    setBusyId(s.id);
    try {
      await onApply(s);
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Review queue"
      subtitle="Suggestions wait here until you apply or dismiss them. Nothing changes on its own."
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {pending.length === 0 ? (
        <EmptyState
          compact
          icon={<History size={24} />}
          title="No pending suggestions"
          text="Run any assistant action and choose “Keep for later” to collect it here for review."
        />
      ) : (
        <div className="queue-list">
          {pending.map((s) => {
            const actionLabel = AI_ACTIONS.find((a) => a.id === s.action)?.label ?? s.action;
            const isNote = s.operation === 'note';
            const isOpen = expanded === s.id;
            const isCurrent = s.chapterId === activeChapterId;
            const missing = !chapterExists(s.chapterId);
            return (
              <article key={s.id} className="queue-item">
                <div className="queue-head">
                  <div className="queue-title-row">
                    <Badge tone={isNote ? 'blue' : 'accent'}>{actionLabel}</Badge>
                    <strong>{s.chapterTitle}</strong>
                    {isCurrent ? <Badge tone="green">Open chapter</Badge> : null}
                    {s.scope === 'selection' ? <Badge tone="neutral">Selection</Badge> : <Badge tone="neutral">Whole chapter</Badge>}
                    <Badge tone="neutral">{s.provider === 'cloud' ? s.model || 'Cloud' : 'Offline'}</Badge>
                  </div>
                  <span className="queue-time">{formatDateTime(s.createdAt)}</span>
                </div>
                <p className="queue-summary">{s.summary}</p>
                {!isNote && !isCurrent ? (
                  <p className="queue-warning">
                    {s.scope === 'selection'
                      ? 'Selection suggestions can only be applied from the editor session that created them. Re-run the action in the chapter.'
                      : 'Applying will be checked against the chapter’s current text. If the chapter changed, you will be asked to re-run.'}
                  </p>
                ) : null}
                {isOpen ? (
                  <div className="queue-preview">
                    {s.notes.length ? (
                      <div className="preview-notes">
                        <div className="field-label">{isNote ? 'Feedback' : 'Editor’s notes'}</div>
                        <ul>
                          {s.notes.map((n, i) => (
                            <li key={i}>{n}</li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                    {!isNote ? (
                      <>
                        <div className="field-label">Suggested text</div>
                        <div className="queue-text">{s.suggestedText}</div>
                        <div className="field-label">Compared with the original</div>
                        <DiffView
                          before={s.originalText}
                          after={s.operation === 'append-after' ? `${s.originalText}${s.originalText.trim() ? '\n\n' : ''}${s.suggestedText}` : s.suggestedText}
                        />
                      </>
                    ) : null}
                  </div>
                ) : null}
                <div className="queue-actions">
                  <Button variant="ghost" size="sm" icon={<Eye size={15} />} onClick={() => setExpanded(isOpen ? null : s.id)}>
                    {isOpen ? 'Hide details' : isNote ? 'Read feedback' : 'Preview changes'}
                  </Button>
                  <span className="queue-spacer" />
                  {!isNote && !missing ? (
                    <Button
                      variant="primary"
                      size="sm"
                      icon={<Check size={15} />}
                      loading={busyId === s.id}
                      onClick={() => void apply(s)}
                    >
                      Apply
                    </Button>
                  ) : null}
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Trash2 size={15} />}
                    onClick={() => void onDiscard(s)}
                  >
                    Dismiss
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </Modal>
  );
}
