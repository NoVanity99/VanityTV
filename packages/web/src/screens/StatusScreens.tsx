import type { AppError, ServerInfo } from '@vanitytv/core';
import { client } from '../app/client';
import { describeError } from '../app/errorText';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { useInitialFocus } from '../focus/hooks';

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
      </div>
    </AuthLayout>
  );
}
