import type { MediaSourceInfo, MediaStream, PlaybackInfoResponse } from '@jellyfin/sdk/lib/generated-client/models';
import { getMediaInfoApi } from '@jellyfin/sdk/lib/utils/api/media-info-api';
import { AppError } from '../errors';
import type { ApiContext } from '../library';
import { buildDeviceProfile, type PlaybackCapabilities } from './profile';

export type PlayMethod = 'DirectPlay' | 'DirectStream' | 'Transcode';

/**
 * How hard to lean on the server:
 * 0 = play the file as it is when possible,
 * 1 = no direct play (the server may still copy compatible streams into HLS),
 * 2 = re-encode everything.
 * Players step up a level when playback fails.
 */
export type FallbackLevel = 0 | 1 | 2;
export const MAX_FALLBACK_LEVEL: FallbackLevel = 2;

export interface AudioTrack {
  index: number;
  label: string;
  language: string | null;
}

export interface SubtitleTrack {
  index: number;
  label: string;
  language: string | null;
  /** external: fetch `url` (WebVTT) and render it. burnIn: the server draws it into the video. */
  delivery: 'external' | 'burnIn';
  url: string | null;
}

export interface PlaybackPlan {
  itemId: string;
  mediaSourceId: string;
  playSessionId: string | null;
  method: PlayMethod;
  url: string;
  isHls: boolean;
  level: FallbackLevel;
  runtimeTicks: number | null;
  /** File type of the original, e.g. "mkv", when the server reports one. */
  container: string | null;
  audioTracks: AudioTrack[];
  /** Audio stream being played, or null when the file has no choice to make. */
  audioIndex: number | null;
  subtitleTracks: SubtitleTrack[];
  /** Subtitle stream being shown, or null for none. */
  subtitleIndex: number | null;
}

export interface NegotiateOptions {
  level?: FallbackLevel;
  /** Omit to let the server choose from the user's language preferences. */
  audioIndex?: number | null;
  /** Omit for the server's choice; null for no subtitles. */
  subtitleIndex?: number | null;
}

const streamsOf = (source: MediaSourceInfo, type: MediaStream['Type']): MediaStream[] =>
  (source.MediaStreams ?? []).filter((s) => s.Type === type && typeof s.Index === 'number');

/**
 * The audio stream a browser plays when handed the raw file: the one flagged
 * default, else the first. Browsers offer no reliable way to pick another,
 * so any other choice has to go through the server.
 */
export function fileDefaultAudioIndex(source: MediaSourceInfo): number | null {
  const audio = streamsOf(source, 'Audio');
  const flagged = audio.filter((s) => s.IsDefault);
  const chosen = flagged.length === 1 ? flagged[0] : audio[0];
  return chosen?.Index ?? null;
}

function trackLabel(stream: MediaStream, fallback: string): string {
  return stream.DisplayTitle || stream.Title || stream.Language || fallback;
}

function withQuery(url: string, params: Record<string, string | null | undefined>): string {
  const pairs = Object.keys(params)
    .filter((key) => params[key])
    .map((key) => `${encodeURIComponent(key)}=${encodeURIComponent(params[key] as string)}`);
  return pairs.length ? `${url}${url.includes('?') ? '&' : '?'}${pairs.join('&')}` : url;
}

export interface PlanContext {
  itemId: string;
  serverAddress: string;
  accessToken: string;
  deviceId: string;
  level: FallbackLevel;
  /** What was asked for; undefined means "server's choice". */
  requestedSubtitleIndex?: number | null;
}

