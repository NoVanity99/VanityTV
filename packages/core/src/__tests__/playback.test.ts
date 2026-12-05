import { Jellyfin } from '@jellyfin/sdk';
import type { MediaSourceInfo } from '@jellyfin/sdk/lib/generated-client/models';
import { describe, expect, it } from 'vitest';
import type { ApiContext } from '../library';
import {
  PlaybackReporter,
  buildDeviceProfile,
  fileDefaultAudioIndex,
  getEpisodeAfter,
  levelForAudio,
  negotiatePlayback,
  pickFollowing,
  planFromPlaybackInfo,
  secondsToTicks,
  subtitleChangeNeedsReload,
  type PlaybackCapabilities,
} from '../playback';
import { fakeHttp, type Handler, type RecordedRequest } from './fakeServer';

const caps: PlaybackCapabilities = {
  mp4: { video: ['h264', 'hevc'], audio: ['aac', 'mp3', 'opus'] },
  webm: { video: ['vp9'], audio: ['opus', 'vorbis'] },
  mkv: true,
  hls: 'mse',
  video10Bit: false,
  maxTranscodedAudioChannels: 2,
  maxBitrate: 40_000_000,
};

function context(handler: Handler) {
  const { http, requests } = fakeHttp(handler);
  const sdk = new Jellyfin({ clientInfo: { name: 'T', version: '1' }, deviceInfo: { name: 'T', id: 'dev-1' } });
  const ctx: ApiContext = { api: sdk.createApi('http://media.test', 'tok', http), userId: 'user-1' };
  return { ctx, requests };
}

const streams = [
  { Type: 'Video' as const, Index: 0, Codec: 'h264' },
  { Type: 'Audio' as const, Index: 1, DisplayTitle: 'English - AAC', Language: 'eng', IsDefault: true },
  { Type: 'Audio' as const, Index: 2, DisplayTitle: 'Japanese - AAC', Language: 'jpn' },
  { Type: 'Subtitle' as const, Index: 3, DisplayTitle: 'English', Language: 'eng', DeliveryMethod: 'External' as const, DeliveryUrl: '/Videos/m1/src/Subtitles/3/0/Stream.vtt?api_key=tok' },
  { Type: 'Subtitle' as const, Index: 4, DisplayTitle: 'English (PGS)', Language: 'eng', DeliveryMethod: 'Encode' as const },
];
const directSource: MediaSourceInfo = {
  Id: 'src',
  ETag: 'etag',
  Container: 'mkv',
  RunTimeTicks: 72_000_000_000,
  SupportsDirectPlay: true,
  SupportsDirectStream: true,
  SupportsTranscoding: true,
  DefaultAudioStreamIndex: 1,
  MediaStreams: streams,
};
const transcodeSource: MediaSourceInfo = {
  ...directSource,
  SupportsDirectPlay: false,
  SupportsDirectStream: false,
  TranscodingUrl: '/videos/m1/master.m3u8?api_key=tok&PlaySessionId=ps',
  TranscodingSubProtocol: 'hls',
};
const planCtx = { itemId: 'm1', serverAddress: 'http://media.test', accessToken: 'tok', deviceId: 'dev-1', level: 0 as const };

