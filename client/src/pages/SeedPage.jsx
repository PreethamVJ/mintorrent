import { useState } from 'react';
import { seedFile } from '../services/api';

export default function SeedPage() {
  const [filePath, setFilePath] = useState('');
  const [fileName, setFileName] = useState('');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!filePath || !fileName) return;
    setLoading(true);
    setError(null);
    setResult(null);
    try {
      const res = await seedFile(filePath, fileName);
      setResult(res);
    } catch (e) {
      setError(e.message || 'Failed to seed file');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="page">
      <h1>Seed a File</h1>
      <p className="subtitle">
        Select a file on this peer's machine. It will be split into 256 KB pieces, hashed with SHA-256,
        and registered with the tracker. Other peers can then download pieces directly from you via TCP.
      </p>

      {result && (
        <div className="card success">
          <h2>✅ File Seeded</h2>
          <p><strong>Name:</strong> {result.torrent.name}</p>
          <p><strong>Torrent ID:</strong> {result.torrentId}</p>
          <p><strong>Size:</strong> {result.torrent.size} bytes</p>
          <p><strong>Pieces:</strong> {result.torrent.pieceCount}</p>
          <p className="subtitle">Share the Torrent ID with other peers so they can download from you.</p>
        </div>
      )}

      <form onSubmit={handleSubmit} className="card">
        <div className="form-group">
          <label>File Path (absolute path on this machine)</label>
          <input
            type="text"
            required
            placeholder="e.g., C:\Users\You\Documents\file.bin or /home/user/file.bin"
            value={filePath}
            onChange={(e) => setFilePath(e.target.value)}
          />
        </div>
        <div className="form-group">
          <label>Display Name</label>
          <input
            type="text"
            required
            value={fileName}
            onChange={(e) => setFileName(e.target.value)}
          />
        </div>
        <button type="submit" className="primary" disabled={loading}>
          {loading ? 'Seeding...' : 'Seed File'}
        </button>
        {error && <p style={{ color: '#b91c1c', marginTop: 8 }}>{error}</p>}
      </form>
    </div>
  );
}
