import { useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';
import {
  getTorrents,
  getTorrent,
  getPeerStatus,
  requestPiece,
  SOCKET_URL,
} from '../services/api';

export default function Download({ peerId }) {
  const [torrents, setTorrents] = useState([]);
  const [torrent, setTorrent] = useState(null);
  const [peerStatus, setPeerStatus] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [logs, setLogs] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const socketRef = useRef(null);

  useEffect(() => {
    loadTorrents();
    return () => {
      if (socketRef.current) {
        socketRef.current.disconnect();
      }
    };
  }, []);

  useEffect(() => {
    if (!torrent) return;
    connectSocket(torrent.id, peerId);
    loadPeerStatus();
    return () => {
      if (socketRef.current) socketRef.current.disconnect();
    };
  }, [torrent, peerId]);

  const loadTorrents = async () => {
    try {
      const list = await getTorrents();
      setTorrents(list);
    } catch (e) {
      setError('Failed to load torrents: ' + e.message);
    }
  };

  const selectTorrent = async (id) => {
    setSelectedId(id);
    setError(null);
    try {
      const t = await getTorrent(id);
      setTorrent(t);
    } catch (e) {
      setError('Failed to load torrent: ' + e.message);
    }
  };

  const connectSocket = (torrentId, pid) => {
    if (socketRef.current) socketRef.current.disconnect();
    const socket = io(SOCKET_URL);
    socketRef.current = socket;

    socket.on('connect', () => {
      socket.emit('peer:join', { peerId: pid, torrentId, pieceIndexes: (peerStatus && peerStatus.hasPieces) || [] });
      addLog('Connected to tracker', 'info');
    });

    socket.on('peer:joined', (data) => {
      addLog(`Peer joined: ${data.peerId} (${data.pieces.length} pieces)`, 'info');
    });

    socket.on('peer:announce_piece', (data) => {
      if (data.peerId === pid) return;
      addLog(`Peer ${data.peerId} has piece ${data.pieceIndex}`, 'info');
    });

    socket.on('disconnect', () => addLog('Disconnected from tracker', 'err'));
  };

  const loadPeerStatus = async () => {
    try {
      const st = await getPeerStatus(torrent.id, peerId);
      setPeerStatus(st);
      if (socketRef.current) {
        socketRef.current.emit('peer:join', {
          peerId: peerId,
          torrentId: torrent.id,
          pieceIndexes: st.hasPieces || [],
        });
      }
    } catch (e) {
      console.error('peer status error', e);
    }
  };

  const addLog = (msg, type = 'info') => {
    setLogs((prev) => [...prev.slice(-49), { msg, type, time: new Date().toLocaleTimeString() }]);
  };

  const handleDownload = async (index) => {
    if (!torrent || !peerStatus) return;
    const holders = Object.entries(torrent.peers || {})
      .filter(([pid, info]) => pid !== peerId && info.connected && info.pieces.includes(index))
      .map(([pid]) => pid);
    if (holders.length === 0) {
      addLog(`No holder for piece ${index}`, 'err');
      return;
    }
    const from = holders[0];
    addLog(`Requesting piece ${index} from ${from}...`, 'info');
    try {
      const res = await requestPiece(torrent.id, index, { from, to: peerId });
      addLog(`✅ Piece ${index} verified (${res.size} bytes)`, 'ok');
      await loadPeerStatus();
      setTorrent({ ...torrent, peers: { ...torrent.peers, [peerId]: { connected: true, pieces: peerStatus.hasPieces } } });
    } catch (e) {
      addLog(`❌ Piece ${index} failed: ${e.message}`, 'err');
    }
  };

  const handleResume = async () => {
    if (!torrent) return;
    setLoading(true);
    try {
      await loadPeerStatus();
      addLog('Resume: loaded persisted pieces', 'info');
    } catch (e) {
      setError('Resume failed: ' + e.message);
    } finally {
      setLoading(false);
    }
  };

  const progress = torrent && peerStatus
    ? Math.round(((peerStatus.hasPieces || []).length / torrent.pieceCount) * 100)
    : 0;

  const isComplete = torrent && peerStatus
    ? (peerStatus.hasPieces || []).length >= torrent.pieceCount
    : false;

  return (
    <div className="page" id="download">
      <h1>Download / Resume</h1>
      <p className="subtitle">Select a torrent, then download missing pieces. Progress persists across page reloads.</p>

      <div className="card">
        <h2>Available Torrents</h2>
        {torrents.length === 0 ? (
          <div className="empty">No torrents available. Seed a file first.</div>
        ) : (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginBottom: 12 }}>
            {torrents.map((t) => (
              <button
                key={t.id}
                className={selectedId === t.id ? 'primary' : 'outline'}
                onClick={() => selectTorrent(t.id)}
              >
                {t.name} ({t.pieceCount} pieces)
              </button>
            ))}
          </div>
        )}
      </div>

      {torrent && (
        <>
          <div className="card">
            <h2>{torrent.name}</h2>
            <div className="torrent-meta">
              <div className="meta-item"><strong>ID:</strong> {torrent.id}</div>
              <div className="meta-item"><strong>Size:</strong> {torrent.size} bytes</div>
              <div className="meta-item"><strong>Pieces:</strong> {torrent.pieceCount}</div>
              <div className="meta-item"><strong>Piece size:</strong> {torrent.pieceSize} bytes</div>
            </div>
            <div className="progress-wrap">
              <div className="progress-label">
                <span>Progress: {progress}%</span>
                <span>{peerStatus ? (peerStatus.hasPieces || []).length + '/' + torrent.pieceCount : '-'}</span>
              </div>
              <div className="progress-bar">
                <div className="progress-fill" style={{ width: progress + '%' }} />
              </div>
            </div>
            {isComplete && <span style={{ color: '#065f46', fontWeight: 700 }}>✅ Download complete!</span>}
            {!isComplete && peerStatus && (
              <button className="primary small" onClick={handleResume} disabled={loading}>
                {loading ? 'Resuming...' : 'Refresh / Resume'}
              </button>
            )}
            <h3 style={{ marginTop: 16, fontSize: 15 }}>Pieces</h3>
            <div className="piece-grid">
              {torrent.pieces.map((p) => {
                const has = peerStatus ? (peerStatus.hasPieces || []).includes(p.index) : false;
                return (
                  <div key={p.index} className="piece-card">
                    <div className="index">#{p.index}</div>
                    <div className="size">{p.size} B</div>
                    <span className={`status ${has ? 'verified' : 'missing'}`}>
                      {has ? 'Verified' : 'Missing'}
                    </span>
                    {!has && (
                      <button className="primary small" onClick={() => handleDownload(p.index)} disabled={loading}>
                        Download
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card">
            <h2>Logs</h2>
            <div className="logs">
              {logs.length === 0 ? <div style={{ color: '#9ca3af' }}>No activity yet.</div> : (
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

      {error && <p style={{ color: '#b91c1c', marginTop: 12 }}>{error}</p>}
    </div>
  );
}

