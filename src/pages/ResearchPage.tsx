import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  BookOpen,
  ExternalLink,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import type { ResearchItem, ResearchType } from '../types';
import { formatRelative, uid } from '../lib/text';
import { useToast } from '../components/Toast';
import {
  Badge,
  Button,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  PageIntro,
  Select,
  Textarea,
  cx,
} from '../components/ui';

const TYPES: ResearchType[] = ['note', 'reference', 'inspiration', 'fact', 'link'];

const TYPE_TONES: Record<ResearchType, 'neutral' | 'blue' | 'violet' | 'green' | 'amber'> = {
  note: 'neutral',
  reference: 'blue',
  inspiration: 'violet',
  fact: 'green',
  link: 'amber',
};

export default function ResearchPage() {
  const { projectId } = useParams();
  const { projects } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save, remove } = useWorkspace(projectId);
  const { success, error: toastError } = useToast();
  const [modal, setModal] = useState<ResearchItem | 'new' | null>(null);
  const [deleting, setDeleting] = useState<ResearchItem | null>(null);
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'all' | ResearchType>('all');
  const [chapterFilter, setChapterFilter] = useState('all');

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const items = data.research.filter((r) => {
    if (typeFilter !== 'all' && r.type !== typeFilter) return false;
    if (chapterFilter !== 'all') {
      if (chapterFilter === 'none' ? r.chapterId !== null : r.chapterId !== chapterFilter) return false;
    }
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      r.title.toLowerCase().includes(q) ||
      r.content.toLowerCase().includes(q) ||
      r.tags.some((t) => t.toLowerCase().includes(q)) ||
      r.sourceUrl.toLowerCase().includes(q)
    );
  });

  const chapterTitle = (id: string | null) => (id ? chapters.find((c) => c.id === id)?.title ?? 'Unknown chapter' : null);

  const togglePin = async (item: ResearchItem) => {
    await save('research', { ...item, pinned: !item.pinned, updatedAt: Date.now() });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove('research', deleting.id);
      success(`Deleted “${deleting.title}”.`);
      setDeleting(null);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete note.');
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Research workspace"
        title="Research & inspiration"
        description="Facts, references, links and sparks of inspiration — kept with the project and optionally pinned to a chapter."
        actions={
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal('new')}>
            Add research
          </Button>
        }
      />

      <div className="filter-row">
        <div className="search-wrap">
          <Search size={17} />
          <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search notes, sources, tags…" aria-label="Search research" />
        </div>
        <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as typeof typeFilter)} aria-label="Filter by type">
          <option value="all">All types</option>
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Select value={chapterFilter} onChange={(e) => setChapterFilter(e.target.value)} aria-label="Filter by chapter">
          <option value="all">All chapters</option>
          <option value="none">Not linked to a chapter</option>
          {chapters.map((c) => (
            <option key={c.id} value={c.id}>
              {c.title}
            </option>
          ))}
        </Select>
      </div>

      {items.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={26} />}
          title={data.research.length === 0 ? 'No research yet' : 'No notes match'}
          text={
            data.research.length === 0
              ? 'Save a historical detail, an article link, a line you overheard, or a question the story needs to answer.'
              : 'Try a different search or clear the filters.'
          }
          action={
            data.research.length === 0 ? (
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setModal('new')}>
                Add first note
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  setQuery('');
                  setTypeFilter('all');
                  setChapterFilter('all');
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="research-grid">
          {items.map((r) => (
            <article key={r.id} className={cx('research-card', r.pinned && 'pinned')}>
              <div className="research-head">
                <div className="research-badges">
                  <Badge tone={TYPE_TONES[r.type]}>{r.type}</Badge>
                  {r.pinned ? <Badge tone="accent">Pinned</Badge> : null}
                  {r.chapterId ? <Badge tone="blue">{chapterTitle(r.chapterId) ?? 'Chapter'}</Badge> : null}
                </div>
                <div className="entity-actions">
                  <button type="button" className="icon-btn" title={r.pinned ? 'Unpin' : 'Pin'} onClick={() => void togglePin(r)}>
                    {r.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                  </button>
                  <button type="button" className="icon-btn" title="Edit" onClick={() => setModal(r)}>
                    <Pencil size={15} />
                  </button>
                  <button type="button" className="icon-btn danger-hover" title="Delete" onClick={() => setDeleting(r)}>
                    <Trash2 size={15} />
                  </button>
                </div>
              </div>
              <h3>{r.title}</h3>
              {r.content ? <p className="research-content">{r.content}</p> : null}
              {r.sourceUrl ? (
                <a href={r.sourceUrl} target="_blank" rel="noreferrer noopener" className="research-link">
                  <ExternalLink size={14} /> {r.sourceUrl.replace(/^https?:\/\//, '').slice(0, 60)}
                </a>
              ) : null}
              {r.tags.length ? (
                <div className="tag-row">
                  {r.tags.map((t) => (
                    <span key={t} className="tag-pill">
                      #{t}
                    </span>
                  ))}
                </div>
              ) : null}
              <div className="research-foot">Updated {formatRelative(r.updatedAt)}</div>
            </article>
          ))}
        </div>
      )}

      {modal ? (
        <ResearchModal
          key={modal === 'new' ? 'new' : modal.id}
          item={modal === 'new' ? null : modal}
          chapters={chapters}
          onClose={() => setModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: ResearchItem =
              modal === 'new'
                ? { ...values, id: uid('res'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...modal, ...values, updatedAt: now };
            await save('research', item);
            success(modal === 'new' ? 'Research note saved.' : 'Research note updated.');
            setModal(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this research note?"
        message={
          <span>
            <strong>{deleting?.title}</strong> will be permanently removed.
          </span>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function ResearchModal({
  item,
  chapters,
  onClose,
  onSave,
}: {
  item: ResearchItem | null;
  chapters: import('../types').Chapter[];
  onClose: () => void;
  onSave: (values: {
    title: string;
    type: ResearchType;
    content: string;
    sourceUrl: string;
    tags: string[];
    pinned: boolean;
    chapterId: string | null;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState(item?.title ?? '');
  const [type, setType] = useState<ResearchType>(item?.type ?? 'note');
  const [content, setContent] = useState(item?.content ?? '');
  const [sourceUrl, setSourceUrl] = useState(item?.sourceUrl ?? '');
  const [tags, setTags] = useState((item?.tags ?? []).join(', '));
  const [pinned, setPinned] = useState(item?.pinned ?? false);
  const [chapterId, setChapterId] = useState(item?.chapterId ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      let url = sourceUrl.trim();
      if (url && !/^https?:\/\//i.test(url) && /^[\w.-]+\.[a-z]{2,}/i.test(url)) url = `https://${url}`;
      await onSave({
        title: title.trim(),
        type,
        content: content.trim(),
        sourceUrl: url,
        tags: [...new Set(tags.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean))],
        pinned,
        chapterId: chapterId || null,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={item ? 'Edit research note' : 'New research note'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save note
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="e.g. Lighthouse keeper logs, 1880s" />
        </Field>
        <div className="form-row form-row-3">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as ResearchType)}>
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Linked chapter">
            <Select value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
              <option value="">Not linked</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Tags" hint="Comma separated.">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="harbour, weather, 1880s" />
          </Field>
        </div>
        <Field label="Notes / content">
          <Textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} placeholder="Quotes, facts, questions to verify, images you want to evoke…" />
        </Field>
        <Field label="Source URL" hint="Optional link to an article, archive or reference.">
          <Input value={sourceUrl} onChange={(e) => setSourceUrl(e.target.value)} placeholder="https://…" />
        </Field>
        <label className="checkbox-line">
          <input type="checkbox" checked={pinned} onChange={(e) => setPinned(e.target.checked)} />
          <span>Pin this note to the top of the research workspace.</span>
        </label>
      </div>
    </Modal>
  );
}
