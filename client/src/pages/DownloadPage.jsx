import { useEffect, useState } from 'react';
import { getTorrent, getPeers } from '../services/api';

export default function DownloadPage() {
  const [torrentId, setTorrentId] = useState('');
  const [torrent, setTorrent] = useState(null);
  const [peers, setPeers] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [outputPath, setOutputPath] = useState('');
  const [reconstructResult, setReconstructResult] = useState(null);
  const [logs, setLogs] = useState([]);

  useEffect(() => {
    const interval = setInterval(() => {
      if (torrentId) {
        refresh();
      }
    }, 2000);
    return () => clearInterval(interval);
  }, [torrentId]);

  const addLog = (msg, type = 'info') => {
    setLogs((prev) => [...prev.slice(-50), { msg, type, time: new Date().toLocaleTimeString() }]);
  };

  const handleSelect = async (id) => {
    setTorrentId(id);
    setError(null);
    setTorrent(null);
    await refresh();
  };

  const refresh = async () => {
    if (!torrentId) return;
    try {
      const t = await getTorrent(torrentId);
      setTorrent(t);
      const p = await getPeers();
      setPeers(p.filter((peer) => peer.peerId !== 'self'));
    } catch (e) {
      setError('Failed to load torrent: ' + e.message);
    }
  };

  const handleDownload = async () => {
    if (!torrentId) return;
    setLoading(true);
    try {
      const { loadTorrent, downloadTorrent } = await import('../services/api');
      await loadTorrent(torrentId);
      const result = await downloadTorrent(torrentId);
      addLog(`Download ${result.complete ? 'complete' : 'started'}: ${result.verified}/${result.pieceCount} pieces`, 'info');
      await refresh();
    } catch (e) {
      addLog('Download failed: ' + e.message, 'err');
      setError(e.message);
    } finally {
      setLoading(false);
    }
  };

  const handleReconstruct = async () => {
    if (!torrentId || !outputPath) return;
    try {
      const { reconstructTorrent } = await import('../services/api');
      const result = await reconstructTorrent(torrentId, outputPath);
      setReconstructResult(result);
      addLog(`File reconstructed: ${result.outputPath}`, 'ok');
    } catch (e) {
      addLog('Reconstruction failed: ' + e.message, 'err');
      setError(e.message);
    }
  };

  const progress = torrent ? Math.round((torrent.verifiedPieces / torrent.pieceCount) * 100) : 0;
  const isComplete = torrent ? torrent.verifiedPieces >= torrent.pieceCount : false;

  return (
    <div className="page">
      <h1>Download / Resume</h1>
      <p className="subtitle">
        Enter a Torrent ID to download pieces directly from other peers via TCP. Progress is persisted locally.
      </p>

      <div className="card">
        <h2>Select Torrent</h2>
        <div className="form-row">
          <input
            type="text"
            placeholder="Torrent ID"
            value={torrentId}
            onChange={(e) => setTorrentId(e.target.value)}
          />
          <button className="primary" onClick={() => handleSelect(torrentId)} disabled={loading}>
            Load
          </button>
        </div>
        {error && <p style={{ color: '#b91c1c', marginTop: 8 }}>{error}</p>}
      </div>

      {torrent && (
        <>
          <div className="card">
            <h2>{torrent.name}</h2>
            <div className="torrent-meta">
              <div><strong>ID:</strong> {torrent.id}</div>
              <div><strong>Size:</strong> {torrent.size} bytes</div>
              <div><strong>Pieces:</strong> {torrent.pieceCount}</div>
              <div><strong>Piece size:</strong> {torrent.pieceSize} bytes</div>
            </div>
            <div className="progress-wrap">
              <div className="progress-label">
                <span>Progress: {progress}%</span>
                <span>{torrent.verifiedPieces}/{torrent.pieceCount}</span>
              </div>
              <div className="progress-bar">
                <div className="progress-fill" style={{ width: progress + '%' }} />
              </div>
            </div>
            {isComplete && <span style={{ color: '#065f46', fontWeight: 700 }}>✅ All pieces verified!</span>}
            {!isComplete && (
              <button className="primary" onClick={handleDownload} disabled={loading}>
                {loading ? 'Downloading...' : 'Download / Resume'}
              </button>
            )}
            <h3 style={{ marginTop: 16, fontSize: 15 }}>Pieces</h3>
            <div className="piece-grid">
              {torrent.pieces.map((p) => {
                const state = p.state || 'MISSING';
                return (
                  <div key={p.index} className={`piece-card ${state.toLowerCase()}`}>
                    <div className="piece-index">#{p.index}</div>
                    <div className="piece-state">{state}</div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <h2>Connected Peers</h2>
            {peers.length === 0 ? (
              <div className="empty">No other peers connected yet.</div>
            ) : (
              <table className="peer-table">
                <thead>
                  <tr>
                    <th>Peer ID</th>
                    <th>IP</th>
                    <th>TCP Port</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {peers.map((p) => (
                    <tr key={p.peerId}>
                      <td>{p.peerId}</td>
                      <td>{p.ip}</td>
                      <td>{p.tcpPort}</td>
                      <td><span className="badge online">Online</span></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>

          <div className="card">
            <h2>Reconstruct File</h2>
            <p className="subtitle">
              {isComplete
                ? 'All pieces are verified. Reconstruct the original file.'
                : 'Wait until all pieces are verified before reconstructing.'}
            </p>
            <div className="form-row">
              <input
                type="text"
                placeholder="Output file path"
                value={outputPath}
                onChange={(e) => setOutputPath(e.target.value)}
                disabled={!isComplete}
              />
              <button
                className="primary"
                onClick={handleReconstruct}
                disabled={!isComplete || loading}
              >
                Reconstruct
              </button>
            </div>
            {reconstructResult && (
              <div className="success">
                <p>✅ File saved to: {reconstructResult.outputPath}</p>
              </div>
            )}
          </div>

          <div className="card">
            <h2>Logs</h2>
            <div className="logs">
              {logs.length === 0 ? (
                <div style={{ color: '#9ca3af' }}>No activity yet.</div>
              ) : (
                logs.map((l, i) => (
                  <div key={i} className={`log ${l.type}`}>
                    [{l.time}] {l.msg}
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}

      {!torrent && !error && (
        <div className="empty">Enter a Torrent ID above to begin.</div>
      )}
    </div>
  );
}