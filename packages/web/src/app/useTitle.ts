import { useEffect } from 'react';

/** Sets the browser tab / task switcher title for the current screen. */
export function useTitle(title: string | null | undefined): void {
  useEffect(() => {
    document.title = title ? `${title} · VanityTV` : 'VanityTV';
  }, [title]);
}
