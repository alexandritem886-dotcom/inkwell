import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  Feather,
  FolderPlus,
  LayoutList,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import type { Chapter, ChapterStatus, Folder } from '../types';
import { countWords, formatNumber, htmlToPlainText, uid } from '../lib/text';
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
  ProgressBar,
  Select,
  Textarea,
  cx,
} from '../components/ui';

const STATUSES: ChapterStatus[] = ['outline', 'drafting', 'revising', 'done'];
const FOLDER_COLORS = ['#c45a36', '#244a40', '#b8862f', '#5b6c8f', '#8a4f6d', '#6b7a4f', '#7a5c44'];

export default function ChaptersPage() {
  const { projectId } = useParams();
  const { projects } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save, saveMany, remove } = useWorkspace(projectId);
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();

  const [editChapter, setEditChapter] = useState<Chapter | null>(null);
  const [deleting, setDeleting] = useState<Chapter | null>(null);
  const [folderModal, setFolderModal] = useState<Folder | 'new' | null>(null);
  const [folderTitle, setFolderTitle] = useState('');
  const [folderColor, setFolderColor] = useState(FOLDER_COLORS[0]);

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);
  const folders = useMemo(() => [...(data?.folders ?? [])].sort((a, b) => a.order - b.order), [data?.folders]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const wordOf = (c: Chapter) => countWords(htmlToPlainText(c.content));
  const totalWords = chapters.reduce((sum, c) => sum + wordOf(c), 0);
  const written = chapters.filter((c) => c.content.trim()).length;

  const addChapter = async (kind: 'chapter' | 'scene', folderId: string | null = null) => {
    const existing = chapters.filter((c) => c.kind === kind).length;
    const order = chapters.reduce((m, c) => Math.max(m, c.order), -1) + 1;
    const now = Date.now();
    const ch: Chapter = {
      id: uid('chp'),
      projectId: project.id,
      folderId,
      title: `${kind === 'chapter' ? 'Chapter' : 'Scene'} ${existing + 1}`,
      kind,
      content: '',
      order,
      status: 'outline',
      summary: '',
      outline: '',
      notes: '',
      targetWords: kind === 'chapter' ? 1500 : 800,
      createdAt: now,
      updatedAt: now,
    };
    await save('chapters', ch);
    success(`Added “${ch.title}”.`);
    setEditChapter(ch);
  };

  const move = async (ch: Chapter, dir: -1 | 1) => {
    const group = chapters.filter((c) => (c.folderId ?? null) === (ch.folderId ?? null));
    const idx = group.findIndex((c) => c.id === ch.id);
    const target = group[idx + dir];
    if (!target) return;
    const reordered = [...group];
    reordered[idx] = target;
    reordered[idx + dir] = ch;
    const slots = group.map((c) => c.order).sort((a, b) => a - b);
    const updates = reordered.map((c, i) => ({ ...c, order: slots[i] }));
    await saveMany('chapters', updates);
  };

  const setStatus = async (ch: Chapter, status: ChapterStatus) => {
    await save('chapters', { ...ch, status, updatedAt: Date.now() });
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const ch = deleting;
    try {
      const vers = data.versions.filter((v) => v.chapterId === ch.id);
      for (const v of vers) await remove('versions', v.id);
      const sugs = data.suggestions.filter((s) => s.chapterId === ch.id && s.status === 'pending');
      for (const s of sugs) await remove('suggestions', s.id);
      await remove('chapters', ch.id);
      setDeleting(null);
      success(`Deleted “${ch.title}”.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete chapter.');
    }
  };

  const openFolderModal = (folder: Folder | 'new') => {
    setFolderModal(folder);
    if (folder === 'new') {
      setFolderTitle('');
      setFolderColor(FOLDER_COLORS[folders.length % FOLDER_COLORS.length]);
    } else {
      setFolderTitle(folder.title);
      setFolderColor(folder.color);
    }
  };

  const saveFolder = async () => {
    if (!folderModal) return;
    const title = folderTitle.trim();
    if (!title) {
      toastError('Give the folder a name.');
      return;
    }
    if (folderModal === 'new') {
      const folder: Folder = {
        id: uid('fld'),
        projectId: project.id,
        title,
        color: folderColor,
        order: folders.reduce((m, f) => Math.max(m, f.order), -1) + 1,
      };
      await save('folders', folder);
      success(`Folder “${title}” created.`);
    } else {
      await save('folders', { ...folderModal, title, color: folderColor });
      success('Folder updated.');
    }
    setFolderModal(null);
  };

  const deleteFolder = async (folder: Folder) => {
    const affected = chapters.filter((c) => c.folderId === folder.id);
    if (affected.length) {
      await saveMany('chapters', affected.map((c) => ({ ...c, folderId: null })));
    }
    await remove('folders', folder.id);
    success(`Folder removed. ${affected.length ? 'Its chapters were kept and moved out.' : ''}`.trim());
  };

  const renderChapter = (ch: Chapter, group: Chapter[], groupIndex: number) => {
    const words = wordOf(ch);
    const pct = ch.targetWords > 0 ? Math.round((words / ch.targetWords) * 100) : 0;
    return (
      <article key={ch.id} className="chapter-row">
        <div className="chapter-order">
          <span className="chapter-num">{String(project ? groupIndex + 1 : 1).padStart(2, '0')}</span>
          <span className={cx('kind-dot', ch.kind === 'scene' && 'scene')}>{ch.kind === 'scene' ? 'S' : 'C'}</span>
        </div>
        <div className="chapter-row-main">
          <div className="chapter-row-title-line">
            <h3>{ch.title}</h3>
            <Badge tone={ch.kind === 'scene' ? 'blue' : 'neutral'}>{ch.kind === 'scene' ? 'Scene' : 'Chapter'}</Badge>
            <Badge
              tone={
                ch.status === 'done' ? 'green' : ch.status === 'revising' ? 'amber' : ch.status === 'drafting' ? 'accent' : 'neutral'
              }
            >
              {ch.status}
            </Badge>
          </div>
          {ch.summary ? <p className="chapter-row-summary">{ch.summary}</p> : null}
          {ch.outline ? <p className="chapter-row-outline">Outline: {ch.outline}</p> : null}
          <div className="chapter-row-progress">
            <span>
              {formatNumber(words)} / {formatNumber(ch.targetWords || 0)} words
            </span>
            <ProgressBar value={words} max={ch.targetWords || 1} tone={ch.status === 'done' ? 'green' : 'accent'} />
            <span className="chapter-row-pct">{ch.targetWords > 0 ? `${pct}%` : '—'}</span>
          </div>
        </div>
        <div className="chapter-row-controls">
          <Select
            value={ch.status}
            onChange={(e) => void setStatus(ch, e.target.value as ChapterStatus)}
            aria-label={`Status for ${ch.title}`}
            className="select-sm"
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </Select>
          <div className="chapter-row-btns">
            <button type="button" className="icon-btn" title="Move up" disabled={groupIndex === 0} onClick={() => void move(ch, -1)}>
              <ArrowUp size={16} />
            </button>
            <button
              type="button"
              className="icon-btn"
              title="Move down"
              disabled={groupIndex === group.length - 1}
              onClick={() => void move(ch, 1)}
            >
              <ArrowDown size={16} />
            </button>
            <button type="button" className="icon-btn" title="Edit details" onClick={() => setEditChapter(ch)}>
              <Pencil size={16} />
            </button>
            <button type="button" className="icon-btn danger-hover" title="Delete" onClick={() => setDeleting(ch)}>
              <Trash2 size={16} />
            </button>
          </div>
          <Button variant="primary" size="sm" icon={<Feather size={14} />} onClick={() => navigate(`/project/${project.id}/write?ch=${ch.id}`)}>
            Write
          </Button>
        </div>
      </article>
    );
  };

  const ungrouped = chapters.filter((c) => !c.folderId || !folders.some((f) => f.id === c.folderId));

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Chapter manager"
        title="Chapters & scenes"
        description="Shape the order, structure and progress of the manuscript. Folders keep research or parts together; scenes can sit anywhere."
        actions={
          <>
            <Button variant="secondary" icon={<FolderPlus size={16} />} onClick={() => openFolderModal('new')}>
              New folder
            </Button>
            <Button variant="secondary" icon={<Plus size={16} />} onClick={() => void addChapter('scene')}>
              Add scene
            </Button>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => void addChapter('chapter')}>
              Add chapter
            </Button>
          </>
        }
      />

      <div className="mini-stats">
        <div>
          <span>Total words</span>
          <strong>{formatNumber(totalWords)}</strong>
        </div>
        <div>
          <span>Sections</span>
          <strong>
            {written}/{chapters.length} written
          </strong>
        </div>
        <div>
          <span>Folders</span>
          <strong>{folders.length}</strong>
        </div>
        <div className="mini-stat-progress">
          <span>Manuscript target</span>
          <strong>
            {formatNumber(totalWords)} / {formatNumber(project.targetWords)}
          </strong>
          <ProgressBar value={totalWords} max={project.targetWords || 1} tone={totalWords >= project.targetWords && project.targetWords > 0 ? 'green' : 'accent'} />
        </div>
      </div>

      {chapters.length === 0 ? (
        <EmptyState
          icon={<LayoutList size={26} />}
          title="No chapters yet"
          text="Add a chapter or a scene to begin shaping the manuscript."
          action={
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => void addChapter('chapter')}>
              Add first chapter
            </Button>
          }
        />
      ) : (
        <div className="chapter-groups">
          {folders.map((folder) => {
            const items = chapters.filter((c) => c.folderId === folder.id);
            return (
              <section key={folder.id} className="chapter-group">
                <div className="chapter-group-head">
                  <div className="chapter-group-title">
                    <span className="folder-dot" style={{ background: folder.color }} />
                    <h2>{folder.title}</h2>
                    <Badge tone="neutral">{items.length}</Badge>
                  </div>
                  <div className="chapter-group-actions">
                    <button type="button" className="text-btn" onClick={() => void addChapter('scene', folder.id)}>
                      <Plus size={14} /> Scene in folder
                    </button>
                    <button type="button" className="text-btn" onClick={() => openFolderModal(folder)}>
                      <Pencil size={13} /> Rename
                    </button>
                    <button type="button" className="text-btn danger" onClick={() => void deleteFolder(folder)}>
                      <Trash2 size={13} /> Remove folder
                    </button>
                  </div>
                </div>
                {items.length === 0 ? (
                  <p className="chapter-group-empty">This folder is empty. Add a scene here, or move a chapter into it from Edit details.</p>
                ) : (
                  <div className="chapter-list">{items.map((c, i) => renderChapter(c, items, i))}</div>
                )}
              </section>
            );
          })}

          {ungrouped.length > 0 ? (
            <section className="chapter-group">
              <div className="chapter-group-head">
                <div className="chapter-group-title">
                  <LayoutList size={17} />
                  <h2>{folders.length ? 'Main sequence' : 'Manuscript sequence'}</h2>
                  <Badge tone="neutral">{ungrouped.length}</Badge>
                </div>
              </div>
              <div className="chapter-list">{ungrouped.map((c, i) => renderChapter(c, ungrouped, i))}</div>
            </section>
          ) : null}
        </div>
      )}

      <Modal
        open={Boolean(folderModal)}
        onClose={() => setFolderModal(null)}
        title={folderModal === 'new' ? 'New folder' : 'Rename folder'}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setFolderModal(null)}>
              Cancel
            </Button>
            <Button variant="primary" onClick={() => void saveFolder()}>
              Save folder
            </Button>
          </>
        }
      >
        <div className="stack">
          <Field label="Folder name" required>
            <Input value={folderTitle} onChange={(e) => setFolderTitle(e.target.value)} placeholder="e.g. Act One — The Harbour" autoFocus />
          </Field>
          <Field label="Marker colour">
            <div className="color-row">
              {FOLDER_COLORS.map((c) => (
                <button
                  key={c}
                  type="button"
                  className={cx('color-swatch', folderColor === c && 'active')}
                  style={{ background: c }}
                  onClick={() => setFolderColor(c)}
                  aria-label={`Colour ${c}`}
                />
              ))}
            </div>
          </Field>
        </div>
      </Modal>

      {editChapter ? (
        <ChapterEditModal
          key={editChapter.id}
          chapter={editChapter}
          folders={folders}
          onClose={() => setEditChapter(null)}
          onSave={async (patch) => {
            await save('chapters', { ...editChapter, ...patch, updatedAt: Date.now() });
            if (patch.title !== editChapter.title) {
              const vers = data.versions.filter((v) => v.chapterId === editChapter.id && v.chapterTitle !== patch.title);
              const nextTitle = patch.title ?? editChapter.title;
              if (vers.length) await saveMany('versions', vers.map((v) => ({ ...v, chapterTitle: nextTitle })));
            }
            success('Chapter updated.');
            setEditChapter(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this chapter?"
        message={
          <span>
            <strong>{deleting?.title}</strong> and its revision history will be permanently removed. Story notes, canon facts and timeline events that point to it are kept.
          </span>
        }
        confirmLabel="Delete chapter"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function ChapterEditModal({
  chapter,
  folders,
  onClose,
  onSave,
}: {
  chapter: Chapter;
  folders: Folder[];
  onClose: () => void;
  onSave: (patch: Partial<Chapter>) => Promise<void>;
}) {
  const [title, setTitle] = useState(chapter.title);
  const [kind, setKind] = useState(chapter.kind);
  const [status, setStatus] = useState(chapter.status);
  const [folderId, setFolderId] = useState(chapter.folderId ?? '');
  const [targetWords, setTargetWords] = useState(chapter.targetWords);
  const [summary, setSummary] = useState(chapter.summary);
  const [outline, setOutline] = useState(chapter.outline);
  const [notes, setNotes] = useState(chapter.notes);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        kind,
        status,
        folderId: folderId || null,
        targetWords: Math.max(0, Number(targetWords) || 0),
        summary: summary.trim(),
        outline: outline.trim(),
        notes: notes.trim(),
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
      title="Edit chapter"
      subtitle="Details here feed the editor header, chapter manager and AI story context."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save changes
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <div className="form-row form-row-3">
          <Field label="Kind">
            <Select value={kind} onChange={(e) => setKind(e.target.value as Chapter['kind'])}>
              <option value="chapter">Chapter</option>
              <option value="scene">Scene</option>
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as ChapterStatus)}>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Folder">
            <Select value={folderId} onChange={(e) => setFolderId(e.target.value)}>
              <option value="">No folder (main sequence)</option>
              {folders.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Word target">
          <Input type="number" min={0} step={100} value={targetWords} onChange={(e) => setTargetWords(Number(e.target.value))} />
        </Field>
        <Field label="Summary" hint="One or two sentences on what happens and why it matters. Sent to the AI as context.">
          <Textarea rows={2} value={summary} onChange={(e) => setSummary(e.target.value)} />
        </Field>
        <Field label="Outline / beats">
          <Textarea rows={3} value={outline} onChange={(e) => setOutline(e.target.value)} placeholder="Beat by beat…" />
        </Field>
        <Field label="Private notes">
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Reminders, research gaps, things to fix…" />
        </Field>
      </div>
    </Modal>
  );
}
