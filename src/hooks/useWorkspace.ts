import { useCallback, useEffect, useRef, useState } from 'react';
import type { WorkspaceData, WorkspaceKey } from '../types';
import { loadWorkspace, putEntity, removeEntity } from '../db/repository';
import type { ProjectStore } from '../db/db';

type ItemOf<K extends WorkspaceKey> = WorkspaceData[K][number];

function sortList<K extends WorkspaceKey>(key: K, list: WorkspaceData[K]): WorkspaceData[K] {
  const arr = [...list] as ItemOf<K>[];
  switch (key) {
    case 'chapters':
    case 'folders':
    case 'timeline':
    case 'beats':
      arr.sort((a, b) => (a as { order: number }).order - (b as { order: number }).order);
      break;
    case 'versions':
    case 'suggestions':
      arr.sort((a, b) => (b as { createdAt: number }).createdAt - (a as { createdAt: number }).createdAt);
      break;
    case 'sessions':
      arr.sort((a, b) => (b as { startedAt: number }).startedAt - (a as { startedAt: number }).startedAt);
      break;
    case 'research':
      arr.sort((a, b) => {
        const x = a as unknown as { pinned: boolean; updatedAt: number };
        const y = b as unknown as { pinned: boolean; updatedAt: number };
        if (x.pinned !== y.pinned) return x.pinned ? -1 : 1;
        return y.updatedAt - x.updatedAt;
      });
      break;
    default:
      break;
  }
  return arr as WorkspaceData[K];
}

export function useWorkspace(projectId: string | undefined) {
  const [data, setData] = useState<WorkspaceData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const reload = useCallback(async () => {
    if (!projectId) {
      setData(null);
      setLoading(false);
      return;
    }
    const req = ++requestRef.current;
    try {
      setError(null);
      const next = await loadWorkspace(projectId);
      if (req === requestRef.current) setData(next);
    } catch (err) {
      if (req === requestRef.current) {
        console.error('Failed to load workspace', err);
        setError(err instanceof Error ? err.message : 'Could not load this project.');
      }
    } finally {
      if (req === requestRef.current) setLoading(false);
    }
  }, [projectId]);

  useEffect(() => {
    setLoading(true);
    setData(null);
    void reload();
  }, [reload]);

  const save = useCallback(
    async <K extends WorkspaceKey>(key: K, item: ItemOf<K>): Promise<ItemOf<K>> => {
      if (!projectId) throw new Error('No project selected');
      await putEntity(key as ProjectStore, item as never);
      setData((prev) => {
        if (!prev) return prev;
        const list = prev[key] as ItemOf<K>[];
        const exists = list.some((i) => (i as { id: string }).id === (item as { id: string }).id);
        const nextList = exists
          ? list.map((i) => ((i as { id: string }).id === (item as { id: string }).id ? item : i))
          : [...list, item];
        return { ...prev, [key]: sortList(key, nextList as WorkspaceData[K]) };
      });
      return item;
    },
    [projectId],
  );

  const remove = useCallback(
    async <K extends WorkspaceKey>(key: K, id: string): Promise<void> => {
      if (!projectId) throw new Error('No project selected');
      await removeEntity(key as ProjectStore, id);
      setData((prev) => {
        if (!prev) return prev;
        const list = prev[key] as { id: string }[];
        return { ...prev, [key]: list.filter((i) => i.id !== id) } as WorkspaceData;
      });
    },
    [projectId],
  );

  const saveMany = useCallback(
    async <K extends WorkspaceKey>(key: K, items: ItemOf<K>[]): Promise<void> => {
      if (!projectId) throw new Error('No project selected');
      for (const item of items) {
        await putEntity(key as ProjectStore, item as never);
      }
      setData((prev) => {
        if (!prev) return prev;
        const list = prev[key] as ItemOf<K>[];
        const ids = new Set(items.map((i) => (i as { id: string }).id));
        const nextList = [...list.filter((i) => !ids.has((i as { id: string }).id)), ...items];
        return { ...prev, [key]: sortList(key, nextList as WorkspaceData[K]) };
      });
    },
    [projectId],
  );

  return { data, loading, error, reload, save, saveMany, remove };
}
