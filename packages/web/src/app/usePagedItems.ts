import { useCallback, useEffect, useRef, useState } from 'react';
import type { Page } from '@vanitytv/core';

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
  const [state, setState] = useState<PagedState<T>>(EMPTY);
  const next = useRef<number | null>(0);
  const busy = useRef(false);
  const run = useRef(0);
  const loader = useRef(loadPage);
  loader.current = loadPage;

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
        setState((s) => ({
          status: 'ready',
          items: first ? page.items : s.items.concat(page.items),
          total: page.total,
          hasMore: page.nextStartIndex !== null,
        }));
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
    next.current = 0;
    fetchPage(true);
  }, [key, fetchPage]);

  const loadMore = useCallback(() => fetchPage(false), [fetchPage]);
  const retry = useCallback(() => fetchPage(next.current === 0), [fetchPage]);
  return { ...state, loadMore, retry };
}
