import type { KeyValueStorage } from './storage';

/** What to do when an episode ends and another one follows. */
export type NextEpisodeMode = 'countdown' | 'immediately' | 'off';

/** Viewer preferences. Stored on the device, not on the server. */
export interface Settings {
  nextEpisode: NextEpisodeMode;
  /** Jump over intros and recaps without asking, where the server marks them. */
  autoSkipIntros: boolean;
  /** Seconds the back and forward buttons move. */
  seekBackSeconds: number;
  seekForwardSeconds: number;
  /** Speed every video starts at. */
  defaultSpeed: number;
  /** server = whatever the Jellyfin account is set to; off = none until chosen in the player. */
  subtitles: 'server' | 'off';
  /** Upper limit for streaming, in megabits per second; 0 = no limit beyond the device's own. */
  maxStreamingMbps: number;
  showHomeBanner: boolean;
  autoCheckUpdates: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  nextEpisode: 'countdown',
  autoSkipIntros: false,
  seekBackSeconds: 10,
  seekForwardSeconds: 30,
  defaultSpeed: 1,
  subtitles: 'server',
  maxStreamingMbps: 0,
  showHomeBanner: true,
  autoCheckUpdates: true,
};

/** The values each choice setting accepts, in the order they are offered. */
export const SETTING_CHOICES = {
  nextEpisode: ['countdown', 'immediately', 'off'],
  seekBackSeconds: [5, 10, 15, 30],
  seekForwardSeconds: [10, 15, 30, 60],
  defaultSpeed: [0.75, 1, 1.25, 1.5, 2],
  subtitles: ['server', 'off'],
  maxStreamingMbps: [0, 40, 20, 10, 5, 2],
} as const;

export const SETTINGS_STORAGE_KEY = 'vanitytv.settings';

/** Keeps known keys with valid values and fills in defaults for the rest. */
export function sanitizeSettings(value: unknown): Settings {
  const input = typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
  const choice = <K extends keyof typeof SETTING_CHOICES>(key: K): Settings[K] =>
    (SETTING_CHOICES[key] as readonly unknown[]).includes(input[key]) ? (input[key] as Settings[K]) : DEFAULT_SETTINGS[key];
  const flag = (key: 'autoSkipIntros' | 'showHomeBanner' | 'autoCheckUpdates'): boolean =>
    typeof input[key] === 'boolean' ? (input[key] as boolean) : DEFAULT_SETTINGS[key];
  return {
    nextEpisode: choice('nextEpisode'),
    autoSkipIntros: flag('autoSkipIntros'),
    seekBackSeconds: choice('seekBackSeconds'),
    seekForwardSeconds: choice('seekForwardSeconds'),
    defaultSpeed: choice('defaultSpeed'),
    subtitles: choice('subtitles'),
    maxStreamingMbps: choice('maxStreamingMbps'),
    showHomeBanner: flag('showHomeBanner'),
    autoCheckUpdates: flag('autoCheckUpdates'),
  };
}

export function parseSettings(raw: string | null | undefined): Settings {
  if (!raw) return { ...DEFAULT_SETTINGS };
  try {
    return sanitizeSettings(JSON.parse(raw));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function loadSettings(storage: KeyValueStorage): Promise<Settings> {
  try {
    return parseSettings(await storage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export async function saveSettings(storage: KeyValueStorage, settings: Settings): Promise<void> {
  await storage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings)));
}

/** The bitrate limit to negotiate with: the device's own, lowered by the viewer's setting. */
export function effectiveMaxBitrate(deviceMaxBitrate: number, settings: Pick<Settings, 'maxStreamingMbps'>): number {
  const limit = settings.maxStreamingMbps * 1_000_000;
  return limit > 0 ? Math.min(deviceMaxBitrate, limit) : deviceMaxBitrate;
}
