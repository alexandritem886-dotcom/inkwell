import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AlertCircle,
  BookmarkPlus,
  Check,
  ChevronDown,
  Eye,
  MessageSquareText,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from 'lucide-react';
import {
  AI_ACTIONS,
  type AiAction,
  type AiStatus,
  type Project,
  type Settings,
  type Suggestion,
  type WorkspaceData,
} from '../types';
import { activeProvider, runAssistant } from '../ai/providers';
import { REWRITE_STYLES } from '../lib/ai/local';
import { buildStoryContext } from '../lib/ai/prompts';
import { excerpt } from '../lib/text';
import { uid } from '../lib/text';
import { DiffView } from './DiffView';
import { AssistantChat } from './AssistantChat';
import { Button, Select, Textarea, cx } from './ui';

const NOTE_ACTIONS = new Set<AiAction>(['critique', 'analyze', 'brainstorm']);

const PLACEHOLDERS: Record<AiAction, string> = {
  continue: 'Optional nudge — e.g. “end on an image that unsettles her” or “shift into Elias’s suspicion”.',
  rewrite: 'Optional direction — e.g. “let the tension sit in what is unsaid”.',
  expand: 'Optional direction — e.g. “deepen the moment she touches the lantern”.',
  shorten: 'Optional direction — e.g. “keep the final image, cut the explanation”.',
  improve: 'Optional direction — e.g. “sharper verbs, less throat-clearing”.',
  proofread: 'Optional note — e.g. “keep my comma style, fix only clear errors”.',
  critique: 'Optional focus — e.g. “is the opening hook strong enough?”.',
  analyze: 'Optional focus — e.g. “pacing in the middle third”.',
  brainstorm: 'Optional direction — e.g. “complications for the next two chapters”.',
};

const FOCUS_OPTIONS = [
  { value: '', label: 'General lens' },
  { value: 'plot', label: 'Plot & pacing' },
  { value: 'dialogue', label: 'Dialogue & voice' },
  { value: 'description', label: 'Description & atmosphere' },
  { value: 'continuity', label: 'Continuity' },
];

export interface PreparedScope {
  ok: boolean;
  error?: string;
  originalText?: string;
  baseHtml?: string;
  markerToken?: string;
}

interface Props {
  project: Project;
  data: WorkspaceData;
  chapter: { id: string; title: string } | null;
  settings: Settings;
  aiStatus: AiStatus;
  selection: { valid: boolean; text: string };
  modeAction: AiAction;
  preview: Suggestion | null;
  setPreview: (s: Suggestion | null) => void;
  prepareScope: (scope: 'selection' | 'chapter', actionLabel: string) => PreparedScope;
  onUnwrapMarker: (token: string) => void;
  onApply: (s: Suggestion) => Promise<boolean>;
  onDiscard: (s: Suggestion) => Promise<void>;
  onSaveSuggestion: (s: Suggestion) => Promise<void>;
  onSaveNote: (s: Suggestion) => Promise<void>;
  onClose?: () => void;
}

