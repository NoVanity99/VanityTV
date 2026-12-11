import { Jellyfin } from '@jellyfin/sdk';
import { describe, expect, it } from 'vitest';
import { DOWNLOADS_STORAGE_KEY, DownloadManager, downloadFraction, formatBytes, type DownloadBackend, type DownloadJob } from '../downloads';
import { mapItem } from '../items';
import type { ApiContext } from '../library';
import type { PlaybackCapabilities } from '../playback/profile';
import { MemoryStorage } from '../storage';
import { fakeHttp, type Handler } from './fakeServer';

const caps: PlaybackCapabilities = {
  mp4: { video: ['h264'], audio: ['aac'] },
  webm: { video: [], audio: [] },
  mkv: true,
  hls: 'mse',
  video10Bit: false,
  maxTranscodedAudioChannels: 2,
  maxBitrate: 40_000_000,
};

const source = (direct: boolean) => ({
  Id: 'src',
  Container: 'mkv,webm',
  SupportsDirectPlay: direct,
  SupportsDirectStream: direct,
  SupportsTranscoding: true,
  TranscodingUrl: '/videos/x/master.m3u8',
  MediaStreams: [{ Type: 'Audio', Index: 1, IsDefault: true }],
});

const episodes = [1, 2, 3].map((n) => ({ Id: `e${n}`, Name: `Episode ${n}`, Type: 'Episode', SeriesId: 's1', ParentIndexNumber: 1, IndexNumber: n }));

const server = (direct = true): Handler => (req) => {
  if (req.url.includes('/PlaybackInfo')) return { status: 200, data: { MediaSources: [source(direct)] } };
  if (req.url.includes('/Items')) return { status: 200, data: { Items: episodes } };
  return { status: 404 };
};

/** A backend whose downloads finish only when the test says so. */
class FakeBackend implements DownloadBackend {
  jobs: DownloadJob[] = [];
  removed: string[] = [];
  cancelled: string[] = [];
  private pending = new Map<string, { resolve: (bytes: number) => void; reject: (e: Error) => void; progress: (r: number, t: number | null) => void }>();

  start(job: DownloadJob, onProgress: (r: number, t: number | null) => void): Promise<number> {
    this.jobs.push(job);
    // Posters complete at once; videos wait for finish()/fail().
    if (job.id.endsWith(':poster')) return Promise.resolve(10);
    return new Promise((resolve, reject) => this.pending.set(job.id, { resolve, reject, progress: onProgress }));
  }
  progress(id: string, received: number, total: number | null) {
    this.pending.get(id)?.progress(received, total);
  }
  finish(id: string, bytes: number) {
    this.pending.get(id)?.resolve(bytes);
    this.pending.delete(id);
  }
  fail(id: string, message: string) {
    this.pending.get(id)?.reject(new Error(message));
    this.pending.delete(id);
  }
  cancel(id: string) {
    this.cancelled.push(id);
    this.fail(id, 'cancelled');
  }
  remove(fileName: string) {
    this.removed.push(fileName);
  }
  fileUrl(fileName: string) {
    return `local://${fileName}`;
  }
  videos() {
    return this.jobs.filter((job) => !job.id.endsWith(':poster'));
  }
}

function setup(direct = true, storage = new MemoryStorage()) {
  const { http } = fakeHttp(server(direct));
  const sdk = new Jellyfin({ clientInfo: { name: 'T', version: '1' }, deviceInfo: { name: 'T', id: 'dev-1' } });
  const ctx: ApiContext = { api: sdk.createApi('http://media.test', 'tok', http), userId: 'user-1' };
  const backend = new FakeBackend();
  let online = true;
  const manager = new DownloadManager({ storage, backend, getContext: () => (online ? ctx : null), getCapabilities: () => caps, now: () => 0 });
  return { manager, backend, storage, setOnline: (value: boolean) => (online = value) };
}

const movie = mapItem({ Id: 'm1', Name: 'Arrival', Type: 'Movie', RunTimeTicks: 60 * 600_000_000, ImageTags: { Primary: 'p' } });
/** Lets queued promise callbacks run (core has no timers to lean on). */
const tick = async () => {
  for (let i = 0; i < 50; i++) await Promise.resolve();
};

