import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installRouter } from './app/router';
import { installNavigation } from './focus/navigation';
import { installCarSession } from './platform/car';
import { initDownloads } from './platform/downloads';
import { installNativeBack, registerTvKeys } from './platform/tv';
import './styles/global.css';

// Order matters: the router must see hash changes before React does.
installRouter();
installNavigation();
registerTvKeys();
installNativeBack();
installCarSession();

// The list of downloads decides what the first screen can offer when offline.
void initDownloads().then(() => {
  createRoot(document.getElementById('root') as HTMLElement).render(
    <StrictMode>
      <ErrorBoundary>
        <App />
      </ErrorBoundary>
    </StrictMode>,
  );
});
