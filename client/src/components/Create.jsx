import { useState } from 'react';
import { seedFile } from '../services/api';

export default function Create({ peerId }) {
  const [file, setFile] = useState(null);
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!file) return setError('Please select a file');
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await seedFile(peerId, file);
      setResult(res);
    } catch (e) {
      setError(e.message || 'Failed to seed file');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page" id="create">
      <h1>Seed a File</h1>
      <p className="subtitle">Upload a file to share with other peers. It will be split into pieces and tracked.</p>
      {result && (
        <div className="card">
          <h2>✅ Seeded successfully</h2>
          <p><strong>Name:</strong> {result.torrent.name}</p>
          <p><strong>Size:</strong> {result.torrent.size} bytes</p>
          <p><strong>Pieces:</strong> {result.torrent.pieceCount}</p>
          <p><strong>Torrent ID:</strong> <span style={{ wordBreak: 'break-all', fontFamily: 'monospace', fontSize: '12px' }}>{result.torrentId}</span></p>
          <p className="subtitle">Share this Torrent ID with other peers so they can download/resume it.</p>
        </div>
      )}
      <form onSubmit={handleSubmit} className="card">
        <div className="form-group">
          <label>File</label>
          <input type="file" required onChange={(e) => setFile(e.target.files[0])} />
        </div>
        <div className="form-group">
          <label>Peer ID (your identity)</label>
          <input type="text" required defaultValue={peerId} readOnly />
          <span style={{ fontSize: '11px', color: '#6b7280' }}>Same peer ID resumes downloads later.</span>
        </div>
        <button type="submit" className="primary" disabled={loading || !file}>
          {loading ? 'Seeding...' : 'Seed File'}
        </button>
        {error && <p style={{ color: '#b91c1c', marginTop: 8 }}>{error}</p>}
      </form>
    </div>
  );
}
