import type { Api } from '@jellyfin/sdk';
import type {
  BaseItemKind,
  ItemFields,
  ItemFilter,
  ItemSortBy,
  SortOrder,
} from '@jellyfin/sdk/lib/generated-client/models';
import { getGenreApi } from '@jellyfin/sdk/lib/utils/api/genre-api';
import { getLibraryApi } from '@jellyfin/sdk/lib/utils/api/library-api';
import { getUserViewApi } from '@jellyfin/sdk/lib/utils/api/user-view-api';
import { mapItem, type MediaItem } from './items';

/** What every signed-in request needs. Get it from `VanityClient.context`. */
export interface ApiContext {
  api: Api;
  userId: string;
}

export type LibraryKind = 'movies' | 'tvshows';

export interface Library {
  id: string;
  name: string;
  kind: LibraryKind;
}

export const LIBRARY_SORTS = ['name', 'dateAdded', 'releaseDate', 'rating', 'runtime'] as const;
export type LibrarySort = (typeof LIBRARY_SORTS)[number];
export type SortDirection = 'asc' | 'desc';
export const WATCH_FILTERS = ['all', 'unplayed', 'played', 'favorites'] as const;
export type WatchFilter = (typeof WATCH_FILTERS)[number];

export interface LibraryQuery {
  libraryId: string;
  kind: LibraryKind;
  sort: LibrarySort;
  direction: SortDirection;
  show: WatchFilter;
  genre: string | null;
  /** Only names starting with this letter; "#" means digits and symbols. */
  letter: string | null;
}

export interface Page<T> {
  items: T[];
  total: number;
  /** Start index for the next page, or null when this was the last one. */
  nextStartIndex: number | null;
}

/** The direction each sort starts in when the user picks it. */
export const DEFAULT_DIRECTION: Record<LibrarySort, SortDirection> = {
  name: 'asc',
  dateAdded: 'desc',
  releaseDate: 'desc',
  rating: 'desc',
  runtime: 'desc',
};

export function defaultLibraryQuery(library: Library): LibraryQuery {
  return { libraryId: library.id, kind: library.kind, sort: 'name', direction: 'asc', show: 'all', genre: null, letter: null };
}

const SORT_FIELDS: Record<LibrarySort, ItemSortBy[]> = {
  name: ['SortName'],
  dateAdded: ['DateCreated', 'SortName'],
  releaseDate: ['PremiereDate', 'ProductionYear', 'SortName'],
  rating: ['CommunityRating', 'SortName'],
  runtime: ['Runtime', 'SortName'],
};

const WATCH_FILTER_FLAGS: Record<WatchFilter, ItemFilter[]> = {
  all: [],
  unplayed: ['IsUnplayed'],
  played: ['IsPlayed'],
  favorites: ['IsFavorite'],
};

/** Fields and images every list of cards asks for. Kept small: lists can be long. */
export const CARD_FIELDS: ItemFields[] = ['PrimaryImageAspectRatio'];
export const CARD_IMAGE_OPTIONS = {
  enableUserData: true,
  imageTypeLimit: 1,
  enableImageTypes: ['Primary', 'Backdrop', 'Thumb'] as const,
};

export function itemKindFor(kind: LibraryKind): BaseItemKind {
  return kind === 'movies' ? 'Movie' : 'Series';
}

/** Translates a LibraryQuery into the parameters of GET /Items. */
export function buildItemsRequest(query: LibraryQuery, userId: string, startIndex: number, limit: number) {
  const sortBy = SORT_FIELDS[query.sort];
  const order: SortOrder = query.direction === 'asc' ? 'Ascending' : 'Descending';
  return {
    userId,
    parentId: query.libraryId,
    includeItemTypes: [itemKindFor(query.kind)],
    recursive: true,
    sortBy,
    // The tie-breaker (name) always runs A-Z.
    sortOrder: sortBy.map((field): SortOrder => (field === 'SortName' && query.sort !== 'name' ? 'Ascending' : order)),
    filters: WATCH_FILTER_FLAGS[query.show],
    genres: query.genre ? [query.genre] : undefined,
    nameStartsWith: query.letter && query.letter !== '#' ? query.letter : undefined,
    nameLessThan: query.letter === '#' ? 'A' : undefined,
    startIndex,
    limit,
    fields: CARD_FIELDS,
    enableTotalRecordCount: true,
    ...CARD_IMAGE_OPTIONS,
    enableImageTypes: [...CARD_IMAGE_OPTIONS.enableImageTypes],
  };
}

export function toPage<T>(items: T[], total: number | null | undefined, startIndex: number): Page<T> {
  const end = startIndex + items.length;
  const known = typeof total === 'number' ? total : end;
  return { items, total: known, nextStartIndex: items.length > 0 && end < known ? end : null };
}

/** The user's movie and TV libraries, in the order set on the server. */
export async function getLibraries({ api, userId }: ApiContext): Promise<Library[]> {
  const { data } = await getUserViewApi(api).getUserViews({ userId });
  const libraries: Library[] = [];
  for (const view of data.Items ?? []) {
    if (view.Id && (view.CollectionType === 'movies' || view.CollectionType === 'tvshows')) {
      libraries.push({ id: view.Id, name: view.Name ?? '', kind: view.CollectionType });
    }
  }
  return libraries;
}

export const LIBRARY_PAGE_SIZE = 60;

export async function getLibraryPage(
  ctx: ApiContext,
  query: LibraryQuery,
  startIndex = 0,
  limit = LIBRARY_PAGE_SIZE,
): Promise<Page<MediaItem>> {
  const { data } = await getLibraryApi(ctx.api).getItems(buildItemsRequest(query, ctx.userId, startIndex, limit));
  return toPage((data.Items ?? []).map(mapItem), data.TotalRecordCount, startIndex);
}

/** Genre names used by items in one library, A-Z. */
export async function getLibraryGenres({ api, userId }: ApiContext, library: Pick<Library, 'id' | 'kind'>): Promise<string[]> {
  const { data } = await getGenreApi(api).getGenres({
    userId,
    parentId: library.id,
    includeItemTypes: [itemKindFor(library.kind)],
    enableImages: false,
    enableTotalRecordCount: false,
    sortBy: ['SortName'],
  });
  return (data.Items ?? []).map((genre) => genre.Name ?? '').filter(Boolean);
}

/** The choices of the A-Z jump bar. */
export const LIBRARY_LETTERS: readonly string[] = ['#', ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('')];