/** Turns the server's PlaybackInfo answer into something a player can act on. */
export function planFromPlaybackInfo(info: PlaybackInfoResponse, ctx: PlanContext): PlaybackPlan {
  if (info.ErrorCode) {
    const messages: Record<string, string> = {
      NotAllowed: 'Your account is not allowed to play this.',
      NoCompatibleStream: 'The server has no version of this that this device can play.',
      RateLimitExceeded: 'Too many streams are playing on this account right now.',
    };
    throw new AppError('playback', messages[info.ErrorCode] ?? 'The server refused to play this.');
  }
  const source = info.MediaSources?.[0];
  if (!source?.Id) throw new AppError('playback', 'The server has no playable file for this item.');

  const audioStreams = streamsOf(source, 'Audio');
  const audioIndex = source.DefaultAudioStreamIndex ?? fileDefaultAudioIndex(source);
  const canPlayFile = ctx.level === 0 && (source.SupportsDirectPlay === true || source.SupportsDirectStream === true);

  let method: PlayMethod;
  let url: string;
  let isHls = false;
  if (canPlayFile) {
    method = source.SupportsDirectPlay ? 'DirectPlay' : 'DirectStream';
    url = withQuery(`${ctx.serverAddress}/Videos/${encodeURIComponent(ctx.itemId)}/stream`, {
      static: 'true',
      mediaSourceId: source.Id,
      deviceId: ctx.deviceId,
      api_key: ctx.accessToken,
      tag: source.ETag,
      playSessionId: info.PlaySessionId,
    });
  } else if (source.SupportsTranscoding !== false && source.TranscodingUrl) {
    method = 'Transcode';
    url = ctx.serverAddress + source.TranscodingUrl;
    isHls = source.TranscodingSubProtocol === 'hls' || /\.m3u8(\?|$)/i.test(source.TranscodingUrl);
  } else {
    throw new AppError('playback', 'The server cannot convert this file into something this device can play.');
  }

  const subtitleTracks = streamsOf(source, 'Subtitle').map((stream): SubtitleTrack => {
    const external = stream.DeliveryMethod === 'External' && !!stream.DeliveryUrl;
    const deliveryUrl = stream.DeliveryUrl ?? '';
    return {
      index: stream.Index as number,
      label: trackLabel(stream, `Subtitle ${stream.Index}`),
      language: stream.Language ?? null,
      delivery: external ? 'external' : 'burnIn',
      url: external ? (/^https?:\/\//i.test(deliveryUrl) ? deliveryUrl : ctx.serverAddress + deliveryUrl) : null,
    };
  });
  const wantedSubtitle =
    ctx.requestedSubtitleIndex !== undefined ? ctx.requestedSubtitleIndex : (source.DefaultSubtitleStreamIndex ?? null);
  const subtitleIndex = subtitleTracks.some((t) => t.index === wantedSubtitle) ? wantedSubtitle : null;

  return {
    itemId: ctx.itemId,
    mediaSourceId: source.Id,
    playSessionId: info.PlaySessionId ?? null,
    method,
    url,
    isHls,
    level: ctx.level,
    runtimeTicks: source.RunTimeTicks ?? null,
    // The server may list several names for one format ("mov,mp4,m4a").
    container: (source.Container ?? '').split(',')[0]?.trim().toLowerCase() || null,
    audioTracks: audioStreams.map((stream) => ({
      index: stream.Index as number,
      label: trackLabel(stream, `Audio ${stream.Index}`),
      language: stream.Language ?? null,
    })),
    audioIndex,
    subtitleTracks,
    subtitleIndex,
  };
}

/** The level a request has to use so that the chosen audio track is the one heard. */
export function levelForAudio(source: MediaSourceInfo, audioIndex: number | null, level: FallbackLevel): FallbackLevel {
  if (level > 0 || audioIndex === null) return level;
  return audioIndex === fileDefaultAudioIndex(source) ? 0 : 1;
}

/**
 * True when switching to `nextIndex` needs a new stream from the server
 * (a subtitle has to be burned in, or one that was burned in has to go).
 * Otherwise the player just swaps the WebVTT track it is showing.
 */
export function subtitleChangeNeedsReload(plan: PlaybackPlan, nextIndex: number | null): boolean {
  const delivery = (index: number | null) => plan.subtitleTracks.find((t) => t.index === index)?.delivery ?? null;
  return delivery(plan.subtitleIndex) === 'burnIn' || delivery(nextIndex) === 'burnIn';
}

async function requestPlaybackInfo(
  { api, userId }: ApiContext,
  itemId: string,
  caps: PlaybackCapabilities,
  level: FallbackLevel,
  options: NegotiateOptions,
): Promise<PlaybackInfoResponse> {
  const { data } = await getMediaInfoApi(api).getPostedPlaybackInfo({
    itemId,
    playbackInfoDto: {
      UserId: userId,
      DeviceProfile: buildDeviceProfile(caps),
      MaxStreamingBitrate: caps.maxBitrate,
      AutoOpenLiveStream: true,
      EnableDirectPlay: level === 0,
      EnableDirectStream: level === 0,
      EnableTranscoding: true,
      AllowVideoStreamCopy: level < 2,
      AllowAudioStreamCopy: level < 2,
      ...(typeof options.audioIndex === 'number' ? { AudioStreamIndex: options.audioIndex } : {}),
      // -1 is how the API spells "no subtitles".
      ...(options.subtitleIndex !== undefined ? { SubtitleStreamIndex: options.subtitleIndex ?? -1 } : {}),
    },
  });
  return data;
}

/**
 * Asks the server how to play an item on this device and returns the plan:
 * the stream URL, whether it is the original file or a transcode, and the
 * audio and subtitle tracks on offer.
 */
export async function negotiatePlayback(
  ctx: ApiContext,
  itemId: string,
  caps: PlaybackCapabilities,
  options: NegotiateOptions = {},
): Promise<PlaybackPlan> {
  let level = options.level ?? 0;
  let info = await requestPlaybackInfo(ctx, itemId, caps, level, options);

  // If the audio track that should play is not the one a browser would pick
  // from the raw file, ask again without direct play and name the track.
  const source = info.MediaSources?.[0];
  if (source && !info.ErrorCode && level === 0) {
    const audioIndex = typeof options.audioIndex === 'number' ? options.audioIndex : (source.DefaultAudioStreamIndex ?? null);
    const needed = levelForAudio(source, audioIndex, level);
    const wouldPlayFile = source.SupportsDirectPlay === true || source.SupportsDirectStream === true;
    if (needed > level && wouldPlayFile) {
      level = needed;
      info = await requestPlaybackInfo(ctx, itemId, caps, level, { ...options, audioIndex });
    }
  }

  return planFromPlaybackInfo(info, {
    itemId,
    serverAddress: ctx.api.basePath,
    accessToken: ctx.api.accessToken,
    deviceId: ctx.api.deviceInfo.id,
    level,
    requestedSubtitleIndex: options.subtitleIndex,
  });
}
