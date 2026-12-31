import type {
  AiBackend,
  AiSettings,
  Chapter,
  CoverTheme,
  Folder,
  Project,
  ProjectType,
  Settings,
  Version,
  VersionReason,
  WorkspaceData,
  WritingMode,
} from '../types';
import { WRITING_MODES } from '../types';
import { isThemeId } from '../lib/themes';
import { countWords, htmlToPlainText, stripMarkersHtml, todayKey, uid } from '../lib/text';
import {
  PROJECT_STORES,
  idbDelete,
  idbDeleteByProject,
  idbGet,
  idbGetAll,
  idbGetByProject,
  idbPut,
  idbPutMany,
  type ProjectStore,
} from './db';

const SETTINGS_KEY = 'app-settings';

export const DEFAULT_SETTINGS: Settings = {
  theme: 'light',
  editorFont: 'serif',
  editorFontSize: 19,
  editorLineHeight: 1.8,
  editorWidth: 'classic',
  defaultMode: 'drafting',
  dailyGoalDefault: 500,
  ai: {
    provider: 'cloud',
    backend: 'pollinations',
    apiKeys: {},
    baseUrl: '',
    model: '',
    customInstructions:
      'Preserve my voice. Prefer concrete images over abstractions. Do not add new plot facts, characters, or canon details that are not already on the page.',
    temperature: 0.7,
    preserveVoice: true,
  },
};

const AI_BACKENDS: AiBackend[] = ['pollinations', 'gemini', 'groq', 'openrouter', 'mistral', 'custom', 'proxy'];

export function normalizeAiSettings(raw: Partial<AiSettings> | undefined): AiSettings {
  const base: AiSettings = { ...DEFAULT_SETTINGS.ai, apiKeys: {} };
  if (!raw || typeof raw !== 'object') return base;
  // Builds before the free cloud models stored no `backend` and defaulted to the offline engine.
  // Upgrade those settings so existing users get the smart model immediately.
  const legacy = !('backend' in raw);
  const backend: AiBackend = typeof raw.backend === 'string' && (AI_BACKENDS as string[]).includes(raw.backend) ? raw.backend : 'pollinations';
  const apiKeys: Partial<Record<AiBackend, string>> = {};
  if (raw.apiKeys && typeof raw.apiKeys === 'object') {
    for (const b of AI_BACKENDS) {
      const value = (raw.apiKeys as Record<string, unknown>)[b];
      if (typeof value === 'string' && value.trim()) apiKeys[b] = value.trim();
    }
  }
  return {
    provider: legacy ? 'cloud' : raw.provider === 'local' ? 'local' : 'cloud',
    backend,
    apiKeys,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : '',
    model: legacy ? '' : typeof raw.model === 'string' ? raw.model : '',
    customInstructions: typeof raw.customInstructions === 'string' ? raw.customInstructions : base.customInstructions,
    temperature:
      typeof raw.temperature === 'number' && Number.isFinite(raw.temperature)
        ? Math.min(1.2, Math.max(0, raw.temperature))
        : base.temperature,
    preserveVoice: raw.preserveVoice !== false,
  };
}

let initPromise: Promise<{ settings: Settings; projects: Project[] }> | null = null;

export async function loadSettings(): Promise<Settings> {
  const saved = await idbGet<{ key: string; value: Partial<Settings> }>('kv', SETTINGS_KEY);
  if (!saved) return { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, apiKeys: {} } };
  const stored = saved.value ?? {};
  const theme = stored.theme === 'system' || isThemeId(stored.theme) ? stored.theme : DEFAULT_SETTINGS.theme;
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    theme,
    ai: normalizeAiSettings(stored.ai),
  };
}

export async function saveSettings(settings: Settings): Promise<void> {
  await idbPut('kv', { key: SETTINGS_KEY, value: settings });
}

export async function listProjects(): Promise<Project[]> {
  const projects = await idbGetAll<Project>('projects');
  return projects.sort((a, b) => {
    if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
    return b.lastOpenedAt - a.lastOpenedAt;
  });
}

