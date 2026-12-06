export default function Navbar({ view, onNavigate, peerId }) {
  return (
    <nav className="navbar">
      <div className="brand">MiniTorrent</div>
      <div className="nav">
        <a className={view === 'home' ? 'active' : ''} onClick={() => onNavigate('home')}>
          Browse
        </a>
        <a className={view === 'create' ? 'active' : ''} onClick={() => onNavigate('create')}>
          Seed a File
        </a>
        <a className={view === 'download' ? 'active' : ''} onClick={() => onNavigate('download')}>
          Download / Resume
        </a>
      </div>
      <div className="peer">Peer: {peerId}</div>
    </nav>
  );
}
