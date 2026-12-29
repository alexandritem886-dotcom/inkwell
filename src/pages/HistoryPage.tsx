import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { Eye, History, RotateCcw, Trash2 } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { buildVersion } from '../db/repository';
import type { Version, VersionReason } from '../types';
import { formatDateTime, formatNumber, sanitizeHtml, stripMarkersHtml } from '../lib/text';
import { useToast } from '../components/Toast';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Modal,
  PageIntro,
  Select,
  cx,
} from '../components/ui';

const REASON_LABEL: Record<VersionReason, string> = {
  manual: 'Manual snapshot',
  autosave: 'Autosave checkpoint',
  'pre-ai': 'Before AI change',
  restore: 'Before restore',
  initial: 'Initial version',
};

const REASON_TONE: Record<VersionReason, 'neutral' | 'accent' | 'violet' | 'amber' | 'blue'> = {
  manual: 'accent',
  autosave: 'neutral',
  'pre-ai': 'violet',
  restore: 'amber',
  initial: 'blue',
};

export default function HistoryPage() {
  const { projectId } = useParams();
  const { projects } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save, remove } = useWorkspace(projectId);
  const { success, error: toastError } = useToast();
  const [chapterFilter, setChapterFilter] = useState('all');
  const [reasonFilter, setReasonFilter] = useState<'all' | VersionReason>('all');
  const [preview, setPreview] = useState<Version | null>(null);
  const [restoring, setRestoring] = useState<Version | null>(null);
  const [deleting, setDeleting] = useState<Version | null>(null);
  const [busy, setBusy] = useState(false);

  const chapterMap = useMemo(() => new Map((data?.chapters ?? []).map((c) => [c.id, c])), [data?.chapters]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const versions = data.versions.filter((v) => {
    if (chapterFilter !== 'all' && v.chapterId !== chapterFilter) return false;
    if (reasonFilter !== 'all' && v.reason !== reasonFilter) return false;
    return true;
  });

  const currentChapter = (v: Version) => chapterMap.get(v.chapterId);

  const confirmRestore = async () => {
    if (!restoring) return;
    const chapter = currentChapter(restoring);
    if (!chapter) {
      toastError('The original chapter no longer exists, so this version cannot be restored.');
      setRestoring(null);
      return;
    }
    setBusy(true);
    try {
      const now = Date.now();
      const currentClean = stripMarkersHtml(chapter.content);
      const targetClean = stripMarkersHtml(restoring.content);
      if (currentClean !== targetClean) {
        const safety = buildVersion({
          projectId: project.id,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          content: currentClean,
          label: `Before restore · ${formatDateTime(now)}`,
          reason: 'restore',
        });
        await save('versions', safety);
      }
      const nextChapter = { ...chapter, content: targetClean, updatedAt: now };
      await save('chapters', nextChapter);
      success(`Restored “${restoring.chapterTitle}” from ${formatDateTime(restoring.createdAt)}.`);
      setRestoring(null);
      setPreview(null);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not restore this version.');
    } finally {
      setBusy(false);
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove('versions', deleting.id);
      success('Version deleted from history.');
      setDeleting(null);
      if (preview?.id === deleting.id) setPreview(null);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete this version.');
    }
  };

  const chapterOptions = Array.from(
    new Map(data.versions.map((v) => [v.chapterId, v.chapterTitle])).entries(),
  );

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Revision history"
        title="Versions & restores"
        description="Snapshots are kept locally as you work: manual snapshots from the editor, periodic autosave checkpoints, and automatic copies made before AI changes or restores."
      />

      <div className="filter-row">
        <Select value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)} aria-label="Filter by chapter">
          <option value="all">All chapters</option>
          {chapterOptions.map(([id, title]) => (
            <option key={id} value={id}>
              {title}
            </option>
          ))}
        </Select>
        <Select value={reasonFilter} onChange={(e) => setReasonFilter(e.target.value as typeof reasonFilter)} aria-label="Filter by snapshot type">
          <option value="all">All snapshot types</option>
          {(Object.keys(REASON_LABEL) as VersionReason[]).map((r) => (
            <option key={r} value={r}>
              {REASON_LABEL[r]}
            </option>
          ))}
        </Select>
        <span className="muted history-count">
          {versions.length} of {data.versions.length} version{data.versions.length === 1 ? '' : 's'}
        </span>
      </div>

      {data.versions.length === 0 ? (
        <EmptyState
          icon={<History size={26} />}
          title="No versions saved yet"
          text="The editor saves a checkpoint every ten minutes while you write, and whenever you use Snapshot or run an AI action. You can also save a version any time from the editor toolbar."
        />
      ) : versions.length === 0 ? (
        <EmptyState
          icon={<History size={26} />}
          title="No versions match these filters"
          text="Try another chapter or snapshot type."
          action={
            <Button
              variant="secondary"
              onClick={() => {
                setChapterFilter('all');
                setReasonFilter('all');
              }}
            >
              Clear filters
            </Button>
          }
        />
      ) : (
        <div className="version-list">
          {versions.map((v) => {
            const exists = Boolean(currentChapter(v));
            return (
              <article key={v.id} className="version-card">
                <div className="version-main">
                  <div className="version-title-row">
                    <h3>{v.chapterTitle}</h3>
                    <Badge tone={REASON_TONE[v.reason]}>{REASON_LABEL[v.reason]}</Badge>
                  </div>
                  <p className="version-label">{v.label}</p>
                  <div className="version-meta">
                    <span>{formatDateTime(v.createdAt)}</span>
                    <span>·</span>
                    <span>{formatNumber(v.wordCount)} words</span>
                    {!exists ? (
                      <>
                        <span>·</span>
                        <span className="version-missing">Chapter no longer exists</span>
                      </>
                    ) : null}
                  </div>
                </div>
                <div className="version-actions">
                  <Button variant="ghost" size="sm" icon={<Eye size={15} />} onClick={() => setPreview(v)}>
                    Preview
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    icon={<RotateCcw size={15} />}
                    disabled={!exists}
                    title={exists ? 'Restore this version into the chapter' : 'The chapter for this version was deleted'}
                    onClick={() => setRestoring(v)}
                  >
                    Restore
                  </Button>
                  <button type="button" className="icon-btn danger-hover" title="Delete version" aria-label="Delete version" onClick={() => setDeleting(v)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        open={Boolean(preview)}
        onClose={() => setPreview(null)}
        size="xl"
        title={preview ? `${preview.chapterTitle}` : ''}
        subtitle={
          preview ? (
            <span>
              {REASON_LABEL[preview.reason]} · {formatDateTime(preview.createdAt)} · {formatNumber(preview.wordCount)} words
            </span>
          ) : undefined
        }
        footer={
          preview ? (
            <>
              <Button variant="ghost" onClick={() => setPreview(null)}>
                Close
              </Button>
              <Button
                variant="primary"
                icon={<RotateCcw size={15} />}
                disabled={!currentChapter(preview)}
                onClick={() => setRestoring(preview)}
              >
                Restore this version
              </Button>
            </>
          ) : undefined
        }
      >
        {preview ? (
          <div className="version-preview-wrap">
            <p className="version-preview-note">
              Read-only snapshot: <strong>{preview.label}</strong>. Restoring creates a safety copy of the chapter’s current content first.
            </p>
            {stripMarkersHtml(preview.content).trim() ? (
              <div className={cx('version-preview', 'prose')} dangerouslySetInnerHTML={{ __html: sanitizeHtml(preview.content) }} />
            ) : (
              <p className="muted">This version is empty.</p>
            )}
          </div>
        ) : null}
      </Modal>

      <ConfirmDialog
        open={Boolean(restoring)}
        danger={false}
        title="Restore this version?"
        confirmLabel="Restore version"
        message={
          restoring ? (
            <span>
              The current content of <strong>{currentChapter(restoring)?.title ?? restoring.chapterTitle}</strong> will be replaced with the snapshot from{' '}
              <strong>{formatDateTime(restoring.createdAt)}</strong>. A safety snapshot of the current content is saved to revision history first, so nothing is lost.
            </span>
          ) : null
        }
        onCancel={() => {
          if (!busy) setRestoring(null);
        }}
        onConfirm={() => {
          if (!busy) void confirmRestore();
        }}
      />

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this version?"
        message={
          deleting ? (
            <span>
              The snapshot of <strong>{deleting.chapterTitle}</strong> from {formatDateTime(deleting.createdAt)} will be permanently removed. This does not affect the chapter’s current text.
            </span>
          ) : null
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