export async function getProject(id: string): Promise<Project | undefined> {
  return idbGet<Project>('projects', id);
}

export async function saveProject(project: Project): Promise<void> {
  await idbPut('projects', project);
}

// Earlier builds pre-seeded a demo manuscript. The studio now opens blank, so any
// project flagged as a sample is removed on start; user-created projects are never touched.
async function removeSampleProjects(): Promise<void> {
  const projects = await idbGetAll<Project>('projects');
  for (const project of projects) {
    if (project.sample === true) await deleteProject(project.id);
  }
}

export async function initApp(): Promise<{ settings: Settings; projects: Project[] }> {
  if (initPromise) return initPromise;
  initPromise = (async () => {
    const settings = await loadSettings();
    await saveSettings(settings);
    await removeSampleProjects();
    return { settings, projects: await listProjects() };
  })();
  try {
    return await initPromise;
  } catch (err) {
    initPromise = null;
    throw err;
  }
}

export async function loadWorkspace(projectId: string): Promise<WorkspaceData> {
  const entries = await Promise.all(
    PROJECT_STORES.map(async (store) => [store, await idbGetByProject<{ id: string }>(store, projectId)] as const),
  );
  const raw = Object.fromEntries(entries) as unknown as WorkspaceData;
  return {
    chapters: [...raw.chapters].sort((a, b) => a.order - b.order),
    folders: [...raw.folders].sort((a, b) => a.order - b.order),
    characters: [...raw.characters].sort((a, b) => a.createdAt - b.createdAt),
    relationships: [...raw.relationships].sort((a, b) => a.createdAt - b.createdAt),
    settings: [...raw.settings],
    worldbuilding: [...raw.worldbuilding].sort((a, b) => a.createdAt - b.createdAt),
    plotThreads: [...raw.plotThreads].sort((a, b) => a.createdAt - b.createdAt),
    timeline: [...raw.timeline].sort((a, b) => a.order - b.order),
    beats: [...raw.beats].sort((a, b) => a.order - b.order),
    research: [...raw.research].sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      return b.updatedAt - a.updatedAt;
    }),
    versions: [...raw.versions].sort((a, b) => b.createdAt - a.createdAt),
    suggestions: [...raw.suggestions].sort((a, b) => b.createdAt - a.createdAt),
    sessions: [...raw.sessions].sort((a, b) => b.startedAt - a.startedAt),
    canonFacts: [...raw.canonFacts].sort((a, b) => a.createdAt - b.createdAt),
  };
}

export async function putEntity<K extends ProjectStore>(
  store: K,
  value: WorkspaceData[K][number],
): Promise<void> {
  await idbPut(store, value);
}

export async function removeEntity(store: ProjectStore, id: string): Promise<void> {
  await idbDelete(store, id);
}

export async function deleteProject(projectId: string): Promise<void> {
  for (const store of PROJECT_STORES) {
    await idbDeleteByProject(store, projectId);
  }
  const kvRows = await idbGetAll<{ key: string }>('kv');
  await Promise.all(
    kvRows.filter((row) => row.key.startsWith(`chat:${projectId}:`)).map((row) => idbDelete('kv', row.key)),
  );
  await idbDelete('projects', projectId);
}

export interface NewProjectInput {
  title: string;
  type: ProjectType;
  genre: string;
  synopsis?: string;
  targetWords?: number;
  dailyTarget?: number;
  deadline?: string | null;
  cover?: CoverTheme;
  author?: string;
}

