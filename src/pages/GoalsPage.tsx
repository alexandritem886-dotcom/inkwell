import { useEffect, useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { CalendarDays, CheckCircle2, Clock, Flame, Pencil, Target, TrendingUp } from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import { chapterWordTotal } from '../lib/export';
import {
  addDays,
  daysBetween,
  formatClock,
  formatDate,
  formatDateTime,
  formatDuration,
  formatNumber,
  todayKey,
} from '../lib/text';
import { ProjectFormModal } from '../components/ProjectFormModal';
import { useToast } from '../components/Toast';
import { Badge, Button, Field, Input, PageIntro, ProgressBar, cx } from '../components/ui';

const MILESTONES = [0.25, 0.5, 0.75, 1];

function streakOf(daily: Record<string, number>): number {
  let streak = 0;
  let cursor = new Date();
  if (!((daily[todayKey(cursor)] ?? 0) > 0)) cursor = addDays(cursor, -1);
  for (let i = 0; i < 366; i++) {
    const key = todayKey(cursor);
    if ((daily[key] ?? 0) > 0) {
      streak += 1;
      cursor = addDays(cursor, -1);
    } else {
      break;
    }
  }
  return streak;
}

export default function GoalsPage() {
  const { projectId } = useParams();
  const { projects, updateProject } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading } = useWorkspace(projectId);
  const { success, error: toastError } = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [targetWords, setTargetWords] = useState(project?.targetWords ?? 30000);
  const [dailyTarget, setDailyTarget] = useState(project?.dailyTarget ?? 500);
  const [deadline, setDeadline] = useState(project?.deadline ?? '');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!project) return;
    setTargetWords(project.targetWords);
    setDailyTarget(project.dailyTarget);
    setDeadline(project.deadline ?? '');
  }, [project?.id, project?.targetWords, project?.dailyTarget, project?.deadline]); // eslint-disable-line react-hooks/exhaustive-deps

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);
  const sessions = useMemo(() => [...(data?.sessions ?? [])].sort((a, b) => b.startedAt - a.startedAt), [data?.sessions]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const words = chapterWordTotal(chapters);
  const today = todayKey();
  const todayWords = project.dailyWords[today] ?? 0;
  const streak = streakOf(project.dailyWords);
  const progressPct = project.targetWords > 0 ? Math.min(100, (words / project.targetWords) * 100) : 0;
  const remaining = Math.max(0, project.targetWords - words);
  const dailyGoal = project.dailyTarget || 0;
  const todayPct = dailyGoal > 0 ? Math.min(100, (Math.max(0, todayWords) / dailyGoal) * 100) : 0;
  const daysLeft = project.deadline ? daysBetween(today, project.deadline) : null;
  const perDayNeeded = daysLeft !== null && daysLeft > 0 ? Math.ceil(remaining / daysLeft) : remaining > 0 ? remaining : 0;

  const days = Array.from({ length: 14 }, (_, i) => {
    const d = addDays(new Date(), i - 13);
    const key = todayKey(d);
    return { key, label: d.toLocaleDateString(undefined, { weekday: 'short' }).slice(0, 2), dayNum: d.getDate(), words: project.dailyWords[key] ?? 0, isToday: key === today };
  });
  const maxDay = Math.max(1, dailyGoal, ...days.map((d) => d.words));

  const totalSessionSeconds = sessions.reduce((s, x) => s + x.seconds, 0);
  const weekStart = addDays(new Date(), -6).setHours(0, 0, 0, 0);
  const weekSessions = sessions.filter((s) => s.startedAt >= weekStart);
  const weekSeconds = weekSessions.reduce((s, x) => s + x.seconds, 0);
  const weekWords = weekSessions.reduce((s, x) => s + x.wordsWritten, 0);
  const chapterName = (id: string | null) => (id ? chapters.find((c) => c.id === id)?.title ?? 'Deleted chapter' : 'Free writing');

  const saveGoals = async () => {
    setSaving(true);
    try {
      await updateProject(project.id, {
        targetWords: Math.max(0, Number(targetWords) || 0),
        dailyTarget: Math.max(0, Number(dailyTarget) || 0),
        deadline: deadline || null,
      });
      success('Writing goals updated.');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not save goals.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Writing goals"
        title="Goals, streaks & sessions"
        description="Milestones are encouraging, not grading. Adjust the pace whenever life changes."
        actions={
          <Button variant="secondary" icon={<Pencil size={15} />} onClick={() => setEditOpen(true)}>
            Project details
          </Button>
        }
      />

      <div className="goal-grid">
        <section className="panel goal-main-card">
          <div className="panel-head">
            <div>
              <h2>Manuscript progress</h2>
              <p>{project.title}</p>
            </div>
            <Badge tone={progressPct >= 100 ? 'green' : 'accent'}>{Math.round(progressPct)}% complete</Badge>
          </div>
          <div className="goal-big">
            <strong>{formatNumber(words)}</strong>
            <span>of {formatNumber(project.targetWords)} words</span>
          </div>
          <ProgressBar value={words} max={project.targetWords || 1} tone={progressPct >= 100 ? 'green' : 'accent'} />
          <div className="goal-meta-row">
            <span>{formatNumber(remaining)} words to go</span>
            {project.deadline ? (
              <span>
                {daysLeft !== null && daysLeft >= 0
                  ? `${daysLeft} day${daysLeft === 1 ? '' : 's'} until ${formatDate(project.deadline)}`
                  : `Deadline ${formatDate(project.deadline)} passed`}
                {remaining > 0 && daysLeft !== null && daysLeft > 0 ? ` · ${formatNumber(perDayNeeded)} words/day to finish` : ''}
              </span>
            ) : (
              <span>No deadline set — write at your own rhythm.</span>
            )}
          </div>
          <div className="milestones">
            {MILESTONES.map((m) => {
              const threshold = Math.round(project.targetWords * m);
              const reached = project.targetWords > 0 && words >= threshold;
              return (
                <div key={m} className={cx('milestone', reached && 'reached')}>
                  <span className="milestone-icon">{reached ? <CheckCircle2 size={18} /> : <Target size={18} />}</span>
                  <strong>{Math.round(m * 100)}%</strong>
                  <span>{formatNumber(threshold)} words</span>
                  <small>{reached ? 'Reached' : `${formatNumber(Math.max(0, threshold - words))} to go`}</small>
                </div>
              );
            })}
          </div>
        </section>

        <section className="panel goal-side-card">
          <div className="panel-head">
            <div>
              <h2>Today</h2>
              <p>{new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
            </div>
            <Flame size={20} className={streak > 0 ? 'flame-active' : 'muted-icon'} />
          </div>
          <div className="today-ring" style={{ background: `conic-gradient(var(--accent) ${todayPct * 3.6}deg, var(--border-soft) 0deg)` }}>
            <div className="today-ring-inner">
              <strong>{formatNumber(todayWords)}</strong>
              <span>of {formatNumber(dailyGoal)} words</span>
            </div>
          </div>
          <p className="goal-side-note">
            {dailyGoal > 0 && todayWords >= dailyGoal
              ? 'Daily goal met. Anything more is a bonus.'
              : dailyGoal > 0
                ? `${formatNumber(Math.max(0, dailyGoal - todayWords))} words to today’s goal.`
                : 'No daily goal set.'}
          </p>
          <div className="streak-line">
            <Flame size={16} /> <strong>{streak}</strong> day streak
          </div>
        </section>
      </div>

      <section className="panel">
        <div className="panel-head">
          <div>
            <h2>Last 14 days</h2>
            <p>Net new words added each day, counted from positive changes as you write.</p>
          </div>
          <span className="muted">Daily goal: {formatNumber(dailyGoal)} words</span>
        </div>
        <div className="bar-days" role="img" aria-label="Words written per day over the last 14 days">
          {days.map((d) => (
            <div key={d.key} className={cx('bar-day', d.isToday && 'today')} title={`${d.key}: ${formatNumber(d.words)} words`}>
              <div className="bar-track">
                {dailyGoal > 0 ? <span className="bar-goal-line" style={{ bottom: `${(dailyGoal / maxDay) * 100}%` }} /> : null}
                <div className="bar-fill" style={{ height: `${(d.words / maxDay) * 100}%` }} />
              </div>
              <span className="bar-value">{d.words > 0 ? formatNumber(d.words) : ''}</span>
              <span className="bar-label">
                {d.label} {d.dayNum}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="goal-two-col">
        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Adjust goals</h2>
              <p>Changes apply to this project only.</p>
            </div>
          </div>
          <div className="stack">
            <div className="form-row">
              <Field label="Total word target">
                <Input type="number" min={0} step={1000} value={targetWords} onChange={(e) => setTargetWords(Number(e.target.value))} />
              </Field>
              <Field label="Daily word goal">
                <Input type="number" min={0} step={50} value={dailyTarget} onChange={(e) => setDailyTarget(Number(e.target.value))} />
              </Field>
            </div>
            <Field label="Target date" hint={project.deadline ? `Currently ${formatDate(project.deadline)}.` : 'Optional — leave empty to remove a deadline.'}>
              <Input type="date" value={deadline} onChange={(e) => setDeadline(e.target.value)} />
            </Field>
            <div>
              <Button variant="primary" loading={saving} onClick={() => void saveGoals()}>
                Save goals
              </Button>
            </div>
          </div>
        </section>

        <section className="panel">
          <div className="panel-head">
            <div>
              <h2>Writing sessions</h2>
              <p>Time is counted while you are actively typing in the editor.</p>
            </div>
          </div>
          <div className="session-stats">
            <div>
              <span><Clock size={14} /> This week</span>
              <strong>{formatDuration(weekSeconds)}</strong>
              <small>{formatNumber(weekWords)} words across {weekSessions.length} session{weekSessions.length === 1 ? '' : 's'}</small>
            </div>
            <div>
              <span><CalendarDays size={14} /> All time</span>
              <strong>{formatDuration(totalSessionSeconds)}</strong>
              <small>{sessions.length} session{sessions.length === 1 ? '' : 's'} recorded</small>
            </div>
          </div>
          {sessions.length === 0 ? (
            <p className="muted">No sessions yet. Start typing in the editor and your first session will appear here.</p>
          ) : (
            <div className="session-list">
              {sessions.slice(0, 20).map((s) => (
                <div key={s.id} className="session-row">
                  <div>
                    <strong>{chapterName(s.chapterId)}</strong>
                    <span>{formatDateTime(s.startedAt)}</span>
                  </div>
                  <div className="session-nums">
                    <Badge tone="neutral">{formatClock(s.seconds)}</Badge>
                    {s.wordsWritten > 0 ? <Badge tone="green">+{formatNumber(s.wordsWritten)} words</Badge> : null}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      <ProjectFormModal open={editOpen} onClose={() => setEditOpen(false)} project={project} />
    </div>
  );
}
