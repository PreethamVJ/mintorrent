const API_BASE = '/api';

async function json(res) {
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.error || `Request failed (${res.status})`);
    err.data = data;
    throw err;
  }
  return data;
}

export async function getPeerInfo() {
  return json(await fetch(`${API_BASE}/peer/info`));
}

export async function getTorrents() {
  return json(await fetch(`${API_BASE}/torrents`));
}

export async function getTorrent(id) {
  return json(await fetch(`${API_BASE}/torrents/${encodeURIComponent(id)}`));
}

export async function seedFile(filePath, fileName) {
  return json(
    await fetch(`${API_BASE}/torrents/seed`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filePath, fileName }),
    })
  );
}

export async function loadTorrent(id) {
  return json(await fetch(`${API_BASE}/torrents/${encodeURIComponent(id)}/load`, { method: 'POST' }));
}

export async function downloadTorrent(id) {
  return json(await fetch(`${API_BASE}/torrents/${encodeURIComponent(id)}/download`, { method: 'POST' }));
}

export async function reconstructTorrent(id, outputPath) {
  return json(
    await fetch(`${API_BASE}/torrents/${encodeURIComponent(id)}/reconstruct`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ outputPath }),
    })
  );
}

export async function getPeers() {
  return json(await fetch(`${API_BASE}/peers`));
}
