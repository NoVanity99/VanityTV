import {
  DEFAULT_DIRECTION,
  LIBRARY_LETTERS,
  LIBRARY_SORTS,
  WATCH_FILTERS,
  defaultLibraryQuery,
  type Library,
  type LibraryQuery,
  type LibrarySort,
  type WatchFilter,
} from '@vanitytv/core';
import { buildPath } from '../app/router';

/** Reads sort and filters from the URL so Back and reload restore them. */
export function queryFromParams(library: Library, params: Record<string, string>): LibraryQuery {
  const query = defaultLibraryQuery(library);
  if ((LIBRARY_SORTS as readonly string[]).includes(params.sort ?? '')) query.sort = params.sort as LibrarySort;
  query.direction = params.order === 'asc' || params.order === 'desc' ? params.order : DEFAULT_DIRECTION[query.sort];
  if ((WATCH_FILTERS as readonly string[]).includes(params.show ?? '')) query.show = params.show as WatchFilter;
  query.genre = params.genre || null;
  // The letter bar only makes sense in name order.
  query.letter = query.sort === 'name' && LIBRARY_LETTERS.indexOf(params.letter ?? '') >= 0 ? (params.letter as string) : null;
  return query;
}

/** The URL for a query; defaults are left out to keep it short. */
export function pathForQuery(query: LibraryQuery): string {
  return buildPath(`/library/${query.libraryId}`, {
    sort: query.sort === 'name' ? null : query.sort,
    order: query.direction === DEFAULT_DIRECTION[query.sort] ? null : query.direction,
    show: query.show === 'all' ? null : query.show,
    genre: query.genre,
    letter: query.sort === 'name' ? query.letter : null,
  });
}
