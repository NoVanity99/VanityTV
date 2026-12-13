import { describe, expect, it } from 'vitest';
import { crewNames, mapItem } from '../items';
import { buildItemsRequest, defaultLibraryQuery } from '../library';
import { channelLabel, hdrLabel, mapMediaInfo, mediaBadges, remainingMinutes, resolutionLabel } from '../mediaInfo';
import { rememberSearch } from '../search';

describe('resolutionLabel', () => {
  it('names common sizes, judging widescreen films by width', () => {
    expect(resolutionLabel(3840, 1600)).toBe('4K');
    expect(resolutionLabel(1920, 800)).toBe('1080p');
    expect(resolutionLabel(1280, 720)).toBe('720p');
    expect(resolutionLabel(720, 480)).toBe('SD');
    expect(resolutionLabel(null, undefined)).toBeNull();
  });
});

describe('hdrLabel and channelLabel', () => {
  it('names the range and the speaker layout', () => {
    expect(hdrLabel({ VideoRangeType: 'DOVIWithHDR10' })).toBe('Dolby Vision');
    expect(hdrLabel({ VideoRangeType: 'HDR10Plus' })).toBe('HDR10+');
    expect(hdrLabel({ VideoRangeType: 'HDR10' })).toBe('HDR');
    expect(hdrLabel({ VideoRange: 'HDR' })).toBe('HDR');
    expect(hdrLabel({ VideoRangeType: 'SDR', VideoRange: 'SDR' })).toBeNull();
    expect(channelLabel(6)).toBe('5.1');
    expect(channelLabel(2)).toBe('Stereo');
    expect(channelLabel(0)).toBeNull();
  });
});

describe('mapMediaInfo', () => {
  const source = {
    Container: 'mkv,webm',
    Size: 12_500_000_000,
    MediaStreams: [
      { Type: 'Video' as const, Codec: 'hevc', Width: 3840, Height: 2160, VideoRangeType: 'DOVI' as const },
      { Type: 'Audio' as const, Codec: 'aac', Channels: 2, Language: 'jpn', DisplayTitle: 'Japanese - AAC - Stereo' },
      { Type: 'Audio' as const, Codec: 'eac3', Channels: 6, Language: 'eng', DisplayTitle: 'English - Dolby Digital+ - 5.1 - Default', IsDefault: true },
      { Type: 'Subtitle' as const, Language: 'eng', DisplayTitle: 'English - SUBRIP' },
      { Type: 'Subtitle' as const, Language: 'eng', DisplayTitle: 'English - PGSSUB' },
      { Type: 'Subtitle' as const, Language: 'fre' },
    ],
  };

  it('describes picture, default sound, languages and size', () => {
    expect(mapMediaInfo([source])).toEqual({
      resolution: '4K',
      hdr: 'Dolby Vision',
      videoCodec: 'HEVC',
      audio: '5.1 Dolby Digital+',
      audioLanguages: ['Japanese', 'English'],
      subtitleLanguages: ['English', 'FRE'],
      sizeBytes: 12_500_000_000,
      container: 'MKV',
    });
  });

  it('makes short badges', () => {
    expect(mediaBadges(mapMediaInfo([source]))).toEqual(['4K', 'Dolby Vision', '5.1 Dolby Digital+', 'CC']);
    expect(mediaBadges(null)).toEqual([]);
  });

  it('is null without sources and survives empty ones', () => {
    expect(mapMediaInfo(undefined)).toBeNull();
    expect(mapMediaInfo([{}])?.resolution).toBeNull();
  });
});

describe('remainingMinutes', () => {
  it('subtracts the resume point', () => {
    expect(remainingMinutes(100, 40 * 600_000_000)).toBe(60);
    expect(remainingMinutes(10, 99 * 600_000_000)).toBe(0);
    expect(remainingMinutes(null, 0)).toBeNull();
  });
});

describe('item details', () => {
  it('maps tagline, studios, status and crew', () => {
    const item = mapItem({
      Id: 's',
      Type: 'Series',
      Taglines: ['Winter is coming.'],
      Studios: [{ Name: 'HBO' }, { Name: null }],
      Status: 'Continuing',
      ChildCount: 8,
      People: [
        { Id: 'a', Name: 'Ann', Type: 'Actor', Role: 'Hero' },
        { Id: 'd', Name: 'Dee', Type: 'Director' },
        { Id: 'w', Name: 'Wes', Type: 'Writer' },
      ],
    });
    expect(item.tagline).toBe('Winter is coming.');
    expect(item.studios).toEqual(['HBO']);
    expect(item.continuing).toBe(true);
    expect(item.childCount).toBe(8);
    expect(crewNames(item.people, 'director')).toEqual(['Dee']);
    expect(crewNames(item.people, 'writer')).toEqual(['Wes']);
    expect(crewNames(item.people, 'cast')).toEqual(['Ann']);
  });
});

describe('letter jump', () => {
  const query = defaultLibraryQuery({ id: 'lib', name: 'Movies', kind: 'movies' });
  it('filters by first letter, with # for digits and symbols', () => {
    expect(buildItemsRequest({ ...query, letter: 'M' }, 'u', 0, 60).nameStartsWith).toBe('M');
    const symbols = buildItemsRequest({ ...query, letter: '#' }, 'u', 0, 60);
    expect(symbols.nameStartsWith).toBeUndefined();
    expect(symbols.nameLessThan).toBe('A');
    expect(buildItemsRequest(query, 'u', 0, 60).nameStartsWith).toBeUndefined();
  });
});

describe('rememberSearch', () => {
  it('puts the newest first, without repeats, and caps the list', () => {
    expect(rememberSearch(['dune', 'alien'], ' Alien ')).toEqual(['Alien', 'dune']);
    expect(rememberSearch(['a1', 'a2', 'a3'], 'new', 3)).toEqual(['new', 'a1', 'a2']);
    expect(rememberSearch(['dune'], 'x')).toEqual(['dune']);
  });
});
