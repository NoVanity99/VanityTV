import type { CodecProfile, DeviceProfile, DirectPlayProfile, TranscodingProfile } from '@jellyfin/sdk/lib/generated-client/models';

/**
 * What the current device can play, using Jellyfin's codec names
 * ("h264", "hevc", "vp9", "av1", "aac", "mp3", "ac3", "eac3", "opus", "flac", "vorbis").
 * Each platform fills this in its own way: the web app probes the browser,
 * React Native will describe its native player.
 */
export interface PlaybackCapabilities {
  mp4: { video: string[]; audio: string[] };
  webm: { video: string[]; audio: string[] };
  /** Matroska files play, with the same codecs as mp4. */
  mkv: boolean;
  /** How HLS is played: built into the platform, through Media Source Extensions (hls.js), or not at all. */
  hls: 'native' | 'mse' | 'none';
  /** 10-bit video decodes (HDR/Main 10 sources). */
  video10Bit: boolean;
  /** Channels to ask for when the server has to transcode audio. */
  maxTranscodedAudioChannels: number;
  /** Bits per second the server may send. */
  maxBitrate: number;
}

export const DEFAULT_MAX_BITRATE = 120_000_000;

/** Describes the device to the server so it can decide between direct play and transcoding. */
export function buildDeviceProfile(caps: PlaybackCapabilities): DeviceProfile {
  const direct: DirectPlayProfile[] = [];
  if (caps.mp4.video.length > 0) {
    const profile = { Type: 'Video' as const, VideoCodec: caps.mp4.video.join(','), AudioCodec: caps.mp4.audio.join(',') };
    direct.push({ ...profile, Container: 'mp4,m4v,mov' });
    if (caps.mkv) direct.push({ ...profile, Container: 'mkv' });
  }
  if (caps.webm.video.length > 0) {
    direct.push({ Type: 'Video', Container: 'webm', VideoCodec: caps.webm.video.join(','), AudioCodec: caps.webm.audio.join(',') });
  }

  // Transcodes use the combination every HLS player handles: H.264 + AAC/MP3 in MPEG-TS.
  const transcodeAudio = ['aac', 'mp3'].filter((codec) => caps.mp4.audio.includes(codec));
  const transcoding: TranscodingProfile[] = [];
  if (caps.hls !== 'none') {
    transcoding.push({
      Type: 'Video',
      Container: 'ts',
      Protocol: 'hls',
      Context: 'Streaming',
      VideoCodec: 'h264',
      AudioCodec: (transcodeAudio.length > 0 ? transcodeAudio : ['aac']).join(','),
      MaxAudioChannels: String(caps.maxTranscodedAudioChannels),
      MinSegments: caps.hls === 'native' ? 2 : 1,
      BreakOnNonKeyFrames: true,
    });
  } else {
    // No HLS at all: a single progressive stream is the only option left.
    transcoding.push({
      Type: 'Video',
      Container: 'mp4',
      Protocol: 'http',
      Context: 'Streaming',
      VideoCodec: 'h264',
      AudioCodec: 'aac',
      MaxAudioChannels: String(caps.maxTranscodedAudioChannels),
    });
  }

  const maxBitDepth = caps.video10Bit ? '10' : '8';
  const codecProfiles: CodecProfile[] = [
    {
      Type: 'Video',
      Codec: 'h264',
      Conditions: [
        { Condition: 'NotEquals', Property: 'IsAnamorphic', Value: 'true', IsRequired: false },
        { Condition: 'EqualsAny', Property: 'VideoProfile', Value: 'high|main|baseline|constrained baseline', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoLevel', Value: '52', IsRequired: false },
        // Browsers do not decode 10-bit H.264 even when they decode 10-bit HEVC.
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: '8', IsRequired: false },
      ],
    },
    {
      Type: 'Video',
      Codec: 'hevc',
      Conditions: [
        { Condition: 'EqualsAny', Property: 'VideoProfile', Value: caps.video10Bit ? 'main|main 10' : 'main', IsRequired: false },
        { Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: maxBitDepth, IsRequired: false },
      ],
    },
    {
      Type: 'Video',
      Codec: 'vp9,av1',
      Conditions: [{ Condition: 'LessThanEqual', Property: 'VideoBitDepth', Value: maxBitDepth, IsRequired: false }],
    },
  ];

  return {
    Name: 'VanityTV',
    MaxStreamingBitrate: caps.maxBitrate,
    MaxStaticBitrate: caps.maxBitrate,
    MusicStreamingTranscodingBitrate: 384_000,
    DirectPlayProfiles: direct,
    TranscodingProfiles: transcoding,
    ContainerProfiles: [],
    CodecProfiles: codecProfiles,
    // Text subtitles are fetched as WebVTT and drawn by the client. Anything
    // else (image formats such as PGS) has no profile, so the server burns it in.
    SubtitleProfiles: [{ Format: 'vtt', Method: 'External' }],
  };
}
