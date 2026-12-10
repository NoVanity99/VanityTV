import { goBack } from '../focus/navigation';

/**
 * The few places where native shells (smart TVs, the Android app) differ from
 * a browser. Everything is feature-detected, so this is inert elsewhere.
 */

interface TizenGlobal {
  tvinputdevice?: { registerKey: (name: string) => void };
  application?: { getCurrentApplication: () => { exit: () => void } };
}
interface WebOsGlobal {
  platformBack?: () => void;
}

/** Present inside the Android app (Capacitor). Accessed as a global so the web bundle needs no Capacitor code. */
interface CapacitorGlobal {
  Plugins?: {
    App?: {
      addListener: (event: 'backButton', listener: () => void) => unknown;
      minimizeApp?: () => unknown;
      exitApp?: () => unknown;
    };
  };
}

const capacitorApp = () => (window as { Capacitor?: CapacitorGlobal }).Capacitor?.Plugins?.App;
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
 * Android's hardware/gesture Back does what Back does everywhere else in the
 * app: close a menu, leave the player, go back a screen, or leave the app.
 */
export function installNativeBack(): void {
  const nativeApp = capacitorApp();
  if (!nativeApp) return;
  try {
    nativeApp.addListener('backButton', () => {
      goBack();
    });
  } catch {
    // Without the listener Android falls back to plain history navigation.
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
    const nativeApp = capacitorApp();
    if (nativeApp) {
      // Like the Home button: the app stays ready in the background.
      if (nativeApp.minimizeApp) nativeApp.minimizeApp();
      else nativeApp.exitApp?.();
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
