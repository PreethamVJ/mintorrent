'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const os = require('os');
const { v4: uuidv4 } = require('uuid');
const path = require('path');

const { StorageManager, PIECE_SIZE } = require('./storageManager');
const { PieceManager } = require('./pieceManager');
const { TorrentManager } = require('./torrentManager');
const { DownloadManager } = require('./downloadManager');
const { PeerManager } = require('./peerManager');
const { TrackerClient } = require('./trackerClient');
const { TCPServer } = require('./tcpServer');

// Configuration
const PEER_ID = process.env.PEER_ID || uuidv4();
const PEER_TCP_PORT = parseInt(process.env.PEER_TCP_PORT || '4000', 10);
const PEER_HTTP_PORT = parseInt(process.env.PEER_HTTP_PORT || '3000', 10);
const TRACKER_URL = process.env.TRACKER_URL || 'http://localhost:5000';
const BASE_STORAGE = process.env.BASE_STORAGE || path.join(__dirname, '..', 'storage');

function getLocalIP() {
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    for (const iface of interfaces[name]) {
      if (iface.family === 'IPv4' && !iface.internal) {
        return iface.address;
      }
    }
  }
  return '127.0.0.1';
}

const MY_IP = getLocalIP();

console.log(`[Peer ${PEER_ID}] Starting...`);
console.log(`[Peer ${PEER_ID}] IP: ${MY_IP}, TCP Port: ${PEER_TCP_PORT}, HTTP Port: ${PEER_HTTP_PORT}`);

const storageManager = new StorageManager(BASE_STORAGE, PEER_ID);
const pieceManager = new PieceManager();
const peerManager = new PeerManager();
const trackerClient = new TrackerClient(PEER_ID, MY_IP, PEER_TCP_PORT, TRACKER_URL);
const downloadManager = new DownloadManager(PEER_ID, storageManager, pieceManager, trackerClient);
const torrentManager = new TorrentManager(PEER_ID, storageManager, pieceManager, trackerClient);

const tcpServer = new TCPServer(
  PEER_ID,
  PEER_TCP_PORT,
  storageManager,
  pieceManager,
  (remotePeerId, socket) => {
    console.log(`[Peer ${PEER_ID}] TCP peer connected: ${remotePeerId}`);
    peerManager.addOrUpdate(remotePeerId, socket.remoteAddress, socket.remotePort);
  },
  (remotePeerId) => {
    console.log(`[Peer ${PEER_ID}] TCP peer disconnected: ${remotePeerId}`);
    peerManager.remove(remotePeerId);
  }
);

