import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App, { ErrorBoundary } from './App.tsx';
import './index.css';

// CrazyGames SDK type declarations
declare global {
  interface Window {
    CrazyGames?: {
      SDK?: {
        init: () => Promise<void>;
        game: {
          loadingFinished: () => void;
          gameplayStart: () => void;
          gameplayStop: () => void;
        };
        user: {
          isUserAccountAvailable: boolean;
          getUser: () => Promise<{
            userId: string;
            username: string;
            profilePictureSrc: string;
          } | null>;
        };
      };
    };
  }
}

// CrazyGames SDK init
try {
  if (window.CrazyGames?.SDK) {
    window.CrazyGames.SDK.init()
      .then(() => console.log('CrazyGames SDK initialized!'))
      .catch(() => {});
  }
} catch { /* Ignore outside CrazyGames platform */ }

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);
