import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import type { AiSettings, AiStatus, Project, Settings } from '../types';
import { resolveTheme, themeMeta } from '../lib/themes';
import {
  DEFAULT_SETTINGS,
  createProject,
  deleteProject as repoDeleteProject,
  duplicateProject as repoDuplicateProject,
  importBackup as repoImportBackup,
  initApp,
  listProjects,
  loadSettings,
  saveProject,
  saveSettings,
  type BackupFile,
  type NewProjectInput,
} from '../db/repository';

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface AppContextValue {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  settings: Settings;
  projects: Project[];
  aiStatus: AiStatus;
  updateSettings: (patch: Partial<Settings>) => Promise<void>;
  updateAi: (patch: Partial<AiSettings>) => Promise<void>;
  createNewProject: (input: NewProjectInput) => Promise<Project>;
  updateProject: (id: string, patch: Partial<Project> | ((p: Project) => Project)) => Promise<void>;
  removeProject: (id: string) => Promise<void>;
  duplicateProjectById: (id: string) => Promise<Project | null>;
  refreshProjects: () => Promise<void>;
  restoreBackup: (backup: BackupFile) => Promise<{ projects: number; records: number }>;
  refreshAiStatus: () => Promise<void>;
  installAvailable: boolean;
  isStandalone: boolean;
  installApp: () => Promise<void>;
}

const AppContext = createContext<AppContextValue | null>(null);

const FALLBACK_AI_STATUS: AiStatus = {
  configured: false,
  provider: null,
  models: [],
  hint: 'No server proxy on this host — smart AI runs directly from this browser instead (configure it in Settings).',
};

function sortProjects(projects: Project[]): Project[] {
  return [...projects].sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastOpenedAt - a.lastOpenedAt;
  });
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [error, setError] = useState<string | null>(null);
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [projects, setProjects] = useState<Project[]>([]);
  const projectsRef = useRef<Project[]>([]);
  const [aiStatus, setAiStatus] = useState<AiStatus>(FALLBACK_AI_STATUS);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  const [isStandalone, setIsStandalone] = useState(false);

  const commitProjects = useCallback((next: Project[]) => {
    projectsRef.current = next;
    setProjects(next);
  }, []);

  useEffect(() => {
    let cancelled = false;
    initApp()
      .then(({ settings: s, projects: p }) => {
        if (cancelled) return;
        setSettings(s);
        commitProjects(sortProjects(p));
        setStatus('ready');
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.error('INKWELL failed to initialise', err);
        setError(err instanceof Error ? err.message : 'Could not open local storage.');
        setStatus('error');
      });
    return () => {
      cancelled = true;
    };
  }, [commitProjects]);

  const refreshAiStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/ai', { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`status ${res.status}`);
      const data = (await res.json()) as AiStatus;
      setAiStatus({
        configured: Boolean(data.configured),
        provider: data.provider ?? null,
        models: Array.isArray(data.models) ? data.models : [],
        hint: data.hint,
      });
    } catch {
      setAiStatus(FALLBACK_AI_STATUS);
    }
  }, []);

  useEffect(() => {
    void refreshAiStatus();
  }, [refreshAiStatus]);

  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = resolveTheme(settings.theme, media.matches);
      const meta = themeMeta(resolved);
      document.documentElement.dataset.theme = resolved;
      document.documentElement.style.colorScheme = meta.scheme;
      document.querySelector('meta[name="theme-color"]')?.setAttribute('content', meta.color);
    };
    apply();
    if (settings.theme === 'system') {
      media.addEventListener('change', apply);
      return () => media.removeEventListener('change', apply);
    }
  }, [settings.theme]);

  useEffect(() => {
    const standalone =
      window.matchMedia('(display-mode: standalone)').matches ||
      (navigator as Navigator & { standalone?: boolean }).standalone === true;
    setIsStandalone(standalone);
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as InstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallEvent(null);
      setIsStandalone(true);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const updateSettings = useCallback(async (patch: Partial<Settings>) => {
    const current = await loadSettings();
    const next: Settings = {
      ...current,
      ...patch,
      ai: patch.ai ? { ...current.ai, ...patch.ai } : current.ai,
    };
    setSettings(next);
    await saveSettings(next);
  }, []);

  const updateAi = useCallback(
    async (patch: Partial<AiSettings>) => {
      const current = await loadSettings();
      const next: Settings = { ...current, ai: { ...current.ai, ...patch } };
      setSettings(next);
      await saveSettings(next);
    },
    [],
  );

  const createNewProject = useCallback(
    async (input: NewProjectInput) => {
      const project = await createProject(input);
      commitProjects(sortProjects([project, ...projectsRef.current]));
      return project;
    },
    [commitProjects],
  );

  const updateProject = useCallback(
    async (id: string, patch: Partial<Project> | ((p: Project) => Project)) => {
      const current = projectsRef.current.find((p) => p.id === id);
      if (!current) return;
      const next = typeof patch === 'function' ? patch(current) : { ...current, ...patch };
      if (next === current) return;
      commitProjects(projectsRef.current.map((p) => (p.id === id ? next : p)));
      await saveProject(next);
    },
    [commitProjects],
  );

  const removeProject = useCallback(
    async (id: string) => {
      await repoDeleteProject(id);
      commitProjects(projectsRef.current.filter((p) => p.id !== id));
    },
    [commitProjects],
  );

  const duplicateProjectById = useCallback(
    async (id: string) => {
      const copy = await repoDuplicateProject(id);
      if (copy) commitProjects(sortProjects([copy, ...projectsRef.current]));
      return copy;
    },
    [commitProjects],
  );

  const refreshProjects = useCallback(async () => {
    commitProjects(sortProjects(await listProjects()));
  }, [commitProjects]);

  const restoreBackup = useCallback(
    async (backup: BackupFile) => {
      const result = await repoImportBackup(backup);
      const [restoredSettings, restoredProjects] = await Promise.all([loadSettings(), listProjects()]);
      setSettings(restoredSettings);
      commitProjects(sortProjects(restoredProjects));
      return result;
    },
    [commitProjects],
  );

  const installApp = useCallback(async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    const choice = await installEvent.userChoice;
    if (choice.outcome === 'accepted') setInstallEvent(null);
  }, [installEvent]);

  const value = useMemo<AppContextValue>(
    () => ({
      status,
      error,
      settings,
      projects,
      aiStatus,
      updateSettings,
      updateAi,
      createNewProject,
      updateProject,
      removeProject,
      duplicateProjectById,
      refreshProjects,
      restoreBackup,
      refreshAiStatus,
      installAvailable: Boolean(installEvent),
      isStandalone,
      installApp,
    }),
    [
      status,
      error,
      settings,
      projects,
      aiStatus,
      updateSettings,
      updateAi,
      createNewProject,
      updateProject,
      removeProject,
      duplicateProjectById,
      refreshProjects,
      restoreBackup,
      refreshAiStatus,
      installEvent,
      isStandalone,
      installApp,
    ],
  );

  return <AppContext.Provider value={value}>{children}</AppContext.Provider>;
}

export function useApp(): AppContextValue {
  const ctx = useContext(AppContext);
  if (!ctx) throw new Error('useApp must be used inside AppProvider');
  return ctx;
}
