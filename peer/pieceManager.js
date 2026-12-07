'use strict';

/**
 * Piece states.
 */
const PieceState = {
  MISSING: 'MISSING',
  REQUESTED: 'REQUESTED',
  DOWNLOADING: 'DOWNLOADING',
  VERIFIED: 'VERIFIED',
  FAILED: 'FAILED',
};

/**
 * PieceManager - tracks the state of each piece for each torrent.
 * Thread-safe-ish: all access is through methods; single-threaded event loop
 * makes this safe for async file operations as long as we don't yield between
 * read-check-write.
 */
class PieceManager {
  constructor() {
    // torrentId => Map<pieceIndex, { index, state, hash, size, requestedAt, failCount }>
    this.torrentPieces = new Map();
  }

  _getMap(torrentId) {
    if (!this.torrentPieces.has(torrentId)) {
      this.torrentPieces.set(torrentId, new Map());
    }
    return this.torrentPieces.get(torrentId);
  }

  /**
   * Initialize pieces for a torrent from the tracker metadata.
   */
  initPieces(torrentId, pieces) {
    const map = this._getMap(torrentId);
    for (const p of pieces) {
      map.set(p.index, {
        index: p.index,
        state: PieceState.MISSING,
        hash: p.hash,
        size: p.size,
        requestedAt: null,
        failCount: 0,
      });
    }
  }

  /**
   * Load persisted state from disk (check which piece files exist).
   */
  async loadFromStorage(torrentId, storageManager, pieces) {
    const map = this._getMap(torrentId);
    for (const p of pieces) {
      const entry = map.get(p.index) || {
        index: p.index,
        state: PieceState.MISSING,
        hash: p.hash,
        size: p.size,
        requestedAt: null,
        failCount: 0,
      };
      // Check if piece file exists on disk and verify its hash
      if (storageManager.hasPieceFile(torrentId, p.index)) {
        const data = storageManager.readPiece(torrentId, p.index);
        if (data) {
          const hash = require('./storageManager').StorageManager.hash(data);
          if (hash === p.hash) {
            entry.state = PieceState.VERIFIED;
          } else {
            // Corrupt piece - delete and mark missing
            storageManager.deletePiece(torrentId, p.index);
            entry.state = PieceState.MISSING;
          }
        }
      }
      map.set(p.index, entry);
    }
  }

  getState(torrentId, pieceIndex) {
    const map = this.torrentPieces.get(torrentId);
    if (!map) return null;
    return map.get(pieceIndex) || null;
  }

  getPieceEntry(torrentId, pieceIndex) {
    return this.getState(torrentId, pieceIndex);
  }

  setState(torrentId, pieceIndex, state, extra = {}) {
    const map = this._getMap(torrentId);
    const entry = map.get(pieceIndex);
    if (!entry) return false;
    entry.state = state;
    Object.assign(entry, extra);
    map.set(pieceIndex, entry);
    return true;
  }

  markRequested(torrentId, pieceIndex) {
    return this.setState(torrentId, pieceIndex, PieceState.REQUESTED, {
      requestedAt: Date.now(),
    });
  }

  markDownloading(torrentId, pieceIndex) {
    return this.setState(torrentId, pieceIndex, PieceState.DOWNLOADING);
  }

  markVerified(torrentId, pieceIndex) {
    return this.setState(torrentId, pieceIndex, PieceState.VERIFIED, {
      requestedAt: null,
      failCount: 0,
    });
  }

  markFailed(torrentId, pieceIndex) {
    const entry = this.getState(torrentId, pieceIndex);
    if (!entry) return false;
    return this.setState(torrentId, pieceIndex, PieceState.FAILED, {
      failCount: (entry.failCount || 0) + 1,
      requestedAt: null,
    });
  }

  getMissingPieces(torrentId) {
    const map = this.torrentPieces.get(torrentId);
    if (!map) return [];
    const missing = [];
    for (const [index, entry] of map.entries()) {
      if (entry.state === PieceState.MISSING) missing.push(parseInt(index, 10));
    }
    return missing.sort((a, b) => a - b);
  }

  getVerifiedPieces(torrentId) {
    const map = this.torrentPieces.get(torrentId);
    if (!map) return [];
    const verified = [];
    for (const [index, entry] of map.entries()) {
      if (entry.state === PieceState.VERIFIED) verified.push(parseInt(index, 10));
    }
    return verified.sort((a, b) => a - b);
  }

  getAllPieces(torrentId) {
    const map = this.torrentPieces.get(torrentId);
    if (!map) return [];
    return Array.from(map.values()).map((e) => ({ index: e.index, state: e.state }));
  }

  isComplete(torrentId, pieceCount) {
    const verified = this.getVerifiedPieces(torrentId);
    return verified.length >= pieceCount;
  }

  getBitfield(torrentId, pieceCount) {
    const map = this.torrentPieces.get(torrentId);
    if (!map) return Buffer.alloc(Math.ceil(pieceCount / 8));
    const bitfield = Buffer.alloc(Math.ceil(pieceCount / 8), 0);
    for (let i = 0; i < pieceCount; i++) {
      const entry = map.get(i);
      if (entry && entry.state === PieceState.VERIFIED) {
        bitfield[Math.floor(i / 8)] |= 1 << (7 - (i % 8));
      }
    }
    return bitfield;
  }

  getVerifiedCount(torrentId) {
    return this.getVerifiedPieces(torrentId).length;
  }
}

module.exports = { PieceManager, PieceState };
