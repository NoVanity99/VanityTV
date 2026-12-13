import { getPersonItems } from '@vanitytv/core';
import { client } from '../app/client';
import { useRoute } from '../app/router';
import { useFocusContent } from '../app/Shell';
import { useAsync } from '../app/useAsync';
import { useTitle } from '../app/useTitle';
import { Button } from '../components/Button';
import { PosterCard } from '../components/Card';
import { EmptyState, ErrorState, GridSkeleton } from '../components/States';

/** Everything in the libraries that one cast or crew member worked on. */
export function PersonScreen({ personId }: { personId: string }) {
  const name = useRoute().query.name || 'Cast member';
  useTitle(name);
  const items = useAsync(() => getPersonItems(client.context, personId), `person:${personId}`);
  useFocusContent(items.status !== 'loading');

  return (
    <>
      <div className="library-head">
        <h1>{name}</h1>
        <span className="muted">
          {items.status === 'ready' ? `${items.data.length} ${items.data.length === 1 ? 'title' : 'titles'}` : ''}
        </span>
      </div>
      {items.status === 'loading' ? (
        <GridSkeleton count={12} />
      ) : items.status === 'error' ? (
        <ErrorState error={items.error} onRetry={items.reload} />
      ) : items.data.length === 0 ? (
        <EmptyState title="Nothing else in your libraries">
          <Button onClick={() => window.history.back()} data-autofocus>
            Back
          </Button>
        </EmptyState>
      ) : (
        <div className="grid">
          {items.data.map((item, index) => (
            <PosterCard key={item.id} item={item} autoFocus={index === 0} />
          ))}
        </div>
      )}
    </>
  );
}
