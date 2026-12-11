import type { AppError, ServerInfo } from '@vanitytv/core';
import { client } from '../app/client';
import { describeError } from '../app/errorText';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { useInitialFocus } from '../focus/hooks';
import { href } from '../app/router';
import { useDownloads } from '../platform/downloads';

export function StartingScreen() {
  return (
    <main className="auth" aria-busy="true">
      <div className="auth-panel center">
        <div className="wordmark">
          Vanity<span>TV</span>
        </div>
        <span className="spinner spinner-large" role="status" aria-label="Loading" />
      </div>
    </main>
  );
}

export function UnreachableScreen({ server, error }: { server: ServerInfo; error: AppError }) {
  useInitialFocus();
  const text = describeError(error);
  const saved = useDownloads().filter((record) => record.status === 'done').length;
  return (
    <AuthLayout title="Can't reach your server" subtitle={<span className="muted">{server.address}</span>}>
      <div className="notice notice-error" role="alert">
        <strong>{text.title}</strong>
        {text.detail ? <p>{text.detail}</p> : null}
      </div>
      <div className="actions">
        <Button variant="primary" onClick={() => void client.start()} data-autofocus>
          Try again
        </Button>
        {saved > 0 ? (
          <a className="btn btn-secondary" href={href('/downloads')}>
            Watch downloads ({saved})
          </a>
        ) : null}
      </div>
    </AuthLayout>
  );
}