describe('DownloadManager', () => {
  it('downloads the original file when this device can play it', async () => {
    const { manager, backend } = setup(true);
    await manager.load();
    await manager.add(movie);
    await tick();
    const job = backend.videos()[0];
    expect(job?.fileName).toBe('m1.mkv');
    expect(job?.url).toContain('http://media.test/Videos/m1/stream?static=true');
    expect(job?.url).toContain('api_key=tok');
    expect(manager.get('m1')?.status).toBe('downloading');
    expect(manager.get('m1')?.posterFileName).toBe('m1.jpg');

    backend.progress('m1', 50, 200);
    expect(downloadFraction(manager.get('m1')!)).toBe(0.25);
    backend.finish('m1', 200);
    await tick();
    expect(manager.completed('m1')?.receivedBytes).toBe(200);
    expect(manager.fileUrl(manager.get('m1')!)).toBe('local://m1.mkv');
  });

  it('downloads a converted copy when the original would need the server to play', async () => {
    const { manager, backend } = setup(false);
    await manager.load();
    await manager.add(movie);
    await tick();
    const job = backend.videos()[0];
    expect(manager.get('m1')?.kind).toBe('converted');
    expect(job?.fileName).toBe('m1.mp4');
    expect(job?.url).toContain('/Videos/m1/stream.mp4?');
    expect(job?.url).toContain('videoCodec=h264');
    // No size up front: progress is estimated from the running time and never reaches 100%.
    backend.progress('m1', 10 ** 12, null);
    expect(downloadFraction(manager.get('m1')!)).toBe(0.99);
  });

  it('queues a whole series and runs one download at a time', async () => {
    const { manager, backend } = setup();
    await manager.load();
    expect(await manager.addSeries('s1')).toBe(3);
    await tick();
    expect(backend.videos().map((j) => j.id)).toEqual(['e1']);
    expect(manager.seriesSummary('s1')).toEqual({ total: 3, done: 0, active: 3, failed: 0 });
    backend.finish('e1', 5);
    await tick();
    expect(backend.videos().map((j) => j.id)).toEqual(['e1', 'e2']);
    // Asking again adds nothing new.
    expect(await manager.addSeries('s1')).toBe(0);
    expect(manager.nextDownloadedEpisode(manager.get('e1')!.item)).toBeNull();
    backend.finish('e2', 5);
    await tick();
    expect(manager.nextDownloadedEpisode(manager.get('e1')!.item)?.id).toBe('e2');
  });

  it('keeps going after a failure and can retry', async () => {
    const { manager, backend } = setup();
    await manager.load();
    await manager.addSeries('s1');
    await tick();
    backend.fail('e1', 'Disk full');
    await tick();
    expect(manager.get('e1')).toMatchObject({ status: 'failed', error: 'Disk full' });
    expect(manager.get('e2')?.status).toBe('downloading');
    await manager.retry('e1');
    expect(manager.get('e1')?.status).toBe('queued');
  });

  it('cancels and deletes on remove', async () => {
    const { manager, backend } = setup();
    await manager.load();
    await manager.add(movie);
    await tick();
    await manager.remove('m1');
    await tick();
    expect(backend.cancelled).toEqual(['m1']);
    expect(backend.removed).toEqual(['m1.mkv', 'm1.jpg']);
    expect(manager.list()).toEqual([]);
  });

  it('remembers finished downloads and marks interrupted ones for retry', async () => {
    const storage = new MemoryStorage();
    const first = setup(true, storage);
    await first.manager.load();
    await first.manager.addSeries('s1');
    await tick();
    first.backend.finish('e1', 5);
    await tick();
    first.manager.setPosition('e1', 1234, false);

    const second = setup(true, storage);
    await second.manager.load();
    expect(second.manager.completed('e1')).not.toBeNull();
    expect(second.manager.get('e2')).toMatchObject({ status: 'failed', error: 'The download was interrupted.' });
    expect(JSON.parse(storage.getItem(DOWNLOADS_STORAGE_KEY) ?? '[]')).toHaveLength(3);
  });

  it('refuses to start without the server', async () => {
    const { manager, setOnline } = setup();
    await manager.load();
    setOnline(false);
    await expect(manager.add(movie)).rejects.toThrow('Connect to the server');
  });
});

describe('formatBytes', () => {
  it('picks a readable unit', () => {
    expect(formatBytes(1.5 * 1024 ** 3)).toBe('1.5 GB');
    expect(formatBytes(350 * 1024 ** 2)).toBe('350 MB');
    expect(formatBytes(10)).toBe('1 KB');
  });
});
