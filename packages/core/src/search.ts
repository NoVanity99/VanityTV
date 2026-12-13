import type { BaseItemKind } from '@jellyfin/sdk/lib/generated-client/models';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getPersonApi } from '@jellyfin/sdk/lib/utils/api/person-api';
import { mapItem, type MediaItem, type Person } from './items';
import { CARD_FIELDS, CARD_IMAGE_OPTIONS, type ApiContext } from './library';

export interface SearchResults {
  movies: MediaItem[];
  series: MediaItem[];
  episodes: MediaItem[];
  people: Person[];
}

export const EMPTY_SEARCH: SearchResults = { movies: [], series: [], episodes: [], people: [] };
export const MIN_SEARCH_LENGTH = 2;

export function normalizeSearchTerm(input: string): string {
  return input.trim().replace(/\s+/g, ' ');
}

export function hasResults(results: SearchResults): boolean {
  return results.movies.length + results.series.length + results.episodes.length + results.people.length > 0;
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

/** Actors, directors and other people whose name matches. Never fails the whole search. */
async function searchPeople({ api, userId }: ApiContext, term: string, limit: number): Promise<Person[]> {
  try {
    const { data } = await getPersonApi(api).getPersons({ userId, searchTerm: term, limit, enableImages: true });
    const people: Person[] = [];
    for (const dto of data.Items ?? []) {
      if (dto.Id && dto.Name) people.push({ id: dto.Id, name: dto.Name, role: null, imageTag: dto.ImageTags?.Primary ?? null, kind: 'cast' });
    }
    return people;
  } catch {
    return [];
  }
}

/** A handful of random movies and shows, for when the user has not typed anything yet. */
export async function getSuggestions({ api, userId }: ApiContext, limit = 12): Promise<MediaItem[]> {
  const { data } = await getLibraryApi(api).getItems({
    userId,
    includeItemTypes: ['Movie', 'Series'],
    recursive: true,
    sortBy: ['Random'],
    limit,
    fields: CARD_FIELDS,
    enableTotalRecordCount: false,
    ...CARD_IMAGE_OPTIONS,
    enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes],
  });
  return (data.Items ?? []).map(mapItem);
}

/** Adds a term to the front of the recent-searches list, without repeats. */
export function rememberSearch(recent: readonly string[], input: string, max = 8): string[] {
  const term = normalizeSearchTerm(input);
  if (term.length < MIN_SEARCH_LENGTH) return recent.slice(0, max);
  const lower = term.toLowerCase();
  return [term, ...recent.filter((entry) => entry.toLowerCase() !== lower)].slice(0, max);
}

/**
 * Searches every library the user can see. Each kind is queried separately
 * so a flood of episode matches cannot push movies and shows out.
 */
export async function search(ctx: ApiContext, input: string, limitPerKind = 24): Promise<SearchResults> {
  const term = normalizeSearchTerm(input);
  if (term.length < MIN_SEARCH_LENGTH) return EMPTY_SEARCH;
  const [movies, series, episodes, people] = await Promise.all([
    searchKind(ctx, term, 'Movie', limitPerKind),
    searchKind(ctx, term, 'Series', limitPerKind),
    searchKind(ctx, term, 'Episode', limitPerKind),
    searchPeople(ctx, term, 12),
  ]);
  return { movies, series, episodes, people };
}
