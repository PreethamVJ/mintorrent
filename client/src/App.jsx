import { useState, useEffect } from 'react';
import Navbar from './components/Navbar';
import Home from './components/Home';
import Create from './components/Create';
import Download from './components/Download';

const DEFAULT_PEER_ID = 'peer-' + Math.floor(Math.random() * 100000);

export default function App() {
  const [view, setView] = useState('home');
  const [peerId, setPeerId] = useState(DEFAULT_PEER_ID);

  useEffect(() => {
    const stored = localStorage.getItem('mintorrent_peer_id');
    if (stored) setPeerId(stored);
    else {
      localStorage.setItem('mintorrent_peer_id', peerId);
    }
  }, []);

  return (
    <div className="app">
      <Navbar view={view} onNavigate={setView} peerId={peerId} />
      <div className="container">
        {view === 'home' && <Home peerId={peerId} />}
        {view === 'create' && <Create peerId={peerId} />}
        {view === 'download' && <Download peerId={peerId} />}
      </div>
    </div>
  );
}
