import { STORAGE_KEYS, type KeyValueStorage } from './storage';

interface CryptoLike {
  randomUUID?: () => string;
}

function randomId(): string {
  const cryptoObj = (globalThis as { crypto?: CryptoLike }).crypto;
  if (cryptoObj && typeof cryptoObj.randomUUID === 'function') return cryptoObj.randomUUID();
  // Old TV engines have no randomUUID. The ID only has to be unique per
  // install, not unguessable.
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = Math.floor(Math.random() * 16);
    return (c === 'x' ? r : (r % 4) + 8).toString(16);
  });
}

/**
 * Returns the device ID for this install, creating it on first use. Jellyfin
 * ties access tokens to it, so it must stay the same across launches.
 */
export async function getOrCreateDeviceId(storage: KeyValueStorage): Promise<string> {
  const existing = await storage.getItem(STORAGE_KEYS.deviceId);
  if (existing) return existing;
  const created = randomId();
  await storage.setItem(STORAGE_KEYS.deviceId, created);
  return created;
}
