import { useState, type FormEvent } from 'react';
import { useTitle } from '../app/useTitle';
import type { ServerInfo } from '@vanitytv/core';
import { client } from '../app/client';
import { describeError, type ErrorText } from '../app/errorText';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { ErrorNotice } from '../components/ErrorNotice';
import { TextField } from '../components/TextField';
import { useBackHandler, useInitialFocus } from '../focus/hooks';

export function SignInScreen({ server, sessionExpired }: { server: ServerInfo; sessionExpired: boolean }) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorText | null>(null);
  useInitialFocus();
  useTitle('Sign in');

  const changeServer = () => void client.forgetServer();
  useBackHandler(changeServer);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      await client.signIn(username, password);
    } catch (e) {
      setError(describeError(e));
      setPassword('');
      setBusy(false);
    }
  }

  return (
    <AuthLayout
      title="Sign in"
      subtitle={
        <>
          {server.name} · Jellyfin {server.version}
          <br />
          <span className="muted">{server.address}</span>
        </>
      }
    >
      {sessionExpired ? (
        <div className="notice" role="status">
          <strong>Your session has ended.</strong>
          <p>Sign in again to continue.</p>
        </div>
      ) : null}
      <form onSubmit={onSubmit} noValidate>
        <TextField
          label="Username"
          name="username"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          data-autofocus
        />
        <TextField
          label="Password"
          name="password"
          type="password"
          autoComplete="current-password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <ErrorNotice error={error} />
        <div className="actions">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? 'Signing in…' : 'Sign in'}
          </Button>
          <Button variant="quiet" onClick={changeServer}>
            Change server
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
