'use strict';

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');

const DATA_DIR = path.join(__dirname, '..', 'storage', 'tracker-data');
const TORRENTS_FILE = path.join(DATA_DIR, 'torrents.json');

fs.mkdirSync(DATA_DIR, { recursive: true });

/**
 * TorrentRegistry - tracks torrent metadata and which peers have which pieces.
 * Only metadata + piece availability; never file piece data.
 */
class TorrentRegistry {
  constructor(peerRegistry) {
    this.peerRegistry = peerRegistry;
    // torrentId => { id, name, size, pieceSize, pieceCount, pieces: [{index, hash, size}], createdAt, updatedAt }
    this.torrents = new Map();
    // torrentId => Set of peerIds that have the complete file (seeders)
    this.seeders = new Map();
    // torrentId => { peerId => Set of pieceIndexes }
    this.pieceAvailability = new Map();
    this._load();
  }

  _load() {
    try {
      if (fs.existsSync(TORRENTS_FILE)) {
        const raw = fs.readFileSync(TORRENTS_FILE, 'utf8');
        const data = JSON.parse(raw);
        for (const [id, t] of Object.entries(data.torrents || {})) {
          this.torrents.set(id, t);
        }
        for (const [id, s] of Object.entries(data.seeders || {})) {
          this.seeders.set(id, new Set(s));
        }
        for (const [tid, peers] of Object.entries(data.pieceAvailability || {})) {
          const m = new Map();
          for (const [pid, pieces] of Object.entries(peers)) {
            m.set(pid, new Set(pieces));
          }
          this.pieceAvailability.set(tid, m);
        }
      }
    } catch (e) {
      console.warn('Tracker: could not load persisted state', e.message);
    }
  }

  _save() {
    try {
      const data = {
        torrents: Object.fromEntries(this.torrents),
        seeders: Object.fromEntries(
          Array.from(this.seeders.entries()).map(([k, v]) => [k, Array.from(v)])
        ),
        pieceAvailability: Object.fromEntries(
          Array.from(this.pieceAvailability.entries()).map(([k, v]) => [
            k,
            Object.fromEntries(Array.from(v.entries()).map(([p, s]) => [p, Array.from(s)])),
          ])
        ),
      };
      fs.writeFileSync(TORRENTS_FILE, JSON.stringify(data, null, 2));
    } catch (e) {
      console.warn('Tracker: could not save state', e.message);
    }
  }

  registerTorrent(torrentInfo) {
    const id = torrentInfo.id || uuidv4();
    const entry = {
      id,
      name: torrentInfo.name,
      size: torrentInfo.size,
      pieceSize: torrentInfo.pieceSize,
      pieceCount: torrentInfo.pieceCount,
      pieces: torrentInfo.pieces, // [{index, hash, size}]
      createdAt: torrentInfo.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    this.torrents.set(id, entry);
    this.seeders.set(id, new Set());
    this.pieceAvailability.set(id, new Map());
    this._save();
    return entry;
  }

  getTorrent(torrentId) {
    return this.torrents.get(torrentId);
  }

  getAllTorrents() {
    return Array.from(this.torrents.values());
  }

  /**
   * Register that a peer has certain pieces of a torrent.
   * peerId => Set of piece indexes
   */
  announcePieces(torrentId, peerId, pieceIndexes) {
    if (!this.pieceAvailability.has(torrentId)) {
      this.pieceAvailability.set(torrentId, new Map());
    }
    const peerPieces = this.pieceAvailability.get(torrentId);
    const set = new Set(pieceIndexes);
    peerPieces.set(peerId, set);

    // If peer has all pieces, mark as seeder
    const t = this.torrents.get(torrentId);
    if (t && set.size >= t.pieceCount) {
      this.seeders.get(torrentId).add(peerId);
    }

    this._save();
    return { peerId, pieceIndexes: Array.from(set) };
  }

  /**
   * Get peers that have a specific piece of a torrent.
   */
  getPeersForPiece(torrentId, pieceIndex, excludePeerId) {
    const peerPieces = this.pieceAvailability.get(torrentId);
    if (!peerPieces) return [];
    const result = [];
    for (const [peerId, pieces] of peerPieces.entries()) {
      if (peerId === excludePeerId) continue;
      if (pieces.has(pieceIndex)) {
        const peerEntry = this.peerRegistry ? this.peerRegistry.get(peerId) : null;
        if (peerEntry) {
          result.push({
            peerId,
            ip: peerEntry.ip,
            tcpPort: peerEntry.tcpPort,
          });
        }
      }
    }
    return result;
  }

  /**
   * Get all peers with their piece counts for a torrent (for browse UI).
   */
  getTorrentPeers(torrentId) {
    const peerPieces = this.pieceAvailability.get(torrentId);
    if (!peerPieces) return [];
    const result = [];
    for (const [peerId, pieces] of peerPieces.entries()) {
      const peerEntry = this.peerRegistry ? this.peerRegistry.get(peerId) : null;
      result.push({
        peerId,
        connected: !!peerEntry,
        pieceCount: pieces.size,
        ip: peerEntry ? peerEntry.ip : null,
        tcpPort: peerEntry ? peerEntry.tcpPort : null,
      });
    }
    return result;
  }

  removePeer(peerId) {
    for (const [tid, peerPieces] of this.pieceAvailability.entries()) {
      if (peerPieces.has(peerId)) {
        peerPieces.delete(peerId);
      }
      const s = this.seeders.get(tid);
      if (s) s.delete(peerId);
    }
    this._save();
  }
}

module.exports = { TorrentRegistry };
