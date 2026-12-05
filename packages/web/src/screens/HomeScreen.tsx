import type { ReactNode } from 'react';
import { useTitle } from '../app/useTitle';
import {
  getContinueWatching,
  getNextUp,
  getRecentlyAdded,
  type Library,
  type MediaItem,
} from '@vanitytv/core';
import { client } from '../app/client';
import { useFocusContent, useLibraries } from '../app/Shell';
import { useAsync, type AsyncState } from '../app/useAsync';
import { LandscapeCard, PosterCard } from '../components/Card';
import { Row } from '../components/Row';
import { EmptyState, ErrorState } from '../components/States';

type RowState = AsyncState<MediaItem[]> & { reload: () => void };

function HomeRow({
  title,
  state,
  landscape,
  autoFocus,
}: {
  title: string;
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
    <Row title={title}>
      {state.data.map((item, index) => (
        <Card key={item.id} item={item} autoFocus={autoFocus && index === 0} />
      ))}
    </Row>
  );
}

function RecentlyAdded({ library, autoFocus }: { library: Library; autoFocus: boolean }) {
  const state = useAsync(() => getRecentlyAdded(client.context, library), `latest:${library.id}`);
  return <HomeRow title={`Recently added in ${library.name}`} state={state} autoFocus={autoFocus} />;
}

export function HomeScreen() {
  const libraries = useLibraries();
  useTitle('Home');
  const resume = useAsync(() => getContinueWatching(client.context), 'resume');
  const nextUp = useAsync(() => getNextUp(client.context), 'nextUp');

  const hasResume = resume.status === 'ready' && resume.data.length > 0;
  const hasNextUp = nextUp.status === 'ready' && nextUp.data.length > 0;
  const topSettled = resume.status !== 'loading' && nextUp.status !== 'loading';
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
      <HomeRow title="Continue watching" state={resume} landscape autoFocus />
      <HomeRow title="Next up" state={nextUp} landscape autoFocus={!hasResume} />
      {libraries.map((library, index) => (
        <RecentlyAdded key={library.id} library={library} autoFocus={topSettled && !hasResume && !hasNextUp && index === 0} />
      ))}
    </>
  );
}
