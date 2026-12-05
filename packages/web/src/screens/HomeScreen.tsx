import { useState } from 'react';
import type { ServerInfo, UserSummary } from '@vanitytv/core';
import { client } from '../app/client';
import { Button } from '../components/Button';
import { useInitialFocus } from '../focus/hooks';

/** Placeholder until step 2 (home rows and library browsing). */
export function HomeScreen({ server, user }: { server: ServerInfo; user: UserSummary }) {
  const [signingOut, setSigningOut] = useState(false);
  useInitialFocus();

  return (
    <main className="page">
      <header className="topbar">
        <div className="wordmark wordmark-small">
          Vanity<span>TV</span>
        </div>
        <div className="topbar-actions">
          <span className="muted">{user.name}</span>
          <Button
            busy={signingOut}
            onClick={() => {
              setSigningOut(true);
              void client.signOut();
            }}
            data-autofocus
          >
            Sign out
          </Button>
        </div>
      </header>
      <section className="empty">
        <h1>Signed in as {user.name}</h1>
        <p className="muted">
          Connected to {server.name} (Jellyfin {server.version}) at {server.address}.
        </p>
        <p className="muted">Home and library browsing arrive in the next step.</p>
      </section>
    </main>
  );
}
