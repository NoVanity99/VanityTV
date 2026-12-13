import { useSyncExternalStore } from 'react';
import { DownloadManager, type DownloadBackend, type DownloadJob, type DownloadRecord } from '@vanitytv/core';
import { client } from '../app/client';
import { playbackCapabilities } from '../app/settings';
import { createWebStorage } from './storage';

/**
 * Offline downloads exist only where the app can write files: the desktop
 * shell and the Android app. In a browser tab `downloads` is null and the UI
 * hides everything related.
 */

type Progress = (id: string, receivedBytes: number, totalBytes: number | null) => void;

/** Exposed by the desktop shell's preload script. */
interface DesktopDownloads {
  /** file:// URL of the downloads folder, ending in "/". */
  baseUrl: string;
  start: (job: DownloadJob) => Promise<number>;
  cancel: (id: string) => Promise<void>;
  remove: (fileName: string) => Promise<void>;
  onProgress: (listener: Progress) => () => void;
}

/** The native plugin in the Android app. */
interface AndroidDownloads {
  info: () => Promise<{ baseUri: string }>;
  start: (job: DownloadJob) => Promise<{ bytes: number }>;
  cancel: (options: { id: string }) => Promise<void>;
  remove: (options: { fileName: string }) => Promise<void>;
  addListener: (event: 'progress', listener: (data: { id: string; received: number; total: number }) => void) => unknown;
}

interface CapacitorGlobal {
  convertFileSrc?: (uri: string) => string;
  Plugins?: { Downloads?: AndroidDownloads };
}

const desktop = () => (window as { vanityDesktop?: { downloads?: DesktopDownloads } }).vanityDesktop?.downloads;
const capacitor = () => (window as { Capacitor?: CapacitorGlobal }).Capacitor;

/** Routes progress events, which arrive for all downloads, to the one that asked. */
function progressRouter() {
  const listeners = new Map<string, (received: number, total: number | null) => void>();
  return {
    dispatch: (id: string, received: number, total: number | null) => listeners.get(id)?.(received, total),
    async track<T>(id: string, onProgress: (received: number, total: number | null) => void, run: () => Promise<T>): Promise<T> {
      listeners.set(id, onProgress);
      try {
        return await run();
      } finally {
        listeners.delete(id);
      }
    },
  };
}

function desktopBackend(bridge: DesktopDownloads): DownloadBackend {
  const router = progressRouter();
  bridge.onProgress(router.dispatch);
  return {
    start: (job, onProgress) => router.track(job.id, onProgress, () => bridge.start(job)),
    cancel: (id) => bridge.cancel(id),
    remove: (fileName) => bridge.remove(fileName),
    fileUrl: (fileName) => bridge.baseUrl + encodeURIComponent(fileName),
  };
}

function androidBackend(plugin: AndroidDownloads, baseUri: string): DownloadBackend {
  const router = progressRouter();
  plugin.addListener('progress', (data) => router.dispatch(data.id, data.received, data.total > 0 ? data.total : null));
  return {
    start: (job, onProgress) => router.track(job.id, onProgress, async () => (await plugin.start(job)).bytes),
    cancel: (id) => plugin.cancel({ id }),
    remove: (fileName) => plugin.remove({ fileName }),
    fileUrl: (fileName) => {
      const uri = baseUri + encodeURIComponent(fileName);
      // The WebView cannot open file:// directly; Capacitor serves it instead.
      return capacitor()?.convertFileSrc?.(uri) ?? uri;
    },
  };
}

/** Null until `initDownloads` finishes, and forever in a plain browser. */
export let downloads: DownloadManager | null = null;

function create(backend: DownloadBackend): DownloadManager {
  return new DownloadManager({
    storage: createWebStorage(),
    backend,
    getCapabilities: playbackCapabilities,
    getContext: () => {
      try {
        return client.context;
      } catch {
        return null;
      }
    },
  });
}

/** Call once at launch, before the first render. */
export async function initDownloads(): Promise<void> {
  try {
    const bridge = desktop();
    const plugin = capacitor()?.Plugins?.Downloads;
    if (bridge) downloads = create(desktopBackend(bridge));
    else if (plugin) downloads = create(androidBackend(plugin, (await plugin.info()).baseUri));
    await downloads?.load();
  } catch {
    // Without storage the app still works; it just cannot download.
    downloads = null;
  }
}

const EMPTY: readonly DownloadRecord[] = [];
const noSubscribe = () => () => undefined;

/** All downloads, re-rendering as they progress. Empty where downloads are unavailable. */
export function useDownloads(): readonly DownloadRecord[] {
  return useSyncExternalStore(downloads ? downloads.subscribe : noSubscribe, downloads ? downloads.list : () => EMPTY);
}
