import { useSyncExternalStore } from 'react';
import { VanityClient, type SessionState } from '@vanitytv/core';
import { describeDevice } from '../platform/device';
import { createWebStorage } from '../platform/storage';

/** The one connection to the Jellyfin server for this app instance. */
export const client = new VanityClient({
  storage: createWebStorage(),
  identity: {
    clientName: 'VanityTV Web',
    clientVersion: __APP_VERSION__,
    deviceName: describeDevice(),
  },
  pageProtocol: window.location.protocol,
});

export function useSession(): SessionState {
  return useSyncExternalStore(client.subscribe, client.getState);
}
