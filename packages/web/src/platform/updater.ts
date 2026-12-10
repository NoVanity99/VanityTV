import type { AvailableUpdate, UpdateTarget } from '@vanitytv/core';

/**
 * How a packaged app installs a new version. A plain browser tab has no
 * updater: it always loads the current build.
 */

/** Exposed by the desktop shell's preload script. */
interface DesktopBridge {
  platform: string;
  arch: string;
  installUpdate: (url: string) => Promise<'installing' | 'opened'>;
  onUpdateProgress: (listener: (fraction: number) => void) => () => void;
}

interface CapacitorGlobal {
  getPlatform?: () => string;
}

const desktop = () => (window as { vanityDesktop?: DesktopBridge }).vanityDesktop;
const capacitor = () => (window as { Capacitor?: CapacitorGlobal }).Capacitor;

/** The installer this app needs, or null when it cannot update itself. */
export function updateTarget(): UpdateTarget | null {
  const bridge = desktop();
  if (bridge) {
    if (bridge.platform === 'win32') return 'windows';
    if (bridge.platform === 'darwin') return bridge.arch === 'arm64' ? 'mac-arm64' : 'mac-x64';
    return null;
  }
  if (capacitor()?.getPlatform?.() === 'android') return 'android';
  return null;
}

export type InstallOutcome =
  /** The installer is running and the app is about to close (Windows). */
  | 'installing'
  /** The download was handed to the system; the user finishes the install (macOS, Android). */
  | 'handedOver';

export async function installUpdate(update: AvailableUpdate, onProgress: (fraction: number) => void): Promise<InstallOutcome> {
  const bridge = desktop();
  if (bridge) {
    const stop = bridge.onUpdateProgress(onProgress);
    try {
      return (await bridge.installUpdate(update.asset.downloadUrl)) === 'installing' ? 'installing' : 'handedOver';
    } finally {
      stop();
    }
  }
  // Android: the system browser downloads the file and offers to install it.
  window.open(update.asset.downloadUrl, '_blank');
  return 'handedOver';
}
