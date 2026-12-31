import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FolderSync,
  HardDrive,
  Info,
  LoaderCircle,
  PlugZap,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Upload,
} from 'lucide-react';
import { SimpleShell } from '../components/AppShell';
import { useToast } from '../components/Toast';
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  Input,
  Segmented,
  Select,
  Textarea,
  cx,
} from '../components/ui';
import { useApp } from '../context/AppContext';
import { BACKENDS, apiKeyOf, backendMeta, backendOf, fetchBackendModels, modelOf, testConnection } from '../ai/direct';
import { engineInfo } from '../ai/providers';
import { exportBackup, validateBackup, type BackupFile } from '../db/repository';
import { downloadBlob } from '../lib/export';
import { formatDateTime } from '../lib/text';
import { THEMES, resolveTheme } from '../lib/themes';
import {
  EMPTY_SYNC_META,
  SYNC_FILENAME,
  forgetSyncHandle,
  isFolderSyncSupported,
  loadSyncHandle,
  loadSyncMeta,
  pickSyncFolder,
  readFromSyncFolder,
  rememberSyncHandle,
  saveSyncMeta,
  syncPermission,
  pushToSyncFolder,
  type SyncFolderHandle,
  type SyncMeta,
} from '../lib/sync';
import { WRITING_MODES, type AiBackend, type WritingMode } from '../types';

const SAMPLE_PROSE =
  'The lamp guttered once, then steadied, throwing the keeper’s shadow across the wet stone. Outside, the tide worked at the harbour wall like a patient animal. Mara counted the flashes — twelve seconds apart, no faster — and told herself the light was only doing its duty.';

const PROXY_LABEL: Record<string, string> = {
  gemini: 'Google Gemini (AI Studio)',
  groq: 'Groq',
  openrouter: 'OpenRouter',
  'openai-compatible': 'OpenAI-compatible endpoint',
};

