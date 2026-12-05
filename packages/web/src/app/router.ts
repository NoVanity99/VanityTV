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
  expectForward();
  if (options?.replace) {
    window.location.replace(`#${to}`);
  } else {
    window.location.hash = to;
  }
}

export const href = (to: string): string => `#${to}`;

// ----- Returning to a screen -----
//
// When the user goes Back, the screen they return to should look the way they
// left it: same data, same scroll position, same focused item. Screens are
// identified by their full hash.

interface Snapshot {
  scrollY: number;
  /** href of the link that had focus, if it was a link. */
  focusHref: string | null;
}

const MAX_REMEMBERED = 40;
const snapshots = new Map<string, Snapshot>();
const dataCache = new Map<string, unknown>();
let currentHash = window.location.hash;
let returning = false;
let forwardPending = false;
let forwardTimer = 0;

/** Marks the hash change that is about to happen as a forward navigation. */
function expectForward(): void {
  forwardPending = true;
  // If no hash change follows (a link to the current screen), forget it.
  window.clearTimeout(forwardTimer);
  forwardTimer = window.setTimeout(() => {
    forwardPending = false;
  }, 500);
}

function remember<T>(map: Map<string, T>, key: string, value: T): void {
  map.delete(key);
  map.set(key, value);
  if (map.size > MAX_REMEMBERED) map.delete(map.keys().next().value as string);
}

/**
 * Starts tracking navigation. Must run before React subscribes to hash
 * changes, so the outgoing screen is still in the DOM when it is recorded.
 */
export function installRouter(): void {
  // A click on an in-app link is a forward navigation; a hash change with no
  // such click (or navigate() call) just before it is Back or Forward.
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target as Element | null;
      if (target?.closest?.('a[href^="#"]')) expectForward();
    },
    true,
  );
  window.addEventListener('hashchange', () => {
    const active = document.activeElement;
    remember(snapshots, currentHash, {
      scrollY: window.scrollY,
      focusHref: active instanceof HTMLAnchorElement ? active.getAttribute('href') : null,
    });
    returning = !forwardPending;
    forwardPending = false;
    currentHash = window.location.hash;
  });
}

/** True when the current screen was reached with Back/Forward rather than a link. */
export const isReturning = (): boolean => returning;

/** Data a screen loaded last time it was shown, for instant display on return. */
export function cachedData<T>(key: string): T | undefined {
  return dataCache.get(`${currentHash}|${key}`) as T | undefined;
}
export function cacheData(key: string, value: unknown): void {
  remember(dataCache, `${currentHash}|${key}`, value);
}

/**
 * Puts scroll and focus back where they were on this screen. Returns false
 * when there is nothing to restore (first visit) so the caller can apply its
 * default. Safe to call again as more of the screen loads.
 */
export function restoreScreen(): boolean {
  const snapshot = returning ? snapshots.get(currentHash) : undefined;
  if (!snapshot) return false;
  window.scrollTo(0, snapshot.scrollY);
  if (!snapshot.focusHref) return false;
  const links = document.querySelectorAll<HTMLAnchorElement>('a[href]');
  for (let i = 0; i < links.length; i++) {
    const link = links[i] as HTMLAnchorElement;
    if (link.getAttribute('href') === snapshot.focusHref && link.tabIndex >= 0) {
      link.focus({ preventScroll: true });
      // Rows scroll sideways; bring the card into view without moving the page.
      const scroller = link.closest('.row-scroller');
      if (scroller) scroller.scrollLeft = Math.max(0, link.offsetLeft - scroller.clientWidth / 2 + link.offsetWidth / 2);
      return document.activeElement === link;
    }
  }
  return false;
}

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
