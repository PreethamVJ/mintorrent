const API_BASE = 'http://localhost:5000/api';

async function json(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

export async function getTorrents() {
  return json(await fetch(`${API_BASE}/torrents`));
}

export async function getTorrent(id) {
  return json(await fetch(`${API_BASE}/torrents/${encodeURIComponent(id)}`));
}

export async function getPeers() {
  return json(await fetch(`${API_BASE}/peers`));
}

export async function getPeerStatus(torrentId, peerId) {
  return json(
    await fetch(`${API_BASE}/torrents/${encodeURIComponent(torrentId)}/peer-status?peerId=${encodeURIComponent(peerId)}`)
  );
}

export async function seedFile(peerId, file) {
  const fd = new FormData();
  fd.append('file', file);
  fd.append('peerId', peerId);
  return json(await fetch(`${API_BASE}/torrents`, { method: 'POST', body: fd }));
}

export async function requestPiece(torrentId, index, { from, to }) {
  return json(
    await fetch(`${API_BASE}/torrents/${encodeURIComponent(torrentId)}/pieces/${index}/request`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ from, to }),
    })
  );
}

export const SOCKET_URL = 'http://localhost:5000';