export function EditorAssistant({
  project,
  data,
  chapter,
  settings,
  aiStatus,
  selection,
  modeAction,
  preview,
  setPreview,
  prepareScope,
  onUnwrapMarker,
  onApply,
  onDiscard,
  onSaveSuggestion,
  onSaveNote,
  onClose,
}: Props) {
  const [action, setAction] = useState<AiAction>(modeAction);
  const [scopeChoice, setScopeChoice] = useState<'selection' | 'chapter' | null>(null);
  const [style, setStyle] = useState('clearer');
  const [focus, setFocus] = useState('');
  const [instruction, setInstruction] = useState('');
  const [running, setRunning] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [showDiff, setShowDiff] = useState(false);
  const [draft, setDraft] = useState('');
  const [busyApply, setBusyApply] = useState(false);
  const [tab, setTab] = useState<'assist' | 'chat'>('chat');

  const provider = activeProvider(settings, aiStatus);
  const selectedAction = AI_ACTIONS.find((a) => a.id === action) ?? AI_ACTIONS[0];
  const effectiveScope = scopeChoice ?? (selection.valid ? 'selection' : 'chapter');

  useEffect(() => {
    setAction(modeAction);
  }, [modeAction]);

  useEffect(() => {
    if (preview) {
      setDraft(preview.suggestedText);
      setShowDiff(false);
    }
  }, [preview?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // A selection that disappears cannot stay the active scope.
  useEffect(() => {
    if (!selection.valid && scopeChoice === 'selection') setScopeChoice(null);
  }, [selection.valid, scopeChoice]);

  const previewIsNote = preview?.operation === 'note';
  const previewDirty = preview ? draft !== preview.suggestedText : false;

  const diffBefore = preview?.originalText ?? '';
  const diffAfter = preview
    ? preview.operation === 'append-after'
      ? `${preview.originalText}${preview.originalText.trim() ? '\n\n' : ''}${draft}`
      : draft
    : '';

  const contextLine = useMemo(() => {
    if (!chapter) return '';
    return buildStoryContext(project, data, chapter.id);
  }, [project, data, chapter]);

  const run = async () => {
    if (running || !chapter) return;
    setErrorMsg(null);
    const scope: 'selection' | 'chapter' = scopeChoice ?? (selection.valid ? 'selection' : 'chapter');
    if (scope === 'selection' && !selection.valid) {
      setErrorMsg('Select a passage inside a single paragraph first, or switch the scope to the whole chapter.');
      return;
    }
    const prep = prepareScope(scope, selectedAction.label);
    if (!prep.ok || prep.originalText === undefined || prep.baseHtml === undefined) {
      setErrorMsg(prep.error || 'Could not prepare the text for this action.');
      return;
    }
    const text = prep.originalText;
    if (action !== 'brainstorm' && !text.trim()) {
      if (prep.markerToken) onUnwrapMarker(prep.markerToken);
      setErrorMsg(
        action === 'continue'
          ? 'There is no prose to continue yet. Write a few lines first.'
          : 'Nothing to work with. Select a passage or write something in the chapter first.',
      );
      return;
    }
    setRunning(true);
    try {
      const result = await runAssistant(
        {
          action,
          text,
          instruction: instruction.trim(),
          style: action === 'rewrite' ? style : undefined,
          focus: focus || undefined,
          context: contextLine,
          form: `${project.type}${project.genre ? ` · ${project.genre}` : ''}`,
        },
        settings,
        aiStatus,
      );
      const operation = action === 'continue' ? 'append-after' : NOTE_ACTIONS.has(action) ? 'note' : 'replace';
      if (operation !== 'note' && !result.suggestedText.trim()) {
        if (prep.markerToken) onUnwrapMarker(prep.markerToken);
        setErrorMsg('The assistant returned an empty suggestion. Nothing was changed — try again or add a little direction.');
        return;
      }
      const suggestion: Suggestion = {
        id: uid('sug'),
        projectId: project.id,
        chapterId: chapter.id,
        chapterTitle: chapter.title,
        action,
        focus: focus || undefined,
        scope,
        originalText: text,
        suggestedText: result.suggestedText,
        baseHtml: prep.baseHtml,
        markerToken: prep.markerToken,
        summary: result.summary,
        notes: result.notes,
        operation,
        provider: result.provider,
        model: result.model,
        status: 'pending',
        createdAt: Date.now(),
      };
      await onSaveSuggestion(suggestion);
      setPreview(suggestion);
      setDraft(suggestion.suggestedText);
      setShowDiff(false);
    } catch (err) {
      if (prep.markerToken) onUnwrapMarker(prep.markerToken);
      setErrorMsg(err instanceof Error ? err.message : 'The assistant could not complete this action.');
    } finally {
      setRunning(false);
    }
  };

  const buildUpdated = (): Suggestion | null => {
    if (!preview) return null;
    return { ...preview, suggestedText: draft };
  };

  const handleApply = async () => {
    const updated = buildUpdated();
    if (!updated) return;
    setBusyApply(true);
    try {
      const ok = await onApply(updated);
      if (ok) {
        setPreview(null);
        setShowDiff(false);
      }
    } finally {
      setBusyApply(false);
    }
  };

  const handleKeep = async () => {
    const updated = buildUpdated();
    if (!updated) return;
    await onSaveSuggestion(updated);
    setPreview(null);
  };

  const handleDiscard = async () => {
    const updated = buildUpdated();
    if (!updated) return;
    await onDiscard(updated);
    setPreview(null);
  };

  const handleNote = async () => {
    const updated = buildUpdated();
    if (!updated) return;
    await onSaveNote(updated);
    setPreview(null);
  };

  return (
    <aside className="assistant-panel" aria-label="AI writing assistant">
      <div className="assistant-head">
        <div>
          <div className="assistant-kicker">
            <Sparkles size={14} /> Writing assistant
          </div>
          <h3 className="assistant-title">{tab === 'chat' ? 'Talk it through' : 'Review-first help'}</h3>
        </div>
        {onClose ? (
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close assistant">
            <X size={18} />
          </button>
        ) : null}
      </div>

      <div className="assistant-tabs" role="tablist" aria-label="Assistant mode">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'chat'}
          className={cx('assistant-tab', tab === 'chat' && 'active')}
          onClick={() => setTab('chat')}
        >
          <MessageSquareText size={14} /> Chat
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'assist'}
          className={cx('assistant-tab', tab === 'assist' && 'active')}
          onClick={() => setTab('assist')}
        >
          Actions
        </button>
      </div>

      {tab === 'assist' ? (
      <div className="assistant-body">
        <div className="assistant-provider">
          <span className={cx('provider-dot', provider === 'cloud' && 'cloud')} />
          <span>
            {provider === 'cloud' ? (
              <>
                Cloud · <strong>{settings.ai.model || aiStatus.models[0] || aiStatus.provider}</strong>
              </>
            ) : (
              <>
                Offline engine · <strong>no network</strong>
              </>
            )}
          </span>
          <Link to="/settings" className="assistant-provider-link">
            setup
          </Link>
        </div>
        {settings.ai.provider === 'cloud' && provider === 'local' ? (
          <p className="assistant-hint-note">
            Cloud AI is selected but this server has no provider configured, so the offline engine is being used.
          </p>
        ) : null}

        <div className="assistant-section">
          <div className="field-label">Action</div>
          <div className="action-grid">
            {AI_ACTIONS.map((a) => (
              <button
                key={a.id}
                type="button"
                className={cx('action-btn', action === a.id && 'active')}
                onClick={() => {
                  setAction(a.id);
                  setErrorMsg(null);
                }}
                title={a.hint}
              >
                {a.label}
              </button>
            ))}
          </div>
          <p className="action-hint">{selectedAction.hint}.</p>
        </div>

        <div className="assistant-section">
          <div className="field-label">Scope</div>
          <div className="scope-toggle">
            <button
              type="button"
              className={cx('scope-btn', effectiveScope === 'selection' && 'active')}
              disabled={!selection.valid}
              onClick={() => setScopeChoice('selection')}
              title={selection.valid ? 'Work only on the selected passage' : 'Select text inside one paragraph first'}
            >
              Selection
            </button>
            <button
              type="button"
              className={cx('scope-btn', effectiveScope === 'chapter' && 'active')}
              onClick={() => setScopeChoice('chapter')}
            >
              Whole chapter
            </button>
          </div>
          <p className="assistant-hint-note">
            {effectiveScope === 'selection' && selection.valid
              ? `“${excerpt(selection.text, 110)}”`
              : selection.valid
                ? 'A passage is selected. Choose Selection to work on just that.'
                : 'Select text inside one paragraph to edit only a passage; otherwise the whole chapter is used.'}
          </p>
        </div>

        {action === 'rewrite' ? (
          <div className="assistant-section">
            <div className="field-label">Rewrite style</div>
            <Select value={style} onChange={(e) => setStyle(e.target.value)} aria-label="Rewrite style">
              {REWRITE_STYLES.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          </div>
        ) : null}

        <div className="assistant-section">
          <div className="field-label">Editorial lens</div>
          <Select value={focus} onChange={(e) => setFocus(e.target.value)} aria-label="Editorial focus">
            {FOCUS_OPTIONS.map((f) => (
              <option key={f.value} value={f.value}>
                {f.label}
              </option>
            ))}
          </Select>
        </div>

        <div className="assistant-section">
          <div className="field-label">Direction for this pass</div>
          <Textarea
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder={PLACEHOLDERS[action]}
          />
        </div>

        {errorMsg ? (
          <div className="inline-error" role="alert">
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        ) : null}

        <Button
          variant="primary"
          className="btn-block"
          icon={<Wand2 size={16} />}
          loading={running}
          disabled={!chapter}
          onClick={() => void run()}
        >
          {running ? 'Working…' : `Run ${selectedAction.label.toLowerCase()}`}
        </Button>
        <p className="assistant-disclaimer">
          Nothing is rewritten automatically. Every result opens as an editable preview, and a snapshot of the chapter is saved before
          the action runs.
        </p>

        {preview ? (
          <div className="suggestion-preview" aria-live="polite">
            <div className="preview-head">
              <div>
                <div className="preview-action">
                  {AI_ACTIONS.find((a) => a.id === preview.action)?.label ?? preview.action}
                  <span className="preview-chip">{preview.scope === 'selection' ? 'Selected passage' : 'Whole chapter'}</span>
                  <span className="preview-chip">{preview.provider === 'cloud' ? preview.model || 'Cloud' : 'Offline'}</span>
                </div>
                <p className="preview-summary">{preview.summary}</p>
              </div>
              <button type="button" className="icon-btn" onClick={() => setPreview(null)} aria-label="Hide preview (stays in review queue)">
                <ChevronDown size={18} />
              </button>
            </div>

            {preview.notes.length ? (
              <div className="preview-notes">
                <div className="field-label">{previewIsNote ? 'Feedback' : 'Editor’s notes'}</div>
                <ul>
                  {preview.notes.map((note, i) => (
                    <li key={i}>{note}</li>
                  ))}
                </ul>
              </div>
            ) : null}

            {!previewIsNote ? (
              <>
                <div className="preview-field-head">
                  <span className="field-label">
                    {preview.operation === 'append-after' ? 'Proposed continuation' : 'Proposed text'} — editable
                  </span>
                  <button type="button" className="text-btn" onClick={() => setShowDiff((v) => !v)}>
                    <Eye size={14} /> {showDiff ? 'Edit suggestion' : 'Show changes'}
                  </button>
                </div>
                {showDiff ? (
                  <DiffView before={diffBefore} after={diffAfter} />
                ) : (
                  <Textarea
                    className="suggestion-textarea"
                    rows={Math.min(14, Math.max(5, Math.ceil(draft.length / 48)))}
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                )}
                {previewDirty ? <p className="assistant-hint-note">Your edits to this suggestion will be applied instead of the original output.</p> : null}
                <div className="preview-actions">
                  <Button variant="primary" icon={<Check size={16} />} loading={busyApply} onClick={() => void handleApply()}>
                    Apply to manuscript
                  </Button>
                  <Button variant="secondary" onClick={() => void handleKeep()}>
                    {previewDirty ? 'Save edits, keep for later' : 'Keep for later'}
                  </Button>
                  <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => void handleDiscard()}>
                    Discard
                  </Button>
                </div>
              </>
            ) : (
              <div className="preview-actions">
                <Button variant="primary" icon={<BookmarkPlus size={16} />} onClick={() => void handleNote()}>
                  Save as research note
                </Button>
                <Button variant="ghost" icon={<Trash2 size={15} />} onClick={() => void handleDiscard()}>
                  Dismiss
                </Button>
              </div>
            )}
          </div>
        ) : null}
      </div>
      ) : (
        <AssistantChat project={project} data={data} chapter={chapter} settings={settings} aiStatus={aiStatus} provider={provider} />
      )}
    </aside>
  );
}
