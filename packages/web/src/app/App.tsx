import { useEffect, type ReactNode } from 'react';
import type { UserSummary } from '@vanitytv/core';
import { DownloadsScreen } from '../screens/DownloadsScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { ItemScreen } from '../screens/ItemScreen';
import { LibraryScreen } from '../screens/LibraryScreen';
import { PersonScreen } from '../screens/PersonScreen';
import { PlayerScreen } from '../screens/PlayerScreen';
import { SearchScreen } from '../screens/SearchScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { StartingScreen, UnreachableScreen } from '../screens/StatusScreens';
import { EmptyState } from '../components/States';
import { UpdatePrompt } from '../components/UpdatePrompt';
import { useBackHandler } from '../focus/hooks';
import { focusFirst } from '../focus/navigation';
import { downloads, useDownloads } from '../platform/downloads';
import { Button } from '../components/Button';
import { client, useSession } from './client';
import { href, isReturning, navigate, restoreScreen, useRoute } from './router';
import { Shell } from './Shell';

let started = false;

export function App() {
  const { segments } = useRoute();
  return (
    <>
      <Session />
      <UpdatePrompt paused={segments[0] === 'play'} />
    </>
  );
}

function Session() {
  const session = useSession();

  useEffect(() => {
    // Guarded so React StrictMode's double effect run does not restore twice.
    if (!started) {
      started = true;
      void client.start();
    }
  }, []);

  switch (session.status) {
    case 'starting':
    // The server is built in, so there is never one to ask for.
    case 'needsServer':
      return <StartingScreen />;
    case 'needsSignIn':
      return <SignInScreen server={session.server} sessionExpired={session.notice === 'sessionExpired'} />;
    case 'unreachable':
      return <Offline fallback={<UnreachableScreen server={session.server} error={session.error} />} />;
    case 'signedIn':
      return <SignedIn user={session.user} />;
  }
}

/**
 * Without the server, downloaded videos can still be browsed and played.
 * Everything else shows `fallback` (the "can't reach your server" screen).
 */
function Offline({ fallback }: { fallback: ReactNode }) {
  const { segments } = useRoute();
  const [section, id] = segments;
  useDownloads();
  if (section === 'play' && id && downloads?.completed(id)) return <PlayerScreen key={id} itemId={id} offline />;
  if (section === 'downloads' && downloads) return <OfflineDownloads />;
  return <>{fallback}</>;
}

function OfflineDownloads() {
  useBackHandler(() => navigate('/', { replace: true }));
  return (
    <div className="page">
      <div className="offline-bar">
        <p>
          <strong>You’re offline.</strong> <span className="muted">Only downloaded videos are available.</span>
        </p>
        <Button onClick={() => void client.start()}>Reconnect</Button>
      </div>
      <main>
        <DownloadsScreen />
      </main>
    </div>
  );
}

function SignedIn({ user }: { user: UserSummary }) {
  const { segments } = useRoute();
  const [section, id] = segments;
  // The player takes over the whole screen, without the navigation frame.
  if (section === 'play' && id) return <PlayerScreen key={id} itemId={id} />;
  return (
    <Shell user={user}>
      <SignedInRoutes user={user} />
    </Shell>
  );
}

function SignedInRoutes({ user }: { user: UserSummary }) {
  const { path, segments } = useRoute();
  const [section, id] = segments;

  // A new screen starts at the top with focus somewhere sensible; a screen
  // the user came Back to is put back the way they left it.
  // This lives in the component that renders the screen so that it runs
  // after the new screen is in the DOM.
  useEffect(() => {
    if (restoreScreen()) return;
    if (!isReturning()) window.scrollTo(0, 0);
    focusFirst();
  }, [path]);

  if (segments.length === 0) return <HomeScreen />;
  // Keyed so each library/item gets fresh state.
  if (section === 'library' && id) return <LibraryScreen key={id} libraryId={id} />;
  if (section === 'item' && id) return <ItemScreen key={id} itemId={id} />;
  if (section === 'person' && id) return <PersonScreen key={id} personId={id} />;
  if (section === 'search') return <SearchScreen />;
  if (section === 'downloads') return <DownloadsScreen />;
  if (section === 'settings') return <SettingsScreen user={user} />;
  return (
    <EmptyState title="Page not found">
      <p className="muted">{path}</p>
      <a className="btn btn-secondary" href={href('/')} data-autofocus>
        Go home
      </a>
    </EmptyState>
  );
}
