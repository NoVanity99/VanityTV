import type { MediaSourceInfo, MediaStream } from '@jellyfin/sdk/lib/generated-client/models';

/** What the file behind a movie or episode is made of, in words a viewer knows. */
export interface MediaInfo {
  /** "4K", "1080p", "720p", "SD". */
  resolution: string | null;
  /** "Dolby Vision", "HDR10+", "HDR", or null for standard range. */
  hdr: string | null;
  /** "HEVC", "H.264". */
  videoCodec: string | null;
  /** The default sound track: "5.1 Dolby Digital+". */
  audio: string | null;
  audioLanguages: string[];
  subtitleLanguages: string[];
  sizeBytes: number | null;
  container: string | null;
}

export function resolutionLabel(width: number | null | undefined, height: number | null | undefined): string | null {
  const w = width ?? 0;
  const h = height ?? 0;
  if (w <= 0 && h <= 0) return null;
  // Width decides first: widescreen films are cropped to far fewer lines.
  if (w >= 3800 || h >= 2000) return '4K';
  if (w >= 2500 || h >= 1400) return '1440p';
  if (w >= 1900 || h >= 1000) return '1080p';
  if (w >= 1260 || h >= 700) return '720p';
  return 'SD';
}

export function hdrLabel(stream: Pick<MediaStream, 'VideoRange' | 'VideoRangeType'>): string | null {
  const type = String(stream.VideoRangeType ?? '');
  if (type.indexOf('DOVI') === 0) return 'Dolby Vision';
  if (type === 'HDR10Plus') return 'HDR10+';
  if (type === 'HDR10' || type === 'HLG') return 'HDR';
  return String(stream.VideoRange ?? '') === 'HDR' ? 'HDR' : null;
}

const VIDEO_CODECS: Record<string, string> = {
  hevc: 'HEVC',
  h265: 'HEVC',
  h264: 'H.264',
  avc: 'H.264',
  av1: 'AV1',
  vp9: 'VP9',
  vp8: 'VP8',
  mpeg2video: 'MPEG-2',
  mpeg4: 'MPEG-4',
  vc1: 'VC-1',
};

const AUDIO_CODECS: Record<string, string> = {
  aac: 'AAC',
  ac3: 'Dolby Digital',
  eac3: 'Dolby Digital+',
  truehd: 'Dolby TrueHD',
  dts: 'DTS',
  flac: 'FLAC',
  opus: 'Opus',
  mp3: 'MP3',
  vorbis: 'Vorbis',
  pcm_s16le: 'PCM',
  pcm_s24le: 'PCM',
};

function codecName(codec: string | null | undefined, names: Record<string, string>): string | null {
  if (!codec) return null;
  return names[codec.toLowerCase()] ?? codec.toUpperCase();
}

export function channelLabel(channels: number | null | undefined): string | null {
  if (!channels || channels <= 0) return null;
  if (channels === 1) return 'Mono';
  if (channels === 2) return 'Stereo';
  if (channels === 6) return '5.1';
  if (channels === 8) return '7.1';
  return `${channels} channels`;
}

/** "English" from "English - AAC - Stereo - Default"; falls back to the language code. */
function languageName(stream: MediaStream): string | null {
  const title = (stream.DisplayTitle ?? '').split(' - ')[0]?.trim();
  if (stream.Language && title) return title;
  return stream.Language ? stream.Language.toUpperCase() : null;
}

function unique(values: Array<string | null>): string[] {
  const result: string[] = [];
  for (const value of values) if (value && result.indexOf(value) < 0) result.push(value);
  return result;
}

/** Describes the first (default) version of an item; null when the server sent none. */
export function mapMediaInfo(sources: readonly MediaSourceInfo[] | null | undefined): MediaInfo | null {
  const source = sources?.[0];
  if (!source) return null;
  const streams = source.MediaStreams ?? [];
  const video = streams.find((s) => s.Type === 'Video');
  const audios = streams.filter((s) => s.Type === 'Audio');
  const mainAudio = audios.find((s) => s.IsDefault) ?? audios[0];
  const audioParts = mainAudio ? [channelLabel(mainAudio.Channels), codecName(mainAudio.Codec, AUDIO_CODECS)].filter(Boolean) : [];
  return {
    resolution: video ? resolutionLabel(video.Width, video.Height) : null,
    hdr: video ? hdrLabel(video) : null,
    videoCodec: video ? codecName(video.Codec, VIDEO_CODECS) : null,
    audio: audioParts.length > 0 ? audioParts.join(' ') : null,
    audioLanguages: unique(audios.map(languageName)),
    subtitleLanguages: unique(streams.filter((s) => s.Type === 'Subtitle').map(languageName)),
    sizeBytes: typeof source.Size === 'number' && source.Size > 0 ? source.Size : null,
    container: source.Container ? source.Container.split(',')[0]!.toUpperCase() : null,
  };
}

/** The short labels shown next to a title: ["4K", "Dolby Vision", "5.1 Dolby Digital+", "CC"]. */
export function mediaBadges(info: MediaInfo | null): string[] {
  if (!info) return [];
  const badges = [info.resolution, info.hdr, info.audio].filter((b): b is string => Boolean(b));
  if (info.subtitleLanguages.length > 0) badges.push('CC');
  return badges;
}

/** Minutes of a title still to watch, given the resume point. */
export function remainingMinutes(runtimeMinutes: number | null, positionTicks: number): number | null {
  if (runtimeMinutes === null) return null;
  const watched = positionTicks / 600_000_000;
  return Math.max(0, Math.round(runtimeMinutes - watched));
}