export async function createProject(input: NewProjectInput): Promise<Project> {
  const now = Date.now();
  const projectId = uid('prj');
  const project: Project = {
    id: projectId,
    title: input.title.trim() || 'Untitled Manuscript',
    author: input.author?.trim() ?? '',
    type: input.type,
    genre: input.genre,
    synopsis: input.synopsis ?? '',
    targetWords: Math.max(0, input.targetWords ?? 30000),
    dailyTarget: Math.max(0, input.dailyTarget ?? 500),
    deadline: input.deadline ?? null,
    cover: input.cover ?? 'forest',
    pinned: false,
    tags: [],
    currentMode: 'drafting',
    dailyWords: {},
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
  };
  const firstTitle =
    input.type === 'Essay' ? 'Draft' : input.type === 'Short Story' ? 'Scene One' : input.type === 'Poetry' ? 'Poem One' : 'Chapter One';
  const chapter: Chapter = {
    id: uid('chp'),
    projectId,
    folderId: null,
    title: firstTitle,
    kind: 'chapter',
    content: '',
    order: 0,
    status: 'outline',
    summary: '',
    outline: '',
    notes: '',
    targetWords: 1500,
    createdAt: now,
    updatedAt: now,
  };
  await saveProject(project);
  await idbPut('chapters', chapter);
  return project;
}

export async function duplicateProject(projectId: string): Promise<Project | null> {
  const original = await getProject(projectId);
  if (!original) return null;
  const data = await loadWorkspace(projectId);
  const now = Date.now();
  const newId = uid('prj');

  const folderMap = new Map(data.folders.map((f) => [f.id, uid('fld')]));
  const chapterMap = new Map(data.chapters.map((c) => [c.id, uid('chp')]));
  const charMap = new Map(data.characters.map((c) => [c.id, uid('chr')]));
  const mapChapter = (id: string | null) => (id ? chapterMap.get(id) ?? null : null);

  const project: Project = {
    ...original,
    id: newId,
    title: `${original.title} (copy)`,
    sample: false,
    pinned: false,
    tags: [...original.tags],
    dailyWords: {},
    deadline: null,
    createdAt: now,
    updatedAt: now,
    lastOpenedAt: now,
  };

  const folders: Folder[] = data.folders.map((f) => ({ ...f, id: folderMap.get(f.id)!, projectId: newId }));
  const chapters: Chapter[] = data.chapters.map((c) => ({
    ...c,
    id: chapterMap.get(c.id)!,
    projectId: newId,
    folderId: c.folderId ? folderMap.get(c.folderId) ?? null : null,
    createdAt: now,
    updatedAt: now,
  }));
  const characters = data.characters.map((c) => ({ ...c, id: charMap.get(c.id)!, projectId: newId }));
  const relationships = data.relationships.map((r) => ({
    ...r,
    id: uid('rel'),
    projectId: newId,
    fromId: charMap.get(r.fromId) ?? r.fromId,
    toId: charMap.get(r.toId) ?? r.toId,
  }));
  const settings = data.settings.map((s) => ({ ...s, id: uid('set'), projectId: newId }));
  const worldbuilding = data.worldbuilding.map((w) => ({ ...w, id: uid('wld'), projectId: newId }));
  const plotThreads = data.plotThreads.map((t) => ({
    ...t,
    id: uid('thr'),
    projectId: newId,
    setupChapterId: mapChapter(t.setupChapterId),
    payoffChapterId: mapChapter(t.payoffChapterId),
  }));
  const timeline = data.timeline.map((t) => ({
    ...t,
    id: uid('evt'),
    projectId: newId,
    chapterId: mapChapter(t.chapterId),
    characterIds: t.characterIds.map((id) => charMap.get(id) ?? id),
  }));
  const beats = data.beats.map((b) => ({
    ...b,
    id: uid('bat'),
    projectId: newId,
    chapterId: mapChapter(b.chapterId),
  }));
  const research = data.research.map((r) => ({
    ...r,
    id: uid('res'),
    projectId: newId,
    chapterId: mapChapter(r.chapterId),
  }));
  const canonFacts = data.canonFacts.map((f) => ({
    ...f,
    id: uid('can'),
    projectId: newId,
    sourceChapterId: mapChapter(f.sourceChapterId),
  }));
  const versions = data.versions.map((v) => ({
    ...v,
    id: uid('ver'),
    projectId: newId,
    chapterId: chapterMap.get(v.chapterId) ?? v.chapterId,
  }));

  await saveProject(project);
  const groups: [ProjectStore, { id: string }[]][] = [
    ['folders', folders],
    ['chapters', chapters],
    ['characters', characters],
    ['relationships', relationships],
    ['settings', settings],
    ['worldbuilding', worldbuilding],
    ['plotThreads', plotThreads],
    ['timeline', timeline],
    ['beats', beats],
    ['research', research],
    ['canonFacts', canonFacts],
    ['versions', versions],
  ];
  for (const [store, items] of groups) {
    await idbPutMany(store, items);
  }
  return project;
}

