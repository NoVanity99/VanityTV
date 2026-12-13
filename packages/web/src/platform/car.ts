import { client } from '../app/client';

/**
 * Android Auto runs outside the web page, so it cannot see who is signed in.
 * On Android, hand the session (never the password) to the car service after
 * sign-in and take it away again on sign-out.
 */

interface CarPlugin {
  set(session: { serverUrl: string; token: string; userId: string; deviceId: string }): Promise<void>;
  clear(): Promise<void>;
}

function carPlugin(): CarPlugin | null {
  const capacitor = (window as { Capacitor?: { Plugins?: { AutoSession?: CarPlugin } } }).Capacitor;
  return capacitor?.Plugins?.AutoSession ?? null;
}

export function installCarSession(): void {
  const plugin = carPlugin();
  if (!plugin) return;
  let last = '';
  const sync = () => {
    const state = client.getState();
    try {
      if (state.status === 'signedIn') {
        const api = client.api;
        const session = { serverUrl: api.basePath, token: api.accessToken, userId: client.context.userId, deviceId: api.deviceInfo.id };
        const key = JSON.stringify(session);
        if (!session.token || key === last) return;
        last = key;
        void plugin.set(session).catch(() => undefined);
      } else if (state.status === 'needsSignIn' && last !== 'none') {
        // Signed out or the session expired. Being offline does not count.
        last = 'none';
        void plugin.clear().catch(() => undefined);
      }
    } catch {
      // The car simply keeps what it had.
    }
  };
  client.subscribe(sync);
  sync();
}
