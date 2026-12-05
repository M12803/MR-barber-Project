import React from 'react';
import ReactDOM from 'react-dom/client';
import { AppProvider } from './context/AppContext';
import { AppContent } from './app/App';
import { dbStorage } from './lib/db/storage';
import './styles/global.css';

const root = ReactDOM.createRoot(document.getElementById('root')!);

// Load the data file from this machine first, so the first screen already shows the real data.
dbStorage
  .hydrate()
  .catch(e => console.error('Could not load the data file:', e))
  .finally(() => {
    root.render(
      <React.StrictMode>
        <AppProvider>
          <AppContent />
        </AppProvider>
      </React.StrictMode>
    );
  });
