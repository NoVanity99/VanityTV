import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { getLibraries, type Library, type UserSummary } from '@vanitytv/core';
import { Button } from '../components/Button';
import { canUpdate, checkForUpdatesNow } from '../components/UpdatePrompt';
import { ErrorState, Loading } from '../components/States';
import { useBackHandler } from '../focus/hooks';
import { focusFirst } from '../focus/navigation';
import { downloads } from '../platform/downloads';
import { exitApp } from '../platform/tv';
import { client } from './client';
import { href, navigate, restoreScreen, useRoute } from './router';
import { useAsync } from './useAsync';

const LibrariesContext = createContext<Library[]>([]);
export const useLibraries = (): Library[] => useContext(LibrariesContext);

/** Moves focus into freshly loaded content if the user has not gone anywhere yet. */
export function useFocusContent(ready: boolean): void {
  useEffect(() => {
    if (!ready) return;
    if (restoreScreen()) return;
    const active = document.activeElement;
    if (!active || active === document.body || active.closest('.nav')) focusFirst();
  }, [ready]);
}

/** Signed-in frame: top navigation plus the current screen. */
export function Shell({ user, children }: { user: UserSummary; children: ReactNode }) {
  const route = useRoute();
  const libraries = useAsync(() => getLibraries(client.context), `libraries:${user.id}`);
  const [signingOut, setSigningOut] = useState(false);

  useBackHandler(() => {
    // Back on the home screen leaves the app on a TV; elsewhere it goes back a screen.
    if (route.path === '/') return exitApp();
    window.history.back();
  });

  // "/" jumps to search, as on most sites, unless the user is typing.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;
      event.preventDefault();
      navigate('/search');
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, []);

  const current = (path: string) => (route.path === path ? 'page' : undefined);

  return (
    <div className="page">
      <header className="topbar">
        <a className="wordmark wordmark-small" href={href('/')} tabIndex={-1} aria-label="VanityTV home">
          Vanity<span>TV</span>
        </a>
        <nav className="nav" aria-label="Main">
          <a className="nav-link" href={href('/')} aria-current={current('/')}>
            Home
          </a>
          {(libraries.data ?? []).map((library) => (
            <a
              key={library.id}
              className="nav-link"
              href={href(`/library/${library.id}`)}
              aria-current={current(`/library/${library.id}`)}
            >
              {library.name}
            </a>
          ))}
          <a className="nav-link" href={href('/search')} aria-current={current('/search')}>
            Search
          </a>
          <a className="nav-link" href={href('/settings')} aria-current={current('/settings')}>
            Settings
          </a>
          {downloads ? (
            <a className="nav-link" href={href('/downloads')} aria-current={current('/downloads')}>
              Downloads
            </a>
          ) : null}
        </nav>
        <div className="topbar-actions">
          <span className="muted topbar-user">{user.name}</span>
          {canUpdate() ? (
            <Button variant="quiet" onClick={checkForUpdatesNow} title={`VanityTV ${__APP_VERSION__}`}>
              Update
            </Button>
          ) : null}
          <Button
            variant="quiet"
            busy={signingOut}
            onClick={() => {
              setSigningOut(true);
              navigate('/', { replace: true });
              void client.signOut();
            }}
          >
            Sign out
          </Button>
        </div>
      </header>
      <main>
        {libraries.status === 'loading' ? (
          <Loading />
        ) : libraries.status === 'error' ? (
          <ErrorState error={libraries.error} onRetry={libraries.reload} />
        ) : (
          <LibrariesContext.Provider value={libraries.data}>{children}</LibrariesContext.Provider>
        )}
      </main>
    </div>
  );
}
