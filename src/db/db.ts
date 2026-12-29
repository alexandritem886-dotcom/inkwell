import { openDB, type IDBPDatabase } from 'idb';

export const DB_NAME = 'inkwell-db';
export const DB_VERSION = 1;

export const PROJECT_STORES = [
  'chapters',
  'folders',
  'characters',
  'relationships',
  'settings',
  'worldbuilding',
  'plotThreads',
  'timeline',
  'beats',
  'research',
  'versions',
  'suggestions',
  'sessions',
  'canonFacts',
] as const;

export type ProjectStore = (typeof PROJECT_STORES)[number];

let dbPromise: Promise<IDBPDatabase> | null = null;

export function getDb(): Promise<IDBPDatabase> {
  if (!dbPromise) {
    dbPromise = openDB(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('projects')) {
          db.createObjectStore('projects', { keyPath: 'id' });
        }
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv', { keyPath: 'key' });
        }
        for (const store of PROJECT_STORES) {
          if (!db.objectStoreNames.contains(store)) {
            const os = db.createObjectStore(store, { keyPath: 'id' });
            os.createIndex('projectId', 'projectId', { unique: false });
          }
        }
      },
    });
  }
  return dbPromise;
}

export async function idbGetAll<T>(store: string): Promise<T[]> {
  const db = await getDb();
  return (await db.getAll(store)) as T[];
}

export async function idbGet<T>(store: string, key: string): Promise<T | undefined> {
  const db = await getDb();
  return (await db.get(store, key)) as T | undefined;
}

export async function idbPut<T>(store: string, value: T): Promise<void> {
  const db = await getDb();
  await db.put(store, value);
}

export async function idbPutMany<T>(store: string, values: T[]): Promise<void> {
  if (!values.length) return;
  const db = await getDb();
  const tx = db.transaction(store, 'readwrite');
  await Promise.all([...values.map((v) => tx.store.put(v)), tx.done]);
}

export async function idbDelete(store: string, key: string): Promise<void> {
  const db = await getDb();
  await db.delete(store, key);
}

export async function idbGetByProject<T>(store: ProjectStore, projectId: string): Promise<T[]> {
  const db = await getDb();
  return (await db.getAllFromIndex(store, 'projectId', projectId)) as T[];
}

export async function idbDeleteByProject(store: ProjectStore, projectId: string): Promise<void> {
  const db = await getDb();
  const tx = db.transaction(store, 'readwrite');
  const index = tx.store.index('projectId');
  let cursor = await index.openCursor(IDBKeyRange.only(projectId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}
