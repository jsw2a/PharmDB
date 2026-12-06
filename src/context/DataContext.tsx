import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { decodeDataset, type EncodedDataset } from '../data/encode.ts';
import type { CodeDefinitions, DatasetMeta } from '../data/schema.ts';
import { buildDb, type Db } from '../lib/model.ts';
import { todayIso } from '../lib/format.ts';

type State =
  | { status: 'loading'; meta: DatasetMeta | null }
  | { status: 'ready'; meta: DatasetMeta; db: Db }
  | { status: 'error'; meta: DatasetMeta | null; error: string };

interface DataContextValue {
  state: State;
  today: string;
  retry: () => void;
}

const DataContext = createContext<DataContextValue | null>(null);

const dataUrl = (file: string, version?: string) =>
  `${import.meta.env.BASE_URL}data/${file}${version ? `?v=${encodeURIComponent(version)}` : ''}`;

async function getJson<T>(url: string, cache: RequestCache = 'default'): Promise<T> {
  const res = await fetch(url, { cache });
  if (!res.ok) throw new Error(`Could not load ${url.split('?')[0]} (HTTP ${res.status})`);
  return (await res.json()) as T;
}

export function DataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<State>({ status: 'loading', meta: null });
  const [attempt, setAttempt] = useState(0);
  const [today] = useState(() => todayIso());

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let meta: DatasetMeta | null = null;
      try {
        // meta.json is small and always revalidated; the large files are
        // versioned by processing time (not just the FDA checksum), so a
        // reprocessed dataset or refreshed code definitions are never served
        // from a stale browser cache.
        meta = await getJson<DatasetMeta>(dataUrl('meta.json'), 'no-cache');
        if (cancelled) return;
        setState({ status: 'loading', meta });
        const version = meta.processedAt;
        const [encoded, codes] = await Promise.all([
          getJson<EncodedDataset>(dataUrl('orangebook.json', version)),
          getJson<CodeDefinitions>(dataUrl('codes.json', version)),
        ]);
        const db = buildDb(decodeDataset(encoded), meta, codes);
        if (!cancelled) setState({ status: 'ready', meta, db });
      } catch (err) {
        if (!cancelled) setState({ status: 'error', meta, error: (err as Error).message });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const retry = useCallback(() => {
    setState((s) => ({ status: 'loading', meta: s.meta }));
    setAttempt((a) => a + 1);
  }, []);

  return <DataContext.Provider value={{ state, today, retry }}>{children}</DataContext.Provider>;
}

export function useData(): DataContextValue {
  const ctx = useContext(DataContext);
  if (!ctx) throw new Error('useData must be used inside <DataProvider>');
  return ctx;
}
