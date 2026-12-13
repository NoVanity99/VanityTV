import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, effectiveMaxBitrate, loadSettings, parseSettings, sanitizeSettings, saveSettings } from '../settings';
import { MemoryStorage } from '../storage';

describe('settings', () => {
  it('starts from defaults', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('not json')).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.nextEpisode).toBe('countdown');
  });

  it('keeps valid values and replaces invalid ones', () => {
    const settings = sanitizeSettings({
      nextEpisode: 'immediately',
      autoSkipIntros: true,
      seekBackSeconds: 7,
      seekForwardSeconds: 60,
      defaultSpeed: '2',
      subtitles: 'off',
      showHomeBanner: 'no',
      unknown: 1,
    });
    expect(settings).toEqual({
      ...DEFAULT_SETTINGS,
      nextEpisode: 'immediately',
      autoSkipIntros: true,
      seekForwardSeconds: 60,
      subtitles: 'off',
    });
  });

  it('round-trips through storage', async () => {
    const storage = new MemoryStorage();
    await saveSettings(storage, { ...DEFAULT_SETTINGS, nextEpisode: 'off', maxStreamingMbps: 10 });
    expect(await loadSettings(storage)).toMatchObject({ nextEpisode: 'off', maxStreamingMbps: 10 });
  });

  it('lowers the bitrate limit only when asked', () => {
    expect(effectiveMaxBitrate(40_000_000, { maxStreamingMbps: 0 })).toBe(40_000_000);
    expect(effectiveMaxBitrate(40_000_000, { maxStreamingMbps: 10 })).toBe(10_000_000);
    expect(effectiveMaxBitrate(8_000_000, { maxStreamingMbps: 20 })).toBe(8_000_000);
  });
});
