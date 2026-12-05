import type { ErrorText } from '../app/errorText';

export function ErrorNotice({ error }: { error: ErrorText | null }) {
  // The live region stays mounted so screen readers announce new errors.
  return (
    <div role="alert" aria-live="assertive">
      {error ? (
        <div className="notice notice-error">
          <strong>{error.title}</strong>
          {error.detail ? <p>{error.detail}</p> : null}
        </div>
      ) : null}
    </div>
  );
}
