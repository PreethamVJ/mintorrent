import { useState } from 'react';
import Navbar from './components/Navbar';
import BrowsePage from './pages/BrowsePage';
import SeedPage from './pages/SeedPage';
import DownloadPage from './pages/DownloadPage';

export default function App() {
  const [view, setView] = useState('browse');

  return (
    <div className="app">
      <Navbar view={view} onNavigate={setView} />
      <div className="container">
        {view === 'browse' && <BrowsePage />}
        {view === 'seed' && <SeedPage />}
        {view === 'download' && <DownloadPage />}
      </div>
    </div>
  );
}
