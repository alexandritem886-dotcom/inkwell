import { useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowUp,
  BookMarked,
  Globe2,
  Link2,
  ListTree,
  MapPin,
  Pencil,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import {
  PLOT_STRUCTURES,
  type BeatStatus,
  type Character,
  type PlotBeat,
  type PlotThread,
  type Relationship,
  type Setting,
  type TimelineEvent,
  type WorldEntry,
} from '../types';
import { formatNumber, initials, uid } from '../lib/text';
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
  Segmented,
  Select,
  Textarea,
  cx,
} from '../components/ui';

type TabId = 'characters' | 'relationships' | 'settings' | 'world' | 'outline' | 'timeline';

const CHAR_COLORS = ['#c45a36', '#244a40', '#b8862f', '#5b6c8f', '#8a4f6d', '#6b7a4f', '#7a5c44', '#3d6b78'];

export default function StoryArchitectPage() {
  const { projectId } = useParams();
  const { projects } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save, saveMany, remove } = useWorkspace(projectId);
  const { success, error: toastError } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<TabId>('characters');

  const [charModal, setCharModal] = useState<Character | 'new' | null>(null);
  const [relModal, setRelModal] = useState<Relationship | 'new' | null>(null);
  const [placeModal, setPlaceModal] = useState<Setting | 'new' | null>(null);
  const [worldModal, setWorldModal] = useState<WorldEntry | 'new' | null>(null);
  const [beatModal, setBeatModal] = useState<PlotBeat | 'new' | null>(null);
  const [eventModal, setEventModal] = useState<TimelineEvent | 'new' | null>(null);
  const [deleting, setDeleting] = useState<{ kind: 'character' | 'relationship' | 'setting' | 'world' | 'beat' | 'event'; id: string; label: string } | null>(null);

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);

  if (!project) return null;
  if (loading || !data) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const characters = data.characters;
  const charName = (id: string) => characters.find((c) => c.id === id)?.name ?? 'Unknown character';
  const charById = (id: string) => characters.find((c) => c.id === id);
  const chapterTitle = (id: string | null) => (id ? chapters.find((c) => c.id === id)?.title ?? 'Untitled chapter' : null);

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      const { kind, id, label } = deleting;
      if (kind === 'character') {
        const rels = data.relationships.filter((r) => r.fromId === id || r.toId === id);
        for (const r of rels) await remove('relationships', r.id);
        const affectedEvents = data.timeline.filter((e) => e.characterIds.includes(id));
        if (affectedEvents.length) {
          await saveMany('timeline', affectedEvents.map((e) => ({ ...e, characterIds: e.characterIds.filter((c) => c !== id) })));
        }
      }
      if (kind === 'beat') {
        await remove('beats', id);
      } else if (kind === 'event') {
        await remove('timeline', id);
      } else if (kind === 'relationship') {
        await remove('relationships', id);
      } else if (kind === 'setting') {
        await remove('settings', id);
      } else if (kind === 'world') {
        await remove('worldbuilding', id);
      } else if (kind === 'character') {
        await remove('characters', id);
      }
      setDeleting(null);
      success(`Deleted ${label}.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not delete item.');
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Story architect"
        title="World & structure"
        description="The private bible behind the manuscript: who wants what, where it happens, how the world works and how the story is built."
      />

      <Segmented<TabId>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'characters', label: 'Characters', count: data.characters.length },
          { value: 'relationships', label: 'Relationships', count: data.relationships.length },
          { value: 'settings', label: 'Places', count: data.settings.length },
          { value: 'world', label: 'Worldbuilding', count: data.worldbuilding.length },
          { value: 'outline', label: 'Outline', count: data.beats.length },
          { value: 'timeline', label: 'Timeline', count: data.timeline.length },
        ]}
      />

      {/* ---------------- CHARACTERS ---------------- */}
      {tab === 'characters' ? (
        <section className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Cast</h2>
              <p>Wants, wounds, voices and secrets. These profiles are given to the AI as context so suggestions stay in character.</p>
            </div>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCharModal('new')}>
              Add character
            </Button>
          </div>
          {characters.length === 0 ? (
            <EmptyState
              icon={<Users size={26} />}
              title="No characters yet"
              text="Begin with the person whose life the story changes."
              action={
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setCharModal('new')}>
                  Add first character
                </Button>
              }
            />
          ) : (
            <div className="card-grid">
              {characters.map((c) => (
                <article key={c.id} className="entity-card char-card">
                  <div className="char-card-head" style={{ borderColor: c.color }}>
                    <span className="char-avatar" style={{ background: c.color }}>
                      {initials(c.name)}
                    </span>
                    <div className="char-card-title">
                      <h3>{c.name}</h3>
                      <span>
                        {[c.role, c.age && `age ${c.age}`, c.pronouns].filter(Boolean).join(' · ') || 'Role not set'}
                      </span>
                    </div>
                    <div className="entity-actions">
                      <button type="button" className="icon-btn" onClick={() => setCharModal(c)} aria-label={`Edit ${c.name}`}>
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger-hover"
                        onClick={() => setDeleting({ kind: 'character', id: c.id, label: c.name })}
                        aria-label={`Delete ${c.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  <div className="char-card-body">
                    {c.motivation ? (
                      <div className="char-field">
                        <span>Wants</span>
                        <p>{c.motivation}</p>
                      </div>
                    ) : null}
                    {c.appearance ? (
                      <div className="char-field">
                        <span>Appearance</span>
                        <p>{c.appearance}</p>
                      </div>
                    ) : null}
                    {c.personality ? (
                      <div className="char-field">
                        <span>Personality</span>
                        <p>{c.personality}</p>
                      </div>
                    ) : null}
                    {c.voice ? (
                      <div className="char-field">
                        <span>Voice</span>
                        <p>{c.voice}</p>
                      </div>
                    ) : null}
                    {c.arc ? (
                      <div className="char-field">
                        <span>Arc</span>
                        <p>{c.arc}</p>
                      </div>
                    ) : null}
                    {c.secrets ? (
                      <div className="char-field">
                        <span>Secrets</span>
                        <p>{c.secrets}</p>
                      </div>
                    ) : null}
                  </div>
                  {c.tags.length ? (
                    <div className="tag-row">
                      {c.tags.map((t) => (
                        <Badge key={t} tone="neutral">
                          {t}
                        </Badge>
                      ))}
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* ---------------- RELATIONSHIPS ---------------- */}
      {tab === 'relationships' ? (
        <section className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Relationships</h2>
              <p>Who connects to whom — and the tension underneath the connection.</p>
            </div>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setRelModal('new')} disabled={characters.length < 2}>
              Add relationship
            </Button>
          </div>
          {characters.length < 2 ? (
            <EmptyState icon={<Link2 size={26} />} title="Add at least two characters" text="Relationships need two people to connect." />
          ) : data.relationships.length === 0 ? (
            <EmptyState
              icon={<Link2 size={26} />}
              title="No relationships mapped"
              text="Describe how two characters are bound — love, debt, rivalry, blood."
              action={
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setRelModal('new')}>
                  Map a relationship
                </Button>
              }
            />
          ) : (
            <>
              <RelationshipWeb characters={characters} relationships={data.relationships} />
              <div className="card-grid card-grid-2">
                {data.relationships.map((r) => (
                  <article key={r.id} className="entity-card rel-card">
                    <div className="rel-card-head">
                      <div className="rel-pair">
                        <span className="char-avatar sm" style={{ background: charById(r.fromId)?.color ?? '#777' }}>
                          {initials(charName(r.fromId))}
                        </span>
                        <span className="rel-arrow">↔</span>
                        <span className="char-avatar sm" style={{ background: charById(r.toId)?.color ?? '#777' }}>
                          {initials(charName(r.toId))}
                        </span>
                        <strong>
                          {charName(r.fromId)} & {charName(r.toId)}
                        </strong>
                      </div>
                      <div className="entity-actions">
                        <button type="button" className="icon-btn" onClick={() => setRelModal(r)} aria-label="Edit relationship">
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger-hover"
                          onClick={() => setDeleting({ kind: 'relationship', id: r.id, label: 'relationship' })}
                          aria-label="Delete relationship"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    {r.label ? <Badge tone="accent">{r.label}</Badge> : null}
                    {r.description ? <p>{r.description}</p> : null}
                  </article>
                ))}
              </div>
            </>
          )}
        </section>
      ) : null}

      {/* ---------------- SETTINGS ---------------- */}
      {tab === 'settings' ? (
        <section className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Places</h2>
              <p>Locations worth returning to — their mood, senses and weight in the story.</p>
            </div>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setPlaceModal('new')}>
              Add place
            </Button>
          </div>
          {data.settings.length === 0 ? (
            <EmptyState
              icon={<MapPin size={26} />}
              title="No places yet"
              text="A lighthouse, a kitchen at 3 a.m., a city that floods every spring."
              action={
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setPlaceModal('new')}>
                  Add first place
                </Button>
              }
            />
          ) : (
            <div className="card-grid">
              {data.settings.map((s) => (
                <article key={s.id} className="entity-card">
                  <div className="entity-head">
                    <div>
                      <h3>{s.name}</h3>
                      {s.kind ? <Badge tone="green">{s.kind}</Badge> : null}
                    </div>
                    <div className="entity-actions">
                      <button type="button" className="icon-btn" onClick={() => setPlaceModal(s)} aria-label={`Edit ${s.name}`}>
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger-hover"
                        onClick={() => setDeleting({ kind: 'setting', id: s.id, label: s.name })}
                        aria-label={`Delete ${s.name}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  {s.description ? <p>{s.description}</p> : null}
                  {s.atmosphere ? (
                    <div className="char-field">
                      <span>Atmosphere</span>
                      <p>{s.atmosphere}</p>
                    </div>
                  ) : null}
                  {s.sensory ? (
                    <div className="char-field">
                      <span>Sensory palette</span>
                      <p>{s.sensory}</p>
                    </div>
                  ) : null}
                  {s.significance ? (
                    <div className="char-field">
                      <span>Story significance</span>
                      <p>{s.significance}</p>
                    </div>
                  ) : null}
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* ---------------- WORLDBUILDING ---------------- */}
      {tab === 'world' ? (
        <section className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Worldbuilding</h2>
              <p>Rules, customs, magic, technology, history — anything true in this world.</p>
            </div>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setWorldModal('new')}>
              Add entry
            </Button>
          </div>
          {data.worldbuilding.length === 0 ? (
            <EmptyState
              icon={<Globe2 size={26} />}
              title="No world entries yet"
              text="Write down the rules of your world before the characters have to obey them."
              action={
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setWorldModal('new')}>
                  Add first entry
                </Button>
              }
            />
          ) : (
            <div className="card-grid">
              {data.worldbuilding.map((w) => (
                <article key={w.id} className="entity-card">
                  <div className="entity-head">
                    <div>
                      <h3>{w.title}</h3>
                      {w.category ? <Badge tone="violet">{w.category}</Badge> : null}
                    </div>
                    <div className="entity-actions">
                      <button type="button" className="icon-btn" onClick={() => setWorldModal(w)} aria-label={`Edit ${w.title}`}>
                        <Pencil size={15} />
                      </button>
                      <button
                        type="button"
                        className="icon-btn danger-hover"
                        onClick={() => setDeleting({ kind: 'world', id: w.id, label: w.title })}
                        aria-label={`Delete ${w.title}`}
                      >
                        <Trash2 size={15} />
                      </button>
                    </div>
                  </div>
                  <p className="pre-line">{w.content}</p>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* ---------------- OUTLINE ---------------- */}
      {tab === 'outline' ? (
        <OutlineTab
          projectId={project.id}
          beats={data.beats}
          chapters={chapters}
          threads={data.plotThreads}
          onOpenBeat={setBeatModal}
          onDeleteBeat={(b) => setDeleting({ kind: 'beat', id: b.id, label: `beat “${b.title}”` })}
          onSaveBeats={async (list) => {
            if (list.length) await saveMany('beats', list);
            success('Beats updated.');
          }}
          onReplaceBeats={async (list) => {
            for (const b of data.beats) await remove('beats', b.id);
            await saveMany('beats', list);
            success('Outline template loaded.');
          }}
          onSaveChapter={async (ch) => {
            await save('chapters', ch);
          }}
          onOpenChapter={(id) => navigate(`/project/${project.id}/write?ch=${id}`)}
        />
      ) : null}

      {/* ---------------- TIMELINE ---------------- */}
      {tab === 'timeline' ? (
        <section className="tab-panel">
          <div className="panel-head">
            <div>
              <h2>Timeline</h2>
              <p>Story chronology and backstory events. Order them as the reader encounters them, or as they happened.</p>
            </div>
            <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEventModal('new')}>
              Add event
            </Button>
          </div>
          {data.timeline.length === 0 ? (
            <EmptyState
              icon={<ListTree size={26} />}
              title="No timeline events"
              text="Track what happened before page one and what happens chapter by chapter."
              action={
                <Button variant="primary" icon={<Plus size={16} />} onClick={() => setEventModal('new')}>
                  Add first event
                </Button>
              }
            />
          ) : (
            <div className="timeline-list">
              {data.timeline.map((ev, idx) => (
                <article key={ev.id} className={cx('timeline-item', `imp-${ev.importance}`)}>
                  <div className="timeline-rail">
                    <span className="timeline-dot" />
                    {idx < data.timeline.length - 1 ? <span className="timeline-line" /> : null}
                  </div>
                  <div className="timeline-card">
                    <div className="timeline-head">
                      <div>
                        <span className="timeline-when">{ev.when || 'Undated'}</span>
                        <h3>{ev.title}</h3>
                      </div>
                      <div className="entity-actions">
                        <button
                          type="button"
                          className="icon-btn"
                          title="Move earlier"
                          disabled={idx === 0}
                          onClick={async () => {
                            const prev = data.timeline[idx - 1];
                            await saveMany('timeline', [
                              { ...ev, order: prev.order },
                              { ...prev, order: ev.order },
                            ]);
                          }}
                        >
                          <ArrowUp size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Move later"
                          disabled={idx === data.timeline.length - 1}
                          onClick={async () => {
                            const next = data.timeline[idx + 1];
                            await saveMany('timeline', [
                              { ...ev, order: next.order },
                              { ...next, order: ev.order },
                            ]);
                          }}
                        >
                          <ArrowDown size={15} />
                        </button>
                        <button type="button" className="icon-btn" onClick={() => setEventModal(ev)} aria-label={`Edit ${ev.title}`}>
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          className="icon-btn danger-hover"
                          onClick={() => setDeleting({ kind: 'event', id: ev.id, label: ev.title })}
                          aria-label={`Delete ${ev.title}`}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    {ev.description ? <p>{ev.description}</p> : null}
                    <div className="timeline-meta">
                      <Badge tone={ev.importance === 'pivotal' ? 'red' : ev.importance === 'major' ? 'amber' : 'neutral'}>{ev.importance}</Badge>
                      {ev.chapterId ? <Badge tone="blue">{chapterTitle(ev.chapterId) ?? 'Chapter'}</Badge> : null}
                      {ev.characterIds.map((id) => (
                        <Badge key={id} tone="neutral">
                          {charName(id)}
                        </Badge>
                      ))}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          )}
        </section>
      ) : null}

      {/* ---------------- MODALS ---------------- */}
      {charModal ? (
        <CharacterModal
          key={charModal === 'new' ? 'new' : charModal.id}
          character={charModal === 'new' ? null : charModal}
          onClose={() => setCharModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: Character =
              charModal === 'new'
                ? { ...values, id: uid('chr'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...charModal, ...values, updatedAt: now };
            await save('characters', item);
            success(charModal === 'new' ? `Added ${item.name}.` : 'Character updated.');
            setCharModal(null);
          }}
        />
      ) : null}

      {relModal ? (
        <RelationshipModal
          key={relModal === 'new' ? 'new' : relModal.id}
          relationship={relModal === 'new' ? null : relModal}
          characters={characters}
          onClose={() => setRelModal(null)}
          onSave={async (values) => {
            const item: Relationship =
              relModal === 'new'
                ? { ...values, id: uid('rel'), projectId: project.id, createdAt: Date.now() }
                : { ...relModal, ...values };
            await save('relationships', item);
            success(relModal === 'new' ? 'Relationship added.' : 'Relationship updated.');
            setRelModal(null);
          }}
        />
      ) : null}

      {placeModal ? (
        <PlaceModal
          key={placeModal === 'new' ? 'new' : placeModal.id}
          place={placeModal === 'new' ? null : placeModal}
          onClose={() => setPlaceModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: Setting =
              placeModal === 'new'
                ? { ...values, id: uid('set'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...placeModal, ...values, updatedAt: now };
            await save('settings', item);
            success(placeModal === 'new' ? `Added ${item.name}.` : 'Place updated.');
            setPlaceModal(null);
          }}
        />
      ) : null}

      {worldModal ? (
        <WorldModal
          key={worldModal === 'new' ? 'new' : worldModal.id}
          entry={worldModal === 'new' ? null : worldModal}
          onClose={() => setWorldModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: WorldEntry =
              worldModal === 'new'
                ? { ...values, id: uid('wld'), projectId: project.id, createdAt: now, updatedAt: now }
                : { ...worldModal, ...values, updatedAt: now };
            await save('worldbuilding', item);
            success(worldModal === 'new' ? 'World entry added.' : 'World entry updated.');
            setWorldModal(null);
          }}
        />
      ) : null}

      {beatModal ? (
        <BeatModal
          key={beatModal === 'new' ? 'new' : beatModal.id}
          beat={beatModal === 'new' ? null : beatModal}
          structure={beatModal === 'new' ? Object.keys(PLOT_STRUCTURES)[0] : beatModal.structure}
          chapters={chapters}
          onClose={() => setBeatModal(null)}
          onSave={async (values) => {
            const item: PlotBeat =
              beatModal === 'new'
                ? { ...values, id: uid('bat'), projectId: project.id, order: data.beats.reduce((m, b) => Math.max(m, b.order), -1) + 1 }
                : { ...beatModal, ...values };
            await save('beats', item);
            success(beatModal === 'new' ? 'Beat added.' : 'Beat updated.');
            setBeatModal(null);
          }}
        />
      ) : null}

      {eventModal ? (
        <EventModal
          key={eventModal === 'new' ? 'new' : eventModal.id}
          event={eventModal === 'new' ? null : eventModal}
          chapters={chapters}
          characters={characters}
          onClose={() => setEventModal(null)}
          onSave={async (values) => {
            const now = Date.now();
            const item: TimelineEvent =
              eventModal === 'new'
                ? {
                    ...values,
                    id: uid('evt'),
                    projectId: project.id,
                    order: data.timeline.reduce((m, e) => Math.max(m, e.order), -1) + 1,
                    createdAt: now,
                    updatedAt: now,
                  }
                : { ...eventModal, ...values, updatedAt: now };
            await save('timeline', item);
            success(eventModal === 'new' ? 'Timeline event added.' : 'Timeline event updated.');
            setEventModal(null);
          }}
        />
      ) : null}

      <ConfirmDialog
        open={Boolean(deleting)}
        title="Delete this item?"
        message={
          <span>
            <strong>{deleting?.label}</strong> will be permanently removed from this project’s story bible. The manuscript text is not touched.
          </span>
        }
        onCancel={() => setDeleting(null)}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}

// =====================================================================
// Relationship web
// =====================================================================

function RelationshipWeb({ characters, relationships }: { characters: Character[]; relationships: Relationship[] }) {
  const W = 720;
  const H = 360;
  const cx = W / 2;
  const cy = H / 2;
  const rx = Math.min(280, 150 + characters.length * 12);
  const ry = 130;
  const pos = new Map<string, { x: number; y: number }>();
  characters.forEach((c, i) => {
    const angle = (i / Math.max(1, characters.length)) * Math.PI * 2 - Math.PI / 2;
    pos.set(c.id, { x: cx + rx * Math.cos(angle), y: cy + ry * Math.sin(angle) });
  });
  const degree = new Map<string, number>();
  relationships.forEach((r) => {
    degree.set(r.fromId, (degree.get(r.fromId) ?? 0) + 1);
    degree.set(r.toId, (degree.get(r.toId) ?? 0) + 1);
  });
  return (
    <div className="rel-web-wrap">
      <svg viewBox={`0 0 ${W} ${H}`} className="rel-web" role="img" aria-label="Relationship map of the cast">
        {relationships.map((r) => {
          const a = pos.get(r.fromId);
          const b = pos.get(r.toId);
          if (!a || !b) return null;
          return (
            <g key={r.id}>
              <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="rel-edge" />
              {r.label ? (
                <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6} className="rel-edge-label" textAnchor="middle">
                  {r.label}
                </text>
              ) : null}
            </g>
          );
        })}
        {characters.map((c) => {
          const p = pos.get(c.id);
          if (!p) return null;
          const deg = degree.get(c.id) ?? 0;
          return (
            <g key={c.id} transform={`translate(${p.x}, ${p.y})`}>
              <circle r={26 + Math.min(8, deg * 2)} fill={c.color} className="rel-node" />
              <text y={4} textAnchor="middle" className="rel-node-initials">
                {initials(c.name)}
              </text>
              <text y={48} textAnchor="middle" className="rel-node-name">
                {c.name}
              </text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}

// =====================================================================
// Outline tab
// =====================================================================

function OutlineTab({
  projectId,
  beats,
  chapters,
  threads,
  onOpenBeat,
  onDeleteBeat,
  onSaveBeats,
  onReplaceBeats,
  onSaveChapter,
  onOpenChapter,
}: {
  projectId: string;
  beats: PlotBeat[];
  chapters: import('../types').Chapter[];
  threads: PlotThread[];
  onOpenBeat: (b: PlotBeat | 'new') => void;
  onDeleteBeat: (b: PlotBeat) => void;
  onSaveBeats: (list: PlotBeat[]) => Promise<void>;
  onReplaceBeats: (list: PlotBeat[]) => Promise<void>;
  onSaveChapter: (ch: import('../types').Chapter) => Promise<void>;
  onOpenChapter: (id: string) => void;
}) {
  const { success } = useToast();
  const currentStructure = beats[0]?.structure ?? 'three-act';
  const [structure, setStructure] = useState(PLOT_STRUCTURES[currentStructure] ? currentStructure : 'three-act');
  const [confirmLoad, setConfirmLoad] = useState(false);

  const loadTemplate = async () => {
    const def = PLOT_STRUCTURES[structure];
    if (!def) return;
    const list: PlotBeat[] = def.beats.map((b, i) => ({
      id: uid('bat'),
      projectId,
      structure,
      title: b.title,
      description: b.description,
      order: i,
      chapterId: null,
      status: 'todo',
    }));
    await onReplaceBeats(list);
    setConfirmLoad(false);
  };

  const moveBeat = async (b: PlotBeat, dir: -1 | 1) => {
    const idx = beats.findIndex((x) => x.id === b.id);
    const swap = beats[idx + dir];
    if (!swap) return;
    await onSaveBeats([
      { ...b, order: swap.order },
      { ...swap, order: b.order },
    ]);
  };

  const setBeatStatus = async (b: PlotBeat, status: BeatStatus) => {
    await onSaveBeats([{ ...b, status }]);
  };

  const setBeatChapter = async (b: PlotBeat, chapterId: string) => {
    await onSaveBeats([{ ...b, chapterId: chapterId || null }]);
  };

  return (
    <section className="tab-panel">
      <div className="panel-head">
        <div>
          <h2>Plot outline</h2>
          <p>Build the spine with a story structure, link beats to chapters, then check pacing in Story Lab.</p>
        </div>
        <Button variant="primary" icon={<Plus size={16} />} onClick={() => onOpenBeat('new')}>
          Add beat
        </Button>
      </div>

      <div className="outline-loader">
        <div className="outline-loader-text">
          <strong>Story structure</strong>
          <span>
            {beats.length
              ? `Using ${PLOT_STRUCTURES[currentStructure]?.label ?? currentStructure} · ${beats.length} beats`
              : 'No beats yet. Load a template to start from a classic structure.'}
          </span>
        </div>
        <div className="outline-loader-controls">
          <Select value={structure} onChange={(e) => setStructure(e.target.value)} aria-label="Plot structure">
            {Object.entries(PLOT_STRUCTURES).map(([id, s]) => (
              <option key={id} value={id}>
                {s.label}
              </option>
            ))}
          </Select>
          <Button
            variant={beats.length ? 'secondary' : 'primary'}
            icon={<BookMarked size={16} />}
            onClick={() => {
              if (beats.length) setConfirmLoad(true);
              else void loadTemplate();
            }}
          >
            Load template
          </Button>
        </div>
      </div>

      {beats.length === 0 ? (
        <EmptyState
          icon={<ListTree size={26} />}
          title="Your outline is a blank map"
          text="Load a structure above, or add your own beats one by one."
        />
      ) : (
        <div className="beat-list">
          {beats.map((b, idx) => (
            <article key={b.id} className={cx('beat-row', `beat-${b.status}`)}>
              <div className="beat-index">{String(idx + 1).padStart(2, '0')}</div>
              <div className="beat-main">
                <div className="beat-title-line">
                  <h3>{b.title}</h3>
                </div>
                {b.description ? <p>{b.description}</p> : null}
                <div className="beat-controls">
                  <Select value={b.status} onChange={(e) => void setBeatStatus(b, e.target.value as BeatStatus)} className="select-sm" aria-label="Beat status">
                    <option value="todo">To do</option>
                    <option value="drafted">Drafted</option>
                    <option value="done">Done</option>
                  </Select>
                  <Select value={b.chapterId ?? ''} onChange={(e) => void setBeatChapter(b, e.target.value)} className="select-sm" aria-label="Linked chapter">
                    <option value="">Not linked to a chapter</option>
                    {chapters.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.title}
                      </option>
                    ))}
                  </Select>
                </div>
              </div>
              <div className="beat-actions">
                <button type="button" className="icon-btn" title="Move up" disabled={idx === 0} onClick={() => void moveBeat(b, -1)}>
                  <ArrowUp size={15} />
                </button>
                <button type="button" className="icon-btn" title="Move down" disabled={idx === beats.length - 1} onClick={() => void moveBeat(b, 1)}>
                  <ArrowDown size={15} />
                </button>
                <button type="button" className="icon-btn" title="Edit beat" onClick={() => onOpenBeat(b)}>
                  <Pencil size={15} />
                </button>
                <button type="button" className="icon-btn danger-hover" title="Delete beat" onClick={() => onDeleteBeat(b)}>
                  <Trash2 size={15} />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <div className="panel-head panel-head-sub">
        <div>
          <h2>Chapter outlines</h2>
          <p>Summaries guide the AI’s context; outlines are for your eyes. Changes save when you leave the field.</p>
        </div>
      </div>
      {chapters.length === 0 ? (
        <p className="muted">No chapters yet. Create one in the editor or chapter manager.</p>
      ) : (
        <div className="chapter-outline-list">
          {chapters.map((ch) => (
            <div key={ch.id} className="chapter-outline-row">
              <div className="chapter-outline-head">
                <strong>{ch.title}</strong>
                <Badge tone={ch.kind === 'scene' ? 'blue' : 'neutral'}>{ch.kind}</Badge>
                <button type="button" className="text-btn" onClick={() => onOpenChapter(ch.id)}>
                  Open in editor →
                </button>
              </div>
              <Field label="Summary (sent as AI context)">
                <Textarea
                  rows={2}
                  defaultValue={ch.summary}
                  placeholder="What happens here, and why does it matter?"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== ch.summary) void onSaveChapter({ ...ch, summary: v, updatedAt: Date.now() });
                  }}
                />
              </Field>
              <Field label="Outline / beats">
                <Textarea
                  rows={2}
                  defaultValue={ch.outline}
                  placeholder="Beat by beat…"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== ch.outline) void onSaveChapter({ ...ch, outline: v, updatedAt: Date.now() });
                  }}
                />
              </Field>
              <Field label="Private notes">
                <Textarea
                  rows={2}
                  defaultValue={ch.notes}
                  placeholder="Things to fix, questions, reminders…"
                  onBlur={(e) => {
                    const v = e.target.value.trim();
                    if (v !== ch.notes) void onSaveChapter({ ...ch, notes: v, updatedAt: Date.now() });
                  }}
                />
              </Field>
            </div>
          ))}
        </div>
      )}

      {threads.length ? (
        <p className="muted outline-thread-note">
          {threads.filter((t) => t.status === 'open').length} open plot threads are tracked in Continuity — link them with the story bible.
        </p>
      ) : null}

      <ConfirmDialog
        open={confirmLoad}
        title="Replace the current outline?"
        message={`Loading “${PLOT_STRUCTURES[structure]?.label}” replaces all ${beats.length} existing beats, including their chapter links and statuses. Chapter summaries and the manuscript are untouched.`}
        confirmLabel="Replace beats"
        onCancel={() => setConfirmLoad(false)}
        onConfirm={() => void loadTemplate()}
      />
    </section>
  );
}

// =====================================================================
// Forms
// =====================================================================

function CharacterModal({
  character,
  onClose,
  onSave,
}: {
  character: Character | null;
  onClose: () => void;
  onSave: (values: Omit<Character, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}) {
  const [name, setName] = useState(character?.name ?? '');
  const [role, setRole] = useState(character?.role ?? '');
  const [age, setAge] = useState(character?.age ?? '');
  const [pronouns, setPronouns] = useState(character?.pronouns ?? '');
  const [appearance, setAppearance] = useState(character?.appearance ?? '');
  const [personality, setPersonality] = useState(character?.personality ?? '');
  const [motivation, setMotivation] = useState(character?.motivation ?? '');
  const [backstory, setBackstory] = useState(character?.backstory ?? '');
  const [voice, setVoice] = useState(character?.voice ?? '');
  const [secrets, setSecrets] = useState(character?.secrets ?? '');
  const [arc, setArc] = useState(character?.arc ?? '');
  const [tags, setTags] = useState((character?.tags ?? []).join(', '));
  const [color, setColor] = useState(character?.color ?? CHAR_COLORS[0]);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        role: role.trim(),
        age: age.trim(),
        pronouns: pronouns.trim(),
        appearance: appearance.trim(),
        personality: personality.trim(),
        motivation: motivation.trim(),
        backstory: backstory.trim(),
        voice: voice.trim(),
        secrets: secrets.trim(),
        arc: arc.trim(),
        tags: [...new Set(tags.split(',').map((t) => t.trim()).filter(Boolean))],
        color,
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
      title={character ? `Edit ${character.name}` : 'New character'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void submit()}>
            Save character
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row form-row-3">
          <Field label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="Full name" />
          </Field>
          <Field label="Story role">
            <Input value={role} onChange={(e) => setRole(e.target.value)} placeholder="Protagonist, foil, suspect…" />
          </Field>
          <Field label="Age">
            <Input value={age} onChange={(e) => setAge(e.target.value)} placeholder="e.g. 34" />
          </Field>
        </div>
        <div className="form-row">
          <Field label="Pronouns">
            <Input value={pronouns} onChange={(e) => setPronouns(e.target.value)} placeholder="she/her, he/him, they/them…" />
          </Field>
          <Field label="Tags" hint="Comma separated — used for filtering your own notes.">
            <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="detective, unreliable, harbour" />
          </Field>
        </div>
        <Field label="Appearance" hint="Concrete details you want kept consistent across chapters.">
          <Textarea rows={2} value={appearance} onChange={(e) => setAppearance(e.target.value)} placeholder="Build, hair, eyes, scars, clothes, mannerisms…" />
        </Field>
        <div className="form-row">
          <Field label="Personality">
            <Textarea rows={3} value={personality} onChange={(e) => setPersonality(e.target.value)} />
          </Field>
          <Field label="Motivation (what they want and why)">
            <Textarea rows={3} value={motivation} onChange={(e) => setMotivation(e.target.value)} />
          </Field>
        </div>
        <Field label="Voice" hint="How they speak: rhythm, vocabulary, verbal tics. The dialogue assistant checks this.">
          <Textarea rows={2} value={voice} onChange={(e) => setVoice(e.target.value)} placeholder="Short, clipped sentences. Avoids names. Dry humour when afraid." />
        </Field>
        <div className="form-row">
          <Field label="Backstory">
            <Textarea rows={3} value={backstory} onChange={(e) => setBackstory(e.target.value)} />
          </Field>
          <Field label="Secrets">
            <Textarea rows={3} value={secrets} onChange={(e) => setSecrets(e.target.value)} />
          </Field>
        </div>
        <Field label="Arc">
          <Textarea rows={2} value={arc} onChange={(e) => setArc(e.target.value)} placeholder="From… to…" />
        </Field>
        <Field label="Accent colour">
          <div className="color-row">
            {CHAR_COLORS.map((c) => (
              <button
                key={c}
                type="button"
                className={cx('color-swatch', color === c && 'active')}
                style={{ background: c }}
                onClick={() => setColor(c)}
                aria-label={`Colour ${c}`}
              />
            ))}
          </div>
        </Field>
      </div>
    </Modal>
  );
}

function RelationshipModal({
  relationship,
  characters,
  onClose,
  onSave,
}: {
  relationship: Relationship | null;
  characters: Character[];
  onClose: () => void;
  onSave: (values: { fromId: string; toId: string; label: string; description: string }) => Promise<void>;
}) {
  const [fromId, setFromId] = useState(relationship?.fromId ?? characters[0]?.id ?? '');
  const [toId, setToId] = useState(relationship?.toId ?? characters[1]?.id ?? '');
  const [label, setLabel] = useState(relationship?.label ?? '');
  const [description, setDescription] = useState(relationship?.description ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!fromId || !toId || fromId === toId) return;
    setBusy(true);
    try {
      await onSave({ fromId, toId, label: label.trim(), description: description.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={relationship ? 'Edit relationship' : 'New relationship'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!fromId || !toId || fromId === toId} onClick={() => void submit()}>
            Save relationship
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row">
          <Field label="From">
            <Select value={fromId} onChange={(e) => setFromId(e.target.value)}>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="To">
            <Select value={toId} onChange={(e) => setToId(e.target.value)}>
              {characters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
        {fromId === toId ? <p className="inline-error">Choose two different characters.</p> : null}
        <Field label="Relationship label">
          <Input value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Sisters, former partners, handler & asset…" />
        </Field>
        <Field label="Tension & history">
          <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="What binds them? What is unspoken? What could break it?" />
        </Field>
      </div>
    </Modal>
  );
}

function PlaceModal({
  place,
  onClose,
  onSave,
}: {
  place: Setting | null;
  onClose: () => void;
  onSave: (values: Omit<Setting, 'id' | 'projectId' | 'createdAt' | 'updatedAt'>) => Promise<void>;
}) {
  const [name, setName] = useState(place?.name ?? '');
  const [kind, setKind] = useState(place?.kind ?? '');
  const [description, setDescription] = useState(place?.description ?? '');
  const [atmosphere, setAtmosphere] = useState(place?.atmosphere ?? '');
  const [sensory, setSensory] = useState(place?.sensory ?? '');
  const [significance, setSignificance] = useState(place?.significance ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onSave({
        name: name.trim(),
        kind: kind.trim(),
        description: description.trim(),
        atmosphere: atmosphere.trim(),
        sensory: sensory.trim(),
        significance: significance.trim(),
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
      title={place ? `Edit ${place.name}` : 'New place'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!name.trim()} onClick={() => void submit()}>
            Save place
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row">
          <Field label="Name" required>
            <Input value={name} onChange={(e) => setName(e.target.value)} autoFocus placeholder="e.g. The Salt Lantern" />
          </Field>
          <Field label="Kind">
            <Input value={kind} onChange={(e) => setKind(e.target.value)} placeholder="Building, landscape, room, city…" />
          </Field>
        </div>
        <Field label="Description">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="form-row">
          <Field label="Atmosphere & mood">
            <Textarea rows={3} value={atmosphere} onChange={(e) => setAtmosphere(e.target.value)} placeholder="Damp, amber, too quiet…" />
          </Field>
          <Field label="Sensory palette" hint="Smells, sounds, textures, light.">
            <Textarea rows={3} value={sensory} onChange={(e) => setSensory(e.target.value)} placeholder="Salt, whale oil, cold iron, gulls…" />
          </Field>
        </div>
        <Field label="Story significance">
          <Textarea rows={2} value={significance} onChange={(e) => setSignificance(e.target.value)} placeholder="Why does this place matter to the plot or a character?" />
        </Field>
      </div>
    </Modal>
  );
}

function WorldModal({
  entry,
  onClose,
  onSave,
}: {
  entry: WorldEntry | null;
  onClose: () => void;
  onSave: (values: { category: string; title: string; content: string }) => Promise<void>;
}) {
  const [category, setCategory] = useState(entry?.category ?? '');
  const [title, setTitle] = useState(entry?.title ?? '');
  const [content, setContent] = useState(entry?.content ?? '');
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({ category: category.trim(), title: title.trim(), content: content.trim() });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={entry ? `Edit ${entry.title}` : 'New world entry'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save entry
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row">
          <Field label="Title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="The Tide Accord, lantern-lighting ritual…" />
          </Field>
          <Field label="Category">
            <Input value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Magic, custom, history, technology, religion…" />
          </Field>
        </div>
        <Field label="Details">
          <Textarea rows={8} value={content} onChange={(e) => setContent(e.target.value)} placeholder="What is true in this world? Rules, limits, exceptions, who benefits." />
        </Field>
      </div>
    </Modal>
  );
}

function BeatModal({
  beat,
  structure,
  chapters,
  onClose,
  onSave,
}: {
  beat: PlotBeat | null;
  structure: string;
  chapters: import('../types').Chapter[];
  onClose: () => void;
  onSave: (values: { structure: string; title: string; description: string; chapterId: string | null; status: BeatStatus; order: number }) => Promise<void>;
}) {
  const [title, setTitle] = useState(beat?.title ?? '');
  const [description, setDescription] = useState(beat?.description ?? '');
  const [status, setStatus] = useState<BeatStatus>(beat?.status ?? 'todo');
  const [chapterId, setChapterId] = useState(beat?.chapterId ?? '');
  const [struct, setStruct] = useState(beat?.structure ?? structure);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({
        structure: struct,
        title: title.trim(),
        description: description.trim(),
        chapterId: chapterId || null,
        status,
        order: beat?.order ?? 0,
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title={beat ? 'Edit beat' : 'New beat'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save beat
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Beat title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus />
        </Field>
        <Field label="What happens here">
          <Textarea rows={4} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="form-row form-row-3">
          <Field label="Status">
            <Select value={status} onChange={(e) => setStatus(e.target.value as BeatStatus)}>
              <option value="todo">To do</option>
              <option value="drafted">Drafted</option>
              <option value="done">Done</option>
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
          <Field label="Structure family">
            <Select value={struct} onChange={(e) => setStruct(e.target.value)}>
              {Object.entries(PLOT_STRUCTURES).map(([id, s]) => (
                <option key={id} value={id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      </div>
    </Modal>
  );
}

function EventModal({
  event,
  chapters,
  characters,
  onClose,
  onSave,
}: {
  event: TimelineEvent | null;
  chapters: import('../types').Chapter[];
  characters: Character[];
  onClose: () => void;
  onSave: (values: { title: string; when: string; description: string; chapterId: string | null; characterIds: string[]; importance: TimelineEvent['importance'] }) => Promise<void>;
}) {
  const [title, setTitle] = useState(event?.title ?? '');
  const [when, setWhen] = useState(event?.when ?? '');
  const [description, setDescription] = useState(event?.description ?? '');
  const [chapterId, setChapterId] = useState(event?.chapterId ?? '');
  const [characterIds, setCharacterIds] = useState<string[]>(event?.characterIds ?? []);
  const [importance, setImportance] = useState<TimelineEvent['importance']>(event?.importance ?? 'major');
  const [busy, setBusy] = useState(false);

  const toggleChar = (id: string) => {
    setCharacterIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const submit = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      await onSave({
        title: title.trim(),
        when: when.trim(),
        description: description.trim(),
        chapterId: chapterId || null,
        characterIds,
        importance,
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
      title={event ? 'Edit event' : 'New timeline event'}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button variant="primary" loading={busy} disabled={!title.trim()} onClick={() => void submit()}>
            Save event
          </Button>
        </>
      }
    >
      <div className="stack">
        <div className="form-row">
          <Field label="Event title" required>
            <Input value={title} onChange={(e) => setTitle(e.target.value)} autoFocus placeholder="The night the lamp went dark" />
          </Field>
          <Field label="When" hint="Free-form: a date, a year, “three years before”, “Chapter 4, dusk”.">
            <Input value={when} onChange={(e) => setWhen(e.target.value)} placeholder="e.g. Autumn 1887 — night" />
          </Field>
        </div>
        <Field label="What happened">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
        <div className="form-row">
          <Field label="Chapter where it appears">
            <Select value={chapterId} onChange={(e) => setChapterId(e.target.value)}>
              <option value="">Not tied to a chapter</option>
              {chapters.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="Importance">
            <Select value={importance} onChange={(e) => setImportance(e.target.value as TimelineEvent['importance'])}>
              <option value="minor">Minor</option>
              <option value="major">Major</option>
              <option value="pivotal">Pivotal</option>
            </Select>
          </Field>
        </div>
        <Field label="Characters involved">
          {characters.length === 0 ? (
            <p className="muted">No characters in the story bible yet.</p>
          ) : (
            <div className="checkbox-row">
              {characters.map((c) => (
                <label key={c.id} className="checkbox-chip">
                  <input type="checkbox" checked={characterIds.includes(c.id)} onChange={() => toggleChar(c.id)} />
                  <span>{c.name}</span>
                </label>
              ))}
            </div>
          )}
        </Field>
      </div>
    </Modal>
  );
}
