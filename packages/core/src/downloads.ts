import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { imageUrl } from './images';
import { mapItem, type MediaItem } from './items';
import type { ApiContext } from './library';
import { negotiatePlayback } from './playback/negotiate';
import type { PlaybackCapabilities } from './playback/profile';
import { readJson, writeJson, type KeyValueStorage } from './storage';

/**
 * Offline copies of movies and episodes.
 *
 * Core decides what to download and keeps the list; the platform (desktop
 * shell, Android app, later React Native) supplies a `DownloadBackend` that
 * can actually write files and hand back a URL a player can open.
 */

export type DownloadStatus = 'queued' | 'downloading' | 'done' | 'failed';

export interface DownloadRecord {
  /** Item id of the movie or episode. */
  id: string;
  /** What the item looked like when it was downloaded, for showing offline. */
  item: MediaItem;
  status: DownloadStatus;
  fileName: string;
  /** Poster saved next to the video, when there was one. */
  posterFileName: string | null;
  /** original = the file as stored on the server; converted = re-encoded so this device can play it. */
  kind: 'original' | 'converted';
  mediaSourceId: string;
  receivedBytes: number;
  /** Null when the server cannot say in advance (converted files). */
  totalBytes: number | null;
  /** Where to resume when watching offline, in ticks. */
  positionTicks: number;
  addedAt: number;
  error: string | null;
}

export interface DownloadJob {
  id: string;
  url: string;
  fileName: string;
}

export interface DownloadBackend {
  /** Resolves with the file size once the whole file is saved; rejects on failure or cancel. */
  start(job: DownloadJob, onProgress: (receivedBytes: number, totalBytes: number | null) => void): Promise<number>;
  cancel(id: string): void | Promise<void>;
  remove(fileName: string): void | Promise<void>;
  /** URL the platform's video and image elements can load the saved file from. */
  fileUrl(fileName: string): string;
}

export interface DownloadManagerOptions {
  storage: KeyValueStorage;
  backend: DownloadBackend;
  /** Signed-in API access, or null while signed out or offline. */
  getContext: () => ApiContext | null;
  getCapabilities: () => PlaybackCapabilities;
  now?: () => number;
}

export const DOWNLOADS_STORAGE_KEY = 'vanitytv.downloads';
const PROGRESS_SAVE_MS = 5000;

function isRecordList(value: unknown): value is DownloadRecord[] {
  return (
    Array.isArray(value) &&
    value.every(
      (r: unknown) =>
        typeof r === 'object' &&
        r !== null &&
        typeof (r as DownloadRecord).id === 'string' &&
        typeof (r as DownloadRecord).fileName === 'string' &&
        typeof (r as DownloadRecord).item === 'object',
    )
  );
}

/** Bitrate asked for when a file has to be converted for this device. */
const CONVERTED_VIDEO_BITRATE = 8_000_000;
const CONVERTED_AUDIO_BITRATE = 192_000;

