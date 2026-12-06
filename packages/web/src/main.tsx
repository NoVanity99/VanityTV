import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './app/App';
import { ErrorBoundary } from './app/ErrorBoundary';
import { installRouter } from './app/router';
import { installNavigation } from './focus/navigation';
import { installNativeBack, registerTvKeys } from './platform/tv';
import './styles/global.css';

// Order matters: the router must see hash changes before React does.
installRouter();
installNavigation();
registerTvKeys();
installNativeBack();

createRoot(document.getElementById('root') as HTMLElement).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
