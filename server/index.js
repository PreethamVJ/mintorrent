const express = require('express');
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const cors = require('cors');
const multer = require('multer');
const { Server } = require('socket.io');
const { v4: uuidv4 } = require('uuid');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*', methods: ['GET', 'POST'] },
});

const PORT = process.env.PORT || 5000;
const ROOT = __dirname;
const STORAGE_DIR = path.join(ROOT, 'storage');
const DATA_DIR = path.join(ROOT, 'data');
const TORRENTS_FILE = path.join(DATA_DIR, 'torrents.json');

// Tuning (keep small for a demo/interview)
const PIECE_SIZE = 256 * 1024; // 256 KB per piece
const MAX_FILE_SIZE = 50 * 1024 * 1024; // 50 MB

fs.mkdirSync(STORAGE_DIR, { recursive: true });
fs.mkdirSync(DATA_DIR, { recursive: true });

app.use(cors());
app.use(express.json());

// ---------------- persistence helpers ----------------
let torrents = {}; // id => torrent metadata

function loadTorrents() {
  try {
    if (fs.existsSync(TORRENTS_FILE)) {
      torrents = JSON.parse(fs.readFileSync(TORRENTS_FILE, 'utf8'));
    }
  } catch (e) {
    console.warn('Could not load torrents file, starting fresh', e.message);
    torrents = {};
  }
}

function saveTorrents() {
  fs.writeFileSync(TORRENTS_FILE, JSON.stringify(torrents, null, 2));
}

loadTorrents();

// ---------------- in-memory peer presence ----------------
// peerId => { id, socketId, connected, torrents: { [torrentId]: [pieceIndexes] } }
const peers = {};

// ---------------- utils ----------------
function pieceDir(peerId, torrentId) {
  return path.join(STORAGE_DIR, String(peerId), String(torrentId));
}

function piecePath(peerId, torrentId, index) {
  return path.join(pieceDir(peerId, torrentId), `piece_${index}.bin`);
}

function sha256(buffer) {
  return crypto.createHash('sha256').update(buffer).digest('hex');
}

function hasPiece(peerId, torrentId, index) {
  try {
    return fs.existsSync(piecePath(peerId, torrentId, index));
  } catch (e) {
    return false;
  }
}

function peerPieces(peerId, torrentId) {
  const p = peers[peerId];
  if (!p || !p.torrents) return [];
  return p.torrents[torrentId] || [];
}

function addPeerPiece(peerId, torrentId, index) {
  if (!peers[peerId]) peers[peerId] = { id: peerId, torrents: {} };
  if (!peers[peerId].torrents[torrentId]) peers[peerId].torrents[torrentId] = [];
  const arr = peers[peerId].torrents[torrentId];
  if (!arr.includes(index)) arr.push(index);
  arr.sort((a, b) => a - b);
}

function removePeerPiece(peerId, torrentId, index) {
  const p = peers[peerId];
  if (!p || !p.torrents || !p.torrents[torrentId]) return;
  p.torrents[torrentId] = p.torrents[torrentId].filter((i) => i !== index);
}

function connectedPeerIds() {
  return Object.values(peers).filter((p) => p.connected).map((p) => p.id);
}
// ---------------- REST API ----------------

// List all torrents
app.get('/api/torrents', (_req, res) => {
  const list = Object.values(torrents).map((t) => ({
    id: t.id,
    name: t.name,
    size: t.size,
    pieceSize: t.pieceSize,
    pieceCount: t.pieceCount,
    seeders: (t.seeders || []).length,
    createdAt: t.createdAt,
  }));
  res.json(list);
});

// Get full metadata for one torrent (includes peers who have pieces)
app.get('/api/torrents/:id', (req, res) => {
  const t = torrents[req.params.id];
  if (!t) return res.status(404).json({ error: 'Torrent not found' });
  const peersInfo = {};
  Object.values(peers).forEach((p) => {
    if (p.torrents && p.torrents[t.id]) {
      peersInfo[p.id] = {
        connected: p.connected,
        pieces: p.torrents[t.id],
      };
    }
  });
  res.json({ ...t, peers: peersInfo });
});