describe('buildDeviceProfile', () => {
  const profile = buildDeviceProfile(caps);

  it('lists what can be played directly, per container', () => {
    expect(profile.DirectPlayProfiles).toEqual([
      { Type: 'Video', Container: 'mp4,m4v,mov', VideoCodec: 'h264,hevc', AudioCodec: 'aac,mp3,opus' },
      { Type: 'Video', Container: 'mkv', VideoCodec: 'h264,hevc', AudioCodec: 'aac,mp3,opus' },
      { Type: 'Video', Container: 'webm', VideoCodec: 'vp9', AudioCodec: 'opus,vorbis' },
    ]);
  });

  it('asks for H.264/AAC HLS when transcoding, and VTT for text subtitles', () => {
    expect(profile.TranscodingProfiles?.[0]).toMatchObject({
      Protocol: 'hls',
      Container: 'ts',
      VideoCodec: 'h264',
      AudioCodec: 'aac,mp3',
      MaxAudioChannels: '2',
    });
    expect(profile.SubtitleProfiles).toEqual([{ Format: 'vtt', Method: 'External' }]);
    expect(profile.MaxStreamingBitrate).toBe(40_000_000);
  });

  it('leaves out containers the device cannot play and limits bit depth', () => {
    const limited = buildDeviceProfile({ ...caps, mkv: false, webm: { video: [], audio: [] } });
    expect(limited.DirectPlayProfiles?.map((p) => p.Container)).toEqual(['mp4,m4v,mov']);
    const hevc = profile.CodecProfiles?.find((c) => c.Codec === 'hevc');
    expect(hevc?.Conditions).toContainEqual({ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false });
    const hevc10 = buildDeviceProfile({ ...caps, video10Bit: true }).CodecProfiles?.find((c) => c.Codec === 'hevc');
    expect(hevc10?.Conditions?.[0]?.Value).toBe('main|main 10');
  });

  it('falls back to a progressive stream when the device has no HLS', () => {
    expect(buildDeviceProfile({ ...caps, hls: 'none' }).TranscodingProfiles?.[0]).toMatchObject({ Protocol: 'http', Container: 'mp4' });
  });
});

describe('planFromPlaybackInfo', () => {
  it('plays the original file when the server says it can', () => {
    const plan = planFromPlaybackInfo({ MediaSources: [directSource], PlaySessionId: 'ps' }, planCtx);
    expect(plan.method).toBe('DirectPlay');
    expect(plan.isHls).toBe(false);
    expect(plan.url).toBe(
      'http://media.test/Videos/m1/stream?static=true&mediaSourceId=src&deviceId=dev-1&api_key=tok&tag=etag&playSessionId=ps',
    );
    expect(plan.runtimeTicks).toBe(72_000_000_000);
    expect(plan.audioTracks.map((t) => t.label)).toEqual(['English - AAC', 'Japanese - AAC']);
    expect(plan.audioIndex).toBe(1);
    expect(plan.subtitleIndex).toBeNull();
  });

  it('uses the HLS transcode when direct play is not possible', () => {
    const plan = planFromPlaybackInfo({ MediaSources: [transcodeSource], PlaySessionId: 'ps' }, planCtx);
    expect(plan).toMatchObject({
      method: 'Transcode',
      isHls: true,
      url: 'http://media.test/videos/m1/master.m3u8?api_key=tok&PlaySessionId=ps',
    });
  });

  it('ignores direct play when a fallback level is in force', () => {
    const both = { ...directSource, TranscodingUrl: '/videos/m1/master.m3u8?x=1', TranscodingSubProtocol: 'hls' as const };
    expect(planFromPlaybackInfo({ MediaSources: [both] }, { ...planCtx, level: 1 }).method).toBe('Transcode');
  });

  it('classifies subtitle tracks and resolves their URLs', () => {
    const plan = planFromPlaybackInfo({ MediaSources: [{ ...directSource, DefaultSubtitleStreamIndex: 3 }] }, planCtx);
    expect(plan.subtitleTracks).toEqual([
      { index: 3, label: 'English', language: 'eng', delivery: 'external', url: 'http://media.test/Videos/m1/src/Subtitles/3/0/Stream.vtt?api_key=tok' },
      { index: 4, label: 'English (PGS)', language: 'eng', delivery: 'burnIn', url: null },
    ]);
    expect(plan.subtitleIndex).toBe(3);
    expect(planFromPlaybackInfo({ MediaSources: [directSource] }, { ...planCtx, requestedSubtitleIndex: 4 }).subtitleIndex).toBe(4);
    expect(planFromPlaybackInfo({ MediaSources: [{ ...directSource, DefaultSubtitleStreamIndex: 3 }] }, { ...planCtx, requestedSubtitleIndex: null }).subtitleIndex).toBeNull();
  });

  it('turns server refusals into playback errors', () => {
    expect(() => planFromPlaybackInfo({ ErrorCode: 'NoCompatibleStream', MediaSources: [] }, planCtx)).toThrowError(
      expect.objectContaining({ kind: 'playback' }),
    );
    expect(() => planFromPlaybackInfo({ MediaSources: [] }, planCtx)).toThrowError(expect.objectContaining({ kind: 'playback' }));
    const dead = { ...directSource, SupportsDirectPlay: false, SupportsDirectStream: false, SupportsTranscoding: false };
    expect(() => planFromPlaybackInfo({ MediaSources: [dead] }, planCtx)).toThrowError(expect.objectContaining({ kind: 'playback' }));
  });
});

