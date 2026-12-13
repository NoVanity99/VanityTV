import { Jellyfin } from '@jellyfin/sdk';
import { describe, expect, it } from 'vitest';
import { getContinueWatching, getNextUp, getRecentlyAdded } from '../home';
import { imageUrl } from '../images';
import { episodeLabel, formatRuntime, mapItem } from '../items';
import {
  buildItemsRequest,
  getLibraries,
  getLibraryGenres,
  getLibraryPage,
  toPage,
  type ApiContext,
  type LibraryQuery,
} from '../library';
import { fakeHttp, type Handler } from './fakeServer';

function context(handler: Handler) {
  const { http, requests } = fakeHttp(handler);
  const sdk = new Jellyfin({ clientInfo: { name: 'T', version: '1' }, deviceInfo: { name: 'T', id: 'd' } });
  const ctx: ApiContext = { api: sdk.createApi('http://media.test', 'tok', http), userId: 'user-1' };
  const lastUrl = () => new URLSearchParamsLike(requests[requests.length - 1]?.url ?? '');
  return { ctx, requests, lastUrl };
}

/** Tiny query-string reader so the tests do not depend on DOM/Node URL types. */
class URLSearchParamsLike {
  readonly path: string;
  private readonly pairs: [string, string][];
  constructor(url: string) {
    const [path, query = ''] = url.replace('http://media.test', '').split('?');
    this.path = path ?? '';
    this.pairs = query
      .split('&')
      .filter(Boolean)
      .map((p) => {
        const [k, v = ''] = p.split('=');
        return [decodeURIComponent(k ?? ''), decodeURIComponent(v)];
      });
  }
  get(key: string): string | undefined {
    return this.pairs.find(([k]) => k === key)?.[1];
  }
  all(key: string): string[] {
    return this.pairs.filter(([k]) => k === key).map(([, v]) => v);
  }
}

const movie = {
  Id: 'm1',
  Name: 'Arrival',
  Type: 'Movie' as const,
  ProductionYear: 2016,
  RunTimeTicks: 69_600_000_000,
  ImageTags: { Primary: 'p-tag', Thumb: 't-tag' },
  BackdropImageTags: ['b-tag'],
  UserData: { Key: 'k', Played: false, IsFavorite: true, PlayedPercentage: 41.6, PlaybackPositionTicks: 28_000_000_000 },
};
const episode = {
  Id: 'e1',
  Name: 'Pilot',
  Type: 'Episode' as const,
  IndexNumber: 1,
  ParentIndexNumber: 2,
  SeriesId: 's1',
  SeriesName: 'Severance',
  SeasonId: 'se1',
  SeriesPrimaryImageTag: 'sp-tag',
  ImageTags: { Primary: 'still-tag' },
  ParentBackdropItemId: 's1',
  ParentBackdropImageTags: ['sb-tag'],
  UserData: { Key: 'k', Played: true, PlayedPercentage: 100 },
};

describe('mapItem', () => {
  it('maps a partly watched movie', () => {
    expect(mapItem(movie)).toMatchObject({
      id: 'm1',
      name: 'Arrival',
      type: 'Movie',
      year: 2016,
      runtimeMinutes: 116,
      played: false,
      favorite: true,
      progressPercent: 42,
      positionTicks: 28_000_000_000,
      poster: { itemId: 'm1', type: 'Primary', tag: 'p-tag' },
      landscape: { itemId: 'm1', type: 'Thumb', tag: 't-tag' },
      backdrop: { itemId: 'm1', type: 'Backdrop', tag: 'b-tag' },
    });
  });

  it('uses the series poster and the episode still for an episode', () => {
    const item = mapItem(episode);
    expect(item).toMatchObject({
      type: 'Episode',
      seriesName: 'Severance',
      seasonNumber: 2,
      episodeNumber: 1,
      played: true,
      progressPercent: null,
      poster: { itemId: 's1', type: 'Primary', tag: 'sp-tag' },
      landscape: { itemId: 'e1', type: 'Primary', tag: 'still-tag' },
      backdrop: { itemId: 's1', type: 'Backdrop', tag: 'sb-tag' },
    });
    expect(episodeLabel(item)).toBe('S2:E1');
  });

  it('copes with an item that has almost nothing', () => {
    expect(mapItem({ Id: 'x', Type: 'Audio' })).toMatchObject({
      type: 'Other',
      name: '',
      year: null,
      runtimeMinutes: null,
      poster: null,
      landscape: null,
      played: false,
      positionTicks: 0,
    });
  });
});

describe('formatting', () => {
  it('formats runtimes', () => {
    expect(formatRuntime(116)).toBe('1h 56m');
    expect(formatRuntime(45)).toBe('45m');
    expect(formatRuntime(120)).toBe('2h');
    expect(formatRuntime(null)).toBeNull();
  });
  it('builds image URLs', () => {
    expect(imageUrl('http://media.test', { itemId: 'm1', type: 'Primary', tag: 'a b' }, { width: 359.6 })).toBe(
      'http://media.test/Items/m1/Images/Primary?tag=a%20b&maxWidth=360&quality=90',
    );
  });
});

