import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  CheckCircle2,
  FlaskConical,
  Lightbulb,
  MessageCircle,
  Sparkles,
  Target,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import type { Chapter } from '../types';
import {
  analyzeDescription,
  analyzeDialogue,
  analyzePlot,
  type DescriptionFlag,
  type PlotFlag,
} from '../lib/ai/analyzers';
import { buildStoryContext } from '../lib/ai/prompts';
import { engineInfo, runAssistant } from '../ai/providers';
import { formatNumber, htmlToPlainText, initials } from '../lib/text';
import { useToast } from '../components/Toast';
import {
  Badge,
  Button,
  EmptyState,
  PageIntro,
  ProgressBar,
  Segmented,
  Select,
  cx,
} from '../components/ui';

type LabTab = 'plot' | 'dialogue' | 'description';

const FLAG_LABELS: Record<PlotFlag['kind'], { label: string; tone: 'red' | 'amber' | 'violet' | 'blue' | 'green' }> = {
  hole: { label: 'Possible hole', tone: 'red' },
  pacing: { label: 'Pacing', tone: 'amber' },
  motivation: { label: 'Motivation', tone: 'violet' },
  opportunity: { label: 'Opportunity', tone: 'blue' },
  strength: { label: 'Strength', tone: 'green' },
};

const DESC_FLAG_LABELS: Record<DescriptionFlag['type'], string> = {
  cliche: 'Cliché',
  adverbs: 'Adverbs',
  long: 'Dense sentence',
  adjectives: 'Adjective stacking',
  filter: 'Filter words',
  abstraction: 'Abstract emotion',
  balance: 'Sense balance',
};

interface AiPassResult {
  tab: LabTab;
  chapterTitle: string;
  summary: string;
  notes: string[];
  provider: string;
  model?: string;
}