// Register / seed a new file
app.post('/api/torrents', multer({ storage: multer.memoryStorage(), limits: { fileSize: MAX_FILE_SIZE } }).single('file'), (req, res) => {
  try {
    if (!req.file) return res.status(400).json({ error: 'No file uploaded' });
    if (!req.body.peerId) return res.status(400).json({ error: 'peerId is required' });

    const peerId = req.body.peerId;
    const fileBuffer = req.file.buffer;
    const fileName = req.file.originalname || 'file.bin';
    const totalSize = fileBuffer.length;
    const pieceCount = Math.ceil(totalSize / PIECE_SIZE) || 1;
    const torrentId = uuidv4();

    const pieces = [];
    const targetDir = pieceDir(peerId, torrentId);
    fs.mkdirSync(targetDir, { recursive: true });

    for (let i = 0; i < pieceCount; i++) {
      const start = i * PIECE_SIZE;
      const end = Math.min(start + PIECE_SIZE, totalSize);
      const pieceBuffer = fileBuffer.slice(start, end);
      const hash = sha256(pieceBuffer);
      fs.writeFileSync(piecePath(peerId, torrentId, i), pieceBuffer);
      pieces.push({ index: i, hash, size: pieceBuffer.length });
      addPeerPiece(peerId, torrentId, i);
    }

    const now = new Date().toISOString();
    const torrent = {
      id: torrentId,
      name: fileName,
      size: totalSize,
      pieceSize: PIECE_SIZE,
      pieceCount,
      pieces,
      seeders: [peerId],
      createdAt: now,
      updatedAt: now,
    };
    torrents[torrentId] = torrent;
    saveTorrents();

    // ensure peer entry exists (seeder is considered online)
    if (!peers[peerId]) peers[peerId] = { id: peerId, torrents: {} };
    peers[peerId].connected = true;

    res.json({
      torrentId,
      torrent,
      message: 'File seeded successfully',
    });
  } catch (e) {
    console.error('seed error', e);
    res.status(500).json({ error: e.message || 'Failed to seed file' });
  }
});

// Peers overview
app.get('/api/peers', (_req, res) => {
  res.json(
    Object.values(peers).map((p) => ({
      id: p.id,
      connected: p.connected,
      torrents: Object.fromEntries(
        Object.entries(p.torrents || {}).map(([tid, pieces]) => [tid, pieces.length])
      ),
    }))
  );
});

// Peer status for a specific torrent (used for resume)
app.get('/api/torrents/:id/peer-status', (req, res) => {
  const t = torrents[req.params.id];
  if (!t) return res.status(404).json({ error: 'Torrent not found' });
  const peerId = req.query.peerId;
  const hasPieces =
    peerId && peers[peerId] && peers[peerId].torrents && peers[peerId].torrents[req.params.id]
      ? peers[peerId].torrents[req.params.id]
      : [];
  res.json({ peerId, torrentId: t.id, hasPieces, pieceCount: t.pieceCount });
});