export function buildVersion(params: {
  projectId: string;
  chapterId: string;
  chapterTitle: string;
  content: string;
  label: string;
  reason: VersionReason;
}): Version {
  const plain = htmlToPlainText(stripMarkersHtml(params.content));
  return {
    id: uid('ver'),
    projectId: params.projectId,
    chapterId: params.chapterId,
    chapterTitle: params.chapterTitle,
    content: stripMarkersHtml(params.content),
    wordCount: countWords(plain),
    label: params.label,
    reason: params.reason,
    createdAt: Date.now(),
  };
}

export interface BackupFile {
  app: 'inkwell-backup';
  version: 1;
  exportedAt: number;
  settings: Settings;
  projects: Project[];
  data: Record<ProjectStore, { id: string }[]>;
}

export async function exportBackup(): Promise<BackupFile> {
  const [settings, projects] = await Promise.all([loadSettings(), idbGetAll<Project>('projects')]);
  const entries = await Promise.all(
    PROJECT_STORES.map(async (store) => [store, await idbGetAll<{ id: string }>(store)] as const),
  );
  return {
    app: 'inkwell-backup',
    version: 1,
    exportedAt: Date.now(),
    // API keys are local-only secrets: backups and folder sync never carry them.
    settings: { ...settings, ai: { ...settings.ai, apiKeys: {} } },
    projects,
    data: Object.fromEntries(entries) as Record<ProjectStore, { id: string }[]>,
  };
}

export function validateBackup(raw: unknown): raw is BackupFile {
  if (!raw || typeof raw !== 'object') return false;
  const r = raw as Partial<BackupFile>;
  if (r.app !== 'inkwell-backup' || r.version !== 1) return false;
  if (!Array.isArray(r.projects) || !r.data || typeof r.data !== 'object') return false;
  if (!r.projects.every((p) => p && typeof p.id === 'string' && typeof p.title === 'string')) return false;
  for (const store of PROJECT_STORES) {
    if (!Array.isArray((r.data as Record<string, unknown>)[store])) return false;
  }
  return true;
}

export async function importBackup(backup: BackupFile): Promise<{ projects: number; records: number }> {
  await idbPutMany('projects', backup.projects);
  let records = 0;
  for (const store of PROJECT_STORES) {
    const items = backup.data[store] ?? [];
    await idbPutMany(store, items);
    records += items.length;
  }
  if (backup.settings) {
    const current = await loadSettings();
    const mergedAi = normalizeAiSettings({ ...(backup.settings.ai ?? {}), apiKeys: {} });
    // Never read keys from a backup file, and never wipe the keys already saved in this browser.
    mergedAi.apiKeys = { ...current.ai.apiKeys };
    const merged: Settings = { ...DEFAULT_SETTINGS, ...backup.settings, ai: mergedAi };
    await saveSettings(merged);
  }
  initPromise = null;
  return { projects: backup.projects.length, records };
}

let sessionCounter = 0;
export function localSessionId(): string {
  sessionCounter += 1;
  return `sess-${todayKey()}-${sessionCounter}`;
}

export function modeDefaults(mode: WritingMode) {
  return WRITING_MODES.find((m) => m.id === mode) ?? WRITING_MODES[0];
}

export { uid };
