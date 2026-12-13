import type { ReactNode } from 'react';
import { useTitle } from '../app/useTitle';
import {
  getContinueWatching,
  getFavorites,
  getNextUp,
  getRecentlyAdded,
  pickFeatured,
  type Library,
  type MediaItem,
} from '@vanitytv/core';
import { client } from '../app/client';
import { buildPath, href } from '../app/router';
import { useSettings } from '../app/settings';
import { useFocusContent, useLibraries } from '../app/Shell';
import { useAsync, type AsyncState } from '../app/useAsync';
import { LandscapeCard, PosterCard } from '../components/Card';
import { Hero } from '../components/Hero';
import { Row } from '../components/Row';
import { EmptyState, ErrorState } from '../components/States';

type RowState = AsyncState<MediaItem[]> & { reload: () => void };

function HomeRow({
  title,
  state,
  landscape,
  autoFocus,
  moreHref,
}: {
  title: string;
  moreHref?: string;
  state: RowState;
  landscape?: boolean;
  autoFocus: boolean;
}): ReactNode {
  if (state.status === 'loading') {
    return (
      <Row title={title}>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <div key={i} className={`card ${landscape ? 'card-landscape' : 'card-poster'} card-skeleton`} aria-hidden="true">
            <div className="card-art" />
          </div>
        ))}
      </Row>
    );
  }
  if (state.status === 'error') {
    return (
      <section className="row" aria-label={title}>
        <h2 className="row-title">{title}</h2>
        <ErrorState error={state.error} onRetry={state.reload} compact />
      </section>
    );
  }
  // An empty row would only be noise.
  if (state.data.length === 0) return null;
  const Card = landscape ? LandscapeCard : PosterCard;
  return (
    <Row title={title} moreHref={moreHref}>
      {state.data.map((item, index) => (
        <Card key={item.id} item={item} autoFocus={autoFocus && index === 0} />
      ))}
    </Row>
  );
}

function RecentlyAdded({ library, autoFocus }: { library: Library; autoFocus: boolean }) {
  const state = useAsync(() => getRecentlyAdded(client.context, library), `latest:${library.id}`);
  const all = href(buildPath(`/library/${library.id}`, { sort: 'dateAdded' }));
  return <HomeRow title={`Recently added in ${library.name}`} state={state} autoFocus={autoFocus} moreHref={all} />;
}

export function HomeScreen() {
  const libraries = useLibraries();
  useTitle('Home');
  const resume = useAsync(() => getContinueWatching(client.context), 'resume');
  const nextUp = useAsync(() => getNextUp(client.context), 'nextUp');

  const favorites = useAsync(() => getFavorites(client.context), 'favorites');
  const firstLibrary = libraries[0];
  const newest = useAsync(
    () => (firstLibrary ? getRecentlyAdded(client.context, firstLibrary) : Promise.resolve([])),
    `featured:${firstLibrary?.id ?? ''}`,
  );

  const hasResume = resume.status === 'ready' && resume.data.length > 0;
  const hasNextUp = nextUp.status === 'ready' && nextUp.data.length > 0;
  const topSettled = resume.status !== 'loading' && nextUp.status !== 'loading' && newest.status !== 'loading';
  const { showHomeBanner } = useSettings();
  const featured = topSettled && showHomeBanner ? pickFeatured(resume.data ?? [], nextUp.data ?? [], newest.data ?? []) : null;
  useFocusContent(topSettled);

  if (libraries.length === 0) {
    return (
      <EmptyState title="No movie or TV libraries">
        <p className="muted">Your account on this server has no movie or show libraries to browse.</p>
      </EmptyState>
    );
  }

  return (
    <>
      <h1 className="visually-hidden">Home</h1>
      {featured ? <Hero item={featured} /> : topSettled || !showHomeBanner ? null : <div className="hero hero-loading" aria-hidden="true" />}
      <HomeRow title="Continue watching" state={resume} landscape autoFocus={!featured} />
      <HomeRow title="Next up" state={nextUp} landscape autoFocus={!featured && !hasResume} />
      <HomeRow title="My favorites" state={favorites} autoFocus={false} />
      {libraries.map((library, index) => (
        <RecentlyAdded key={library.id} library={library} autoFocus={topSettled && !featured && !hasResume && !hasNextUp && index === 0} />
      ))}
    </>
  );
}
