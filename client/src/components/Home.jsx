import { useEffect, useState } from 'react';
import { getTorrents } from '../services/api';

export default function Home() {
  const [torrents, setTorrents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        setLoading(true);
        const list = await getTorrents();
        if (!cancelled) setTorrents(list);
      } catch (e) {
        if (!cancelled) setError(e.message);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  if (loading) return <div className="empty">Loading torrents...</div>;
  if (error) return <div className="empty" style={{ color: '#b91c1c' }}>Error: {error}</div>;

  return (
    <div className="page" id="home">
      <h1>Available Torrents</h1>
      <p className="subtitle">Shared files you can download from other peers.</p>
      {torrents.length === 0 ? (
        <div className="empty">No torrents available yet. Seed a file to get started.</div>
      ) : (
        <table className="torrent-table">
          <thead>
            <tr>
              <th style={{ width: '34%' }}>Name</th>
              <th style={{ width: '26%' }}>Size</th>
              <th style={{ width: '14%' }}>Pieces</th>
              <th style={{ width: '14%' }}>Seeders</th>
              <th style={{ width: '30%' }}>ID</th>
            </tr>
          </thead>
          <tbody>
            {torrents.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td>{formatSize(t.size)}</td>
                <td>{t.pieceCount}</td>
                <td>{t.seeders}</td>
                <td>
                  <div className="torrent-id">{t.id}</div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function formatSize(bytes) {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(2)) + ' ' + sizes[i];
}
