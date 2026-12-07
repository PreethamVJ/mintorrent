import { useEffect, useState } from 'react';
import { getTorrents, downloadTorrent, loadTorrent } from '../services/api';

export default function BrowsePage() {
  const [torrents, setTorrents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);

  useEffect(() => {
    loadTorrents();
  }, []);

  async function loadTorrents() {
    try {
      setLoading(true);
      const list = await getTorrents();
      setTorrents(list);
    } catch (e) {
      setError(e.message);
    } finally {
      setLoading(false);
    }
  }

  async function handleDownload(id) {
    try {
      // First load the torrent metadata locally
      await loadTorrent(id);
      // Then start downloading
      const result = await downloadTorrent(id);
      alert(result.complete ? 'Download complete!' : `Download started: ${result.verified}/${result.pieceCount} pieces`);
      loadTorrents();
    } catch (e) {
      alert('Download failed: ' + e.message);
    }
  }

  if (loading) return <div className="empty">Loading torrents...</div>;
  if (error) return <div className="empty" style={{ color: '#b91c1c' }}>Error: {error}</div>;

  return (
    <div className="page">
      <h1>Available Torrents</h1>
      <p className="subtitle">Torrents tracked by the central server. Download pieces directly from peers via TCP.</p>
      {torrents.length === 0 ? (
        <div className="empty">No torrents available. Seed a file first.</div>
      ) : (
        <table className="torrent-table">
          <thead>
            <tr>
              <th>Name</th>
              <th>Size</th>
              <th>Pieces</th>
              <th>Progress</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {torrents.map((t) => (
              <tr key={t.id}>
                <td>{t.name}</td>
                <td>{formatSize(t.size)}</td>
                <td>{t.pieceCount}</td>
                <td>
                  <div className="progress-small">
                    <div
                      className="progress-fill-small"
                      style={{ width: t.progress + '%' }}
                    />
                  </div>
                  {t.progress}%
                </td>
                <td>
                  <span className={t.complete ? 'badge complete' : 'badge partial'}>
                    {t.complete ? 'Complete' : t.verifiedPieces > 0 ? 'Partial' : 'Missing'}
                  </span>
                </td>
                <td>
                  <button
                    className="primary"
                    onClick={() => handleDownload(t.id)}
                    disabled={t.complete}
                  >
                    {t.complete ? 'Complete' : 'Download'}
                  </button>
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