describe('track rules', () => {
  it('knows which audio track a browser plays from the raw file', () => {
    expect(fileDefaultAudioIndex(directSource)).toBe(1);
    expect(fileDefaultAudioIndex({ MediaStreams: [{ Type: 'Audio', Index: 5 }, { Type: 'Audio', Index: 6 }] })).toBe(5);
    expect(fileDefaultAudioIndex({ MediaStreams: [] })).toBeNull();
  });
  it('requires the server for any other audio track', () => {
    expect(levelForAudio(directSource, 1, 0)).toBe(0);
    expect(levelForAudio(directSource, 2, 0)).toBe(1);
    expect(levelForAudio(directSource, 2, 2)).toBe(2);
    expect(levelForAudio(directSource, null, 0)).toBe(0);
  });
  it('reloads the stream only when burned-in subtitles are involved', () => {
    const plan = planFromPlaybackInfo({ MediaSources: [directSource] }, planCtx);
    expect(subtitleChangeNeedsReload(plan, 3)).toBe(false);
    expect(subtitleChangeNeedsReload(plan, 4)).toBe(true);
    expect(subtitleChangeNeedsReload({ ...plan, subtitleIndex: 4 }, null)).toBe(true);
    expect(subtitleChangeNeedsReload({ ...plan, subtitleIndex: 3 }, null)).toBe(false);
  });
});

describe('negotiatePlayback', () => {
  const body = (r: RecordedRequest | undefined) => r?.body as Record<string, unknown>;

  it('posts the device profile and returns a direct-play plan', async () => {
    const { ctx, requests } = context(() => ({ status: 200, data: { MediaSources: [directSource], PlaySessionId: 'ps' } }));
    const plan = await negotiatePlayback(ctx, 'm1', caps);
    expect(plan.method).toBe('DirectPlay');
    expect(requests).toHaveLength(1);
    expect(requests[0]?.method).toBe('POST');
    expect(requests[0]?.url).toContain('/Items/m1/PlaybackInfo');
    expect(body(requests[0])).toMatchObject({ UserId: 'user-1', EnableDirectPlay: true, EnableTranscoding: true, MaxStreamingBitrate: 40_000_000 });
    expect(body(requests[0]).DeviceProfile).toMatchObject({ Name: 'VanityTV' });
    expect(body(requests[0])).not.toHaveProperty('AudioStreamIndex');
    expect(body(requests[0])).not.toHaveProperty('SubtitleStreamIndex');
  });

  it('asks again through the server when a non-default audio track is chosen', async () => {
    const { ctx, requests } = context((req) => {
      const direct = (req.body as { EnableDirectPlay: boolean }).EnableDirectPlay;
      return { status: 200, data: { MediaSources: [direct ? directSource : { ...transcodeSource, DefaultAudioStreamIndex: 2 }], PlaySessionId: 'ps' } };
    });
    const plan = await negotiatePlayback(ctx, 'm1', caps, { audioIndex: 2 });
    expect(requests).toHaveLength(2);
    expect(body(requests[1])).toMatchObject({ EnableDirectPlay: false, EnableDirectStream: false, AudioStreamIndex: 2, AllowVideoStreamCopy: true });
    expect(plan).toMatchObject({ method: 'Transcode', level: 1, audioIndex: 2 });
  });

  it('forces a full re-encode at the last fallback level and spells "no subtitles" as -1', async () => {
    const { ctx, requests } = context(() => ({ status: 200, data: { MediaSources: [transcodeSource] } }));
    const plan = await negotiatePlayback(ctx, 'm1', caps, { level: 2, subtitleIndex: null });
    expect(body(requests[0])).toMatchObject({ EnableDirectPlay: false, AllowVideoStreamCopy: false, AllowAudioStreamCopy: false, SubtitleStreamIndex: -1 });
    expect(plan.level).toBe(2);
  });
});

