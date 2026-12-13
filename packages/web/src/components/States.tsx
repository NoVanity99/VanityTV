import type { ReactNode } from 'react';
import { describeError } from '../app/errorText';
import { Button } from './Button';

export function Loading({ label = 'Loading' }: { label?: string }) {
  return (
    <div className="state" aria-busy="true">
      <span className="spinner spinner-large" role="status" aria-label={label} />
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="state">
      <h2>{title}</h2>
      {children}
    </div>
  );
}

export function ErrorState({ error, onRetry, compact = false }: { error: unknown; onRetry?: () => void; compact?: boolean }) {
  const text = describeError(error);
  return (
    <div className={compact ? 'state state-compact' : 'state'} role="alert">
      <h2>{text.title}</h2>
      {text.detail ? <p className="muted">{text.detail}</p> : null}
      {onRetry ? <Button onClick={onRetry}>Try again</Button> : null}
    </div>
  );
}

/** Grey placeholder cards shown while a grid of posters loads. */
export function GridSkeleton({ count = 18 }: { count?: number }) {
  const cards = [];
  for (let i = 0; i < count; i++) {
    cards.push(
      <div key={i} className="card card-poster card-skeleton">
        <div className="card-art" />
      </div>,
    );
  }
  return (
    <div className="grid" aria-busy="true" aria-label="Loading">
      {cards}
    </div>
  );
}

/** The outline of a detail page, shown while it loads. */
export function DetailSkeleton() {
  return (
    <div className="detail" aria-busy="true" aria-label="Loading">
      <div className="detail-main">
        <div className="detail-art card-poster card-skeleton">
          <div className="card-art" />
        </div>
        <div className="detail-info">
          <div className="skeleton-line skeleton-title" />
          <div className="skeleton-line skeleton-short" />
          <div className="skeleton-line" />
          <div className="skeleton-line" />
          <div className="skeleton-line skeleton-short" />
        </div>
      </div>
    </div>
  );
}
