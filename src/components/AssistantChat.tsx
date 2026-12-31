import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Eraser, SendHorizontal, Sparkles } from 'lucide-react';
import type { AiStatus, ChatHints, ChatMessage, Project, Settings, WorkspaceData } from '../types';
import { engineInfo, runChat } from '../ai/providers';
import { buildStoryContext } from '../lib/ai/prompts';
import { htmlToPlainText, uid } from '../lib/text';
import { idbGet, idbPut } from '../db/db';
import { cx } from './ui';

interface Props {
  project: Project;
  data: WorkspaceData;
  chapter: { id: string; title: string } | null;
  settings: Settings;
  aiStatus: AiStatus;
  provider: 'local' | 'cloud';
}

const STARTERS = [
  'What should happen next?',
  'Is this chapter working?',
  'I’m stuck — give me a twist',
  'Help me sharpen the dialogue',
  'Name ideas for a new character',
];

export function AssistantChat({ project, data, chapter, settings, aiStatus, provider }: Props) {
  const storageKey = `chat:${project.id}:${chapter?.id ?? 'none'}`;
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [streamingText, setStreamingText] = useState('');
  const [thinking, setThinking] = useState('');
  const [notice, setNotice] = useState<string | null>(null);
  const threadRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const aliveRef = useRef(true);

  useEffect(() => {
    aliveRef.current = true;
    return () => {
      aliveRef.current = false;
    };
  }, []);

  const engine = useMemo(() => engineInfo(settings, aiStatus), [settings, aiStatus]);

  const chapterContent = useMemo(() => (chapter ? data.chapters.find((c) => c.id === chapter.id)?.content ?? '' : ''), [chapter, data.chapters]);
  const plain = useMemo(() => htmlToPlainText(chapterContent), [chapterContent]);

  const hints = useMemo<ChatHints>(() => {
    const lines = plain
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    return {
      projectTitle: project.title,
      chapterTitle: chapter?.title ?? '',
      chapterTitles: [...data.chapters].sort((a, b) => a.order - b.order).map((c) => c.title),
      characters: data.characters.map((c) => ({ name: c.name, role: c.role, motivation: c.motivation, voice: c.voice })),
      threads: data.plotThreads.map((t) => ({ title: t.title, type: t.type, status: t.status })),
      places: data.settings.map((s) => s.name),
      lastLine: lines[lines.length - 1] ?? '',
    };
  }, [plain, project.title, chapter, data.chapters, data.characters, data.plotThreads, data.settings]);

  const context = useMemo(() => buildStoryContext(project, data, chapter?.id), [project, data, chapter]);

  useEffect(() => {
    let alive = true;
    setLoadedKey(null);
    idbGet<{ key: string; value: ChatMessage[] }>('kv', storageKey)
      .then((row) => {
        if (!alive) return;
        setMessages(Array.isArray(row?.value) ? row.value : []);
        setLoadedKey(storageKey);
      })
      .catch(() => {
        if (!alive) return;
        setMessages([]);
        setLoadedKey(storageKey);
      });
    return () => {
      alive = false;
    };
  }, [storageKey]);

  useEffect(() => {
    if (loadedKey !== storageKey) return;
    void idbPut('kv', { key: storageKey, value: messages.slice(-60) }).catch(() => undefined);
  }, [messages, loadedKey, storageKey]);

  useEffect(() => {
    const el = threadRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, sending, streamingText, thinking, notice]);

  const send = async (raw?: string) => {
    const content = (raw ?? input).trim();
    if (!content || sending) return;
    const userMsg: ChatMessage = { id: uid('msg'), role: 'user', content, createdAt: Date.now() };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    setInput('');
    setSending(true);
    setStreamingText('');
    setThinking('');
    setNotice(null);
    let streamed = '';
    let thought = '';
    try {
      const reply = await runChat(
        {
          messages: nextHistory.filter((m) => !m.error).map((m) => ({ role: m.role, content: m.content })),
          context,
          text: plain,
          form: `${project.type}${project.genre ? ` · ${project.genre}` : ''}`,
          hints,
        },
        settings,
        aiStatus,
        {
          onDelta: (chunk) => {
            streamed += chunk;
            if (aliveRef.current) setStreamingText(streamed);
          },
          onThinking: (chunk) => {
            thought = (thought + chunk).slice(-1200);
            if (aliveRef.current) setThinking(thought);
          },
          onNotice: (message) => {
            if (aliveRef.current) setNotice(message);
          },
        },
      );
      if (!aliveRef.current) return;
      setMessages((prev) => [
        ...prev,
        { id: uid('msg'), role: 'assistant', content: reply.content, createdAt: Date.now(), provider: reply.provider, model: reply.model },
      ]);
    } catch (err) {
      if (!aliveRef.current) return;
      const message = err instanceof Error ? err.message : 'The assistant could not reply.';
      setMessages((prev) => [
        ...prev,
        { id: uid('msg'), role: 'assistant', content: `${message} Your manuscript is untouched.`, createdAt: Date.now(), provider, error: true },
      ]);
    } finally {
      if (aliveRef.current) {
        setSending(false);
        setStreamingText('');
        setThinking('');
        setNotice(null);
        inputRef.current?.focus();
      }
    }
  };

  const clear = () => {
    if (sending) return;
    setMessages([]);
    inputRef.current?.focus();
  };

  return (
    <div className="chat-panel">
      <div className="chat-top">
        <span className="chat-advisory">
          <Sparkles size={13} /> Talk it through — chat never edits your manuscript.
        </span>
        {messages.length > 0 ? (
          <button type="button" className="icon-btn icon-btn-sm" onClick={clear} disabled={sending} aria-label="Clear conversation" title="Clear conversation">
            <Eraser size={15} />
          </button>
        ) : null}
      </div>

      <div className="chat-thread" ref={threadRef} role="log" aria-live="polite" aria-label="Conversation with the writing assistant">
        {messages.length === 0 ? (
          <div className="chat-empty">
            <div className="chat-empty-mark">
              <Sparkles size={20} />
            </div>
            <h4>What are we working on?</h4>
            <p>
              Ask about your story, test a scene, or paste a passage in quotes and ask for a rewrite. You can also pick a starting point:
            </p>
            <div className="chat-starters">
              {STARTERS.map((s) => (
                <button key={s} type="button" className="chat-starter" disabled={sending} onClick={() => void send(s)}>
                  {s}
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((m) => (
            <div key={m.id} className={cx('chat-msg', m.role === 'user' ? 'is-user' : 'is-assistant', m.error && 'is-error')}>
              <div className="chat-bubble">
                {m.error ? <AlertCircle size={15} className="chat-error-icon" /> : null}
                <div className="chat-text">{m.content}</div>
              </div>
              {m.role === 'assistant' && !m.error ? (
                <div className="chat-meta">{m.provider === 'cloud' ? `Cloud · ${m.model || engine.model}` : 'Offline engine'}</div>
              ) : null}
            </div>
          ))
        )}
        {sending ? (
          <div className="chat-msg is-assistant">
            {streamingText ? (
              <div className="chat-bubble is-streaming">
                <div className="chat-text">
                  {streamingText}
                  <span className="chat-caret" aria-hidden="true" />
                </div>
              </div>
            ) : thinking ? (
              <div className="chat-bubble is-thinking" aria-label="Assistant is thinking">
                <div className="chat-thinking-label">
                  <span className="chat-mini-dots" aria-hidden="true">
                    <span />
                    <span />
                    <span />
                  </span>
                  Thinking it through…
                </div>
                <div className="chat-thinking">{thinking.replace(/\s+/g, ' ').trim().slice(-320)}</div>
              </div>
            ) : (
              <div className="chat-bubble chat-typing" aria-label="Assistant is writing a reply">
                <span />
                <span />
                <span />
              </div>
            )}
            {notice ? (
              <div className="chat-meta chat-notice" role="status">
                {notice}
              </div>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="chat-composer">
        <div className="chat-input-row">
          <textarea
            ref={inputRef}
            className="chat-input"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void send();
              }
            }}
            placeholder={chapter ? `Ask about “${chapter.title}” or your story…` : 'Ask about your story…'}
            aria-label="Message the assistant"
            disabled={sending}
          />
          <button
            type="button"
            className="chat-send"
            onClick={() => void send()}
            disabled={sending || !input.trim()}
            aria-label="Send message"
            title="Send (Enter)"
          >
            <SendHorizontal size={18} />
          </button>
        </div>
        <p className="chat-foot-note">
          {provider === 'cloud'
            ? `Sending shares this message, the story bible and the current chapter with ${engine.model} (${engine.backendLabel}). Enter to send · Shift+Enter for a new line.`
            : 'Offline engine — messages stay on this device. Enter to send · Shift+Enter for a new line.'}
        </p>
      </div>
    </div>
  );
}
