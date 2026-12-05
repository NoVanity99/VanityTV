import { MemoryStorage, type KeyValueStorage } from '@vanitytv/core';

/** localStorage, or memory when it is unavailable (private mode, some TV shells). */
export function createWebStorage(): KeyValueStorage {
  try {
    const probe = 'vanitytv.probe';
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return window.localStorage;
  } catch {
    return new MemoryStorage();
  }
}
