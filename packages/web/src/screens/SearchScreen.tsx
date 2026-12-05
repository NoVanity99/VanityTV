import { useEffect, useState, type FormEvent } from 'react';
import { useTitle } from '../app/useTitle';
import { MIN_SEARCH_LENGTH, hasResults, normalizeSearchTerm, search, type MediaItem } from '@vanitytv/core';
import { client } from '../app/client';
import { buildPath, navigate, restoreScreen, useRoute } from '../app/router';
import { useAsync } from '../app/useAsync';
import { LandscapeCard, PosterCard } from '../components/Card';
import { Row } from '../components/Row';
import { EmptyState, ErrorState, Loading } from '../components/States';

const DEBOUNCE_MS = 350;

export function SearchScreen() {
  // The term lives in the URL so Back from a result returns to the same results.
  const term = normalizeSearchTerm(useRoute().query.q ?? '');
  const [text, setText] = useState(term);
  useTitle(term ? `Search: ${term}` : 'Search');
  const results = useAsync(() => search(client.context, term), `search:${term}`);
  // Coming Back from a result: return to the card, not the text box.
  useEffect(() => {
    if (results.status === 'ready') restoreScreen();
  }, [results.status]);

  const commit = (value: string) => {
    const next = normalizeSearchTerm(value);
    if (next !== term) navigate(buildPath('/search', { q: next }), { replace: true });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => commit(text), DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    commit(text);
  };

  const row = (title: string, items: MediaItem[], landscape = false) => {
    if (items.length === 0) return null;
    const Card = landscape ? LandscapeCard : PosterCard;
    return (
      <Row title={title}>
        {items.map((item) => (
          <Card key={item.id} item={item} />
        ))}
      </Row>
    );
  };

  return (
    <>
      <h1 className="visually-hidden">Search</h1>
      <form className="search-form" role="search" onSubmit={onSubmit}>
        <input
          className="search-input"
          type="search"
          name="q"
          aria-label="Search movies, shows and episodes"
          placeholder="Search movies, shows and episodes"
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          enterKeyHint="search"
          value={text}
          onChange={(e) => setText(e.target.value)}
          data-autofocus
        />
      </form>
      {term.length < MIN_SEARCH_LENGTH ? (
        <EmptyState title="Find something to watch">
          <p className="muted">Type at least {MIN_SEARCH_LENGTH} characters to search every library.</p>
        </EmptyState>
      ) : results.status === 'loading' ? (
        <Loading label="Searching" />
      ) : results.status === 'error' ? (
        <ErrorState error={results.error} onRetry={results.reload} />
      ) : !hasResults(results.data) ? (
        <EmptyState title={`Nothing found for “${term}”`}>
          <p className="muted">Check the spelling, or try fewer words.</p>
        </EmptyState>
      ) : (
        <div aria-live="polite">
          {row('Movies', results.data.movies)}
          {row('Shows', results.data.series)}
          {row('Episodes', results.data.episodes, true)}
        </div>
      )}
    </>
  );
}
