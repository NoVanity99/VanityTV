import { useSyncExternalStore } from 'react';

/**
 * Minimal hash router. Hash URLs work when the app is loaded from file://
 * inside a TV or desktop package, where there is no server to rewrite paths.
 */
export interface Route {
  /** e.g. "/library/abc" */
  path: string;
  /** Path split on "/", without empty parts: ["library", "abc"]. */
  segments: string[];
  query: Record<string, string>;
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}

export function parseRoute(hash: string): Route {
  const raw = hash.replace(/^#/, '') || '/';
  const cut = raw.indexOf('?');
  const path = cut === -1 ? raw : raw.slice(0, cut);
  const query: Record<string, string> = {};
  if (cut !== -1) {
    for (const pair of raw.slice(cut + 1).split('&')) {
      if (!pair) continue;
      const eq = pair.indexOf('=');
      const key = safeDecode(eq === -1 ? pair : pair.slice(0, eq));
      query[key] = eq === -1 ? '' : safeDecode(pair.slice(eq + 1).replace(/\+/g, ' '));
    }
  }
  return { path, segments: path.split('/').filter(Boolean).map(safeDecode), query };
}

export function buildPath(path: string, query?: Record<string, string | null | undefined>): string {
  const pairs: string[] = [];
  for (const key of Object.keys(query ?? {})) {
    const value = query?.[key];
    if (value !== null && value !== undefined && value !== '') {
      pairs.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
    }
  }
  return pairs.length ? `${path}?${pairs.join('&')}` : path;
}

/** `replace` swaps the current history entry (use for sort/filter changes). */
export function navigate(to: string, options?: { replace?: boolean }): void {
  if (options?.replace) {
    window.location.replace(`#${to}`);
  } else {
    window.location.hash = to;
  }
}

export const href = (to: string): string => `#${to}`;

function subscribe(onChange: () => void): () => void {
  window.addEventListener('hashchange', onChange);
  return () => window.removeEventListener('hashchange', onChange);
}

let cachedHash: string | null = null;
let cachedRoute: Route = parseRoute('');

export function useRoute(): Route {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  if (hash !== cachedHash) {
    cachedHash = hash;
    cachedRoute = parseRoute(hash);
  }
  return cachedRoute;
}
