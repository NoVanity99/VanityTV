import { DEFAULT_MAX_BITRATE, type PlaybackCapabilities } from '@vanitytv/core';

/**
 * Asks the browser what it can actually decode, so the server is told the
 * truth and only transcodes when it has to.
 */
function probe(): PlaybackCapabilities {
  const video = document.createElement('video');
  const can = (type: string): boolean => {
    try {
      return video.canPlayType(type) !== '';
    } catch {
      return false;
    }
  };
  const pick = (table: Record<string, string[]>): string[] =>
    Object.keys(table).filter((codec) => (table[codec] as string[]).some(can));

  const mp4Video = pick({
    h264: ['video/mp4; codecs="avc1.640029"', 'video/mp4; codecs="avc1.42E01E"'],
    hevc: ['video/mp4; codecs="hvc1.1.6.L120.90"', 'video/mp4; codecs="hev1.1.6.L120.90"'],
    vp9: ['video/mp4; codecs="vp09.00.10.08"'],
    av1: ['video/mp4; codecs="av01.0.08M.08"'],
  });
  const mp4Audio = pick({
    aac: ['audio/mp4; codecs="mp4a.40.2"'],
    mp3: ['audio/mpeg', 'audio/mp4; codecs="mp3"'],
    ac3: ['audio/mp4; codecs="ac-3"'],
    eac3: ['audio/mp4; codecs="ec-3"'],
    opus: ['audio/mp4; codecs="opus"'],
    flac: ['audio/mp4; codecs="flac"'],
  });
  const webmVideo = pick({
    vp8: ['video/webm; codecs="vp8"'],
    vp9: ['video/webm; codecs="vp9"'],
    av1: ['video/webm; codecs="av01.0.08M.08"'],
  });
  const webmAudio = pick({
    opus: ['audio/webm; codecs="opus"'],
    vorbis: ['audio/webm; codecs="vorbis"'],
  });

  const mediaSource = (window as { MediaSource?: { isTypeSupported?: (type: string) => boolean } }).MediaSource;
  const mse = !!mediaSource?.isTypeSupported?.('video/mp4; codecs="avc1.42E01E,mp4a.40.2"');
  const nativeHls = can('application/vnd.apple.mpegurl');

  // Chromium plays Matroska although it will not say so through canPlayType.
  // If a particular file turns out not to play, the player falls back to a transcode.
  const ua = navigator.userAgent;
  const mkv = can('video/x-matroska; codecs="avc1.640029"') || (/Chrome\//.test(ua) && !/Edge\//.test(ua));

  return {
    mp4: { video: mp4Video, audio: mp4Audio },
    webm: { video: webmVideo, audio: webmVideo.length > 0 ? webmAudio : [] },
    mkv: mkv && mp4Video.length > 0,
    // hls.js gives the same behaviour everywhere, so prefer it where it can run.
    hls: mse ? 'mse' : nativeHls ? 'native' : 'none',
    video10Bit: can('video/mp4; codecs="hvc1.2.4.L153.B0"') || can('video/webm; codecs="vp09.02.10.10"'),
    maxTranscodedAudioChannels: 2,
    maxBitrate: DEFAULT_MAX_BITRATE,
  };
}

let cached: PlaybackCapabilities | null = null;

export function getCapabilities(): PlaybackCapabilities {
  if (!cached) cached = probe();
  return cached;
}
