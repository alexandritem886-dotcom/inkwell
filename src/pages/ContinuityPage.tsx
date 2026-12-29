import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  Lock,
  Pencil,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import type {
  CanonCategory,
  CanonFact,
  Chapter,
  PlotThread,
  ThreadStatus,
  ThreadType,
} from '../types';
import { analyzeContinuity, type ContinuityAnalysis } from '../lib/ai/analyzers';
import { uid } from '../lib/text';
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

const CATEGORIES: CanonCategory[] = ['character', 'world', 'event', 'relationship', 'rule', 'other'];
const THREAD_TYPES: ThreadType[] = ['plot', 'subplot', 'mystery', 'clue', 'promise'];
const THREAD_STATUSES: ThreadStatus[] = ['open', 'resolved', 'abandoned'];

export default function ContinuityPage() {
  const { projectId } = useParams();
  const { projects } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save, remove } = useWorkspace(projectId);
  const { success, error: toastError, info } = useToast();
  const navigate = useNavigate();

  const [factModal, setFactModal] = useState<CanonFact | 'new' | null>(null);
  const [threadModal, setThreadModal] = useState<PlotThread | 'new' | null>(null);
  const [deleting, setDeleting] = useState<{ kind: 'fact' | 'thread'; id: string; label: string } | null>(null);
  const [factFilter, setFactFilter] = useState<'all' | 'active' | 'retconned'>('all');
  const [categoryFilter, setCategoryFilter] = useState<'all' | CanonCategory>('all');
  const [factQuery, setFactQuery] = useState('');
  const [checkedAt, setCheckedAt] = useState<number | null>(null);

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);

  const analysis: ContinuityAnalysis | null = useMemo(() => {
    if (!data) return null;
    return analyzeContinuity({
      characters: data.characters,
      canonFacts: data.canonFacts,
      chapters: data.chapters,
      plotThreads: data.plotThreads,
      timeline: data.timeline,
    });
  }, [data]);

  if (!project) return null;
  if (loading || !data || !analysis) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const chapterTitle = (id: string | null) => (id ? chapters.find((c) => c.id === id)?.title ?? 'Unknown chapter' : null);

  const facts = data.canonFacts.filter((f) => {
    if (factFilter !== 'all' && f.status !== factFilter) return false;
    if (categoryFilter !== 'all' && f.category !== categoryFilter) return false;
    const q = factQuery.trim().toLowerCase();
    if (!q) return true;
    return [f.subject, f.attribute, f.value, f.detail].some((s) => s.toLowerCase().includes(q));
  });

  const recheck = () => {
    setCheckedAt(Date.now());
    if (analysis.contradictionCount > 0) {
      info(`Re-checked: ${analysis.contradictionCount} contradiction${analysis.contradictionCount === 1 ? '' : 's'} and ${analysis.warningCount} warning${analysis.warningCount === 1 ? '' : 's'} found. Nothing was changed.`);
    } else if (analysis.warningCount > 0) {
      info(`Re-checked: no contradictions, ${analysis.warningCount} warning${analysis.warningCount === 1 ? '' : 's'}. Nothing was changed.`);
    } else {
      success('Re-checked: no contradictions or warnings found.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      if (deleting.kind === 'fact') await remove('canonFacts', deleting.id);
      else await remove('plotThreads', deleting.id);
      success(`Deleted ${deleting.label}.`);
      setDeleting(null);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete item.');
    }
  };

  const toggleLock = async (f: CanonFact) => {
    await save('canonFacts', { ...f, locked: !f.locked, updatedAt: Date.now() });
  };

  const toggleRetcon = async (f: CanonFact) => {
    await save('canonFacts', { ...f, status: f.status === 'active' ? 'retconned' : 'active', updatedAt: Date.now() });
  };

  const contradictions = analysis.issues.filter((i) => i.severity === 'contradiction');
  const warnings = analysis.issues.filter((i) => i.severity === 'warning');
  const notes = analysis.issues.filter((i) => i.severity === 'note');

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Continuity manager"
        title="Story canon & continuity"
        description="Record what is true, then let INKWELL flag places where the draft drifts from it."
        actions={
          <Button variant="secondary" icon={<RefreshCw size={16} />} onClick={recheck}>
            Re-run check
          </Button>
        }
      />

      <div className="canon-banner">
        <ShieldCheck size={18} />
        <span>
          <strong>Your canon is never edited automatically.</strong> Checks only flag possible contradictions for you to judge. Nothing in the manuscript or the story bible changes unless you change it.
        </span>
      </div>

      <section className="continuity-overview">
        <div className={cx('check-card', contradictions.length > 0 && 'has-contradiction')}>
          <span className="check-label">Contradictions</span>
          <span className="check-value">{contradictions.length}</span>
          <span className="check-foot">need your judgement</span>
        </div>
        <div className={cx('check-card', warnings.length > 0 && 'has-warning')}>
          <span className="check-label">Warnings</span>
          <span className="check-value">{warnings.length}</span>
          <span className="check-foot">unresolved threads & links</span>
        </div>
        <div className="check-card">
          <span className="check-label">Notes</span>
          <span className="check-value">{notes.length}</span>
          <span className="check-foot">gentle observations</span>
        </div>
        <div className="check-card">
          <span className="check-label">Coverage</span>
          <span className="check-value small">
            {analysis.checkedFacts} facts · {analysis.checkedChapters} chapters
          </span>
          <span className="check-foot">checked against the draft</span>
        </div>
      </section>
      <p className="continuity-summary">
        {analysis.summary}
        {checkedAt ? ` Last manual re-check ${new Date(checkedAt).toLocaleTimeString()}.` : ' Results refresh automatically as you write and edit canon.'}
      </p>

      {/* ---------------- ISSUES ---------------- */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Continuity flags</h2>
            <p>Each flag shows the evidence it was based on. Open the chapter or the canon fact and decide for yourself.</p>
          </div>
        </div>
        {analysis.issues.length === 0 ? (
          <EmptyState
            compact
            icon={<CheckCircle2 size={24} />}
            title="No drift detected"
            text="The recorded canon and the written chapters are currently consistent on the checks INKWELL can run."
          />
        ) : (
          <div className="issue-list">
            {analysis.issues.map((issue) => {
              const tone = issue.severity === 'contradiction' ? 'red' : issue.severity === 'warning' ? 'amber' : 'blue';
              const Icon = issue.severity === 'contradiction' ? AlertTriangle : issue.severity === 'warning' ? Info : Info;
              return (
                <article key={issue.id} className={cx('issue-card', `issue-${issue.severity}`)}>
                  <div className="issue-icon">
                    <Icon size={18} />
                  </div>
                  <div className="issue-main">
                    <div className="issue-head">
                      <h3>{issue.title}</h3>
                      <Badge tone={tone}>{issue.severity}</Badge>
                      {issue.chapterTitle ? <Badge tone="neutral">{issue.chapterTitle}</Badge> : null}
                    </div>
                    <p>{issue.detail}</p>
                    {issue.excerpt ? <blockquote className="issue-excerpt">“{issue.excerpt}”</blockquote> : null}
                    <p className="issue-suggestion">
                      <strong>Consider:</strong> {issue.suggestion}
                    </p>
                    <div className="issue-actions">
                      {issue.chapterId ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => navigate(`/project/${project.id}/write?ch=${issue.chapterId}`)}
                        >
                          Open chapter
                        </Button>
                      ) : null}
                      {issue.factId ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => {
                            const fact = data.canonFacts.find((f) => f.id === issue.factId);
                            if (fact) setFactModal(fact);
                          }}
                        >
                          Review canon fact
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* ---------------- CANON FACTS ---------------- */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Established canon</h2>
            <p>Facts the story has committed to. Locked facts are still checked but are meant to be settled.</p>
          </div>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setFactModal('new')}>
            Add canon fact
          </Button>
        </div>
        <div className="filter-row">
          <Input
            value={factQuery}
            onChange={(e) => setFactQuery(e.target.value)}
            placeholder="Search canon facts…"
            aria-label="Search canon facts"
          />
          <Select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value as typeof categoryFilter)} aria-label="Filter by category">
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </Select>
          <Select value={factFilter} onChange={(e) => setFactFilter(e.target.value as typeof factFilter)} aria-label="Filter by status">
            <option value="active">Active</option>
            <option value="retconned">Retconned</option>
            <option value="all">All statuses</option>
          </Select>
        </div>
        {facts.length === 0 ? (
          <EmptyState
            compact
            title={data.canonFacts.length === 0 ? 'No canon recorded yet' : 'No facts match these filters'}
            text={
              data.canonFacts.length === 0
                ? 'Record eye colours, ages, names, rules and events you never want the draft to contradict.'
                : 'Try a different search or filter.'
            }
            action={
              data.canonFacts.length === 0 ? (
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setFactModal('new')}>
                  Record first fact
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="fact-list">
            {facts.map((f) => (
              <article key={f.id} className={cx('fact-card', f.status === 'retconned' && 'retconned')}>
                <div className="fact-main">
                  <div className="fact-head">
                    <span className="fact-subject">{f.subject}</span>
                    <span className="fact-attr">{f.attribute}</span>
                    <Badge tone={f.status === 'active' ? 'green' : 'neutral'}>{f.status === 'active' ? 'Canon' : 'Retconned'}</Badge>
                    <Badge tone="neutral">{f.category}</Badge>
                    {f.locked ? (
                      <span className="fact-lock" title="Locked fact">
                        <Lock size={13} /> locked
                      </span>
                    ) : null}
                  </div>
                  <p className="fact-value">{f.value}</p>
                  {f.detail ? <p className="fact-detail">{f.detail}</p> : null}
                  <div className="fact-meta">
                    {f.sourceChapterId ? <span>Source: {chapterTitle(f.sourceChapterId) ?? 'Chapter'}</span> : <span>No source chapter</span>}
                  </div>
                </div>
                <div className="fact-actions">
                  <button type="button" className="icon-btn" title={f.locked ? 'Unlock fact' : 'Lock fact'} onClick={() => void toggleLock(f)}>
                    {f.locked ? <Unlock size={15} /> : <Lock size={15} />}
                  </button>
                  <button
                    type="button"
                    className="text-btn"
                    onClick={() => void toggleRetcon(f)}
                    title="Mark this fact as retconned or restore it to active canon"
                  >
                    {f.status === 'active' ? 'Mark retconned' : 'Restore canon'}
                  </button>
                  <button type="button" className="icon-btn" title="Edit fact" onClick={() => setFactModal(f)}>
                    <Pencil size={15} />
                  </button>
                  <button
                    type="button"
                    className="icon-btn danger-hover"
                    title="Delete fact"
                    onClick={() => setDeleting({ kind: 'fact', id: f.id, label: `${f.subject} — ${f.attribute}` })}
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* ---------------- THREADS ---------------- */}
      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Mysteries, clues & plot threads</h2>
            <p>Track what has been set up and what still needs a payoff. Unresolved threads left open for several chapters are flagged above.</p>
          </div>
          <Button variant="primary" icon={<Plus size={16} />} onClick={() => setThreadModal('new')}>
            Add thread
          </Button>
        </div>
        {data.plotThreads.length === 0 ? (
          <EmptyState
            compact
            title="No threads tracked"
            text="Add the central mystery, a clue, a promise made to the reader, or a subplot that needs closing."
            action={
              <Button variant="primary" icon={<Plus size={16} />} onClick={() => setThreadModal('new')}>
                Add first thread
              </Button>
            }
          />
        ) : (
          <div className="card-grid card-grid-2">
            {data.plotThreads.map((t) => (
              <article key={t.id} className={cx('entity-card thread-card', `thread-${t.status}`)}>
                <div className="entity-head">
                  <div>
                    <h3>{t.title}</h3>
                    <div className="tag-row">
                      <Badge tone={t.type === 'clue' ? 'amber' : t.type === 'mystery' ? 'violet' : 'blue'}>{t.type}</Badge>
                      <Badge tone={t.status === 'open' ? 'accent' : t.status === 'resolved' ? 'green' : 'neutral'}>{t.status}</Badge>
                    </div>
                  </div>
                  <div className="entity-actions">
                    <button type="button" className="icon-btn" title="Edit thread" onClick={() => setThreadModal(t)}>
                      <Pencil size={15} />
                    </button>
                    <button
                      type="button"
                      className="icon-btn danger-hover"
                      title="Delete thread"
                      onClick={() => setDeleting({ kind: 'thread', id: t.id, label: t.title })}
                    >
                      <Trash2 size={15} />
                    </button>
                  </div>
                </div>
                {t.description ? <p>{t.description}</p> : null}
                {t.notes ? <p className="thread-notes">Notes: {t.notes}</p> : null}
                <div className="thread-links">
                  <span>Set up: {t.setupChapterId ? chapterTitle(t.setupChapterId) : 'not linked'}</span>
                  <span>Payoff: {t.payoffChapterId ? chapterTitle(t.payoffChapterId) : 'not linked'}</span>
                </div>
                <div className="thread-status-row">
                  <Button
                    variant={t.status === 'open' ? 'secondary' : 'primary'}
                    size="sm"
                    onClick={() => void save('plotThreads', { ...t, status: t.status === 'open' ? 'resolved' : 'open', updatedAt: Date.now() })}
                  >
                    {t.status === 'open' ? 'Mark resolved' : 'Reopen thread'}
                  </Button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      {/* ---------------- MODALS ---------------- */}
      {factModal ? (
        <CanonFactModal
          key={factModal === 'new' ? 'new' : factModal.id}
          fact={factModal === 'new' ? null : factModal}
          chapters={chapters}
          onClose={() => setFactModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: CanonFact =
              factModal === 'new'
                ? { ...values, id: uid('can'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...factModal, ...values, updatedAt: now };
            await save('canonFacts', item);
            success(factModal === 'new' ? 'Canon fact recorded.' : 'Canon fact updated.');
            setFactModal(null);
          }}
        />
      ) : null}

      {threadModal ? (
        <ThreadModal
          key={threadModal === 'new' ? 'new' : threadModal.id}
          thread={threadModal === 'new' ? null : threadModal}
          chapters={chapters}
          onClose={() => setThreadModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: PlotThread =
              threadModal === 'new'
                ? { ...values, id: uid('thr'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...threadModal, ...values, updatedAt: now };
            await save('plotThreads', item);
            success(threadModal === 'new' ? 'Thread added.' : 'Thread updated.');
            setThreadModal(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title={deleting?.kind === 'fact' ? 'Delete this canon fact?' : 'Delete this thread?'}
        message={
          <span>
            <strong>{deleting?.label}</strong> will be removed from the story bible. The manuscript is not changed.
          </span>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

function CanonFactModal({
  fact,
  chapters,
  onClose,
  onSave,
}: {
  fact: CanonFact | null;
  chapters: Chapter[];
  onClose: () => void;
  onSave: (values: {
    subject: string;
    attribute: string;
    value: string;
    detail: string;
    category: CanonCategory;
    sourceChapterId: string | null;
    locked: boolean;
    status: 'active' | 'retconned';
  }) => Promise<void>;
}) {
  const [subject, setSubject] = useState(fact?.subject ?? '');
  const [attribute, setAttribute] = useState(fact?.attribute ?? '');
  const [value, setValue] = useState(fact?.value ?? '');
  const [detail, setDetail] = useState(fact?.detail ?? '');
  const [category, setCategory] = useState<CanonCategory>(fact?.category ?? 'character');
  const [sourceChapterId, setSourceChapterId] = useState(fact?.sourceChapterId ?? '');
  const [locked, setLocked] = useState(fact?.locked ?? false);
  const [status, setStatus] = useState<'active' | 'retconned'>(fact?.status ?? 'active');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!subject.trim() || !attribute.trim() || !value.trim()) return;
    setBusy(true);
    try {
      await onSave({
        subject: subject.trim(),
        attribute: attribute.trim(),
        value: value.trim(),
        detail: detail.trim(),
        category,
        sourceChapterId: sourceChapterId || null,
        locked,
        status,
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
      title={fact ? 'Edit canon fact' : 'Record a canon fact'}
      subtitle="Simple facts (eye colour, hair, age) are checked against the draft automatically. Use exact words like “grey” or “green” for colours."
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!subject.trim() || !attribute.trim() || !value.trim()} onClick={() => void submit()}>
            Save canon fact
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row form-row-3">
          <Field label="Subject" required hint="Who or what — usually a character’s name.">
            <Input value={subject} onChange={(e) => setSubject(e.target.value)} placeholder="Mara Voss" autoFocus />
          </Field>
          <Field label="Attribute" required hint="e.g. eyes, hair, age, scar, rule.">
            <Input value={attribute} onChange={(e) => setAttribute(e.target.value)} placeholder="eyes" />
          </Field>
          <Field label="Value" required>
            <Input value={value} onChange={(e) => setValue(e.target.value)} placeholder="grey" />
          </Field>
        </div>
        <div className="form-row form-row-3">
          <Field label="Category">
            <Select value={category} onChange={(e) => setCategory(e.target.value as CanonCategory)}>
              {CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Established in">
            <Select value={sourceChapterId} onChange={(e) => setSourceChapterId(e.target.value)}>
              <option value="">Not tied to a chapter</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as 'active' | 'retconned')}>
              <option value="active">Active canon</option>
              <option value="retconned">Retconned / superseded</option>
            </Select>
          </Field>
        </div>
        <Field label="Detail" hint="Optional context: why it matters, when it was revealed, exceptions.">
          <Textarea rows={3} value={detail} onChange={(e) => setDetail(e.target.value)} />
        </Field>
        <label className="checkbox-line">
          <input type="checkbox" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          <span>
            <strong>Lock this fact.</strong> A reminder to yourself that it is settled. Locked facts are still checked for contradictions — INKWELL never silently changes either side.
          </span>
        </label>
      </div>
    </Modal>
  );
}

function ThreadModal({
  thread,
  chapters,
  onClose,
  onSave,
}: {
  thread: PlotThread | null;
  chapters: Chapter[];
  onClose: () => void;
  onSave: (values: {
    title: string;
    type: ThreadType;
    description: string;
    status: ThreadStatus;
    setupChapterId: string | null;
    payoffChapterId: string | null;
    notes: string;
  }) => Promise<void>;
}) {
  const [title, setTitle] = useState(thread?.title ?? '');
  const [type, setType] = useState<ThreadType>(thread?.type ?? 'mystery');
  const [description, setDescription] = useState(thread?.description ?? '');
  const [status, setStatus] = useState<ThreadStatus>(thread?.status ?? 'open');
  const [setupChapterId, setSetupChapterId] = useState(thread?.setupChapterId ?? '');
  const [payoffChapterId, setPayoffChapterId] = useState(thread?.payoffChapterId ?? '');
  const [notes, setNotes] = useState(thread?.notes ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        type,
        description: description.trim(),
        status,
        setupChapterId: setupChapterId || null,
        payoffChapterId: payoffChapterId || null,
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
      title={thread ? 'Edit thread' : 'New plot thread'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save thread
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="Who extinguished the harbour lamp?" />
        </Field>
        <div className="form-row form-row-3">
          <Field label="Type">
            <Select value={type} onChange={(e) => setType(e.target.value as ThreadType)}>
              {THREAD_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as ThreadStatus)}>
              {THREAD_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Set up in">
            <Select value={setupChapterId} onChange={(e) => setSetupChapterId(e.target.value)}>
              <option value="">Not linked</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        <Field label="Payoff in" hint="If the payoff chapter comes before the setup chapter, INKWELL flags it.">
          <Select value={payoffChapterId} onChange={(e) => setPayoffChapterId(e.target.value)}>
            <option value="">Not linked yet</option>
            {chapters.map((c) => (
              <option key={c.id} value={c.id}>
                {c.title}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Description">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="The question raised, or the promise made to the reader." />
        </Field>
        <Field label="Notes" hint="Clues planted, suspects, possible payoffs.">
          <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} />
        </Field>
      </div>
    </Modal>
  );
}