export default function SettingsPage() {
  const {
    settings,
    updateSettings,
    updateAi,
    aiStatus,
    refreshAiStatus,
    restoreBackup,
    projects,
    installAvailable,
    installApp,
    isStandalone,
  } = useApp();
  const { success, error: toastError, info } = useToast();
  const fileInputRef = useRef<HTMLInputElement>(null);

  const [refreshingAi, setRefreshingAi] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [aiTesting, setAiTesting] = useState(false);
  const [aiTest, setAiTest] = useState<{ ok: boolean; text: string } | null>(null);
  const [aiModels, setAiModels] = useState<string[]>([]);
  const [loadingModels, setLoadingModels] = useState(false);
  const [exportingBackup, setExportingBackup] = useState(false);
  const [pendingImport, setPendingImport] = useState<BackupFile | null>(null);
  const [importing, setImporting] = useState(false);
  const [storage, setStorage] = useState<{ usage: number; quota: number; persisted: boolean | null } | null>(null);

  const [syncSupported] = useState(() => isFolderSyncSupported());
  const [syncHandle, setSyncHandle] = useState<SyncFolderHandle | null>(null);
  const [syncMeta, setSyncMeta] = useState<SyncMeta>(EMPTY_SYNC_META);
  const [syncPermissionState, setSyncPermissionState] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown');
  const [syncBusy, setSyncBusy] = useState<'connect' | 'push' | 'pull' | 'permission' | null>(null);
  const [pendingPull, setPendingPull] = useState<BackupFile | null>(null);

  useEffect(() => {
    let cancelled = false;
    const loadStorage = async () => {
      try {
        const est = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
        const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
        if (cancelled) return;
        setStorage({ usage: est?.usage ?? 0, quota: est?.quota ?? 0, persisted });
      } catch {
        if (!cancelled) setStorage(null);
      }
    };
    void loadStorage();
    return () => {
      cancelled = true;
    };
  }, [pendingImport]);

  useEffect(() => {
    let cancelled = false;
    const loadSync = async () => {
      const [handle, meta] = await Promise.all([loadSyncHandle(), loadSyncMeta()]);
      if (cancelled) return;
      setSyncMeta(meta);
      if (!handle) return;
      setSyncHandle(handle);
      try {
        const granted = handle.queryPermission ? (await handle.queryPermission({ mode: 'readwrite' })) === 'granted' : true;
        if (!cancelled) setSyncPermissionState(granted ? 'granted' : 'prompt');
      } catch {
        if (!cancelled) setSyncPermissionState('prompt');
      }
    };
    void loadSync();
    return () => {
      cancelled = true;
    };
  }, []);

  const refreshAi = async () => {
    setRefreshingAi(true);
    try {
      await refreshAiStatus();
    } finally {
      setRefreshingAi(false);
    }
  };

  const handleExportBackup = async () => {
    setExportingBackup(true);
    try {
      const backup = await exportBackup();
      const date = new Date().toISOString().slice(0, 10);
      downloadBlob(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }), `inkwell-backup-${date}.json`);
      success('Backup file downloaded.');
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not create the backup.');
    } finally {
      setExportingBackup(false);
    }
  };

  const handleImportFile = async (file: File | undefined) => {
    if (!file) return;
    try {
      const raw: unknown = JSON.parse(await file.text());
      if (!validateBackup(raw)) {
        toastError('That file is not a valid INKWELL backup.');
        return;
      }
      setPendingImport(raw);
    } catch {
      toastError('Could not read that file. Choose an INKWELL backup exported as JSON.');
    }
  };

  const confirmImport = async () => {
    if (!pendingImport) return;
    setImporting(true);
    try {
      const result = await restoreBackup(pendingImport);
      success(`Backup restored: ${result.projects} project${result.projects === 1 ? '' : 's'} and ${result.records} records merged.`);
      setPendingImport(null);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not import that backup.');
    } finally {
      setImporting(false);
    }
  };

  // ---------- Folder sync handlers ----------

  const connectFolder = async () => {
    setSyncBusy('connect');
    try {
      const handle = await pickSyncFolder();
      if (!handle) return;
      const remembered = await rememberSyncHandle(handle);
      const meta: SyncMeta = { ...EMPTY_SYNC_META, folderName: handle.name, lastPushAt: syncMeta.lastPushAt, lastPullAt: syncMeta.lastPullAt };
      await saveSyncMeta(meta);
      setSyncHandle(handle);
      setSyncMeta(meta);
      setSyncPermissionState('granted');
      success(
        remembered
          ? `Connected to “${handle.name}”. Use Push or Pull whenever you want to sync.`
          : `Connected to “${handle.name}” for this session. This browser cannot remember folder access across reloads.`,
      );
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not open that folder.');
    } finally {
      setSyncBusy(null);
    }
  };

  const disconnectFolder = async () => {
    await forgetSyncHandle();
    setSyncHandle(null);
    setSyncMeta(EMPTY_SYNC_META);
    setSyncPermissionState('unknown');
    info('Folder disconnected. Existing files were left untouched.');
  };

  const ensureFolderAccess = async (): Promise<boolean> => {
    if (!syncHandle) return false;
    if (syncPermissionState === 'granted') return true;
    setSyncBusy('permission');
    try {
      const granted = await syncPermission(syncHandle, true);
      setSyncPermissionState(granted ? 'granted' : 'denied');
      if (!granted) toastError(`Write access to “${syncHandle.name}” was not granted.`);
      return granted;
    } finally {
      if (!syncBusy) setSyncBusy(null);
    }
  };

  const pushToFolder = async () => {
    if (!syncHandle) return;
    setSyncBusy('push');
    try {
      if (!(await ensureFolderAccess())) return;
      await pushToSyncFolder(syncHandle);
      const meta: SyncMeta = { ...syncMeta, folderName: syncHandle.name, lastPushAt: Date.now() };
      await saveSyncMeta(meta);
      setSyncMeta(meta);
      success(`Pushed a full backup to ${syncHandle.name}/${SYNC_FILENAME}.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not write to that folder.');
    } finally {
      setSyncBusy(null);
    }
  };

  const stagePullFromFolder = async () => {
    if (!syncHandle) return;
    setSyncBusy('pull');
    try {
      if (!(await ensureFolderAccess())) return;
      const backup = await readFromSyncFolder(syncHandle);
      setPendingPull(backup);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not read from that folder.');
    } finally {
      setSyncBusy(null);
    }
  };

  const confirmPull = async () => {
    if (!pendingPull || !syncHandle) return;
    setSyncBusy('pull');
    try {
      const result = await restoreBackup(pendingPull);
      const meta: SyncMeta = { ...syncMeta, folderName: syncHandle.name, lastPullAt: Date.now() };
      await saveSyncMeta(meta);
      setSyncMeta(meta);
      setPendingPull(null);
      success(`Synced from folder: ${result.projects} project${result.projects === 1 ? '' : 's'} and ${result.records} records merged.`);
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Could not import the folder backup.');
    } finally {
      setSyncBusy(null);
    }
  };

  const modeOptions = WRITING_MODES.map((m) => ({ value: m.id, label: m.label }));
  const modelOptions = aiStatus.models.length
    ? aiStatus.models
    : settings.ai.model
      ? [settings.ai.model]
      : [];

  const formatBytes = (bytes: number) => {
    if (!bytes) return '0 KB';
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
  };

  // ---------- AI setup helpers ----------
  const ai = settings.ai;
  const backend = backendOf(ai);
  const meta = backend === 'proxy' ? null : backendMeta(backend);
  const apiKey = apiKeyOf(ai);
  const directModel = modelOf(ai);
  const engine = engineInfo(settings, aiStatus);
  const modelChoices = [...new Set([...(meta?.models ?? []), directModel, ...aiModels].filter(Boolean))];

  const selectBackend = async (id: AiBackend) => {
    setAiTest(null);
    setAiModels([]);
    setShowKey(false);
    if (id === 'proxy') {
      await updateAi({ provider: 'cloud', backend: 'proxy' });
      return;
    }
    await updateAi({ provider: 'cloud', backend: id, model: backendMeta(id).defaultModel });
  };

  const setBackendKey = (value: string) => {
    setAiTest(null);
    void updateAi({ apiKeys: { ...ai.apiKeys, [backend]: value } });
  };

  const runConnectionTest = async () => {
    setAiTesting(true);
    setAiTest(null);
    const started = Date.now();
    try {
      const res = await testConnection(ai);
      const secs = Math.max(0.1, (Date.now() - started) / 1000).toFixed(1);
      const snippet = res.reply.length > 60 ? `${res.reply.slice(0, 60)}…` : res.reply;
      setAiTest({ ok: true, text: `Connected to ${res.model} in ${secs}s — the model replied “${snippet}”.` });
    } catch (err) {
      setAiTest({ ok: false, text: err instanceof Error ? err.message : 'The connection test failed.' });
    } finally {
      setAiTesting(false);
    }
  };

  const loadModels = async () => {
    setLoadingModels(true);
    setAiTest(null);
    try {
      const models = await fetchBackendModels(ai);
      setAiModels(models);
      setAiTest({ ok: true, text: `Loaded ${models.length} model${models.length === 1 ? '' : 's'} — pick one from the Model list.` });
    } catch (err) {
      setAiTest({ ok: false, text: err instanceof Error ? err.message : 'Could not load models.' });
    } finally {
      setLoadingModels(false);
    }
  };

  return (
    <SimpleShell active="settings">
      <div className="settings-page">
        <div className="page-intro">
          <div>
            <div className="kicker">Settings</div>
            <h1 className="page-title">Studio preferences</h1>
            <p className="page-desc">Everything here is stored locally. Free AI keys you add stay in this browser only — never in backups, sync files or the app code.</p>
          </div>
          <div className="page-actions">
            <Badge tone="green">
              <ShieldCheck size={13} /> Offline-first
            </Badge>
          </div>
        </div>

        {/* ---------- Appearance ---------- */}
        <section className="panel settings-section">
          <div className="panel-head">
            <div>
              <h2>Appearance & editor typography</h2>
              <p>Make the page feel like somewhere you want to spend hours.</p>
            </div>
          </div>
          <div className="settings-two-col">
            <div className="stack">
              <Field label="Theme" hint="Pick a palette below, or shuffle themes any time from the sidebar.">
                <div className="theme-grid" role="radiogroup" aria-label="Theme">
                  {THEMES.map((t) => {
                    const active = settings.theme === t.id;
                    return (
                      <button
                        key={t.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        className={cx('theme-card', active && 'active')}
                        onClick={() => void updateSettings({ theme: t.id })}
                      >
                        <span className="theme-swatch" aria-hidden="true">
                          {t.swatches.map((color) => (
                            <i key={color} style={{ background: color }} />
                          ))}
                        </span>
                        <span className="theme-card-text">
                          <strong>
                            {t.label}
                            <em>{t.scheme === 'dark' ? 'Dark' : 'Light'}</em>
                          </strong>
                          <small>{t.blurb}</small>
                        </span>
                        {active ? <Check size={16} className="theme-card-check" /> : null}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={settings.theme === 'system'}
                  className={cx('theme-system', settings.theme === 'system' && 'active')}
                  onClick={() =>
                    void updateSettings({
                      theme:
                        settings.theme === 'system'
                          ? resolveTheme('system', window.matchMedia('(prefers-color-scheme: dark)').matches)
                          : 'system',
                    })
                  }
                >
                  <span className="theme-system-track" aria-hidden="true">
                    <span className="theme-system-knob" />
                  </span>
                  Follow system light / dark
                </button>
              </Field>
              <Field label="Editor typeface">
                <Segmented
                  value={settings.editorFont}
                  onChange={(editorFont) => void updateSettings({ editorFont })}
                  options={[
                    { value: 'serif', label: 'Literary serif' },
                    { value: 'sans', label: 'Clean sans' },
                  ]}
                />
              </Field>
              <Field label={`Writing font size — ${settings.editorFontSize}px`}>
                <input
                  type="range"
                  className="range"
                  min={15}
                  max={26}
                  step={1}
                  value={settings.editorFontSize}
                  onChange={(e) => void updateSettings({ editorFontSize: Number(e.target.value) })}
                />
              </Field>
              <Field label={`Line height — ${settings.editorLineHeight.toFixed(2)}`}>
                <input
                  type="range"
                  className="range"
                  min={1.5}
                  max={2.2}
                  step={0.05}
                  value={settings.editorLineHeight}
                  onChange={(e) => void updateSettings({ editorLineHeight: Number(e.target.value) })}
                />
              </Field>
              <Field label="Page width">
                <Segmented
                  value={settings.editorWidth}
                  onChange={(editorWidth) => void updateSettings({ editorWidth })}
                  options={[
                    { value: 'narrow', label: 'Narrow' },
                    { value: 'classic', label: 'Classic' },
                    { value: 'wide', label: 'Wide' },
                  ]}
                />
              </Field>
            </div>
            <div className="settings-preview-wrap">
              <div className="settings-preview-label">Live preview</div>
              <div
                className={cx('settings-preview', `preview-${settings.editorFont}`, `preview-width-${settings.editorWidth}`)}
                style={{ fontSize: `${settings.editorFontSize}px`, lineHeight: settings.editorLineHeight }}
              >
                <p>{SAMPLE_PROSE}</p>
              </div>
            </div>
          </div>
        </section>

        {/* ---------- Writing defaults ---------- */}
        <section className="panel settings-section">
          <div className="panel-head">
            <div>
              <h2>Writing defaults</h2>
              <p>Applied to new projects and as the starting point for each project’s editor.</p>
            </div>
          </div>
          <div className="form-row">
            <Field label="Default writing mode" hint="Each project remembers its own mode after that.">
              <Select value={settings.defaultMode} onChange={(e) => void updateSettings({ defaultMode: e.target.value as WritingMode })}>
                {modeOptions.map((m) => (
                  <option key={m.value} value={m.value}>
                    {m.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Default daily word goal" hint="Used when creating a new project. You can adjust it per project later.">
              <Input
                type="number"
                min={0}
                step={50}
                value={settings.dailyGoalDefault}
                onChange={(e) => void updateSettings({ dailyGoalDefault: Math.max(0, Number(e.target.value) || 0) })}
              />
            </Field>
          </div>
        </section>

        {/* ---------- AI assistant ---------- */}
        <section className="panel settings-section">
          <div className="panel-head">
            <div>
              <h2>AI writing assistant</h2>
              <p>Pick a real, free AI model for brainstorming, feedback and rewriting. Nothing is ever applied to your manuscript without your explicit click.</p>
            </div>
            {backend === 'proxy' && ai.provider === 'cloud' ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<RefreshCw size={15} />}
                loading={refreshingAi}
                onClick={() => void refreshAi()}
                disabled={refreshingAi}
              >
                Refresh server status
              </Button>
            ) : null}
          </div>

          <div className="provider-choice">
            <button
              type="button"
              className={cx('provider-card', ai.provider === 'cloud' && 'active')}
              onClick={() => void updateAi({ provider: 'cloud' })}
            >
              <span className="provider-icon">
                <Sparkles size={19} />
              </span>
              <span>
                <strong>
                  Smart AI{' '}
                  {engine.active === 'cloud' ? <Badge tone="green">Active</Badge> : <Badge tone="accent">Recommended</Badge>}
                </strong>
                <small>
                  Real cloud models — free, no subscription. Works instantly on the shared no-key model, or faster with your own free key (Gemini, Groq, OpenRouter…).
                </small>
              </span>
              {ai.provider === 'cloud' ? <CheckCircle2 size={18} className="provider-check" /> : null}
            </button>
            <button
              type="button"
              className={cx('provider-card', ai.provider === 'local' && 'active')}
              onClick={() => void updateAi({ provider: 'local' })}
            >
              <span className="provider-icon">
                <Cpu size={19} />
              </span>
              <span>
                <strong>Offline engine</strong>
                <small>
                  Rule-based fallback that runs entirely in this browser. Private and free, but far less capable — use it offline or when you want zero network.
                </small>
              </span>
              {ai.provider === 'local' ? <CheckCircle2 size={18} className="provider-check" /> : null}
            </button>
          </div>

          {ai.provider === 'cloud' ? (
            <div className="ai-setup">
              <div className="field-label">Free AI provider</div>
              <div className="backend-grid" role="radiogroup" aria-label="Free AI provider">
                {BACKENDS.map((b) => {
                  const active = backend === b.id;
                  return (
                    <button
                      key={b.id}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      className={cx('backend-card', active && 'active')}
                      onClick={() => void selectBackend(b.id)}
                    >
                      <span className="backend-card-head">
                        <strong>{b.label}</strong>
                        {b.badge ? <Badge tone="green">{b.badge}</Badge> : null}
                        {active ? <Check size={15} className="backend-check" /> : null}
                      </span>
                      <small>{b.tagline}</small>
                    </button>
                  );
                })}
              </div>

              <div className="backend-proxy-line">
                <button
                  type="button"
                  className={cx('text-btn', backend === 'proxy' && 'active')}
                  onClick={() => void selectBackend('proxy')}
                >
                  <Server size={14} /> Self-hosting? Use the server proxy (.env) instead
                </button>
                {backend === 'proxy' ? (
                  <Badge tone={aiStatus.configured ? 'green' : 'amber'}>
                    {aiStatus.configured ? `Configured · ${PROXY_LABEL[aiStatus.provider ?? ''] ?? aiStatus.provider}` : 'Not configured'}
                  </Badge>
                ) : null}
              </div>

              {backend === 'proxy' ? (
                <div className={cx('settings-status-note', aiStatus.configured ? 'ok' : 'warn')}>
                  {aiStatus.configured ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                  <div>
                    {aiStatus.configured ? (
                      <span>
                        Server proxy ready with <strong>{PROXY_LABEL[aiStatus.provider ?? ''] ?? aiStatus.provider}</strong>. Keys stay on the server; the browser never sees them.
                      </span>
                    ) : (
                      <>
                        <span>
                          No server provider is configured on this host. Copy <code>.env.example</code> to <code>.env</code>, add a free key and restart the server — or simply pick one of the direct free providers above (they work on GitHub Pages with no server).
                        </span>
                        {aiStatus.hint ? <small>{aiStatus.hint}</small> : null}
                      </>
                    )}
                  </div>
                </div>
              ) : meta ? (
                <div className="backend-detail">
                  <div className="backend-detail-head">
                    <div>
                      <strong>{meta.label}</strong>
                      <p>{meta.blurb}</p>
                    </div>
                    {meta.keyUrl ? (
                      <a className="btn btn-secondary btn-sm" href={meta.keyUrl} target="_blank" rel="noreferrer noopener">
                        <ExternalLink size={14} />
                        <span className="btn-label">{meta.keyLabel}</span>
                      </a>
                    ) : null}
                  </div>

                  {backend === 'custom' ? (
                    <Field label="Base URL" hint="OpenAI-compatible endpoint, e.g. http://localhost:11434/v1 for Ollama or LM Studio.">
                      <Input
                        value={ai.baseUrl}
                        onChange={(e) => {
                          setAiTest(null);
                          void updateAi({ baseUrl: e.target.value });
                        }}
                        placeholder="https://api.example.com/v1"
                        spellCheck={false}
                        autoComplete="off"
                      />
                    </Field>
                  ) : null}

                  <Field label={meta.keyRequired ? 'API key' : 'API key (optional)'} hint={meta.keyHint}>
                    <div className="key-input-row">
                      <Input
                        type={showKey ? 'text' : 'password'}
                        value={apiKey}
                        onChange={(e) => setBackendKey(e.target.value)}
                        placeholder={meta.keyPlaceholder}
                        autoComplete="off"
                        spellCheck={false}
                        aria-label={`${meta.label} API key`}
                      />
                      <button
                        type="button"
                        className="icon-btn"
                        onClick={() => setShowKey((v) => !v)}
                        aria-label={showKey ? 'Hide API key' : 'Show API key'}
                        title={showKey ? 'Hide key' : 'Show key'}
                      >
                        {showKey ? <EyeOff size={16} /> : <Eye size={16} />}
                      </button>
                    </div>
                  </Field>
                  <p className="key-privacy">
                    <ShieldCheck size={13} /> Stored only in this browser’s local storage. Never written into backups, sync files or the app’s code — sent only to {meta.label}.
                  </p>

                  <div className="form-row ai-model-row">
                    <Field label="Model" hint={`Leave as is for the recommended default (${meta.defaultModel || 'your model name'}).`}>
                      <Input
                        list="ai-model-options"
                        value={ai.model}
                        onChange={(e) => {
                          setAiTest(null);
                          void updateAi({ model: e.target.value });
                        }}
                        placeholder={meta.defaultModel || 'model-name'}
                        spellCheck={false}
                        autoComplete="off"
                      />
                      <datalist id="ai-model-options">
                        {modelChoices.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                    </Field>
                    <div className="ai-model-actions">
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<RefreshCw size={15} />}
                        loading={loadingModels}
                        disabled={aiTesting || (meta.keyRequired && !apiKey)}
                        onClick={() => void loadModels()}
                      >
                        Load models
                      </Button>
                      <Button
                        variant="primary"
                        size="sm"
                        icon={<PlugZap size={15} />}
                        loading={aiTesting}
                        disabled={
                          loadingModels ||
                          (meta.keyRequired && !apiKey) ||
                          (backend === 'custom' && (!ai.baseUrl.trim() || !directModel))
                        }
                        onClick={() => void runConnectionTest()}
                      >
                        Test connection
                      </Button>
                    </div>
                  </div>

                  {aiTest ? (
                    <div className={cx('settings-status-note', aiTest.ok ? 'ok' : 'warn')} role="status">
                      {aiTest.ok ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
                      <div>{aiTest.text}</div>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className={cx('settings-status-note', engine.active === 'cloud' ? 'ok' : 'warn')}>
            {engine.active === 'cloud' ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            <div>
              {engine.active === 'cloud' ? (
                <span>
                  <strong>Active engine:</strong>{' '}
                  {engine.backend === 'proxy' ? `server proxy · ${engine.model}` : `${engine.backendLabel} · ${engine.model}`}. Only text you submit is sent to
                  that provider, straight from this browser.{engine.keyless ? ' Shared free tier: about one reply every 45 seconds per network.' : ''}
                </span>
              ) : engine.issue ? (
                <span>
                  <strong>Smart AI is selected but not ready:</strong> {engine.issue} The offline engine is handling requests until then.
                </span>
              ) : (
                <span>
                  <strong>Active engine:</strong> Offline rule-based engine — nothing leaves this device, but replies are template-based. Pick Smart AI above
                  for real brainstorming.
                </span>
              )}
            </div>
          </div>

          {backend === 'proxy' && ai.provider === 'cloud' ? (
            <div className="form-row">
              <Field label="Cloud model" hint={aiStatus.configured ? 'Models allowed by the server for the configured provider.' : 'Available once a server provider is configured.'}>
                <Select
                  value={settings.ai.model}
                  disabled={!aiStatus.configured || modelOptions.length === 0}
                  onChange={(e) => void updateAi({ model: e.target.value })}
                >
                  <option value="">Server default{aiStatus.configured && aiStatus.models[0] ? ` (${aiStatus.models[0]})` : ''}</option>
                  {modelOptions.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field label={`Creativity (temperature) — ${settings.ai.temperature.toFixed(2)}`} hint="Lower is steadier and more literal; higher is more exploratory.">
                <input
                  type="range"
                  className="range"
                  min={0}
                  max={1.2}
                  step={0.05}
                  value={settings.ai.temperature}
                  onChange={(e) => void updateAi({ temperature: Number(e.target.value) })}
                />
              </Field>
            </div>
          ) : (
            <Field label={`Creativity (temperature) — ${settings.ai.temperature.toFixed(2)}`} hint="Lower is steadier and more literal; higher is more exploratory.">
              <input
                type="range"
                className="range"
                min={0}
                max={1.2}
                step={0.05}
                value={settings.ai.temperature}
                onChange={(e) => void updateAi({ temperature: Number(e.target.value) })}
              />
            </Field>
          )}

          <Field label="Standing instructions for the assistant" hint="Applied to every action in both engines. Keep it short and specific — it is sent as a system instruction.">
            <Textarea rows={4} value={settings.ai.customInstructions} onChange={(e) => void updateAi({ customInstructions: e.target.value })} />
          </Field>

          <label className="checkbox-line">
            <input type="checkbox" checked={settings.ai.preserveVoice} onChange={(e) => void updateAi({ preserveVoice: e.target.checked })} />
            <span>
              <strong>Preserve my voice closely.</strong> When off, the assistant may take a more interpretive hand with rhythm and phrasing (still never adding story facts).
            </span>
          </label>

          <div className="settings-note">
            <Info size={16} />
            <div>
              <strong>How privacy works.</strong> Smart AI: only what you submit — your message or passage, plus the story bible and current chapter that give
              it context — is sent straight from this browser to the provider you chose. Your free key (if any) stays in this browser and is stripped from
              every backup and sync file. Offline engine: nothing leaves this device. Every result still waits in a review panel — Apply, Keep for later, or
              Discard. Providers apply their own usage policies; local models via Ollama are fully uncensored.
            </div>
          </div>
        </section>

        {/* ---------- Private sync ---------- */}
        <section className="panel settings-section">
          <div className="panel-head">
            <div>
              <h2>Private sync & backups</h2>
              <p>Your manuscripts live in this browser’s IndexedDB. Backups are plain JSON files you own.</p>
            </div>
          </div>

          <div className="settings-sub">
            <h3>Sync through your own folder</h3>
            <p className="settings-sub-desc">
              Optional, free and private: connect a folder that your chosen cloud drive already syncs (OneDrive, Google Drive, iCloud, Dropbox, Syncthing…). INKWELL writes a single <code>{SYNC_FILENAME}</code> there. No account, no server, no subscription.
            </p>
            {!syncSupported ? (
              <div className="settings-note">
                <Info size={16} />
                <div>
                  This browser does not offer folder access (it works in Chromium-based desktop browsers over HTTPS or localhost). On this device, use <strong>Export backup</strong> and <strong>Import backup</strong> below to move your work between devices.
                </div>
              </div>
            ) : !syncHandle ? (
              <div>
                <Button variant="primary" icon={<FolderSync size={16} />} loading={syncBusy === 'connect'} onClick={() => void connectFolder()}>
                  Choose sync folder
                </Button>
              </div>
            ) : (
              <div className="sync-connected">
                <div className="sync-folder-row">
                  <span className="sync-folder-icon">
                    <FolderSync size={18} />
                  </span>
                  <div>
                    <strong>{syncHandle.name}</strong>
                    <span>
                      {syncPermissionState === 'granted'
                        ? `Access granted · ${SYNC_FILENAME}`
                        : syncPermissionState === 'denied'
                          ? 'Access denied — reconnect the folder'
                          : 'Access needs confirmation before syncing'}
                    </span>
                  </div>
                  <Badge tone={syncPermissionState === 'granted' ? 'green' : 'amber'}>
                    {syncPermissionState === 'granted' ? 'Connected' : 'Needs permission'}
                  </Badge>
                </div>
                <div className="sync-meta">
                  <span>Last push: {syncMeta.lastPushAt ? formatDateTime(syncMeta.lastPushAt) : 'never from this device'}</span>
                  <span>Last pull: {syncMeta.lastPullAt ? formatDateTime(syncMeta.lastPullAt) : 'never on this device'}</span>
                </div>
                <div className="sync-actions">
                  <Button variant="primary" icon={<Upload size={15} />} loading={syncBusy === 'push'} disabled={syncBusy !== null} onClick={() => void pushToFolder()}>
                    Push to folder
                  </Button>
                  <Button variant="secondary" icon={<Download size={15} />} loading={syncBusy === 'pull'} disabled={syncBusy !== null} onClick={() => void stagePullFromFolder()}>
                    Pull from folder
                  </Button>
                  <Button variant="ghost" onClick={() => void connectFolder()} disabled={syncBusy !== null}>
                    Change folder
                  </Button>
                  <Button variant="ghost" onClick={() => void disconnectFolder()} disabled={syncBusy !== null}>
                    Disconnect
                  </Button>
                </div>
                <p className="sync-help">
                  <strong>Push</strong> writes every project, setting and snapshot to the folder. <strong>Pull</strong> merges the folder’s backup into this browser: records with the same ID are replaced by the folder copy, newer records are added, and local records missing from the folder are kept. Push from one device, pull on another. Full sync never happens automatically.
                </p>
              </div>
            )}
          </div>

          <div className="settings-sub">
            <h3>Backup file</h3>
            <p className="settings-sub-desc">Export everything — all projects, manuscripts, story bibles, revision history, suggestions, sessions and settings — as one JSON file.</p>
            <div className="sync-actions">
              <Button variant="secondary" icon={<Download size={15} />} loading={exportingBackup} onClick={() => void handleExportBackup()}>
                Export backup
              </Button>
              <Button variant="secondary" icon={<Upload size={15} />} onClick={() => fileInputRef.current?.click()}>
                Import backup
              </Button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="visually-hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = '';
                  void handleImportFile(file);
                }}
              />
            </div>
            <p className="sync-help">
              Importing merges by record ID: matching records are replaced by the backup’s copy, new records are added, and records not present in the backup are left untouched. Nothing is deleted by an import.
            </p>
          </div>

          <div className="settings-sub">
            <h3>Local storage</h3>
            <div className="storage-info">
              <HardDrive size={17} />
              {storage ? (
                <span>
                  {storage.usage ? `${formatBytes(storage.usage)} used` : 'Usage unavailable'}
                  {storage.quota ? ` of roughly ${formatBytes(storage.quota)} available` : ''} · {projects.length} project{projects.length === 1 ? '' : 's'} stored locally
                  {storage.persisted === true ? ' · persistent storage granted' : storage.persisted === false ? ' · storage may be cleared by the browser if space runs low' : ''}
                </span>
              ) : (
                <span>Storage estimate is not available in this browser.</span>
              )}
            </div>
          </div>
        </section>

        {/* ---------- Install & offline ---------- */}
        <section className="panel settings-section">
          <div className="panel-head">
            <div>
              <h2>Install & offline use</h2>
              <p>INKWELL is a progressive web app: install it like a native app and write with no connection.</p>
            </div>
          </div>
          <div className="install-row">
            {isStandalone ? (
              <Badge tone="green">
                <CheckCircle2 size={13} /> Running as an installed app
              </Badge>
            ) : installAvailable ? (
              <Button variant="primary" icon={<Download size={16} />} onClick={() => void installApp()}>
                Install INKWELL
              </Button>
            ) : (
              <Badge tone="neutral">Install prompt not shown by this browser</Badge>
            )}
            <span className="muted">
              {installAvailable || isStandalone
                ? 'Opening the app shell and your current project works offline; cloud AI needs a connection.'
                : 'Use your browser menu → “Install app” or “Add to Home Screen”. On iPhone/iPad: Share → Add to Home Screen.'}
            </span>
          </div>
          <ul className="settings-list">
            <li>Manuscripts, story bible, revision history, goals and research are saved in this browser automatically as you write.</li>
            <li>The editor, local writing engine, story tools and exports all work without internet.</li>
            <li>Cloud AI only runs on demand; if you are offline the assistant reports it and your writing stays untouched.</li>
          </ul>
        </section>
        <p className="settings-foot">INKWELL · private writing studio · your words, your device, your backups.</p>
      </div>

      <ConfirmDialog
        open={Boolean(pendingImport)}
        danger={false}
        title="Import this backup?"
        confirmLabel={importing ? 'Importing…' : 'Merge backup'}
        message={
          pendingImport ? (
            <span>
              This backup was exported {formatDateTime(pendingImport.exportedAt)} and contains <strong>{pendingImport.projects.length} project{pendingImport.projects.length === 1 ? '' : 's'}</strong>. Matching records in this browser will be replaced by the backup’s copies; other local projects and records stay as they are. Settings stored in the backup will also be applied.
            </span>
          ) : null
        }
        onCancel={() => {
          if (!importing) setPendingImport(null);
        }}
        onConfirm={() => {
          if (!importing) void confirmImport();
        }}
      />

      <ConfirmDialog
        open={Boolean(pendingPull)}
        danger={false}
        title="Pull this backup into this browser?"
        confirmLabel={syncBusy === 'pull' ? 'Syncing…' : 'Pull & merge'}
        message={
          pendingPull ? (
            <span>
              The folder’s backup was exported {formatDateTime(pendingPull.exportedAt)} and contains <strong>{pendingPull.projects.length} project{pendingPull.projects.length === 1 ? '' : 's'}</strong>. Matching local records will be replaced by the folder’s copies, new records will be added, and local records missing from the folder will be kept.
            </span>
          ) : null
        }
        onCancel={() => {
          if (syncBusy !== 'pull') setPendingPull(null);
        }}
        onConfirm={() => {
          if (syncBusy !== 'pull') void confirmPull();
        }}
      />
    </SimpleShell>
  );
}
