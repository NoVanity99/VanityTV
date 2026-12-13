import { pickNext, type Direction } from './spatial';

/**
 * Remote-control navigation built on real DOM focus, so mouse, touch,
 * keyboard Tab and TV remotes all drive the same focus state.
 *
 * - Arrow keys move focus to the nearest focusable element in that direction.
 * - Enter activates it (native button/link/form behaviour).
 * - Back (Escape, browser back key, webOS 461, Tizen 10009) runs the most
 *   recently registered back handler.
 * - An element with [data-focus-trap] confines navigation to its subtree
 *   (dialogs, the player overlay).
 */

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

const ARROWS: Record<string, Direction> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
};
// Old TV engines report arrows only through keyCode.
const ARROW_CODES: Record<number, Direction> = { 37: 'left', 38: 'up', 39: 'right', 40: 'down' };
const BACK_KEYS = new Set(['Escape', 'GoBack', 'BrowserBack', 'XF86Back']);
const BACK_CODES = new Set([461, 10009]);

type BackHandler = () => boolean | void;
const backHandlers: BackHandler[] = [];

/** Registers a Back handler; the newest one wins. Return false to pass to the next. */
export function pushBackHandler(handler: BackHandler): () => void {
  backHandlers.push(handler);
  return () => {
    const index = backHandlers.lastIndexOf(handler);
    if (index >= 0) backHandlers.splice(index, 1);
  };
}

function scopeRoot(): ParentNode {
  const traps = document.querySelectorAll('[data-focus-trap]');
  return traps.length > 0 ? (traps[traps.length - 1] as Element) : document;
}

function isVisible(el: HTMLElement): boolean {
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && getComputedStyle(el).visibility !== 'hidden';
}

function focusables(): HTMLElement[] {
  // tabindex="-1" marks pointer-only controls; remotes skip them.
  return Array.from(scopeRoot().querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.tabIndex >= 0 && isVisible(el));
}

function focusElement(el: HTMLElement): void {
  el.focus({ preventScroll: true });
  if (typeof el.scrollIntoView !== 'function') return;
  // Things at the top of a page (the home banner) keep the page at the top,
  // so the navigation bar stays in view, as long as they fit on screen there.
  // On very short screens (a phone held sideways) nothing fits; the top, with
  // the tabs, is still the better place to start.
  const fits = el.getBoundingClientRect().bottom + window.pageYOffset <= window.innerHeight;
  if (el.closest('[data-scroll-top]') && (fits || window.innerHeight < 560)) {
    window.scrollTo(0, 0);
    return;
  }
  // Keep the focused item away from the screen edges so the user can always
  // see what comes next, in rows and in grids.
  try {
    el.scrollIntoView({ block: 'center', inline: 'center' });
  } catch {
    el.scrollIntoView(false);
  }
}

/** Focuses the preferred starting element of the current scope. */
export function focusFirst(): void {
  const root = scopeRoot();
  const preferred = root.querySelector<HTMLElement>('[data-autofocus]');
  const target = preferred && isVisible(preferred) ? preferred : focusables()[0];
  if (target) focusElement(target);
}

function isTextField(el: Element | null): el is HTMLInputElement | HTMLTextAreaElement {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !/^(button|checkbox|radio|range|submit|reset)$/.test(el.type);
}

/** Inside a text field, left/right move the caret until it hits the end. */
function caretBlocksMove(el: HTMLInputElement | HTMLTextAreaElement, direction: Direction): boolean {
  if (direction === 'up' || direction === 'down') return el instanceof HTMLTextAreaElement;
  let start: number | null;
  let end: number | null;
  try {
    start = el.selectionStart;
    end = el.selectionEnd;
  } catch {
    return false;
  }
  if (start === null || end === null) return false;
  if (start !== end) return true;
  return direction === 'left' ? start > 0 : start < el.value.length;
}

function move(direction: Direction): boolean {
  const active = document.activeElement as HTMLElement | null;
  const all = focusables();
  if (!active || active === document.body || all.indexOf(active) === -1) {
    focusFirst();
    return true;
  }
  const others = all.filter((el) => el !== active);
  const index = pickNext(
    active.getBoundingClientRect(),
    others.map((el) => el.getBoundingClientRect()),
    direction,
  );
  const target = others[index];
  if (!target) return false;
  focusElement(target);
  return true;
}

function onKeyDown(event: KeyboardEvent): void {
  if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
  document.documentElement.setAttribute('data-input', 'keys');

  const active = document.activeElement;
  const direction = ARROWS[event.key] ?? ARROW_CODES[event.keyCode];
  if (direction) {
    if (isTextField(active) && caretBlocksMove(active, direction)) return;
    if (active instanceof HTMLSelectElement && (direction === 'up' || direction === 'down')) return;
    if (move(direction)) event.preventDefault();
    return;
  }

  const isBack =
    BACK_KEYS.has(event.key) ||
    BACK_CODES.has(event.keyCode) ||
    (event.key === 'Backspace' && !isTextField(active));
  if (isBack && goBack()) event.preventDefault();
}

/**
 * Runs the newest Back handler that wants the event. Returns false when
 * nothing handled it. Also called for hardware Back buttons (Android).
 */
export function goBack(): boolean {
  for (let i = backHandlers.length - 1; i >= 0; i--) {
    if ((backHandlers[i] as BackHandler)() !== false) return true;
  }
  return false;
}

function onPointer(): void {
  document.documentElement.setAttribute('data-input', 'pointer');
}

/** Installs the global listeners. Call once at startup. */
export function installNavigation(): () => void {
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('mousemove', onPointer);
  document.addEventListener('touchstart', onPointer, { passive: true });
  return () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('mousemove', onPointer);
    document.removeEventListener('touchstart', onPointer);
  };
}