function query(params: Record<string, string>): string {
  return Object.keys(params)
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] as string)}`)
    .join('&');
}

/** URL of the bytes to save for one record. Built fresh each time so it carries the current token. */
export function downloadUrl(ctx: ApiContext, record: Pick<DownloadRecord, 'id' | 'kind' | 'mediaSourceId'>): string {
  const base = `${ctx.api.basePath}/Videos/${encodeURIComponent(record.id)}`;
  const common = { mediaSourceId: record.mediaSourceId, deviceId: ctx.api.deviceInfo.id, api_key: ctx.api.accessToken };
  if (record.kind === 'original') return `${base}/stream?${query({ static: 'true', ...common })}`;
  return `${base}/stream.mp4?${query({
    ...common,
    videoCodec: 'h264',
    audioCodec: 'aac',
    maxAudioChannels: '2',
    videoBitRate: String(CONVERTED_VIDEO_BITRATE),
    audioBitRate: String(CONVERTED_AUDIO_BITRATE),
  })}`;
}

/** Every episode of a series, in watching order. */
export async function getAllEpisodes({ api, userId }: ApiContext, seriesId: string): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    parentId: seriesId,
    recursive: true,
    includeItemTypes: ['Episode'],
    sortBy: ['ParentIndexNumber', 'IndexNumber', 'SortName'],
    fields: ['Overview'],
    enableTotalRecordCount: false,
  });
  return (data.Items ?? []).map(mapItem).filter((item) => item.type === 'Episode');
}

/** Download state of a whole series, from its episodes' records. */
export interface SeriesDownloadSummary {
  total: number;
  done: number;
  active: number;
  failed: number;
}

type Listener = () => void;

export class DownloadManager {
  private records: DownloadRecord[] = [];
  private snapshot: readonly DownloadRecord[] = [];
  private readonly listeners = new Set<Listener>();
  private readonly options: DownloadManagerOptions;
  private running: string | null = null;
  private lastSavedAt = 0;
  private loaded = false;

  constructor(options: DownloadManagerOptions) {
    this.options = options;
  }

  /** Reads the saved list. Downloads that were cut off by closing the app are marked failed, ready to retry. */
  async load(): Promise<void> {
    const stored = await readJson(this.options.storage, DOWNLOADS_STORAGE_KEY, isRecordList);
    this.records = (stored ?? []).map((record) =>
      record.status === 'downloading' || record.status === 'queued'
        ? { ...record, status: 'failed' as const, receivedBytes: 0, error: 'The download was interrupted.' }
        : record,
    );
    this.loaded = true;
    this.changed(true);
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Stable between changes, so it can back a React external store. */
  list = (): readonly DownloadRecord[] => this.snapshot;

  get(id: string): DownloadRecord | null {
    return this.records.find((record) => record.id === id) ?? null;
  }

  /** The record for an item, only when its file is complete. */
  completed(id: string): DownloadRecord | null {
    const record = this.get(id);
    return record && record.status === 'done' ? record : null;
  }

  fileUrl(record: DownloadRecord): string {
    return this.options.backend.fileUrl(record.fileName);
  }

  posterUrl(record: DownloadRecord): string | null {
    return record.posterFileName ? this.options.backend.fileUrl(record.posterFileName) : null;
  }

  seriesSummary(seriesId: string): SeriesDownloadSummary {
    const summary: SeriesDownloadSummary = { total: 0, done: 0, active: 0, failed: 0 };
    for (const record of this.records) {
      if (record.item.seriesId !== seriesId) continue;
      summary.total++;
      if (record.status === 'done') summary.done++;
      else if (record.status === 'failed') summary.failed++;
      else summary.active++;
    }
    return summary;
  }

  /** The downloaded episode that follows `item` in its series, if any. */
  nextDownloadedEpisode(item: Pick<MediaItem, 'id' | 'seriesId' | 'seasonNumber' | 'episodeNumber'>): DownloadRecord | null {
    if (!item.seriesId) return null;
    const order = (i: Pick<MediaItem, 'seasonNumber' | 'episodeNumber'>) => (i.seasonNumber ?? 0) * 10000 + (i.episodeNumber ?? 0);
    const later = this.records
      .filter((r) => r.status === 'done' && r.item.seriesId === item.seriesId && order(r.item) > order(item))
      .sort((a, b) => order(a.item) - order(b.item));
    return later[0] ?? null;
  }

  /** Queues a movie or an episode. Does nothing if it is already downloaded or on its way. */
  async add(item: MediaItem): Promise<void> {
    if (item.type !== 'Movie' && item.type !== 'Episode') return;
    const existing = this.get(item.id);
    if (existing && existing.status !== 'failed') return;
    const ctx = this.requireContext();

    // Ask the server whether this device can play the file as it is. If not,
    // download a converted copy, because offline there is no server to convert it.
    const plan = await negotiatePlayback(ctx, item.id, this.options.getCapabilities(), { subtitleIndex: null });
    const kind = plan.method === 'Transcode' ? 'converted' : 'original';
    const record: DownloadRecord = {
      id: item.id,
      item: { ...item, people: [] },
      status: 'queued',
      fileName: `${safeName(item.id)}.${kind === 'converted' ? 'mp4' : extensionFor(plan.container)}`,
      posterFileName: null,
      kind,
      mediaSourceId: plan.mediaSourceId,
      receivedBytes: 0,
      totalBytes: null,
      positionTicks: item.positionTicks,
      addedAt: (this.options.now ?? Date.now)(),
      error: null,
    };
    this.records = [...this.records.filter((r) => r.id !== item.id), record];
    this.changed(true);
    void this.pump();
  }

  /** Queues every episode of a series that is not downloaded yet. Returns how many were added. */
  async addSeries(seriesId: string): Promise<number> {
    const episodes = await getAllEpisodes(this.requireContext(), seriesId);
    let added = 0;
    for (const episode of episodes) {
      const existing = this.get(episode.id);
      if (existing && existing.status !== 'failed') continue;
      try {
        await this.add(episode);
        added++;
      } catch {
        // One unplayable episode should not stop the rest.
      }
    }
    return added;
  }

  async retry(id: string): Promise<void> {
    const record = this.get(id);
    if (!record || record.status !== 'failed') return;
    this.update(id, { status: 'queued', error: null, receivedBytes: 0 }, true);
    void this.pump();
  }

  /** Stops a download in progress, or deletes a finished one, and forgets it. */
  async remove(id: string): Promise<void> {
    const record = this.get(id);
    if (!record) return;
    this.records = this.records.filter((r) => r.id !== id);
    this.changed(true);
    try {
      if (this.running === id) await this.options.backend.cancel(id);
      await this.options.backend.remove(record.fileName);
      if (record.posterFileName) await this.options.backend.remove(record.posterFileName);
    } catch {
      // The entry is gone from the list either way.
    }
  }

  async removeSeries(seriesId: string): Promise<void> {
    for (const record of this.records.filter((r) => r.item.seriesId === seriesId)) {
      await this.remove(record.id);
    }
  }

  /** Remembers where the viewer stopped, for resuming without the server. */
  setPosition(id: string, positionTicks: number, played = false): void {
    const record = this.get(id);
    if (!record) return;
    const now = (this.options.now ?? Date.now)();
    const save = played || now - this.lastSavedAt >= PROGRESS_SAVE_MS;
    this.records = this.records.map((r) =>
      r.id === id ? { ...r, positionTicks, item: { ...r.item, positionTicks, played: played || r.item.played } } : r,
    );
    // Lists only need the new position now and then, when it is also saved.
    if (save) this.changed(true);
  }

  private requireContext(): ApiContext {
    const ctx = this.options.getContext();
    if (!ctx) throw new Error('Connect to the server to download.');
    return ctx;
  }

  private update(id: string, changes: Partial<DownloadRecord>, save: boolean): void {
    this.records = this.records.map((record) => (record.id === id ? { ...record, ...changes } : record));
    this.changed(save);
  }

  private changed(save: boolean): void {
    this.snapshot = this.records.slice();
    const now = (this.options.now ?? Date.now)();
    if (this.loaded && (save || now - this.lastSavedAt >= PROGRESS_SAVE_MS)) {
      this.lastSavedAt = now;
      void writeJson(this.options.storage, DOWNLOADS_STORAGE_KEY, this.records);
    }
    this.listeners.forEach((listener) => listener());
  }

  /** Runs queued downloads one at a time. */
  private async pump(): Promise<void> {
    if (this.running) return;
    const next = this.records.find((record) => record.status === 'queued');
    if (!next) return;
    const ctx = this.options.getContext();
    if (!ctx) {
      this.update(next.id, { status: 'failed', error: 'Connect to the server to download.' }, true);
      return void this.pump();
    }

    this.running = next.id;
    this.update(next.id, { status: 'downloading', receivedBytes: 0, totalBytes: null }, true);
    try {
      const posterFileName = await this.savePoster(ctx, next);
      if (posterFileName) this.update(next.id, { posterFileName }, false);
      const bytes = await this.options.backend.start(
        { id: next.id, url: downloadUrl(ctx, next), fileName: next.fileName },
        (receivedBytes, totalBytes) => {
          if (this.get(next.id)) this.update(next.id, { receivedBytes, totalBytes }, false);
        },
      );
      if (this.get(next.id)) this.update(next.id, { status: 'done', receivedBytes: bytes, totalBytes: bytes }, true);
    } catch (error) {
      // Removed while running: nothing to report.
      if (this.get(next.id)) {
        const message = error instanceof Error && error.message ? error.message : 'The download failed.';
        this.update(next.id, { status: 'failed', error: message }, true);
      }
    }
    this.running = null;
    void this.pump();
  }

  private async savePoster(ctx: ApiContext, record: DownloadRecord): Promise<string | null> {
    const image = record.item.poster ?? record.item.landscape;
    if (!image) return null;
    const fileName = `${safeName(record.id)}.jpg`;
    try {
      await this.options.backend.start(
        { id: `${record.id}:poster`, url: `${imageUrl(ctx.api.basePath, image, { width: 400 })}&format=Jpg`, fileName },
        () => undefined,
      );
      return fileName;
    } catch {
      return null;
    }
  }
}

/** A file extension players recognise; the content decides how it is decoded. */
function extensionFor(container: string | null): string {
  if (!container) return 'mp4';
  if (container === 'matroska') return 'mkv';
  if (container === 'mov' || container === 'm4v') return 'mp4';
  return /^[a-z0-9]{2,5}$/.test(container) ? container : 'mp4';
}

function safeName(id: string): string {
  return id.replace(/[^a-zA-Z0-9_-]/g, '_');
}

/** "1.4 GB", "350 MB". */
export function formatBytes(bytes: number): string {
  if (bytes >= 1024 ** 3) return `${(bytes / 1024 ** 3).toFixed(1)} GB`;
  if (bytes >= 1024 ** 2) return `${Math.round(bytes / 1024 ** 2)} MB`;
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

/** 0-1 when known. Converted files have no size up front, so the estimate comes from the running time. */
export function downloadFraction(record: DownloadRecord): number | null {
  if (record.status === 'done') return 1;
  if (record.totalBytes && record.totalBytes > 0) return Math.min(1, record.receivedBytes / record.totalBytes);
  const minutes = record.item.runtimeMinutes;
  if (record.kind === 'converted' && minutes) {
    const expected = (minutes * 60 * (CONVERTED_VIDEO_BITRATE + CONVERTED_AUDIO_BITRATE)) / 8;
    // Never claim to be finished on an estimate.
    return Math.min(0.99, record.receivedBytes / expected);
  }
  return null;
}
