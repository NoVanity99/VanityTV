import { useEffect } from 'react';
import { ConnectScreen } from '../screens/ConnectScreen';
import { HomeScreen } from '../screens/HomeScreen';
import { SignInScreen } from '../screens/SignInScreen';
import { StartingScreen, UnreachableScreen } from '../screens/StatusScreens';
import { client, useSession } from './client';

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
      return <HomeScreen server={session.server} user={session.user} />;
  }
}
