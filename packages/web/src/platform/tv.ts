/**
 * The few places where smart-TV shells differ from a browser. Everything is
 * feature-detected, so this is inert on desktop and mobile.
 */

interface TizenGlobal {
  tvinputdevice?: { registerKey: (name: string) => void };
  application?: { getCurrentApplication: () => { exit: () => void } };
}
interface WebOsGlobal {
  platformBack?: () => void;
}

const tizen = (): TizenGlobal | undefined => (window as { tizen?: TizenGlobal }).tizen;
const webOS = (): WebOsGlobal | undefined => (window as { webOS?: WebOsGlobal }).webOS;

/** Samsung TVs only deliver media keys to apps that ask for them. */
export function registerTvKeys(): void {
  const device = tizen()?.tvinputdevice;
  if (!device) return;
  for (const key of ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', 'MediaFastForward', 'MediaRewind', 'MediaTrackNext']) {
    try {
      device.registerKey(key);
    } catch {
      // Not every model has every key.
    }
  }
}

/**
 * Leaves the app when Back is pressed on the first screen, as TV platforms
 * expect. Returns false in a normal browser, where there is nothing to do.
 */
export function exitApp(): boolean {
  try {
    const app = tizen()?.application;
    if (app) {
      app.getCurrentApplication().exit();
      return true;
    }
    const back = webOS()?.platformBack;
    if (back) {
      back();
      return true;
    }
  } catch {
    // Fall through: stay in the app.
  }
  return false;
}