describe('PlaybackReporter', () => {
  const snapshot = { positionSeconds: 90, paused: false, muted: false, volume: 80, audioIndex: 1, subtitleIndex: null };

  function setup() {
    const { ctx, requests } = context(() => ({ status: 204 }));
    const plan = planFromPlaybackInfo({ MediaSources: [directSource], PlaySessionId: 'ps' }, planCtx);
    let now = 1_000_000;
    const reporter = new PlaybackReporter(ctx, plan, 10_000, () => now);
    const paths = () => requests.map((r) => r.url.replace('http://media.test', ''));
    return { reporter, requests, paths, advance: (ms: number) => (now += ms) };
  }

  it('converts seconds to ticks', () => {
    expect(secondsToTicks(90)).toBe(900_000_000);
    expect(secondsToTicks(-1)).toBe(0);
  });

  it('reports start, throttled progress and stop', async () => {
    const { reporter, requests, paths, advance } = setup();
    expect(await reporter.update(snapshot)).toBe(false); // not started yet
    await reporter.start(snapshot);
    expect(await reporter.update(snapshot)).toBe(false); // too soon
    advance(4_000);
    expect(await reporter.update({ ...snapshot, paused: true }, true)).toBe(true); // forced
    advance(9_999);
    expect(await reporter.update(snapshot)).toBe(false);
    advance(1);
    expect(await reporter.update({ ...snapshot, positionSeconds: 105 })).toBe(true);
    await reporter.stop({ positionSeconds: 120 });
    await reporter.stop({ positionSeconds: 130 }); // ignored
    expect(await reporter.update(snapshot, true)).toBe(false); // after stop

    expect(paths()).toEqual(['/Sessions/Playing', '/Sessions/Playing/Progress', '/Sessions/Playing/Progress', '/Sessions/Playing/Stopped']);
    expect(requests[0]?.body).toMatchObject({
      ItemId: 'm1',
      MediaSourceId: 'src',
      PlaySessionId: 'ps',
      PlayMethod: 'DirectPlay',
      PositionTicks: 900_000_000,
      AudioStreamIndex: 1,
      SubtitleStreamIndex: -1,
    });
    expect(requests[1]?.body).toMatchObject({ IsPaused: true });
    expect(requests[2]?.body).toMatchObject({ PositionTicks: 1_050_000_000 });
    expect(requests[3]?.body).toMatchObject({ ItemId: 'm1', PlaySessionId: 'ps', PositionTicks: 1_200_000_000 });
  });

  it('never throws when the server cannot be reached', async () => {
    const { ctx } = context(() => 'networkError');
    const plan = planFromPlaybackInfo({ MediaSources: [directSource] }, planCtx);
    const reporter = new PlaybackReporter(ctx, plan, 0);
    await reporter.start(snapshot);
    expect(await reporter.update(snapshot)).toBe(true);
    await reporter.stop(snapshot);
  });
});

describe('next episode', () => {
  it('picks the item after the current one', () => {
    const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];
    expect(pickFollowing(list, 'b')?.id).toBe('c');
    expect(pickFollowing(list, 'c')).toBeNull();
    expect(pickFollowing(list, 'zzz')).toBeNull();
  });

  it('asks the server for the neighbours of an episode', async () => {
    const { ctx, requests } = context(() => ({
      status: 200,
      data: { Items: [{ Id: 'e1', Type: 'Episode' }, { Id: 'e2', Type: 'Episode' }, { Id: 'e3', Type: 'Episode' }] },
    }));
    expect((await getEpisodeAfter(ctx, { id: 'e2', seriesId: 's1' }))?.id).toBe('e3');
    expect(requests[0]?.url).toContain('/Shows/s1/Episodes?');
    expect(requests[0]?.url).toContain('adjacentTo=e2');
    expect(await getEpisodeAfter(ctx, { id: 'm1', seriesId: null })).toBeNull();
  });
});