export default function StoryLabPage() {
  const { projectId } = useParams();
  const { projects, settings, aiStatus } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading } = useWorkspace(projectId);
  const { error: toastError } = useToast();
  const navigate = useNavigate();
  const [tab, setTab] = useState<LabTab>('plot');
  const [dialogueChapterId, setDialogueChapterId] = useState('');
  const [descChapterId, setDescChapterId] = useState('');
  const [aiBusy, setAiBusy] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);
  const [aiResult, setAiResult] = useState<AiPassResult | null>(null);

  const chapters = useMemo(() => [...(data?.chapters ?? [])].sort((a, b) => a.order - b.order), [data?.chapters]);
  const writtenChapters = useMemo(() => chapters.filter((c) => c.content.trim()), [chapters]);

  useEffect(() => {
    if (!writtenChapters.length) return;
    if (!dialogueChapterId || !writtenChapters.some((c) => c.id === dialogueChapterId)) {
      setDialogueChapterId(writtenChapters[0].id);
    }
    if (!descChapterId || !writtenChapters.some((c) => c.id === descChapterId)) {
      setDescChapterId(writtenChapters[0].id);
    }
  }, [writtenChapters, dialogueChapterId, descChapterId]);

  const plot = useMemo(() => {
    if (!project || !data) return null;
    return analyzePlot({
      project,
      chapters: data.chapters,
      characters: data.characters,
      plotThreads: data.plotThreads,
      beats: data.beats,
      timeline: data.timeline,
    });
  }, [project, data]);

  const dialogueChapter = writtenChapters.find((c) => c.id === dialogueChapterId) ?? null;
  const descChapter = writtenChapters.find((c) => c.id === descChapterId) ?? null;

  const dialogue = useMemo(() => {
    if (!dialogueChapter || !data) return null;
    return analyzeDialogue(htmlToPlainText(dialogueChapter.content), data.characters);
  }, [dialogueChapter, data]);

  const description = useMemo(() => {
    if (!descChapter) return null;
    return analyzeDescription(htmlToPlainText(descChapter.content));
  }, [descChapter]);

  if (!project) return null;
  if (loading || !data || !plot) {
    return (
      <div className="page-wrap">
        <div className="spinner-ring" />
      </div>
    );
  }

  const engine = engineInfo(settings, aiStatus);
  const providerLabel = engine.active === 'cloud' ? `Smart AI · ${engine.model}` : 'Offline engine';

  const runAiPass = async (targetTab: 'dialogue' | 'description', chapter: Chapter) => {
    setAiError(null);
    setAiBusy(true);
    try {
      const text = htmlToPlainText(chapter.content);
      const instruction =
        targetTab === 'dialogue'
          ? 'Analyse the dialogue in this chapter: character voices, naturalness, subtext, attribution, and how the emotional temperature moves through the scene.'
          : 'Analyse the description and atmosphere in this chapter: sensory balance, specificity, purple prose, filter words and stock imagery.';
      const result = await runAssistant(
        {
          action: 'analyze',
          text,
          instruction,
          focus: targetTab,
          context: buildStoryContext(project, data, chapter.id),
          form: `${project.type}${project.genre ? ` · ${project.genre}` : ''}`,
        },
        settings,
        aiStatus,
      );
      setAiResult({
        tab: targetTab,
        chapterTitle: chapter.title,
        summary: result.summary,
        notes: [...result.notes, ...(result.suggestedText.trim() ? [result.suggestedText] : [])],
        provider: result.provider,
        model: result.model,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'The AI pass could not complete.';
      setAiError(msg);
      toastError(msg);
    } finally {
      setAiBusy(false);
    }
  };

  return (
    <div className="page-wrap">
      <PageIntro
        kicker="Story lab"
        title="Plot, dialogue & description"
        description="Read-only diagnostics for the manuscript. Nothing here edits your draft — these are lenses, not auto-fixes."
      />

      <Segmented<LabTab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'plot', label: 'Plot & pacing' },
          { value: 'dialogue', label: 'Dialogue' },
          { value: 'description', label: 'Description' },
        ]}
      />

      {/* ---------------- PLOT ---------------- */}
      {tab === 'plot' ? (
        <section className="tab-panel">
          <div className="plot-top">
            <div className="score-card">
              <div className="score-ring" style={{ background: `conic-gradient(var(--accent) ${plot.score * 3.6}deg, var(--border-soft) 0deg)` }}>
                <div className="score-inner">
                  <strong>{plot.score}</strong>
                  <span>/ 100</span>
                </div>
              </div>
              <div className="score-text">
                <h2>{plot.score >= 75 ? 'Structurally solid' : plot.score >= 55 ? 'Workable, with soft spots' : 'Needs structural attention'}</h2>
                <p>{plot.summary}</p>
              </div>
            </div>
            <div className="lab-stats">
              <div>
                <span>Written</span>
                <strong>
                  {plot.stats.writtenChapters}/{plot.stats.chapters} chapters
                </strong>
              </div>
              <div>
                <span>Words</span>
                <strong>{formatNumber(plot.stats.totalWords)}</strong>
              </div>
              <div>
                <span>Threads</span>
                <strong>
                  {plot.stats.openThreads} open · {plot.stats.resolvedThreads} resolved
                </strong>
              </div>
              <div>
                <span>Clues</span>
                <strong>{plot.stats.clueCount}</strong>
              </div>
              <div>
                <span>Beats linked</span>
                <strong>
                  {plot.stats.beatsLinked}/{plot.stats.beatsTotal}
                </strong>
              </div>
            </div>
          </div>

          {plot.pacing.length > 0 ? (
            <div className="panel">
              <div className="panel-head">
                <div>
                  <h2>Pacing map</h2>
                  <p>Bars show chapter length; the line shows estimated narrative tension from the prose on the page.</p>
                </div>
                <div className="chart-legend">
                  <span><i className="legend-bar" /> Words</span>
                  <span><i className="legend-line" /> Tension</span>
                </div>
              </div>
              <PacingChart pacing={plot.pacing} />
            </div>
          ) : null}

          <div className="panel">
            <div className="panel-head">
              <div>
                <h2>Editorial flags</h2>
                <p>Deterministic checks across chapter lengths, beats, threads, motivations and timeline links.</p>
              </div>
            </div>
            {plot.flags.length === 0 ? (
              <EmptyState compact icon={<CheckCircle2 size={24} />} title="No structural flags" text="No pacing, motivation or continuity concerns turned up in the deterministic checks." />
            ) : (
              <div className="flag-list">
                {plot.flags.map((f, i) => {
                  const meta = FLAG_LABELS[f.kind];
                  const Icon = f.kind === 'strength' ? CheckCircle2 : f.kind === 'opportunity' ? Lightbulb : f.kind === 'motivation' ? Users : f.kind === 'pacing' ? TrendingUp : AlertTriangle;
                  return (
                    <article key={i} className={cx('flag-card', `flag-${f.kind}`)}>
                      <span className={cx('flag-icon', `tone-${meta.tone}`)}>
                        <Icon size={17} />
                      </span>
                      <div className="flag-main">
                        <div className="flag-head">
                          <h3>{f.title}</h3>
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                        </div>
                        <p>{f.detail}</p>
                        {f.chapterId ? (
                          <button type="button" className="text-btn" onClick={() => navigate(`/project/${project.id}/write?ch=${f.chapterId}`)}>
                            Open chapter →
                          </button>
                        ) : null}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      ) : null}

      {/* ---------------- DIALOGUE ---------------- */}
      {tab === 'dialogue' ? (
        <section className="tab-panel">
          <div className="panel lab-controls">
            <div>
              <div className="field-label">Chapter to analyse</div>
              <Select value={dialogueChapterId} onChange={(e) => { setDialogueChapterId(e.target.value); setAiError(null); }} aria-label="Chapter for dialogue analysis">
                {writtenChapters.length === 0 ? <option value="">No written chapters yet</option> : null}
                {writtenChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </div>
            <div className="lab-ai-btn">
              <Button
                variant="secondary"
                icon={<Sparkles size={16} />}
                loading={aiBusy}
                disabled={!dialogueChapter}
                onClick={() => dialogueChapter && void runAiPass('dialogue', dialogueChapter)}
              >
                AI dialogue pass
              </Button>
              <span className="muted">Read-only feedback · {providerLabel}</span>
            </div>
          </div>

          {aiError ? <div className="inline-error"><AlertTriangle size={16} /><span>{aiError}</span></div> : null}
          {aiResult?.tab === 'dialogue' ? (
            <div className="panel ai-pass-card">
              <div className="panel-head">
                <div>
                  <h2>AI pass — {aiResult.chapterTitle}</h2>
                  <p>{aiResult.summary} · {aiResult.provider === 'cloud' ? aiResult.model || 'Cloud' : 'Offline engine'} (advisory only)</p>
                </div>
              </div>
              <ul className="note-list">{aiResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </div>
          ) : null}

          {!dialogueChapter || !dialogue ? (
            <EmptyState icon={<MessageCircle size={26} />} title="No prose to analyse yet" text="Write a chapter with dialogue and it will appear here." />
          ) : (
            <>
              <div className="metric-grid">
                <div className="metric-card"><span>Quoted lines</span><strong>{dialogue.lineCount}</strong><small>{formatNumber(dialogue.dialogueWords)} words of dialogue</small></div>
                <div className="metric-card"><span>Dialogue share</span><strong>{Math.round(dialogue.dialogueRatio * 100)}%</strong><small>of the chapter’s words</small></div>
                <div className="metric-card"><span>Average line</span><strong>{dialogue.avgLineWords.toFixed(1)}</strong><small>words per speech</small></div>
                <div className="metric-card"><span>Attribution</span><strong>{dialogue.saidCount} said</strong><small>{dialogue.colorfulCount} colourful · {dialogue.adverbTagCount} adverb tags</small></div>
                <div className="metric-card"><span>Unattributed</span><strong>{dialogue.unattributed}</strong><small>lines without a clear speaker</small></div>
                <div className="metric-card"><span>Long speeches</span><strong>{dialogue.longSpeeches.length}</strong><small>over 55 words</small></div>
              </div>

              <div className="lab-two-col">
                <div className="panel">
                  <div className="panel-head"><div><h2>Character voices</h2><p>Speech habits by speaker: line length, contractions, questions, exclamations.</p></div></div>
                  {dialogue.speakers.length === 0 ? (
                    <p className="muted">No quoted dialogue was detected in this chapter.</p>
                  ) : (
                    <div className="speaker-list">
                      {dialogue.speakers.map((s) => (
                        <div key={s.name} className="speaker-card">
                          <div className="speaker-head">
                            <span className="char-avatar sm" style={{ background: s.color }}>{initials(s.name)}</span>
                            <strong>{s.name}</strong>
                            <Badge tone="neutral">{s.lines} lines</Badge>
                            {!s.characterId ? <Badge tone="amber">not in story bible</Badge> : null}
                          </div>
                          <div className="speaker-stats">
                            <div><span>Avg words</span><strong>{s.avgWords.toFixed(1)}</strong></div>
                            <div><span>Contractions</span><strong>{Math.round(s.contractionPct)}%</strong></div>
                            <div><span>Questions</span><strong>{Math.round(s.questionPct)}%</strong></div>
                            <div><span>Exclamations</span><strong>{Math.round(s.exclamationPct)}%</strong></div>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
                <div className="panel">
                  <div className="panel-head"><div><h2>Emotional progression</h2><p>{dialogue.arcSummary}</p></div></div>
                  {dialogue.emotionalArc.length > 0 ? <ArcChart points={dialogue.emotionalArc} /> : <p className="muted">Not enough dialogue to chart an arc.</p>}
                  {dialogue.adverbTags.length ? (
                    <p className="muted">Adverb speech tags: {dialogue.adverbTags.map((t) => `“${t}”`).join(', ')}</p>
                  ) : null}
                  {dialogue.notes.length ? (
                    <ul className="note-list">{dialogue.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  ) : null}
                </div>
              </div>

              {dialogue.lines.length > 0 ? (
                <div className="panel">
                  <div className="panel-head"><div><h2>Line by line</h2><p>Every quoted speech in order, with attributed speaker and tag.</p></div></div>
                  <div className="dialogue-lines">
                    {dialogue.lines.map((line) => (
                      <div key={line.index} className="dialogue-line-row">
                        <span className="line-num">{String(line.index + 1).padStart(2, '0')}</span>
                        <span className="line-speaker">{line.speaker ?? 'Unattributed'}</span>
                        <span className="line-text">“{line.text}”</span>
                        <span className="line-meta">
                          {line.words}w
                          {line.adverbTag ? ` · ${line.adverbTag}` : line.tag ? ` · ${line.tag}` : ''}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              ) : null}
            </>
          )}
        </section>
      ) : null}

      {/* ---------------- DESCRIPTION ---------------- */}
      {tab === 'description' ? (
        <section className="tab-panel">
          <div className="panel lab-controls">
            <div>
              <div className="field-label">Chapter to analyse</div>
              <Select value={descChapterId} onChange={(e) => { setDescChapterId(e.target.value); setAiError(null); }} aria-label="Chapter for description analysis">
                {writtenChapters.length === 0 ? <option value="">No written chapters yet</option> : null}
                {writtenChapters.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.title}
                  </option>
                ))}
              </Select>
            </div>
            <div className="lab-ai-btn">
              <Button
                variant="secondary"
                icon={<Sparkles size={16} />}
                loading={aiBusy}
                disabled={!descChapter}
                onClick={() => descChapter && void runAiPass('description', descChapter)}
              >
                AI description pass
              </Button>
              <span className="muted">Read-only feedback · {providerLabel}</span>
            </div>
          </div>

          {aiError ? <div className="inline-error"><AlertTriangle size={16} /><span>{aiError}</span></div> : null}
          {aiResult?.tab === 'description' ? (
            <div className="panel ai-pass-card">
              <div className="panel-head">
                <div>
                  <h2>AI pass — {aiResult.chapterTitle}</h2>
                  <p>{aiResult.summary} · {aiResult.provider === 'cloud' ? aiResult.model || 'Cloud' : 'Offline engine'} (advisory only)</p>
                </div>
              </div>
              <ul className="note-list">{aiResult.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
            </div>
          ) : null}

          {!descChapter || !description ? (
            <EmptyState icon={<FlaskConical size={26} />} title="No prose to analyse yet" text="Write a chapter with description and atmosphere and it will appear here." />
          ) : (
            <>
              <div className="lab-two-col">
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h2>Sensory palette</h2>
                      <p>
                        {description.sensory.total} sensory images · {description.sensory.per100.toFixed(1)} per 100 words
                        {description.sensory.dominant ? ` · strongest: ${description.sensory.dominant}` : ''}
                      </p>
                    </div>
                  </div>
                  <div className="sense-bars">
                    {(['sight', 'sound', 'smell', 'taste', 'touch'] as const).map((sense) => (
                      <div key={sense} className="sense-row">
                        <span className="sense-name">{sense}</span>
                        <ProgressBar value={description.sensory[sense]} max={Math.max(4, ...(['sight', 'sound', 'smell', 'taste', 'touch'] as const).map((s) => description.sensory[s]))} tone={sense === 'sight' ? 'accent' : sense === 'sound' ? 'blue' : sense === 'smell' ? 'green' : sense === 'taste' ? 'amber' : 'accent'} />
                        <span className="sense-count">{description.sensory[sense]}</span>
                        <span className="sense-words">{description.keywords[sense]?.slice(0, 4).join(', ') || '—'}</span>
                      </div>
                    ))}
                  </div>
                  {description.notes.length ? (
                    <ul className="note-list">{description.notes.map((n, i) => <li key={i}>{n}</li>)}</ul>
                  ) : null}
                </div>
                <div className="panel">
                  <div className="panel-head">
                    <div>
                      <h2>What is working</h2>
                      <p>Specific, grounded strengths found in this chapter’s description.</p>
                    </div>
                  </div>
                  {description.strengths.length ? (
                    <ul className="strength-list">
                      {description.strengths.map((s, i) => (
                        <li key={i}><CheckCircle2 size={15} /><span>{s}</span></li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted">No particular strengths flagged yet — try deepening one concrete detail.</p>
                  )}
                  <p className="muted summary-line">{description.summary}</p>
                </div>
              </div>

              <div className="panel">
                <div className="panel-head">
                  <div>
                    <h2>Purple prose &amp; clutter checks</h2>
                    <p>Stock phrases, adverb load, over-written sentences, stacked adjectives, filter words and named emotions.</p>
                  </div>
                </div>
                {description.flags.length === 0 ? (
                  <EmptyState compact icon={<CheckCircle2 size={24} />} title="Clean, concrete prose" text="No clichés, adverb clusters, stacked adjectives or overlong descriptive sentences were detected." />
                ) : (
                  <div className="flag-list">
                    {description.flags.map((f, i) => (
                      <article key={i} className="flag-card flag-pacing">
                        <span className="flag-icon tone-amber"><Target size={17} /></span>
                        <div className="flag-main">
                          <div className="flag-head">
                            <h3>{f.title}</h3>
                            <Badge tone="amber">{DESC_FLAG_LABELS[f.type]}</Badge>
                          </div>
                          <p>{f.detail}</p>
                          {f.excerpt ? <blockquote className="issue-excerpt">“{f.excerpt}”</blockquote> : null}
                        </div>
                      </article>
                    ))}
                  </div>
                )}
              </div>
            </>
          )}
        </section>
      ) : null}
    </div>
  );
}

// =====================================================================
// Charts
// =====================================================================

function PacingChart({ pacing }: { pacing: { chapterId: string; title: string; words: number; tension: number }[] }) {
  const width = Math.max(620, pacing.length * 86 + 60);
  const height = 250;
  const left = 34;
  const right = 16;
  const top = 18;
  const bottom = 56;
  const plotW = width - left - right;
  const plotH = height - top - bottom;
  const maxWords = Math.max(1, ...pacing.map((p) => p.words));
  const step = plotW / pacing.length;
  const barW = Math.min(44, step * 0.55);
  const linePoints = pacing
    .map((p, i) => {
      const x = left + step * i + step / 2;
      const y = top + plotH - (Math.min(100, Math.max(0, p.tension)) / 100) * plotH;
      return `${x},${y}`;
    })
    .join(' ');
  return (
    <div className="chart-scroll">
      <svg viewBox={`0 0 ${width} ${height}`} width={width} height={height} className="pacing-chart" role="img" aria-label="Chapter length and tension chart">
        {[0, 0.25, 0.5, 0.75, 1].map((t) => (
          <g key={t}>
            <line x1={left} x2={width - right} y1={top + plotH * t} y2={top + plotH * t} className="chart-grid" />
            <text x={left - 8} y={top + plotH * t + 4} textAnchor="end" className="chart-axis">
              {formatNumber(maxWords * (1 - t))}
            </text>
          </g>
        ))}
        {pacing.map((p, i) => {
          const h = p.words > 0 ? Math.max(2, (p.words / maxWords) * plotH) : 0;
          const x = left + step * i + step / 2;
          return (
            <g key={p.chapterId}>
              <rect x={x - barW / 2} y={top + plotH - h} width={barW} height={h} rx={4} className={p.words > 0 ? 'chart-bar' : 'chart-bar empty'} />
              <text x={x} y={height - 34} textAnchor="middle" className="chart-label">
                {p.title.length > 11 ? `${p.title.slice(0, 10)}…` : p.title}
              </text>
              <text x={x} y={height - 18} textAnchor="middle" className="chart-sub">
                {p.words > 0 ? formatNumber(p.words) : 'empty'}
              </text>
            </g>
          );
        })}
        {pacing.length > 1 ? <polyline points={linePoints} className="chart-line" fill="none" /> : null}
        {pacing.map((p, i) => {
          const x = left + step * i + step / 2;
          const y = top + plotH - (Math.min(100, Math.max(0, p.tension)) / 100) * plotH;
          return <circle key={p.chapterId} cx={x} cy={y} r={4} className="chart-dot"><title>{p.title}: tension {p.tension}</title></circle>;
        })}
      </svg>
    </div>
  );
}

function ArcChart({ points }: { points: { index: number; score: number }[] }) {
  const W = 420;
  const H = 140;
  const padX = 16;
  const padY = 18;
  const step = points.length > 1 ? (W - padX * 2) / (points.length - 1) : 0;
  const yOf = (score: number) => padY + ((1 - score) / 2) * (H - padY * 2);
  const poly = points.map((p, i) => `${padX + step * i},${yOf(p.score)}`).join(' ');
  const labels = points.map((p, i) => ({ x: padX + step * i, label: arcTone(p.score) }));
  return (
    <div className="arc-chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" height={H} role="img" aria-label="Emotional tone across dialogue lines">
        <line x1={padX} x2={W - padX} y1={yOf(0)} y2={yOf(0)} className="chart-grid" />
        <text x={padX} y={yOf(0) - 5} className="chart-axis">neutral</text>
        <text x={padX} y={yOf(1) + 4} className="chart-axis">warm</text>
        <text x={padX} y={yOf(-1) - 5} className="chart-axis">hostile / distressed</text>
        {points.length > 1 ? <polyline points={poly} className="chart-line" fill="none" /> : null}
        {points.map((p, i) => (
          <circle key={p.index} cx={padX + step * i} cy={yOf(p.score)} r={4} className={p.score < -0.08 ? 'chart-dot cold' : p.score > 0.08 ? 'chart-dot warm' : 'chart-dot'} />
        ))}
      </svg>
      <div className="arc-labels">
        <span>{labels[0]?.label}</span>
        <span>{labels[Math.floor(labels.length / 2)]?.label}</span>
        <span>{labels[labels.length - 1]?.label}</span>
      </div>
    </div>
  );
}

function arcTone(score: number): string {
  if (score <= -0.35) return 'hostile / distressed';
  if (score < -0.08) return 'guarded / tense';
  if (score <= 0.08) return 'even';
  if (score < 0.35) return 'warming';
  return 'open / warm';
}
