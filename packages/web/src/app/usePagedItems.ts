import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from '@vanitytv/core';
import { cacheData, cachedData, isReturning } from './router';

export interface PagedState<T> {
  status: 'loading' | 'ready' | 'loadingMore' | 'error' | 'moreError';
  items: T[];
  total: number;
  hasMore: boolean;
  error?: unknown;
}

const EMPTY: PagedState<never> = { status: 'loading', items: [], total: 0, hasMore: false };

/** Loads a list page by page; starts over whenever `key` changes. */
export function usePagedItems<T>(
  loadPage: (startIndex: number) => Promise<Page<T>>,
  key: string,
): PagedState<T> & { loadMore: () => void; retry: () => void } {
  // Coming Back to a long grid: reuse the pages already loaded, so the poster
  // the user left from is still there to return to.
  const restored = useRef(isReturning() ? cachedData<{ state: PagedState<T>; next: number | null }>(key) : undefined);
  const [state, setState] = useState<PagedState<T>>(restored.current?.state ?? EMPTY);
  const next = useRef<number | null>(restored.current ? restored.current.next : 0);
  const busy = useRef(false);
  const run = useRef(0);
  const loader = useRef(loadPage);
  loader.current = loadPage;
  const keyRef = useRef(key);
  keyRef.current = key;

  const fetchPage = useCallback((first: boolean) => {
    const startIndex = first ? 0 : next.current;
    if (startIndex === null || busy.current) return;
    busy.current = true;
    const thisRun = run.current;
    setState((s) => (first ? EMPTY : { ...s, status: 'loadingMore', error: undefined }));
    loader.current(startIndex).then(
      (page) => {
        if (thisRun !== run.current) return;
        busy.current = false;
        next.current = page.nextStartIndex;
        setState((s) => {
          const updated: PagedState<T> = {
            status: 'ready',
            items: first ? page.items : s.items.concat(page.items),
            total: page.total,
            hasMore: page.nextStartIndex !== null,
          };
          cacheData(keyRef.current, { state: updated, next: page.nextStartIndex });
          return updated;
        });
      },
      (error: unknown) => {
        if (thisRun !== run.current) return;
        busy.current = false;
        setState((s) => ({ ...s, status: first ? 'error' : 'moreError', error }));
      },
    );
  }, []);

  useEffect(() => {
    run.current += 1;
    busy.current = false;
    if (restored.current) {
      // First run after a restore: the state is already in place.
      restored.current = undefined;
      return;
    }
    next.current = 0;
    fetchPage(true);
  }, [key, fetchPage]);

  const loadMore = useCallback(() => fetchPage(false), [fetchPage]);
  const retry = useCallback(() => fetchPage(next.current === 0), [fetchPage]);
  return { ...state, loadMore, retry };
}
