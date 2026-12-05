import { useEffect, useRef } from 'react';
import { focusFirst, pushBackHandler } from './navigation';

/** Runs `handler` when the user presses Back while this component is mounted. */
export function useBackHandler(handler: () => boolean | void): void {
  const latest = useRef(handler);
  latest.current = handler;
  useEffect(() => pushBackHandler(() => latest.current()), []);
}

/**
 * Puts focus on the screen's starting element ([data-autofocus], else the
 * first focusable) when the screen appears or `key` changes, so a remote
 * always has somewhere to start from.
 */
export function useInitialFocus(key?: unknown): void {
  useEffect(() => {
    focusFirst();
  }, [key]);
}
