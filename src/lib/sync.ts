import { idbDelete, idbGet, idbPut } from '../db/db';
import { exportBackup, importBackup, validateBackup, type BackupFile } from '../db/repository';

interface SyncWritable {
  write(data: string | Blob): Promise<void>;
  close(): Promise<void>;
}

interface SyncFileHandle {
  getFile(): Promise<File>;
  createWritable(): Promise<SyncWritable>;
}

export interface SyncFolderHandle {
  name: string;
  getFileHandle(name: string, options?: { create?: boolean }): Promise<SyncFileHandle>;
  queryPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor: { mode: 'readwrite' }): Promise<PermissionState>;
}

export interface SyncMeta {
  folderName: string;
  lastPushAt: number | null;
  lastPullAt: number | null;
}

const HANDLE_KEY = 'sync-folder-handle';
const META_KEY = 'sync-folder-meta';
export const SYNC_FILENAME = 'inkwell-backup.json';

export const EMPTY_SYNC_META: SyncMeta = { folderName: '', lastPushAt: null, lastPullAt: null };

type PickerWindow = Window & {
  showDirectoryPicker?: (options?: { id?: string; mode?: 'read' | 'readwrite' }) => Promise<SyncFolderHandle>;
};

export function isFolderSyncSupported(): boolean {
  if (typeof window === 'undefined') return false;
  return typeof (window as PickerWindow).showDirectoryPicker === 'function' && window.isSecureContext !== false;
}

export async function pickSyncFolder(): Promise<SyncFolderHandle | null> {
  const picker = (window as PickerWindow).showDirectoryPicker;
  if (!picker) throw new Error('This browser does not support folder sync. Use Export backup / Import backup instead.');
  try {
    return await picker({ id: 'inkwell-sync', mode: 'readwrite' });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') return null;
    throw err;
  }
}

export async function loadSyncHandle(): Promise<SyncFolderHandle | null> {
  try {
    return (await idbGet<SyncFolderHandle>('kv', HANDLE_KEY)) ?? null;
  } catch {
    return null;
  }
}

export async function rememberSyncHandle(handle: SyncFolderHandle): Promise<boolean> {
  try {
    await idbPut('kv', { key: HANDLE_KEY, value: handle });
    return true;
  } catch {
    return false;
  }
}

export async function forgetSyncHandle(): Promise<void> {
  await idbDelete('kv', HANDLE_KEY);
  await idbDelete('kv', META_KEY);
}

export async function loadSyncMeta(): Promise<SyncMeta> {
  const saved = await idbGet<{ key: string; value: SyncMeta }>('kv', META_KEY);
  return { ...EMPTY_SYNC_META, ...(saved?.value ?? {}) };
}

export async function saveSyncMeta(meta: SyncMeta): Promise<void> {
  await idbPut('kv', { key: META_KEY, value: meta });
}

export async function syncPermission(handle: SyncFolderHandle, request = false): Promise<boolean> {
  if (!handle.queryPermission) return true;
  const current = await handle.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') return true;
  if (!request || !handle.requestPermission) return false;
  return (await handle.requestPermission({ mode: 'readwrite' })) === 'granted';
}

/** Writes the full local backup into the chosen folder (e.g. a folder already synced by OneDrive, Drive or iCloud). */
export async function pushToSyncFolder(handle: SyncFolderHandle): Promise<{ backup: BackupFile; mode: 'written' }> {
  const backup = await exportBackup();
  const fileHandle = await handle.getFileHandle(SYNC_FILENAME, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(JSON.stringify(backup, null, 2));
  await writable.close();
  return { backup, mode: 'written' };
}

export async function readFromSyncFolder(handle: SyncFolderHandle): Promise<BackupFile> {
  let fileHandle: SyncFileHandle;
  try {
    fileHandle = await handle.getFileHandle(SYNC_FILENAME);
  } catch {
    throw new Error(`No ${SYNC_FILENAME} was found in “${handle.name}”. Push from a device first.`);
  }
  const file = await fileHandle.getFile();
  let raw: unknown;
  try {
    raw = JSON.parse(await file.text());
  } catch {
    throw new Error(`${SYNC_FILENAME} in “${handle.name}” is not readable JSON.`);
  }
  if (!validateBackup(raw)) {
    throw new Error(`${SYNC_FILENAME} in “${handle.name}” is not a valid INKWELL backup.`);
  }
  return raw;
}

export async function pullFromSyncFolder(handle: SyncFolderHandle): Promise<{ backup: BackupFile; result: { projects: number; records: number } }> {
  const backup = await readFromSyncFolder(handle);
  const result = await importBackup(backup);
  return { backup, result };
}
