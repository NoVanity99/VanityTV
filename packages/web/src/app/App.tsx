import { useEffect } from 'react';
import { ConnectScreen } from '../screens/ConnectScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { ItemScreen } from '../screens/ItemScreen';
import { LibraryScreen } from '../screens/LibraryScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { StartingScreen, UnreachableScreen } from '../screens/StatusScreens';
import { EmptyState } from '../components/States';
import { client, useSession } from './client';
import { href, useRoute } from './router';
import { Shell } from './Shell';

let started = false;

export function App() {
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
      return <StartingScreen />;
    case 'needsServer':
      return <ConnectScreen />;
    case 'needsSignIn':
      return <SignInScreen server={session.server} sessionExpired={session.notice === 'sessionExpired'} />;
    case 'unreachable':
      return <UnreachableScreen server={session.server} error={session.error} />;
    case 'signedIn':
      return (
        <Shell user={session.user}>
          <SignedInRoutes />
        </Shell>
      );
  }
}

function SignedInRoutes() {
  const { path, segments } = useRoute();
  const [section, id] = segments;
  if (segments.length === 0) return <HomeScreen />;
  // Keyed so each library/item gets fresh state.
  if (section === 'library' && id) return <LibraryScreen key={id} libraryId={id} />;
  if (section === 'item' && id) return <ItemScreen key={id} itemId={id} />;
  return (
    <EmptyState title="Page not found">
      <p className="muted">{path}</p>
      <a className="btn btn-secondary" href={href('/')} data-autofocus>
        Go home
      </a>
    </EmptyState>
  );
}
