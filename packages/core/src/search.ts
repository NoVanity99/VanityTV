import type { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { mapItem, type MediaItem } from './items';
import { CARD_FIELDS, CARD_IMAGE_OPTIONS, type ApiContext } from './library';

export interface SearchResults {
  movies: MediaItem[];
  series: MediaItem[];
  episodes: MediaItem[];
}

export const EMPTY_SEARCH: SearchResults = { movies: [], series: [], episodes: [] };
export const MIN_SEARCH_LENGTH = 2;

export function normalizeSearchTerm(input: string): string {
  return input.trim().replace(/\s+/g, ' ');
}

export function hasResults(results: SearchResults): boolean {
  return results.movies.length + results.series.length + results.episodes.length > 0;
}

async function searchKind({ api, userId }: ApiContext, term: string, kind: BaseItemKind, limit: number): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    searchTerm: term,
    includeItemTypes: [kind],
    recursive: true,
    limit,
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...CARD_IMAGE_OPTIONS,
    enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes],
  });
  return (data.Items ?? []).map(mapItem);
}

/**
 * Searches every library the user can see. Each kind is queried separately
 * so a flood of episode matches cannot push movies and shows out.
 */
export async function search(ctx: ApiContext, input: string, limitPerKind = 24): Promise<SearchResults> {
  const term = normalizeSearchTerm(input);
  if (term.length < MIN_SEARCH_LENGTH) return EMPTY_SEARCH;
  const [movies, series, episodes] = await Promise.all([
    searchKind(ctx, term, 'Movie', limitPerKind),
    searchKind(ctx, term, 'Series', limitPerKind),
    searchKind(ctx, term, 'Episode', limitPerKind),
  ]);
  return { movies, series, episodes };
}
