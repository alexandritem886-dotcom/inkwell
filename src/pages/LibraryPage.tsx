import { useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BookOpen,
  Copy,
  Feather,
  MoreHorizontal,
  Pencil,
  Pin,
  PinOff,
  Plus,
  Search,
  Trash2,
} from 'lucide-react';
import { SimpleShell } from '../components/AppShell';
import { BookCover } from '../components/BookCover';
import { ProjectFormModal } from '../components/ProjectFormModal';
import { useToast } from '../components/Toast';
import { Badge, Button, ConfirmDialog, EmptyState, Input, PageIntro, ProgressBar, Select, cx } from '../components/ui';
import { useApp } from '../context/AppContext';
import { loadWorkspace } from '../db/repository';
import type { Project } from '../types';
import { chapterWordTotal } from '../lib/export';
import { addDays, formatNumber, formatRelative, todayKey } from '../lib/text';

interface ProjectStat {
  words: number;
  chapters: number;
  written: number;
}

function streakFrom(daily: Record<string, number>): number {
  let streak = 0;
  let cursor = new Date();
  const today = todayKey(cursor);
  if (!(daily[today] > 0)) {
    cursor = addDays(cursor, -1);
  }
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

export default function LibraryPage() {
  const { projects, duplicateProjectById, removeProject, updateProject, status } = useApp();
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const [stats, setStats] = useState<Record<string, ProjectStat>>({});
  const [query, setQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState('all');
  const [sort, setSort] = useState<'recent' | 'title' | 'words' | 'progress'>('recent');
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Project | null>(null);
  const [deleting, setDeleting] = useState<Project | null>(null);
  const [menuFor, setMenuFor] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const entries = await Promise.all(
        projects.map(async (p) => {
          try {
            const data = await loadWorkspace(p.id);
            return [
              p.id,
              {
                words: chapterWordTotal(data.chapters),
                chapters: data.chapters.length,
                written: data.chapters.filter((c) => c.content.trim()).length,
              },
            ] as const;
          } catch {
            return [p.id, { words: 0, chapters: 0, written: 0 }] as const;
          }
        }),
      );
      if (!cancelled) setStats(Object.fromEntries(entries));
    })();
    return () => {
      cancelled = true;
    };
  }, [projects]);

  useEffect(() => {
    if (!menuFor) return;
    const close = () => setMenuFor(null);
    document.addEventListener('click', close);
    return () => document.removeEventListener('click', close);
  }, [menuFor]);

  const totals = useMemo(() => {
    const today = todayKey();
    const totalWords = Object.values(stats).reduce((s, x) => s + x.words, 0);
    const todayWords = projects.reduce((s, p) => s + (p.dailyWords[today] ?? 0), 0);
    const bestStreak = projects.reduce((m, p) => Math.max(m, streakFrom(p.dailyWords)), 0);
    return { totalWords, todayWords, bestStreak };
  }, [projects, stats]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    let list = projects.filter((p) => {
      if (typeFilter !== 'all' && p.type !== typeFilter) return false;
      if (!q) return true;
      return (
        p.title.toLowerCase().includes(q) ||
        p.author.toLowerCase().includes(q) ||
        p.genre.toLowerCase().includes(q) ||
        p.synopsis.toLowerCase().includes(q)
      );
    });
    list = [...list].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (sort === 'title') return a.title.localeCompare(b.title);
      if (sort === 'words') return (stats[b.id]?.words ?? 0) - (stats[a.id]?.words ?? 0);
      if (sort === 'progress') {
        const pa = a.targetWords > 0 ? (stats[a.id]?.words ?? 0) / a.targetWords : 0;
        const pb = b.targetWords > 0 ? (stats[b.id]?.words ?? 0) / b.targetWords : 0;
        return pb - pa;
      }
      return b.lastOpenedAt - a.lastOpenedAt;
    });
    return list;
  }, [projects, query, typeFilter, sort, stats]);

  const types = useMemo(() => [...new Set(projects.map((p) => p.type))].sort(), [projects]);

  const openProject = async (p: Project) => {
    void updateProject(p.id, { lastOpenedAt: Date.now() });
    navigate(`/project/${p.id}/write`);
  };

  const togglePin = async (p: Project) => {
    await updateProject(p.id, { pinned: !p.pinned });
    success(p.pinned ? 'Unpinned.' : 'Pinned to the top.');
  };

  const duplicate = async (p: Project) => {
    try {
      const copy = await duplicateProjectById(p.id);
      if (copy) success(`Created “${copy.title}”.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not duplicate project.');
    }
  };

  const confirmDelete = async () => {
    if (!deleting) return;
    const title = deleting.title;
    try {
      await removeProject(deleting.id);
      setDeleting(null);
      success(`Deleted “${title}” and all of its chapters, notes and history.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete project.');
    }
  };

  return (
    <SimpleShell active="library">
      <PageIntro
        kicker="Your library"
        title="Manuscripts"
        description="Books, stories and essays — each with its own notebook, cast, canon and history."
        actions={
          <Button
            variant="primary"
            icon={<Plus size={17} />}
            onClick={() => {
              setEditing(null);
              setFormOpen(true);
            }}
          >
            New manuscript
          </Button>
        }
      />

      <section className="stat-strip" aria-label="Library overview">
        <div className="stat-card">
          <span className="stat-label">Manuscripts</span>
          <span className="stat-value">{formatNumber(projects.length)}</span>
          <span className="stat-foot">{projects.filter((p) => p.pinned).length} pinned</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Words written</span>
          <span className="stat-value">{formatNumber(totals.totalWords)}</span>
          <span className="stat-foot">across every draft</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Written today</span>
          <span className="stat-value">{formatNumber(totals.todayWords)}</span>
          <span className="stat-foot">net new words</span>
        </div>
        <div className="stat-card">
          <span className="stat-label">Best current streak</span>
          <span className="stat-value">{totals.bestStreak}<small> {totals.bestStreak === 1 ? 'day' : 'days'}</small></span>
          <span className="stat-foot">keep showing up</span>
        </div>
      </section>

      <div className="library-toolbar">
        <div className="search-wrap">
          <Search size={17} />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search titles, authors, genres…"
            aria-label="Search manuscripts"
          />
        </div>
        <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} aria-label="Filter by form">
          <option value="all">All forms</option>
          {types.map((t) => (
            <option key={t} value={t}>
              {t}
            </option>
          ))}
        </Select>
        <Select value={sort} onChange={(e) => setSort(e.target.value as typeof sort)} aria-label="Sort manuscripts">
          <option value="recent">Recently opened</option>
          <option value="title">Title A–Z</option>
          <option value="words">Most words</option>
          <option value="progress">Closest to goal</option>
        </Select>
      </div>

      {status === 'ready' && visible.length === 0 ? (
        <EmptyState
          icon={<BookOpen size={26} />}
          title={projects.length === 0 ? 'Your library is empty' : 'No manuscripts match'}
          text={
            projects.length === 0
              ? 'Begin a novel, a short story, an essay or a private journal of ideas.'
              : 'Try a different search or clear the filters.'
          }
          action={
            projects.length === 0 ? (
              <Button variant="primary" icon={<Plus size={17} />} onClick={() => setFormOpen(true)}>
                Start your first manuscript
              </Button>
            ) : (
              <Button
                variant="secondary"
                onClick={() => {
                  setQuery('');
                  setTypeFilter('all');
                }}
              >
                Clear filters
              </Button>
            )
          }
        />
      ) : (
        <div className="library-grid">
          {visible.map((p) => {
            const st = stats[p.id] ?? { words: 0, chapters: 0, written: 0 };
            const progress = p.targetWords > 0 ? Math.round((st.words / p.targetWords) * 100) : 0;
            const todayWords = p.dailyWords[todayKey()] ?? 0;
            return (
              <article
                key={p.id}
                className={cx('project-card', p.pinned && 'pinned')}
                onMouseLeave={() => menuFor === p.id && setMenuFor(null)}
              >
                <div className="project-card-top">
                  <button type="button" className="cover-button" onClick={() => void openProject(p)} aria-label={`Open ${p.title}`}>
                    <BookCover title={p.title} author={p.author} cover={p.cover} size="md" />
                  </button>
                  <div className="project-card-info">
                    <div className="project-card-badges">
                      <Badge tone="neutral">{p.type}</Badge>
                      {p.genre ? <Badge tone="neutral">{p.genre}</Badge> : null}
                      {p.sample ? <Badge tone="amber">Sample</Badge> : null}
                      {p.pinned ? <Badge tone="accent">Pinned</Badge> : null}
                    </div>
                    <h2 className="project-card-title">
                      <button type="button" onClick={() => void openProject(p)}>
                        {p.title}
                      </button>
                    </h2>
                    {p.author ? <p className="project-card-author">by {p.author}</p> : null}
                    <p className="project-card-synopsis">{p.synopsis || 'No synopsis yet.'}</p>
                    <div className="project-card-meta">
                      <span>{formatNumber(st.words)} words</span>
                      <span>{st.written}/{st.chapters} sections written</span>
                      <span>opened {formatRelative(p.lastOpenedAt)}</span>
                    </div>
                  </div>
                  <div className="project-card-menu">
                    <button
                      type="button"
                      className="icon-btn"
                      aria-label={`Actions for ${p.title}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setMenuFor(menuFor === p.id ? null : p.id);
                      }}
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {menuFor === p.id ? (
                      <div className="menu-pop" role="menu" onClick={(e) => e.stopPropagation()}>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuFor(null);
                            void togglePin(p);
                          }}
                        >
                          {p.pinned ? <PinOff size={15} /> : <Pin size={15} />}
                          {p.pinned ? 'Unpin' : 'Pin to top'}
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuFor(null);
                            setEditing(p);
                            setFormOpen(true);
                          }}
                        >
                          <Pencil size={15} />
                          Edit details
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => {
                            setMenuFor(null);
                            void duplicate(p);
                          }}
                        >
                          <Copy size={15} />
                          Duplicate project
                        </button>
                        <button
                          type="button"
                          role="menuitem"
                          className="danger"
                          onClick={() => {
                            setMenuFor(null);
                            setDeleting(p);
                          }}
                        >
                          <Trash2 size={15} />
                          Delete project
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
                <div className="project-card-progress">
                  <div className="progress-row">
                    <span>
                      {p.targetWords > 0 ? `${formatNumber(p.targetWords)} word target` : 'No word target set'}
                      {todayWords > 0 ? ` · ${formatNumber(todayWords)} today` : ''}
                    </span>
                    <strong>{p.targetWords > 0 ? `${progress}%` : ''}</strong>
                  </div>
                  <ProgressBar value={p.targetWords > 0 ? st.words : 0} max={p.targetWords || 1} tone={progress >= 100 ? 'green' : 'accent'} />
                </div>
                <div className="project-card-actions">
                  <Button variant="primary" size="sm" icon={<Feather size={15} />} onClick={() => void openProject(p)}>
                    Open editor
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    icon={<Pencil size={14} />}
                    onClick={() => {
                      setEditing(p);
                      setFormOpen(true);
                    }}
                  >
                    Details
                  </Button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <ProjectFormModal open={formOpen} onClose={() => setFormOpen(false)} project={editing} />
      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this manuscript?"
        message={
          <span>
            <strong>{deleting?.title}</strong> and every chapter, character, note, canon fact and saved version will be permanently removed from this browser. This cannot be undone.
          </span>
        }
        confirmLabel="Delete permanently"
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </SimpleShell>
  );
}