// Request a piece from a holder (server-verified integrity, then saved to requester)
app.post('/api/torrents/:id/pieces/:index/request', (req, res) => {
  try {
    const torrentId = req.params.id;
    const index = parseInt(req.params.index, 10);
    const { from: holderPeerId, to: requesterPeerId } = req.body;

    const t = torrents[torrentId];
    if (!t) return res.status(404).json({ error: 'Torrent not found' });
    if (!holderPeerId || !requesterPeerId) {
      return res.status(400).json({ error: 'from and to peerIds required' });
    }
    const holder = peers[holderPeerId];
    if (!holder || !holder.connected) {
      return res.status(400).json({ error: 'Holder peer not connected' });
    }
    if (!holder.torrents[torrentId] || !holder.torrents[torrentId].includes(index)) {
      return res.status(400).json({ error: 'Holder does not have this piece' });
    }

    const srcPath = piecePath(holderPeerId, torrentId, index);
    if (!fs.existsSync(srcPath)) {
      return res.status(404).json({ error: 'Piece file not found on holder' });
    }

    const pieceBuffer = fs.readFileSync(srcPath);
    const hash = sha256(pieceBuffer);
    const expected = t.pieces[index];
    if (!expected || expected.hash !== hash) {
      return res.status(400).json({ error: 'Integrity check failed: hash mismatch', expected: expected ? expected.hash : null, got: hash });
    }

    // Save piece to requester's storage
    const dstDir = pieceDir(requesterPeerId, torrentId);
    fs.mkdirSync(dstDir, { recursive: true });
    fs.writeFileSync(piecePath(requesterPeerId, torrentId, index), pieceBuffer);
    addPeerPiece(requesterPeerId, torrentId, index);

    // Announce to everyone in this torrent room
    io.to(`torrent:${torrentId}`).emit('peer:announce_piece', {
      peerId: requesterPeerId,
      torrentId,
      pieceIndex: index,
      hash,
    });

    res.json({ ok: true, torrentId, pieceIndex: index, hash, size: pieceBuffer.length, verified: true });
  } catch (e) {
    console.error('piece request error', e);
    res.status(500).json({ error: e.message || 'Failed to transfer piece' });
  }
});


function holdersForPiece(torrentId, index, excludePeerId) {
  return Object.values(peers)
    .filter(
      (p) =>
        p.connected &&
        p.id !== excludePeerId &&
        p.torrents &&
        p.torrents[torrentId] &&
        p.torrents[torrentId].includes(index)
    )
    .map((p) => p.id);
}
// ---------------- Socket.IO: peer presence ----------------
io.on('connection', (socket) => {
  console.log('socket connected', socket.id);

  socket.on('peer:join', (data) => {
    const { peerId, torrentId, pieceIndexes = [] } = data || {};
    if (!peerId || !torrentId) return;

    if (!peers[peerId]) peers[peerId] = { id: peerId, torrents: {} };
    peers[peerId].socketId = socket.id;
    peers[peerId].connected = true;
    if (!peers[peerId].torrents[torrentId]) peers[peerId].torrents[torrentId] = [];
    // merge persisted pieces with announced ones
    pieceIndexes.forEach((i) => addPeerPiece(peerId, torrentId, i));

    socket.join(`torrent:${torrentId}`);
    socket.data.peerId = peerId;
    socket.data.torrentId = torrentId;

    io.to(`torrent:${torrentId}`).emit('peer:joined', {
      peerId,
      torrentId,
      pieces: peerPieces(peerId, torrentId),
    });
    io.emit('peers:updated');
    console.log('peer joined', peerId, 'torrent', torrentId, 'pieces', peerPieces(peerId, torrentId));
  });

  socket.on('peer:leave', (data) => {
    const peerId = (data && data.peerId) || socket.data.peerId;
    const torrentId = (data && data.torrentId) || socket.data.torrentId;
    if (peerId && peers[peerId]) {
      peers[peerId].connected = false;
    }
    if (torrentId) socket.leave(`torrent:${torrentId}`);
    io.emit('peers:updated');
  });

  socket.on('disconnect', () => {
    const peerId = socket.data.peerId;
    const torrentId = socket.data.torrentId;
    if (peerId && peers[peerId]) {
      peers[peerId].connected = false;
      peers[peerId].socketId = null;
    }
    if (torrentId) socket.leave(`torrent:${torrentId}`);
    io.emit('peers:updated');
    console.log('socket disconnected', socket.id, 'peer', peerId);
  });
});

server.listen(PORT, () => {
  console.log(`MiniTorrent tracker running on http://localhost:${PORT}`);
});

