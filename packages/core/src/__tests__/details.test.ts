import { Jellyfin } from '@jellyfin/sdk';
import { describe, expect, it } from 'vitest';
import { getEpisodes, getItem, getNextEpisode, getSeasons, pickSeason, setFavorite, setPlayed } from '../details';
import { formatPosition, mapItem, yearLabel, type MediaItem } from '../items';
import type { ApiContext } from '../library';
import { hasResults, normalizeSearchTerm, search } from '../search';
import { fakeHttp, type Handler } from './fakeServer';

function context(handler: Handler) {
  const { http, requests } = fakeHttp(handler);
  const sdk = new Jellyfin({ clientInfo: { name: 'T', version: '1' }, deviceInfo: { name: 'T', id: 'd' } });
  const ctx: ApiContext = { api: sdk.createApi('http://media.test', 'tok', http), userId: 'user-1' };
  const calls = () => requests.map((r) => `${r.method} ${r.url.replace('http://media.test', '')}`);
  return { ctx, calls };
}

const season = (n: number, played: boolean): MediaItem =>
  mapItem({ Id: `season-${n}`, Type: 'Season', IndexNumber: n, Name: `Season ${n}`, UserData: { Key: 'k', Played: played } });

describe('formatting', () => {
  it('formats positions as clock times', () => {
    expect(formatPosition(0)).toBe('0:00');
    expect(formatPosition(28_000_000_000)).toBe('46:40');
    expect(formatPosition(37_300_000_000)).toBe('1:02:10');
  });
  it('labels years, with ranges for series', () => {
    expect(yearLabel({ type: 'Movie', year: 2016, endYear: null })).toBe('2016');
    expect(yearLabel({ type: 'Series', year: 2011, endYear: 2019 })).toBe('2011 – 2019');
    expect(yearLabel({ type: 'Series', year: 2022, endYear: null }, false)).toBe('2022 – Present');
    expect(yearLabel({ type: 'Series', year: 2020, endYear: 2020 })).toBe('2020');
    expect(yearLabel({ type: 'Movie', year: null, endYear: null })).toBeNull();
  });
  it('reads a series end year from EndDate', () => {
    expect(mapItem({ Id: 's', Type: 'Series', ProductionYear: 2011, EndDate: '2019-05-19T00:00:00.0000000Z' }).endYear).toBe(2019);
  });
});

describe('pickSeason', () => {
  const seasons = [season(0, false), season(1, true), season(2, false), season(3, false)];
  it('opens on the season being watched', () => {
    const next = mapItem({ Id: 'e', Type: 'Episode', SeasonId: 'season-3' });
    expect(pickSeason(seasons, next)?.id).toBe('season-3');
  });
  it('otherwise opens on the first unwatched regular season, skipping specials', () => {
    expect(pickSeason(seasons, null)?.id).toBe('season-2');
  });
  it('falls back to the first regular season when everything is watched', () => {
    expect(pickSeason([season(0, true), season(1, true), season(2, true)], null)?.id).toBe('season-1');
  });
  it('uses specials when that is all there is, and null when there is nothing', () => {
    expect(pickSeason([season(0, true)], null)?.id).toBe('season-0');
    expect(pickSeason([], null)).toBeNull();
  });
});

describe('detail queries', () => {
  it('loads an item, its seasons, episodes and next episode', async () => {
    const { ctx, calls } = context((req) =>
      req.url.includes('/Items/m1') ? { status: 200, data: { Id: 'm1', Type: 'Movie', Overview: 'Aliens.' } } : { status: 200, data: { Items: [{ Id: 'x', Type: 'Episode' }] } },
    );
    expect((await getItem(ctx, 'm1')).overview).toBe('Aliens.');
    expect(await getSeasons(ctx, 's1')).toHaveLength(1);
    expect(await getEpisodes(ctx, 's1', 'season-1')).toHaveLength(1);
    expect((await getNextEpisode(ctx, 's1'))?.id).toBe('x');
    const [item, seasons, episodes, nextUp] = calls();
    expect(item).toBe('GET /Items/m1?userId=user-1');
    expect(seasons).toContain('GET /Shows/s1/Seasons?userId=user-1');
    expect(episodes).toContain('/Shows/s1/Episodes?');
    expect(episodes).toContain('seasonId=season-1');
    expect(nextUp).toContain('/Shows/NextUp?');
    expect(nextUp).toContain('seriesId=s1');
    expect(nextUp).toContain('enableResumable=true');
  });

  it('returns null when a series has nothing left to watch', async () => {
    const { ctx } = context(() => ({ status: 200, data: { Items: [] } }));
    expect(await getNextEpisode(ctx, 's1')).toBeNull();
  });

  it('marks played, unplayed and favorite with the right verbs', async () => {
    const { ctx, calls } = context((req) => ({
      status: 200,
      data: { Key: 'k', Played: req.method === 'POST' && req.url.includes('Played'), IsFavorite: req.method === 'POST' && req.url.includes('Favorite') },
    }));
    expect((await setPlayed(ctx, 'm1', true)).played).toBe(true);
    expect((await setPlayed(ctx, 'm1', false)).played).toBe(false);
    expect((await setFavorite(ctx, 'm1', true)).favorite).toBe(true);
    expect((await setFavorite(ctx, 'm1', false)).favorite).toBe(false);
    expect(calls()).toEqual([
      'POST /UserPlayedItems/m1?userId=user-1',
      'DELETE /UserPlayedItems/m1?userId=user-1',
      'POST /UserFavoriteItems/m1?userId=user-1',
      'DELETE /UserFavoriteItems/m1?userId=user-1',
    ]);
  });
});

describe('search', () => {
  it('tidies the search term', () => {
    expect(normalizeSearchTerm('  blade   runner ')).toBe('blade runner');
  });

  it('does not query the server for very short terms', async () => {
    const { ctx, calls } = context(() => ({ status: 200, data: { Items: [] } }));
    expect(hasResults(await search(ctx, ' a '))).toBe(false);
    expect(calls()).toEqual([]);
  });

  it('queries movies, series and episodes separately and groups them', async () => {
    const { ctx, calls } = context((req) => {
      const kind = /includeItemTypes=(\w+)/.exec(req.url)?.[1];
      return { status: 200, data: { Items: kind === 'Series' ? [] : [{ Id: `${kind}-1`, Type: kind, Name: 'Blade Runner' }] } };
    });
    const results = await search(ctx, 'blade runner');
    expect(results.movies.map((i) => i.id)).toEqual(['Movie-1']);
    expect(results.series).toEqual([]);
    expect(results.episodes.map((i) => i.id)).toEqual(['Episode-1']);
    expect(hasResults(results)).toBe(true);
    // Three item searches plus one for people.
    expect(calls()).toHaveLength(4);
    expect(calls().every((c) => /searchTerm=blade(%20|\+)runner/.test(c))).toBe(true);
    expect(calls().filter((c) => c.includes('recursive=true'))).toHaveLength(3);
    expect(calls().filter((c) => c.includes('/Persons'))).toHaveLength(1);
    expect(results.people.map((p) => p.name)).toEqual(['Blade Runner']);
  });
});
