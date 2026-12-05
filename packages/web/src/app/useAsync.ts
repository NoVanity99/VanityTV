import { useCallback, useEffect, useState } from 'react';
import { cacheData, cachedData, isReturning } from './router';

export type AsyncState<T> =
  | { status: 'loading'; data?: undefined; error?: undefined }
  | { status: 'ready'; data: T; error?: undefined }
  | { status: 'error'; data?: undefined; error: unknown };

function initial<T>(key: string): AsyncState<T> {
  const cached = isReturning() ? cachedData<T>(key) : undefined;
  return cached === undefined ? { status: 'loading' } : { status: 'ready', data: cached };
}

/**
 * Runs `load` when `key` changes and tracks loading / ready / error.
 * Keys must be unique per kind of data on a screen (prefix them: "item:…",
 * "seasons:…"), because they also name the cached copy.
 * Results of an outdated run are ignored.
 *
 * When the user comes Back to a screen, what it showed last time appears
 * immediately and is then refreshed in the background, so the screen can
 * restore scroll and focus without waiting for the network.
 */
export function useAsync<T>(load: () => Promise<T>, key: string): AsyncState<T> & { reload: () => void } {
  const [state, setState] = useState<AsyncState<T>>(() => initial(key));
  const [run, setRun] = useState({ key, attempt: 0 });

  if (run.key !== key) {
    // Key changed: reset during render so stale data is never shown under a new key.
    setRun({ key, attempt: 0 });
    setState(initial(key));
  }

  useEffect(() => {
    let current = true;
    // Keep showing data we already have for this key while it refreshes.
    setState((previous) => (previous.status === 'ready' && run.attempt === 0 ? previous : { status: 'loading' }));
    load().then(
      (data) => {
        if (!current) return;
        cacheData(key, data);
        setState({ status: 'ready', data });
      },
      (error: unknown) => {
        // A failed background refresh leaves the data on screen.
        if (current) setState((previous) => (previous.status === 'ready' ? previous : { status: 'error', error }));
      },
    );
    return () => {
      current = false;
    };
    // `load` is intentionally not a dependency: `key` says when to rerun.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [run]);

  const reload = useCallback(() => setRun((r) => ({ key: r.key, attempt: r.attempt + 1 })), []);
  return { ...state, reload };
}
