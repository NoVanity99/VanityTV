import { useEffect, useRef, useState } from 'react';
import { useTitle } from '../app/useTitle';
import {
  DEFAULT_DIRECTION,
  LIBRARY_LETTERS,
  getLibraryGenres,
  getLibraryPage,
  getRandomItem,
  type Library,
  type LibraryQuery,
  type LibrarySort,
  type WatchFilter,
} from '@vanitytv/core';
import { client } from '../app/client';
import { navigate, useRoute } from '../app/router';
import { useFocusContent, useLibraries } from '../app/Shell';
import { useAsync } from '../app/useAsync';
import { usePagedItems } from '../app/usePagedItems';
import { Button } from '../components/Button';
import { PosterCard } from '../components/Card';
import { Menu, type MenuOption } from '../components/Menu';
import { EmptyState, ErrorState, GridSkeleton, Loading } from '../components/States';
import { pathForQuery, queryFromParams } from './libraryParams';

const SORT_OPTIONS: MenuOption<LibrarySort>[] = [
  { value: 'name', label: 'Name' },
  { value: 'dateAdded', label: 'Date added' },
  { value: 'releaseDate', label: 'Release date' },
  { value: 'rating', label: 'Rating' },
  { value: 'runtime', label: 'Runtime' },
];

const SHOW_OPTIONS: MenuOption<WatchFilter>[] = [
  { value: 'all', label: 'Everything' },
  { value: 'unplayed', label: 'Unwatched' },
  { value: 'played', label: 'Watched' },
  { value: 'favorites', label: 'Favorites' },
];

const ALL_GENRES = '';

export function LibraryScreen({ libraryId }: { libraryId: string }) {
  const library = useLibraries().find((l) => l.id === libraryId);
  if (!library) {
    return (
      <EmptyState title="Library not found">
        <p className="muted">It may have been removed, or your account no longer has access to it.</p>
        <Button onClick={() => navigate('/')}>Go home</Button>
      </EmptyState>
    );
  }
  return <LibraryGrid library={library} />;
}

function LibraryGrid({ library }: { library: Library }) {
  const route = useRoute();
  const query = queryFromParams(library, route.query);
  useTitle(library.name);
  const key = pathForQuery(query);
  const update = (changes: Partial<LibraryQuery>) => navigate(pathForQuery({ ...query, ...changes }), { replace: true });

  const genres = useAsync(() => getLibraryGenres(client.context, library), `genres:${library.id}`);
  const list = usePagedItems((startIndex) => getLibraryPage(client.context, query, startIndex), `items:${key}`);
  useFocusContent(list.status === 'ready' && list.items.length > 0);

  // Infinite scroll: fetch the next page when the end of the grid comes near.
  const sentinel = useRef<HTMLDivElement>(null);
  const { loadMore } = list;
  const canLoadMore = list.status === 'ready' && list.hasMore;
  useEffect(() => {
    const el = sentinel.current;
    if (!el || !canLoadMore) return;
    if (typeof IntersectionObserver === 'undefined') {
      loadMore();
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: '800px 0px' },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [canLoadMore, loadMore, list.items.length]);

  const [picking, setPicking] = useState(false);
  const surprise = () => {
    if (picking) return;
    setPicking(true);
    getRandomItem(client.context, library).then(
      (item) => {
        setPicking(false);
        if (item) navigate(`/item/${item.id}`);
      },
      () => setPicking(false),
    );
  };

  const filtered = query.show !== 'all' || query.genre !== null || query.letter !== null;
  const noun = library.kind === 'movies' ? 'movies' : 'shows';
  const genreOptions: MenuOption<string>[] = [
    { value: ALL_GENRES, label: 'All genres' },
    ...(genres.data ?? []).map((g) => ({ value: g, label: g })),
  ];

  return (
    <>
      <div className="library-head">
        <h1>{library.name}</h1>
        <span className="muted" aria-live="polite">
          {list.status === 'loading' || list.status === 'error' ? '' : `${list.total} ${list.total === 1 ? noun.slice(0, -1) : noun}`}
        </span>
      </div>
      <div className="toolbar">
        <Menu
          label="Sort"
          value={query.sort}
          options={SORT_OPTIONS}
          onSelect={(sort) => update({ sort, direction: DEFAULT_DIRECTION[sort] })}
        />
        <Button
          onClick={() => update({ direction: query.direction === 'asc' ? 'desc' : 'asc' })}
          aria-label={query.direction === 'asc' ? 'Ascending. Switch to descending' : 'Descending. Switch to ascending'}
        >
          {query.direction === 'asc' ? '↑ Ascending' : '↓ Descending'}
        </Button>
        <Menu label="Show" value={query.show} options={SHOW_OPTIONS} onSelect={(show) => update({ show })} />
        {genreOptions.length > 1 ? (
          <Menu
            label="Genre"
            value={query.genre ?? ALL_GENRES}
            options={genreOptions}
            onSelect={(genre) => update({ genre: genre || null })}
          />
        ) : null}
        <Button busy={picking} onClick={surprise}>
          ⚄ Surprise me
        </Button>
      </div>

      {query.sort === 'name' ? (
        <div className="letters" role="group" aria-label="Jump to a letter">
          {LIBRARY_LETTERS.map((letter) => (
            <button
              key={letter}
              type="button"
              className="letter"
              aria-pressed={query.letter === letter}
              aria-label={letter === '#' ? 'Numbers and symbols' : letter}
              onClick={() => update({ letter: query.letter === letter ? null : letter })}
            >
              {letter}
            </button>
          ))}
        </div>
      ) : null}

      {list.status === 'loading' ? (
        <GridSkeleton />
      ) : list.status === 'error' ? (
        <ErrorState error={list.error} onRetry={list.retry} />
      ) : list.items.length === 0 ? (
        <EmptyState title={filtered ? `No ${noun} match these filters` : `This library has no ${noun} yet`}>
          {filtered ? <Button onClick={() => update({ show: 'all', genre: null, letter: null })}>Clear filters</Button> : null}
        </EmptyState>
      ) : (
        <>
          <div className="grid">
            {list.items.map((item, index) => (
              <PosterCard key={item.id} item={item} autoFocus={index === 0} />
            ))}
          </div>
          <div ref={sentinel} />
          {list.status === 'loadingMore' ? <Loading label="Loading more" /> : null}
          {list.status === 'moreError' ? <ErrorState error={list.error} onRetry={list.retry} compact /> : null}
        </>
      )}
    </>
  );
}