describe('buildItemsRequest', () => {
  const base: LibraryQuery = { libraryId: 'lib', kind: 'movies', sort: 'name', direction: 'asc', show: 'all', genre: null, letter: null };

  it('asks for movies by name by default', () => {
    expect(buildItemsRequest(base, 'u', 0, 60)).toMatchObject({
      userId: 'u',
      parentId: 'lib',
      includeItemTypes: ['Movie'],
      recursive: true,
      sortBy: ['SortName'],
      sortOrder: ['Ascending'],
      filters: [],
      genres: undefined,
      startIndex: 0,
      limit: 60,
    });
  });

  it('keeps the name tie-breaker ascending when sorting descending', () => {
    const request = buildItemsRequest({ ...base, kind: 'tvshows', sort: 'dateAdded', direction: 'desc' }, 'u', 60, 60);
    expect(request.includeItemTypes).toEqual(['Series']);
    expect(request.sortBy).toEqual(['DateCreated', 'SortName']);
    expect(request.sortOrder).toEqual(['Descending', 'Ascending']);
    expect(request.startIndex).toBe(60);
  });

  it('applies watch and genre filters', () => {
    const request = buildItemsRequest({ ...base, show: 'unplayed', genre: 'Sci-Fi' }, 'u', 0, 60);
    expect(request.filters).toEqual(['IsUnplayed']);
    expect(request.genres).toEqual(['Sci-Fi']);
    expect(buildItemsRequest({ ...base, show: 'favorites' }, 'u', 0, 60).filters).toEqual(['IsFavorite']);
  });
});

describe('toPage', () => {
  it('knows when more pages remain', () => {
    expect(toPage([1, 2], 5, 0).nextStartIndex).toBe(2);
    expect(toPage([5], 5, 4).nextStartIndex).toBeNull();
    expect(toPage([], 5, 2).nextStartIndex).toBeNull();
    expect(toPage([1, 2], undefined, 0)).toEqual({ items: [1, 2], total: 2, nextStartIndex: null });
  });
});

describe('server queries', () => {
  it('lists only movie and TV libraries', async () => {
    const { ctx, lastUrl } = context(() => ({
      status: 200,
      data: {
        Items: [
          { Id: 'a', Name: 'Movies', CollectionType: 'movies' },
          { Id: 'b', Name: 'Music', CollectionType: 'music' },
          { Id: 'c', Name: 'Shows', CollectionType: 'tvshows' },
        ],
      },
    }));
    expect(await getLibraries(ctx)).toEqual([
      { id: 'a', name: 'Movies', kind: 'movies' },
      { id: 'c', name: 'Shows', kind: 'tvshows' },
    ]);
    expect(lastUrl().path).toBe('/UserViews');
    expect(lastUrl().get('userId')).toBe('user-1');
  });

  it('fetches a library page with the query applied', async () => {
    const { ctx, lastUrl, requests } = context(() => ({ status: 200, data: { Items: [movie], TotalRecordCount: 130 } }));
    const page = await getLibraryPage(
      ctx,
      { libraryId: 'lib', kind: 'movies', sort: 'rating', direction: 'desc', show: 'played', genre: 'Drama', letter: null },
      60,
    );
    expect(page.total).toBe(130);
    expect(page.nextStartIndex).toBe(61);
    expect(page.items[0]?.name).toBe('Arrival');
    const url = lastUrl();
    expect(url.path).toBe('/Items');
    expect(url.get('parentId')).toBe('lib');
    expect(url.get('startIndex')).toBe('60');
    expect(url.get('limit')).toBe('60');
    expect(url.all('sortBy').join(',')).toBe('CommunityRating,SortName');
    expect(url.all('sortOrder').join(',')).toBe('Descending,Ascending');
    expect(url.all('filters').join(',')).toBe('IsPlayed');
    expect(url.all('genres').join(',')).toBe('Drama');
    expect(requests[0]?.authorization).toContain('Token="tok"');
  });

  it('fetches genres for a library', async () => {
    const { ctx, lastUrl } = context(() => ({ status: 200, data: { Items: [{ Name: 'Drama' }, { Name: '' }, { Name: 'War' }] } }));
    expect(await getLibraryGenres(ctx, { id: 'lib', kind: 'tvshows' })).toEqual(['Drama', 'War']);
    expect(lastUrl().path).toBe('/Genres');
    expect(lastUrl().all('includeItemTypes').join(',')).toBe('Series');
  });

  it('fetches the three kinds of home row from the right endpoints', async () => {
    const { ctx, requests } = context((req) =>
      req.url.includes('/Items/Latest') ? { status: 200, data: [movie] } : { status: 200, data: { Items: [episode] } },
    );
    expect((await getContinueWatching(ctx))[0]?.id).toBe('e1');
    expect((await getNextUp(ctx))[0]?.id).toBe('e1');
    expect((await getRecentlyAdded(ctx, { id: 'lib', name: 'Movies', kind: 'movies' }))[0]?.id).toBe('m1');
    const paths = requests.map((r) => r.url.replace('http://media.test', '').split('?')[0]);
    expect(paths).toEqual(['/UserItems/Resume', '/Shows/NextUp', '/Items/Latest']);
    expect(requests[2]?.url).toContain('parentId=lib');
  });
});
