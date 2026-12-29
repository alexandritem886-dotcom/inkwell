import { useCallback, useEffect, useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import {
  Bold,
  BookOpen,
  Check,
  Clock,
  Download,
  Feather,
  Heading2,
  Heading3,
  History,
  Inbox,
  Italic,
  List as ListIcon,
  ListOrdered,
  Maximize2,
  Minimize2,
  Pilcrow,
  Plus,
  Quote,
  Redo2,
  RemoveFormatting,
  Save,
  Sparkles,
  Strikethrough,
  Underline,
  Undo2,
  X,
} from 'lucide-react';
import { useApp } from '../context/AppContext';
import { useWorkspace } from '../hooks/useWorkspace';
import {
  AI_ACTIONS,
  WRITING_MODES,
  type AiAction,
  type Chapter,
  type Character,
  type ResearchItem,
  type Suggestion,
  type VersionReason,
  type WorkspaceData,
  type WritingMode,
} from '../types';
import {
  MARKER_ATTR,
  countWords,
  formatNumber,
  formatRelative,
  htmlToPlainText,
  readingMinutes,
  sanitizeHtml,
  stripMarkersHtml,
  textToInlineHtml,
  todayKey,
  uid,
} from '../lib/text';
import { buildVersion, putEntity } from '../db/repository';
import { applySuggestionToHtml, wholeReplacementHtml } from '../lib/suggestions';
import { EditorAssistant, type PreparedScope } from '../components/EditorAssistant';
import { ExportDialog } from '../components/ExportDialog';
import { ReviewQueue } from '../components/ReviewQueue';
import { useToast } from '../components/Toast';
import { Button, EmptyState, Select, cx } from '../components/ui';
import type { WritingSession } from '../types';

function cleanEditorHtml(editor: HTMLElement): string {
  const raw = editor.innerHTML;
  return raw.includes(MARKER_ATTR) ? stripMarkersHtml(raw) : raw;
}

function unwrapEl(el: Element): void {
  const parent = el.parentNode;
  if (!parent) return;
  while (el.firstChild) parent.insertBefore(el.firstChild, el);
  parent.removeChild(el);
}

function sameBlock(range: Range, editor: HTMLElement): boolean {
  const blockOf = (node: Node): Node => {
    let el: Element | null = node.nodeType === Node.TEXT_NODE ? node.parentElement : (node as Element);
    if (el && el.nodeType !== Node.ELEMENT_NODE) el = el.parentElement;
    const block = el?.closest('p,h2,h3,blockquote,li') ?? null;
    return block && editor.contains(block) ? block : editor;
  };
  return blockOf(range.startContainer) === blockOf(range.endContainer);
}

function actionLabel(action: AiAction): string {
  return AI_ACTIONS.find((a) => a.id === action)?.label ?? action;
}

export default function EditorPage() {
  const { projectId } = useParams();
  const [searchParams, setSearchParams] = useSearchParams();
  const { projects, settings, aiStatus, updateProject } = useApp();
  const project = projects.find((p) => p.id === projectId);
  const { data, loading, save } = useWorkspace(projectId);
  const { success, error: toastError, info: toastInfo } = useToast();

  const editorRef = useRef<HTMLDivElement>(null);
  const chapterRef = useRef<Chapter | null>(null);
  const chaptersRef = useRef<Chapter[]>([]);
  const versionsRef = useRef(data?.versions ?? []);
  const loadedIdRef = useRef<string | null>(null);
  const dirtyRef = useRef(false);
  const saveTimerRef = useRef<number | null>(null);
  const lastSavedWordsRef = useRef(0);
  const lastSavedHtmlRef = useRef('');
  const lastCheckpointRef = useRef(0);
  const sessionRef = useRef<WritingSession | null>(null);
  const lastActivityRef = useRef(0);
  const rangeRef = useRef<Range | null>(null);
  const titleDraftRef = useRef('');
  const flushSaveRef = useRef<() => Promise<Chapter | null>>(async () => null);
  const flushSessionRef = useRef<() => void>(() => undefined);

  const [activeChapterId, setActiveChapterId] = useState<string | null>(null);
  const [titleDraft, setTitleDraft] = useState('');
  const [wordCount, setWordCount] = useState(0);
  const [savedState, setSavedState] = useState<'saved' | 'dirty' | 'saving' | 'error'>('saved');
  const [lastSavedAt, setLastSavedAt] = useState<number | null>(null);
  const [railOpen, setRailOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1000);
  const [assistantOpen, setAssistantOpen] = useState(() => typeof window !== 'undefined' && window.innerWidth >= 1180);
  const [focusMode, setFocusMode] = useState(false);
  const [preview, setPreview] = useState<Suggestion | null>(null);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [exportOpen, setExportOpen] = useState(false);
  const [selection, setSelection] = useState<{ valid: boolean; text: string }>({ valid: false, text: '' });
  const [online, setOnline] = useState(typeof navigator === 'undefined' ? true : navigator.onLine);
  const [creating, setCreating] = useState(false);

  const activeChapter = useMemo(
    () => data?.chapters.find((c) => c.id === activeChapterId) ?? null,
    [data?.chapters, activeChapterId],
  );
  const activeChapterRef = useRef<Chapter | null>(null);
  activeChapterRef.current = activeChapter;
  chapterRef.current = activeChapter;
  chaptersRef.current = data?.chapters ?? [];
  versionsRef.current = data?.versions ?? [];

  const currentModeDef = WRITING_MODES.find((m) => m.id === project?.currentMode) ?? WRITING_MODES[0];
  const pendingSuggestions = useMemo(() => (data?.suggestions ?? []).filter((s) => s.status === 'pending'), [data?.suggestions]);

  // ---------- session tracking ----------
  const ensureSession = useCallback(() => {
    if (!sessionRef.current && projectId) {
      sessionRef.current = {
        id: uid('ses'),
        projectId,
        chapterId: loadedIdRef.current,
        startedAt: Date.now(),
        endedAt: null,
        seconds: 0,
        wordsWritten: 0,
        date: todayKey(),
      };
    }
  }, [projectId]);

  const flushSession = useCallback(() => {
    const s = sessionRef.current;
    if (!s || (s.seconds <= 0 && s.wordsWritten <= 0)) return;
    const snapshot: WritingSession = { ...s, endedAt: Date.now() };
    sessionRef.current = snapshot;
    void putEntity('sessions', snapshot).catch(() => undefined);
  }, []);
  flushSessionRef.current = flushSession;

  useEffect(() => {
    const tick = window.setInterval(() => {
      const s = sessionRef.current;
      if (!s) return;
      if (document.visibilityState === 'visible' && Date.now() - lastActivityRef.current < 60000) {
        s.seconds += 1;
      }
    }, 1000);
    const flushTimer = window.setInterval(() => {
      if (sessionRef.current) flushSessionRef.current();
    }, 15000);
    return () => {
      window.clearInterval(tick);
      window.clearInterval(flushTimer);
      flushSessionRef.current();
    };
  }, []);

  // ---------- versions ----------
  const ensureVersion = useCallback(
    async (chapter: Chapter, html: string, label: string, reason: VersionReason) => {
      const clean = stripMarkersHtml(html);
      if (!clean.trim()) return;
      const latest = versionsRef.current.find((v) => v.chapterId === chapter.id);
      if (latest && latest.content === clean) return;
      try {
        const v = buildVersion({
          projectId: chapter.projectId,
          chapterId: chapter.id,
          chapterTitle: chapter.title,
          content: clean,
          label,
          reason,
        });
        await save('versions', v);
        versionsRef.current = [v, ...versionsRef.current];
      } catch (err) {
        console.warn('Could not save version snapshot', err);
      }
    },
    [save],
  );

  // ---------- autosave ----------
  const flushSave = useCallback(async (): Promise<Chapter | null> => {
    const ch = chapterRef.current;
    const editor = editorRef.current;
    if (!ch || !editor || !dirtyRef.current) return null;
    dirtyRef.current = false;
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
      saveTimerRef.current = null;
    }
    const now = Date.now();
    const raw = editor.innerHTML;
    const clean = raw.includes(MARKER_ATTR) ? stripMarkersHtml(raw) : raw;
    const words = countWords(htmlToPlainText(clean));
    const today = todayKey();
    const next: Chapter = {
      ...ch,
      content: clean,
      updatedAt: now,
      status: ch.status === 'outline' && words > 0 ? 'drafting' : ch.status,
    };
    setSavedState('saving');
    try {
      await save('chapters', next);
      const delta = words - lastSavedWordsRef.current;
      lastSavedWordsRef.current = words;
      lastSavedHtmlRef.current = clean;
      if (projectId) {
        await updateProject(projectId, (p) => ({
          ...p,
          updatedAt: now,
          dailyWords: {
            ...p.dailyWords,
            [today]: (p.dailyWords[today] ?? 0) + Math.max(0, delta),
          },
        }));
      }
      if (delta > 0 && sessionRef.current) {
        sessionRef.current = { ...sessionRef.current, wordsWritten: sessionRef.current.wordsWritten + delta };
      }
      const sinceCheckpoint = now - lastCheckpointRef.current;
      const latest = versionsRef.current.find((v) => v.chapterId === next.id);
      if (sinceCheckpoint >= 10 * 60 * 1000 && clean.trim() && latest?.content !== clean) {
        const v = buildVersion({
          projectId: next.projectId,
          chapterId: next.id,
          chapterTitle: next.title,
          content: clean,
          label: 'Autosave checkpoint',
          reason: 'autosave',
        });
        await save('versions', v);
        versionsRef.current = [v, ...versionsRef.current];
        lastCheckpointRef.current = now;
      }
      setSavedState('saved');
      setLastSavedAt(now);
      return next;
    } catch (err) {
      console.error('Autosave failed', err);
      dirtyRef.current = true;
      setSavedState('error');
      return null;
    }
  }, [projectId, save, updateProject]);
  flushSaveRef.current = flushSave;

  // ---------- load chapters into the editor ----------
  useEffect(() => {
    if (!data) return;
    const requested = searchParams.get('ch');
    if (requested) {
      if (data.chapters.some((c) => c.id === requested) && requested !== activeChapterId) {
        setActiveChapterId(requested);
      }
      setSearchParams({}, { replace: true });
      return;
    }
    if (activeChapterId && data.chapters.some((c) => c.id === activeChapterId)) return;
    const first = data.chapters.find((c) => c.content.trim()) ?? data.chapters[0];
    setActiveChapterId(first ? first.id : null);
  }, [data, activeChapterId, searchParams, setSearchParams]);

  useEffect(() => {
    if (loading || !data) return;
    const ch = activeChapterId ? data.chapters.find((c) => c.id === activeChapterId) : null;
    if (!ch || loadedIdRef.current === ch.id) return;
    const editor = editorRef.current;
    loadedIdRef.current = ch.id;
    if (editor) editor.innerHTML = ch.content || '';
    setTitleDraft(ch.title);
    titleDraftRef.current = ch.title;
    const words = countWords(htmlToPlainText(ch.content));
    lastSavedWordsRef.current = words;
    lastSavedHtmlRef.current = ch.content || '';
    dirtyRef.current = false;
    setWordCount(words);
    setSavedState('saved');
    setLastSavedAt(Date.now());
    const latestVersion = (data.versions ?? []).find((v) => v.chapterId === ch.id);
    lastCheckpointRef.current = latestVersion?.createdAt ?? Date.now();
    rangeRef.current = null;
    setSelection({ valid: false, text: '' });
    setPreview(null);
  }, [activeChapterId, data, loading]);

  // ---------- global listeners ----------
  useEffect(() => {
    const onHide = () => {
      void flushSaveRef.current();
      flushSessionRef.current();
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') onHide();
    };
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('pagehide', onHide);
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('pagehide', onHide);
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  useEffect(() => {
    return () => {
      if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
      void flushSaveRef.current();
      flushSessionRef.current();
    };
  }, []);

  useEffect(() => {
    if (focusMode) document.documentElement.dataset.focus = 'on';
    else delete document.documentElement.dataset.focus;
    return () => {
      delete document.documentElement.dataset.focus;
    };
  }, [focusMode]);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
        e.preventDefault();
        void flushSaveRef.current().then((saved) => {
          if (saved) success('Draft saved locally.');
        });
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [success]);

  // ---------- selection tracking ----------
  const captureSelection = useCallback(() => {
    const editor = editorRef.current;
    const sel = window.getSelection();
    if (!editor || !sel || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    if (!editor.contains(range.startContainer) || !editor.contains(range.endContainer)) return;
    if (range.collapsed) {
      rangeRef.current = null;
      setSelection((prev) => (prev.valid || prev.text ? { valid: false, text: '' } : prev));
      return;
    }
    const text = range.toString();
    const valid = text.trim().length > 0 && sameBlock(range, editor);
    rangeRef.current = valid ? range.cloneRange() : null;
    setSelection((prev) => (prev.valid === valid && prev.text === text ? prev : { valid, text }));
  }, []);

  useEffect(() => {
    document.addEventListener('selectionchange', captureSelection);
    return () => document.removeEventListener('selectionchange', captureSelection);
  }, [captureSelection]);

  // ---------- editing ----------
  const handleInput = useCallback(() => {
    const editor = editorRef.current;
    if (!editor) return;
    lastActivityRef.current = Date.now();
    ensureSession();
    setWordCount(countWords(editor.innerText || ''));
    dirtyRef.current = true;
    setSavedState('dirty');
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current);
    saveTimerRef.current = window.setTimeout(() => {
      void flushSaveRef.current();
    }, 900);
    captureSelection();
  }, [captureSelection, ensureSession]);

  const handlePaste = useCallback((e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    const text = e.clipboardData.getData('text/plain');
    if (text) document.execCommand('insertText', false, text);
  }, []);

  const exec = useCallback((command: string, value?: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor.focus();
    document.execCommand(command, false, value);
    handleInput();
  }, [handleInput]);

  const handleTitleChange = (value: string) => {
    setTitleDraft(value);
    titleDraftRef.current = value;
  };

  const commitTitle = useCallback(async () => {
    const ch = chapterRef.current;
    if (!ch) return;
    const title = titleDraftRef.current.trim() || 'Untitled';
    if (title === ch.title) return;
    const saved = await flushSaveRef.current();
    const base = saved ?? chapterRef.current;
    if (!base) return;
    await save('chapters', { ...base, title, updatedAt: Date.now() });
  }, [save]);

  const switchChapter = useCallback(
    async (id: string) => {
      if (id === activeChapterId) return;
      await commitTitle();
      await flushSaveRef.current();
      flushSessionRef.current();
      sessionRef.current = null;
      setActiveChapterId(id);
    },
    [activeChapterId, commitTitle],
  );

  const addChapter = async (kind: 'chapter' | 'scene') => {
    if (!projectId || !data || creating) return;
    setCreating(true);
    try {
      await commitTitle();
      await flushSaveRef.current();
      const existing = data.chapters.filter((c) => c.kind === kind).length;
      const order = data.chapters.reduce((max, c) => Math.max(max, c.order), -1) + 1;
      const now = Date.now();
      const ch: Chapter = {
        id: uid('chp'),
        projectId,
        folderId: null,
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
      flushSessionRef.current();
      sessionRef.current = null;
      setActiveChapterId(ch.id);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not create the chapter.');
    } finally {
      setCreating(false);
    }
  };

  const takeSnapshot = async () => {
    const ch = chapterRef.current;
    const editor = editorRef.current;
    if (!ch || !editor) return;
    const clean = cleanEditorHtml(editor);
    if (!clean.trim()) {
      toastInfo('Nothing to snapshot yet — write something first.');
      return;
    }
    const latest = versionsRef.current.find((v) => v.chapterId === ch.id);
    if (latest?.content === clean) {
      toastInfo('This exact text is already your latest snapshot.');
      return;
    }
    const v = buildVersion({
      projectId: ch.projectId,
      chapterId: ch.id,
      chapterTitle: titleDraftRef.current.trim() || ch.title,
      content: clean,
      label: 'Manual snapshot',
      reason: 'manual',
    });
    await save('versions', v);
    versionsRef.current = [v, ...versionsRef.current];
    success('Snapshot saved to Revision History.');
  };

  // ---------- suggestions ----------
  const prepareScope = useCallback(
    (scope: 'selection' | 'chapter', label: string): PreparedScope => {
      const editor = editorRef.current;
      const ch = chapterRef.current;
      if (!editor || !ch) return { ok: false, error: 'No chapter is open.' };
      const preHtml = cleanEditorHtml(editor);
      const snapshotBase = ch;
      void ensureVersion(snapshotBase, preHtml, `Before AI: ${label}`, 'pre-ai');

      if (scope === 'chapter') {
        return { ok: true, originalText: htmlToPlainText(preHtml), baseHtml: preHtml };
      }
      const range = rangeRef.current;
      if (!range || range.collapsed || !editor.contains(range.startContainer) || !editor.contains(range.endContainer)) {
        return { ok: false, error: 'Select a passage inside one paragraph first, or use the whole chapter.' };
      }
      if (!sameBlock(range, editor)) {
        return { ok: false, error: 'That selection crosses paragraphs. Select text within one paragraph or use the whole chapter.' };
      }
      const token = uid('sel');
      const span = document.createElement('span');
      span.setAttribute(MARKER_ATTR, token);
      try {
        range.surroundContents(span);
      } catch {
        try {
          span.appendChild(range.extractContents());
          range.insertNode(span);
        } catch {
          return { ok: false, error: 'Could not isolate that selection. Try selecting the passage again.' };
        }
      }
      const originalText = (span.innerText || span.textContent || '').replace(/\u00a0/g, ' ').trim();
      const baseHtml = editor.innerHTML;
      rangeRef.current = null;
      setSelection({ valid: false, text: '' });
      return { ok: true, originalText, baseHtml, markerToken: token };
    },
    [ensureVersion],
  );

  const unwrapMarker = useCallback((token: string) => {
    const editor = editorRef.current;
    if (!editor) return;
    editor
      .querySelectorAll(`[${MARKER_ATTR}]`)
      .forEach((el) => {
        if (el.getAttribute(MARKER_ATTR) === token) unwrapEl(el);
      });
  }, []);

  const saveSuggestion = useCallback(
    async (s: Suggestion) => {
      await save('suggestions', s);
    },
    [save],
  );

  const applySuggestion = useCallback(
    async (s: Suggestion): Promise<boolean> => {
      if (s.operation === 'note') {
        toastInfo('This is advisory feedback and does not change the manuscript.');
        return false;
      }
      const editor = editorRef.current;
      const ch = chapterRef.current;
      const label = actionLabel(s.action);

      const markApplied = async () => {
        const next: Suggestion = { ...s, status: 'applied', appliedAt: Date.now() };
        await save('suggestions', next);
      };

      try {
        if (editor && ch && s.chapterId === ch.id) {
          if (s.markerToken) {
            const span = Array.from(editor.querySelectorAll(`[${MARKER_ATTR}]`)).find(
              (el) => el.getAttribute(MARKER_ATTR) === s.markerToken,
            );
            if (!span) {
              toastError('The selected passage is no longer marked in the editor. Re-run the action on the current text.');
              return false;
            }
            await ensureVersion(ch, editor.innerHTML, `Before applying ${label}`, 'pre-ai');
            const original = s.originalText.trim();
            span.innerHTML =
              s.operation === 'append-after'
                ? `${original ? `${textToInlineHtml(original)}<br><br>` : ''}${textToInlineHtml(s.suggestedText)}`
                : textToInlineHtml(s.suggestedText);
            unwrapEl(span);
            editor.innerHTML = sanitizeHtml(editor.innerHTML);
            dirtyRef.current = true;
            setSavedState('dirty');
            setWordCount(countWords(editor.innerText || ''));
            await markApplied();
            await flushSave();
            success('Suggestion applied. The previous text is saved in Revision History.');
            return true;
          }
          const currentClean = cleanEditorHtml(editor);
          if (currentClean !== s.baseHtml) {
            toastError('This chapter has changed since the suggestion was created. Re-run the action so it reflects your latest draft.');
            return false;
          }
          await ensureVersion(ch, currentClean, `Before applying ${label}`, 'pre-ai');
          editor.innerHTML = wholeReplacementHtml(s);
          dirtyRef.current = true;
          setSavedState('dirty');
          setWordCount(countWords(editor.innerText || ''));
          await markApplied();
          await flushSave();
          success('Suggestion applied. The previous text is saved in Revision History.');
          return true;
        }

        const target = chaptersRef.current.find((c) => c.id === s.chapterId);
        if (!target) {
          toastError('The chapter for this suggestion no longer exists.');
          return false;
        }
        const result = applySuggestionToHtml(target.content, s);
        if (!result.ok || result.html === undefined) {
          toastError(result.error || 'Could not apply this suggestion.');
          return false;
        }
        if (target.content.trim()) {
          await ensureVersion(target, target.content, `Before applying ${label}`, 'pre-ai');
        }
        const updated: Chapter = {
          ...target,
          content: result.html,
          updatedAt: Date.now(),
          status: target.status === 'outline' && result.html.trim() ? 'drafting' : target.status,
        };
        await save('chapters', updated);
        await markApplied();
        success(`Suggestion applied to “${target.title}”.`);
        return true;
      } catch (err) {
        toastError(err instanceof Error ? err.message : 'Could not apply the suggestion.');
        return false;
      }
    },
    [ensureVersion, flushSave, save, success, toastError, toastInfo],
  );

  const discardSuggestion = useCallback(
    async (s: Suggestion) => {
      if (s.markerToken) unwrapMarker(s.markerToken);
      await save('suggestions', { ...s, status: 'dismissed' });
      toastInfo('Suggestion discarded. Your manuscript is unchanged.');
    },
    [save, toastInfo, unwrapMarker],
  );

  const saveNoteFromSuggestion = useCallback(
    async (s: Suggestion) => {
      const now = Date.now();
      const item: ResearchItem = {
        id: uid('res'),
        projectId: s.projectId,
        title: `${actionLabel(s.action)} — ${s.chapterTitle}`,
        type: 'note',
        content: [s.summary, '', ...s.notes.map((n) => `• ${n}`)].join('\n').trim(),
        sourceUrl: '',
        tags: ['editor-feedback', s.action],
        pinned: false,
        chapterId: s.chapterId,
        createdAt: now,
        updatedAt: now,
      };
      await save('research', item);
      await save('suggestions', { ...s, status: 'dismissed' });
      success('Feedback saved to Research notes.');
    },
    [save, success],
  );

  // ---------- render helpers ----------
  const projectChapters = data?.chapters ?? [];
  const railFolders = data?.folders ?? [];
  const hasChapters = projectChapters.length > 0;

  if (!project) {
    return (
      <div className="full-center">
        <div className="spinner-ring" />
      </div>
    );
  }

  if (loading || !data) {
    return (
      <div className="full-center">
        <div className="spinner-ring" />
      </div>
    );
  }

  if (!hasChapters) {
    return (
      <div className="editor-page editor-empty-page">
        <EmptyState
          icon={<Feather size={26} />}
          title="A blank page, waiting"
          text="Create your first chapter or scene and begin writing."
          action={
            <Button variant="primary" icon={<Plus size={16} />} loading={creating} onClick={() => void addChapter('chapter')}>
              Create first chapter
            </Button>
          }
        />
      </div>
    );
  }

  const groupChapters = (folderId: string | null) =>
    projectChapters.filter((c) => (c.folderId ?? null) === folderId).sort((a, b) => a.order - b.order);

  const ungrouped = groupChapters(null);
  const liveWordsFor = (c: Chapter) => (c.id === activeChapterId ? wordCount : countWords(htmlToPlainText(c.content)));

  const savedLabel =
    savedState === 'saved'
      ? lastSavedAt
        ? `Saved ${formatRelative(lastSavedAt)}`
        : 'Saved locally'
      : savedState === 'dirty'
        ? 'Unsaved changes…'
        : savedState === 'saving'
          ? 'Saving…'
          : 'Save failed — retry';

  return (
    <div
      className={cx(
        'editor-page',
        focusMode && 'is-focus',
        !railOpen && 'rail-collapsed',
        !assistantOpen && 'assistant-closed',
      )}
    >
      <div className="editor-topbar">
        <div className="editor-topbar-left">
          <button
            type="button"
            className="icon-btn"
            onClick={() => setRailOpen((v) => !v)}
            aria-label={railOpen ? 'Hide chapter list' : 'Show chapter list'}
            title={railOpen ? 'Hide chapters' : 'Show chapters'}
          >
            <BookOpen size={18} />
          </button>
          <input
            className="chapter-title-input"
            value={titleDraft}
            onChange={(e) => handleTitleChange(e.target.value)}
            onBlur={() => void commitTitle()}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                (e.target as HTMLInputElement).blur();
              }
            }}
            aria-label="Chapter title"
            placeholder="Chapter title"
          />
        </div>
        <div className="editor-topbar-right">
          {!online ? <span className="chip chip-offline">Offline · local only</span> : null}
          <span className={cx('save-state', `save-${savedState}`)} title={lastSavedAt ? new Date(lastSavedAt).toLocaleString() : undefined}>
            {savedState === 'saved' ? <Check size={14} /> : savedState === 'error' ? <X size={14} /> : <Clock size={14} />}
            {savedLabel}
          </span>
          <Button variant="ghost" size="sm" icon={<Save size={15} />} onClick={() => void takeSnapshot()}>
            <span className="hide-sm">Snapshot</span>
          </Button>
          <Button variant="ghost" size="sm" icon={<Download size={15} />} onClick={() => setExportOpen(true)}>
            <span className="hide-sm">Export</span>
          </Button>
          <Button variant="ghost" size="sm" icon={<Inbox size={15} />} onClick={() => setReviewOpen(true)} aria-label="Open review queue">
            <span className="hide-sm">Review</span>
            {pendingSuggestions.length > 0 ? <span className="count-pill">{pendingSuggestions.length}</span> : null}
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={focusMode ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
            onClick={() => setFocusMode((v) => !v)}
            aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
          >
            <span className="hide-sm">{focusMode ? 'Exit focus' : 'Focus'}</span>
          </Button>
          <Button
            variant={assistantOpen ? 'secondary' : 'ghost'}
            size="sm"
            icon={<Sparkles size={15} />}
            onClick={() => setAssistantOpen((v) => !v)}
          >
            <span className="hide-sm">Assistant</span>
          </Button>
        </div>
      </div>

      <div className="editor-modebar">
        <div className="mode-select-wrap">
          <span className="mode-label">Mode</span>
          <Select
            value={project.currentMode}
            onChange={(e) => void updateProject(project.id, { currentMode: e.target.value as WritingMode })}
            aria-label="Writing mode"
          >
            {WRITING_MODES.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </Select>
        </div>
        <p className="mode-tip">{currentModeDef.tip}</p>
        <span className="editor-count">
          {formatNumber(wordCount)} {wordCount === 1 ? 'word' : 'words'} · {readingMinutes(wordCount)} min read
        </span>
      </div>

      <div className="editor-body">
        <aside className="chapter-rail" aria-label="Chapters">
          <div className="rail-head">
            <strong>Chapters & scenes</strong>
            <button type="button" className="icon-btn" onClick={() => setRailOpen(false)} aria-label="Collapse chapter list">
              <X size={16} />
            </button>
          </div>
          <div className="rail-list">
            {railFolders.map((folder) => {
              const items = groupChapters(folder.id);
              return (
                <div key={folder.id} className="rail-group">
                  <div className="rail-folder">
                    <span className="folder-dot" style={{ background: folder.color }} />
                    {folder.title}
                  </div>
                  {items.map((c) => (
                    <ChapterRow key={c.id} ch={c} active={c.id === activeChapterId} words={liveWordsFor(c)} onClick={() => void switchChapter(c.id)} />
                  ))}
                  {items.length === 0 ? <p className="rail-empty">Empty folder</p> : null}
                </div>
              );
            })}
            {ungrouped.map((c) => (
              <ChapterRow key={c.id} ch={c} active={c.id === activeChapterId} words={liveWordsFor(c)} onClick={() => void switchChapter(c.id)} />
            ))}
          </div>
          <div className="rail-foot">
            <div className="rail-add">
              <Button variant="secondary" size="sm" icon={<Plus size={14} />} loading={creating} onClick={() => void addChapter('chapter')}>
                Chapter
              </Button>
              <Button variant="secondary" size="sm" icon={<Plus size={14} />} loading={creating} onClick={() => void addChapter('scene')}>
                Scene
              </Button>
            </div>
            <Link to={`/project/${project.id}/chapters`} className="rail-link">
              Organise chapters →
            </Link>
          </div>
        </aside>

        <div className="editor-stage">
          <div className="format-bar" role="toolbar" aria-label="Text formatting">
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('bold'); }} title="Bold (Ctrl+B)" aria-label="Bold"><Bold size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('italic'); }} title="Italic (Ctrl+I)" aria-label="Italic"><Italic size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('underline'); }} title="Underline (Ctrl+U)" aria-label="Underline"><Underline size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('strikeThrough'); }} title="Strikethrough" aria-label="Strikethrough"><Strikethrough size={16} /></button>
            <span className="fmt-sep" />
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', '<h2>'); }} title="Heading 2" aria-label="Heading 2"><Heading2 size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', '<h3>'); }} title="Heading 3" aria-label="Heading 3"><Heading3 size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', '<blockquote>'); }} title="Block quote" aria-label="Block quote"><Quote size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('formatBlock', '<p>'); }} title="Body paragraph" aria-label="Body paragraph"><Pilcrow size={16} /></button>
            <span className="fmt-sep" />
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('insertUnorderedList'); }} title="Bulleted list" aria-label="Bulleted list"><ListIcon size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('insertOrderedList'); }} title="Numbered list" aria-label="Numbered list"><ListOrdered size={16} /></button>
            <span className="fmt-sep" />
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('removeFormat'); }} title="Clear formatting" aria-label="Clear formatting"><RemoveFormatting size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('undo'); }} title="Undo" aria-label="Undo"><Undo2 size={16} /></button>
            <button type="button" className="fmt-btn" onMouseDown={(e) => { e.preventDefault(); exec('redo'); }} title="Redo" aria-label="Redo"><Redo2 size={16} /></button>
          </div>

          <div className="editor-scroll">
            <div className="editor-paper">
              <div className="editor-paper-head">
                <span className="kicker">
                  {activeChapter?.kind === 'scene' ? 'Scene' : 'Chapter'} · {activeChapter?.status ?? 'outline'}
                </span>
                {activeChapter?.summary ? <span className="editor-paper-summary">{activeChapter.summary}</span> : null}
              </div>
              <div
                ref={editorRef}
                className={cx(
                  'editor-prose',
                  settings.editorFont === 'sans' ? 'font-sans' : 'font-serif',
                  `width-${settings.editorWidth}`,
                )}
                style={{ fontSize: settings.editorFontSize, lineHeight: settings.editorLineHeight }}
                contentEditable
                suppressContentEditableWarning
                spellCheck
                role="textbox"
                aria-multiline="true"
                aria-label={`${activeChapter?.title ?? 'Chapter'} text`}
                data-placeholder="Begin here…"
                onInput={handleInput}
                onPaste={handlePaste}
                onKeyUp={captureSelection}
                onMouseUp={captureSelection}
                onTouchEnd={captureSelection}
              />
            </div>
          </div>
        </div>

        {assistantOpen ? (
          <EditorAssistant
            key={project.currentMode}
            project={project}
            data={data}
            chapter={activeChapter ? { id: activeChapter.id, title: titleDraft || activeChapter.title } : null}
            settings={settings}
            aiStatus={aiStatus}
            selection={selection}
            modeAction={currentModeDef.defaultAction}
            preview={preview}
            setPreview={setPreview}
            prepareScope={prepareScope}
            onUnwrapMarker={unwrapMarker}
            onApply={applySuggestion}
            onDiscard={discardSuggestion}
            onSaveSuggestion={saveSuggestion}
            onSaveNote={saveNoteFromSuggestion}
            onClose={() => setAssistantOpen(false)}
          />
        ) : null}
      </div>

      <ExportDialog
        open={exportOpen}
        onClose={() => setExportOpen(false)}
        project={project}
        chapters={projectChapters}
        currentChapterId={activeChapterId ?? undefined}
      />
      <ReviewQueue
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        suggestions={data.suggestions}
        chapters={projectChapters}
        activeChapterId={activeChapterId}
        onApply={applySuggestion}
        onDiscard={discardSuggestion}
      />
    </div>
  );
}

function ChapterRow({
  ch,
  active,
  words,
  onClick,
}: {
  ch: Chapter;
  active: boolean;
  words: number;
  onClick: () => void;
}) {
  return (
    <button type="button" className={cx('rail-item', active && 'active')} onClick={onClick}>
      <span className={cx('rail-kind', ch.kind === 'scene' && 'scene')}>{ch.kind === 'scene' ? 'S' : 'C'}</span>
      <span className="rail-item-text">
        <span className="rail-item-title">{ch.title}</span>
        <span className="rail-item-meta">
          {formatNumber(words)} words · {ch.status}
        </span>
      </span>
    </button>
  );
}
