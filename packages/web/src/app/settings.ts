import { useSyncExternalStore } from 'react';
import { SETTINGS_STORAGE_KEY, effectiveMaxBitrate, parseSettings, sanitizeSettings, type PlaybackCapabilities, type Settings } from '@vanitytv/core';
import { getCapabilities } from '../platform/capabilities';
import { createWebStorage } from '../platform/storage';

/** The viewer's preferences, kept in this device's storage. */

const storage = createWebStorage();
const listeners = new Set<() => void>();

function read(): Settings {
  try {
    const raw = storage.getItem(SETTINGS_STORAGE_KEY);
    return parseSettings(typeof raw === 'string' ? raw : null);
  } catch {
    return parseSettings(null);
  }
}

let current = read();

export const getSettings = (): Settings => current;

export function updateSettings(changes: Partial<Settings>): void {
  current = sanitizeSettings({ ...current, ...changes });
  try {
    void storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(current));
  } catch {
    // The choice still applies until the app closes.
  }
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSettings(): Settings {
  return useSyncExternalStore(subscribe, getSettings);
}

/** What this device can play, with the viewer's quality limit applied. */
export function playbackCapabilities(): PlaybackCapabilities {
  const caps = getCapabilities();
  return { ...caps, maxBitrate: effectiveMaxBitrate(caps.maxBitrate, current) };
}
