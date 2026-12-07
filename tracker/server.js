'use strict';

const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const cors = require('cors');
const { PeerRegistry } = require('./peerRegistry');
const { TorrentRegistry } = require('./torrentRegistry');

const PORT = process.env.PORT || 5000;

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

app.use(cors());
app.use(express.json());

const peerRegistry = new PeerRegistry();
const torrentRegistry = new TorrentRegistry(peerRegistry);

// ============================================================
// HTTP API (coordination only - no file data ever touches here)
// ============================================================

// Peer registers with tracker (HTTP)
app.post('/api/peers/register', (req, res) => {
  const { peerId, ip, tcpPort } = req.body;
  if (!peerId || !ip || !tcpPort) {
    return res.status(400).json({ error: 'peerId, ip, tcpPort required' });
  }
  peerRegistry.register(peerId, { ip, tcpPort, socketId: null });
  res.json({ ok: true, peerId, ip, tcpPort });
});

// Peer registers torrent metadata with tracker (HTTP)
app.post('/api/torrents', (req, res) => {
  const { id, name, size, pieceSize, pieceCount, pieces, createdAt } = req.body;
  if (!name || !size || !pieceSize || !pieceCount || !Array.isArray(pieces)) {
    return res.status(400).json({ error: 'Invalid torrent metadata' });
  }
  const t = torrentRegistry.registerTorrent({
    id,
    name,
    size,
    pieceSize,
    pieceCount,
    pieces,
    createdAt,
  });
  res.json({ ok: true, torrent: t });
});

// Peer heartbeat (keeps peer marked as online)
app.post('/api/peers/heartbeat', (req, res) => {
  const { peerId } = req.body;
  if (!peerId) return res.status(400).json({ error: 'peerId required' });
  peerRegistry.updateHeartbeat(peerId);
  res.json({ ok: true });
});

// List all torrents
app.get('/api/torrents', (req, res) => {
  const torrents = torrentRegistry.getAllTorrents().map((t) => ({
    id: t.id,
    name: t.name,
    size: t.size,
    pieceSize: t.pieceSize,
    pieceCount: t.pieceCount,
    seeders: (torrentRegistry.seeders.get(t.id) || new Set()).size,
    createdAt: t.createdAt,
  }));
  res.json(torrents);
});

// Get torrent metadata + peers
app.get('/api/torrents/:id', (req, res) => {
  const t = torrentRegistry.getTorrent(req.params.id);
  if (!t) return res.status(404).json({ error: 'Torrent not found' });
  const peers = torrentRegistry.getTorrentPeers(req.params.id);
  res.json({ ...t, peers });
});

// Discover peers that have a specific piece
app.get('/api/torrents/:torrentId/pieces/:pieceIndex/peers', (req, res) => {
  const { torrentId, pieceIndex } = req.params;
  const excludePeerId = req.query.excludePeerId;
  const peers = torrentRegistry.getPeersForPiece(
    torrentId,
    parseInt(pieceIndex, 10),
    excludePeerId
  );
  res.json({ torrentId, pieceIndex: parseInt(pieceIndex, 10), peers });
});

// Peer announces it has certain pieces
app.post('/api/torrents/:torrentId/announce', (req, res) => {
  const { torrentId } = req.params;
  const { peerId, pieceIndexes } = req.body;
  if (!peerId || !Array.isArray(pieceIndexes)) {
    return res.status(400).json({ error: 'peerId and pieceIndexes required' });
  }
  const result = torrentRegistry.announcePieces(torrentId, peerId, pieceIndexes);
  // Broadcast to all connected peers via Socket.io
  io.to(`torrent:${torrentId}`).emit('peer:announce_piece', {
    peerId,
    torrentId,
    pieceIndexes: result.pieceIndexes,
  });
  res.json({ ok: true, ...result });
});

// List all peers
app.get('/api/peers', (req, res) => {
  res.json(peerRegistry.getAll().map((p) => ({ peerId: p.peerId, ip: p.ip, tcpPort: p.tcpPort })));
});

// ============================================================
// Socket.io (real-time peer presence - no file data)
// ============================================================

io.on('connection', (socket) => {
  console.log('[Tracker] Socket connected:', socket.id);

  socket.on('peer:join', (data) => {
    const { peerId, ip, tcpPort } = data || {};
    if (!peerId || !ip || !tcpPort) return;

    peerRegistry.register(peerId, { ip, tcpPort, socketId: socket.id });
    socket.data.peerId = peerId;

    // Join torrent rooms if specified
    if (data.torrentId) {
      socket.join(`torrent:${data.torrentId}`);
    }

    io.emit('peers:updated', peerRegistry.getAll());
    socket.emit('peer:registered', { peerId, ok: true });
    console.log(`[Tracker] Peer joined: ${peerId} (${ip}:${tcpPort})`);
  });

  socket.on('peer:announce_piece', (data) => {
    const { peerId, torrentId, pieceIndexes } = data || {};
    if (!peerId || !torrentId || !Array.isArray(pieceIndexes)) return;

    torrentRegistry.announcePieces(torrentId, peerId, pieceIndexes);

    // Broadcast to peers in this torrent room
    io.to(`torrent:${torrentId}`).emit('peer:announce_piece', {
      peerId,
      torrentId,
      pieceIndexes,
    });
    console.log(`[Tracker] ${peerId} announced pieces ${pieceIndexes.join(',')} for ${torrentId}`);
  });

  socket.on('peer:leave', (data) => {
    const { peerId } = data || {};
    if (peerId) {
      peerRegistry.removeBySocket(socket.id);
      torrentRegistry.removePeer(peerId);
      io.emit('peers:updated', peerRegistry.getAll());
      console.log(`[Tracker] Peer left: ${peerId}`);
    }
  });

  socket.on('disconnect', () => {
    const peerId = peerRegistry.removeBySocket(socket.id);
    if (peerId) {
      torrentRegistry.removePeer(peerId);
      io.emit('peers:updated', peerRegistry.getAll());
      console.log(`[Tracker] Peer disconnected: ${peerId}`);
    }
  });
});

server.listen(PORT, () => {
  console.log(`[Tracker] Running on http://localhost:${PORT}`);
});
