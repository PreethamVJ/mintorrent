export default function Navbar({ view, onNavigate }) {
  return (
    <nav className="navbar">
      <div className="brand">MiniTorrent P2P</div>
      <div className="nav">
        <a className={view === 'browse' ? 'active' : ''} onClick={() => onNavigate('browse')}>
          Browse
        </a>
        <a className={view === 'seed' ? 'active' : ''} onClick={() => onNavigate('seed')}>
          Seed a File
        </a>
        <a className={view === 'download' ? 'active' : ''} onClick={() => onNavigate('download')}>
          Download / Resume
        </a>
      </div>
    </nav>
  );
}