const app = express();
const appServer = http.createServer(app);
const io = new Server(appServer, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

app.use(cors());
app.use(express.json());

async function start() {
  await tcpServer.start();

  await trackerClient.connect();
  await trackerClient.registerPeer();
  trackerClient.on('peers:updated', (peers) => {
    for (const p of peers) {
      if (p.peerId !== PEER_ID) {
        peerManager.addOrUpdate(p.peerId, p.ip, p.tcpPort);
      }
    }
    io.emit('tracker:peers:updated', peerManager.getConnected());
  });

  trackerClient.on('peer:announce_piece', (data) => {
    io.emit('tracker:peer:announce_piece', data);
  });

  // Register with tracker (Socket.io presence)
  await trackerClient.joinTorrentRoom('');
  console.log(`[Peer ${PEER_ID}] Registered with tracker`);

  appServer.listen(PEER_HTTP_PORT, () => {
    console.log(`[Peer ${PEER_ID}] HTTP/Socket.io on http://localhost:${PEER_HTTP_PORT}`);
  });
}

start().catch((err) => {
  console.error(`[Peer ${PEER_ID}] Failed to start:`, err.message);
  process.exit(1);
});

process.on('SIGINT', async () => {
  console.log(`[Peer ${PEER_ID}] Shutting down...`);
  await tcpServer.stop();
  trackerClient.disconnect();
  downloadManager.closeAll();
  process.exit(0);
});

// ============================================================
// Express API for React frontend
// ============================================================

app.get('/api/peer/info', (req, res) => {
  res.json({
    peerId: PEER_ID,
    ip: MY_IP,
    tcpPort: PEER_TCP_PORT,
    httpPort: PEER_HTTP_PORT,
  });
});

app.get('/api/torrents', async (req, res) => {
  // Local torrents
  const localTorrents = torrentManager.getAllTorrents().map((t) => {
    const verified = pieceManager.getVerifiedCount(t.id);
    return {
      id: t.id,
      name: t.name,
      size: t.size,
      pieceSize: t.pieceSize,
      pieceCount: t.pieceCount,
      verifiedPieces: verified,
      progress: t.pieceCount > 0 ? Math.round((verified / t.pieceCount) * 100) : 0,
      complete: verified >= t.pieceCount,
      source: 'local',
    };
  });

  // Also fetch from tracker for discovery
  let trackerTorrents = [];
  try {
    const trackerRes = await fetchFromTracker('GET', '/api/torrents');
    trackerTorrents = trackerRes || [];
  } catch (e) {
    console.warn('[Peer] Could not fetch torrents from tracker:', e.message);
  }

  // Merge: prefer local, add tracker-only torrents
  const localIds = new Set(localTorrents.map((t) => t.id));
  const merged = [
    ...localTorrents,
    ...trackerTorrents.filter((t) => !localIds.has(t.id)).map((t) => ({ ...t, source: 'tracker' })),
  ];
  res.json(merged);
});

app.get('/api/torrents/:id', async (req, res) => {
  const t = torrentManager.getTorrent(req.params.id);
  if (t) {
    const pieces = pieceManager.getAllPieces(t.id);
    const verified = pieceManager.getVerifiedCount(t.id);
    return res.json({
      ...t,
      pieces,
      verifiedPieces: verified,
      progress: t.pieceCount > 0 ? Math.round((verified / t.pieceCount) * 100) : 0,
      complete: verified >= t.pieceCount,
      source: 'local',
    });
  }

  // Fetch from tracker
  try {
    const trackerRes = await fetchFromTracker('GET', `/api/torrents/${encodeURIComponent(req.params.id)}`);
    if (trackerRes && trackerRes.id) {
      return res.json({ ...trackerRes, source: 'tracker' });
    }
    return res.status(404).json({ error: 'Torrent not found' });
  } catch (e) {
    return res.status(404).json({ error: 'Torrent not found' });
  }
});

app.post('/api/torrents/seed', async (req, res) => {
  try {
    const { filePath, fileName } = req.body;
    if (!filePath || !fileName) {
      return res.status(400).json({ error: 'filePath and fileName required' });
    }
    const result = await torrentManager.seedFile(filePath, fileName);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/torrents/:id/load', async (req, res) => {
  try {
    let t = torrentManager.getTorrent(req.params.id);
    if (!t) {
      const trackerRes = await fetchFromTracker('GET', `/api/torrents/${encodeURIComponent(req.params.id)}`);
      if (trackerRes && trackerRes.id) {
        t = trackerRes;
        torrentManager.torrents.set(t.id, t);
      } else {
        return res.status(404).json({ error: 'Torrent not found' });
      }
    }
    const result = await torrentManager.loadTorrent(req.params.id, t);
    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/torrents/:id/download', async (req, res) => {
  try {
    let t = torrentManager.getTorrent(req.params.id);
    if (!t) {
      const trackerRes = await fetchFromTracker('GET', `/api/torrents/${encodeURIComponent(req.params.id)}`);
      if (trackerRes && trackerRes.id) {
        t = trackerRes;
        torrentManager.torrents.set(t.id, t);
      } else {
        return res.status(404).json({ error: 'Torrent not found' });
      }
    }

    // Load torrent locally (initializes piece manager)
    await torrentManager.loadTorrent(req.params.id, t);

    const peers = {};
    const torrentPeers = await getPeersForTorrentFromTracker(req.params.id);
    for (const p of torrentPeers) {
      peers[p.peerId] = { ip: p.ip, tcpPort: p.tcpPort };
    }

    let lastProgress = null;
    const result = await downloadManager.downloadTorrent(
      req.params.id,
      peers,
      (progress) => {
        lastProgress = progress;
        io.emit('download:progress', progress);
      }
    );

    res.json(result);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.post('/api/torrents/:id/reconstruct', (req, res) => {
  try {
    const { outputPath } = req.body;
    if (!outputPath) return res.status(400).json({ error: 'outputPath required' });
    const savedPath = torrentManager.reconstruct(req.params.id, outputPath);
    res.json({ ok: true, outputPath: savedPath });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/peers', (req, res) => {
  res.json(peerManager.getConnected());
});

// ============================================================
// Socket.io for frontend real-time
// ============================================================

io.on('connection', (socket) => {
  console.log(`[Peer ${PEER_ID}] Frontend Socket.io connected: ${socket.id}`);
  socket.emit('peer:info', {
    peerId: PEER_ID,
    ip: MY_IP,
    tcpPort: PEER_TCP_PORT,
  });
});

async function fetchFromTracker(method, path, body = null) {
  return new Promise((resolve, reject) => {
    const u = new URL(path, TRACKER_URL);
    const req = http.request(
      {
        hostname: u.hostname,
        port: u.port,
        path: u.pathname,
        method,
        headers: body ? { 'content-type': 'application/json' } : {},
      },
      (res) => {
        let d = '';
        res.on('data', (c) => (d += c));
        res.on('end', () => {
          try {
            resolve(JSON.parse(d));
          } catch (e) {
            resolve(d);
          }
        });
      }
    );
    req.on('error', reject);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

async function getPeersForTorrentFromTracker(torrentId) {
  try {
    const http = require('http');
    const torrentsRes = await new Promise((resolve, reject) => {
      http.get(`${TRACKER_URL}/api/torrents/${encodeURIComponent(torrentId)}`, (r) => {
        let d = '';
        r.on('data', (c) => (d += c));
        r.on('end', () => resolve(JSON.parse(d)));
      }).on('error', reject);
    });

    const peers = torrentsRes.peers || [];
    return peers.filter((p) => p.connected && p.peerId !== PEER_ID);
  } catch (e) {
    console.error(`[Peer ${PEER_ID}] Failed to get peers from tracker:`, e.message);
    return [];
  }
}