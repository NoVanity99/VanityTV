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
