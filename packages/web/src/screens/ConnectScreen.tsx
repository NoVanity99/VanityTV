import { useState, type FormEvent } from 'react';
import { useTitle } from '../app/useTitle';
import { client } from '../app/client';
import { describeError, type ErrorText } from '../app/errorText';
import { AuthLayout } from '../components/AuthLayout';
import { Button } from '../components/Button';
import { ErrorNotice } from '../components/ErrorNotice';
import { TextField } from '../components/TextField';
import { useInitialFocus } from '../focus/hooks';

export function ConnectScreen() {
  const [address, setAddress] = useState(import.meta.env.VITE_DEFAULT_SERVER_URL ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<ErrorText | null>(null);
  useInitialFocus();
  useTitle('Connect');

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      // On success the session state changes and the app shows sign-in.
      await client.connect(address);
    } catch (e) {
      setError(describeError(e));
      setBusy(false);
    }
  }

  return (
    <AuthLayout title="Connect to your server" subtitle="Enter the address of your Jellyfin server.">
      <form onSubmit={onSubmit} noValidate>
        <TextField
          label="Server address"
          name="server"
          type="url"
          inputMode="url"
          placeholder="http://192.168.1.10:8096"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          autoComplete="url"
          value={address}
          onChange={(e) => setAddress(e.target.value)}
          data-autofocus
        />
        <ErrorNotice error={error} />
        <div className="actions">
          <Button type="submit" variant="primary" busy={busy}>
            {busy ? 'Connecting…' : 'Connect'}
          </Button>
        </div>
      </form>
    </AuthLayout>
  );
}
