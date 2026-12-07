'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PIECE_SIZE = 256 * 1024; // 256 KB

/**
 * StorageManager - handles reading/writing piece files to disk.
 * Each peer has its own storage directory under <baseStorage>/<peerId>/<torrentId>/
 */
class StorageManager {
  constructor(baseStorageDir, peerId) {
    this.baseStorageDir = baseStorageDir;
    this.peerId = peerId;
    this.peerDir = path.join(baseStorageDir, peerId);
    fs.mkdirSync(this.peerDir, { recursive: true });
  }

  /**
   * Get the directory for a specific torrent within this peer's storage.
   */
  torrentDir(torrentId) {
    const dir = path.join(this.peerDir, String(torrentId));
    fs.mkdirSync(dir, { recursive: true });
    return dir;
  }

  /**
   * Path to a specific piece file.
   */
  piecePath(torrentId, pieceIndex) {
    return path.join(this.torrentDir(torrentId), `piece_${pieceIndex}.bin`);
  }

  /**
   * Check if a piece file exists on disk.
   */
  hasPieceFile(torrentId, pieceIndex) {
    try {
      return fs.existsSync(this.piecePath(torrentId, pieceIndex));
    } catch (e) {
      return false;
    }
  }

  /**
   * Read a piece file from disk.
   */
  readPiece(torrentId, pieceIndex) {
    const p = this.piecePath(torrentId, pieceIndex);
    if (!fs.existsSync(p)) return null;
    return fs.readFileSync(p);
  }

  /**
   * Write a piece to disk. Returns true on success.
   */
  writePiece(torrentId, pieceIndex, data) {
    try {
      const p = this.piecePath(torrentId, pieceIndex);
      fs.mkdirSync(path.dirname(p), { recursive: true });
      fs.writeFileSync(p, data);
      return true;
    } catch (e) {
      console.error(`[Storage] Failed to write piece ${pieceIndex} for ${torrentId}:`, e.message);
      return false;
    }
  }

  /**
   * Delete a piece file.
   */
  deletePiece(torrentId, pieceIndex) {
    try {
      const p = this.piecePath(torrentId, pieceIndex);
      if (fs.existsSync(p)) fs.unlinkSync(p);
    } catch (e) {
      console.error(`[Storage] Failed to delete piece ${pieceIndex}:`, e.message);
    }
  }

  /**
   * Compute SHA-256 hash of a buffer.
   */
  static hash(data) {
    return crypto.createHash('sha256').update(data).digest('hex');
  }

  /**
   * Split a file into pieces and save them. Returns array of {index, hash, size}.
   */
  async seedFile(filePath, torrentId, pieceSize = PIECE_SIZE) {
    const fileBuffer = fs.readFileSync(filePath);
    const size = fileBuffer.length;
    const pieceCount = Math.ceil(size / pieceSize) || 1;
    const pieces = [];
    const dir = this.torrentDir(torrentId);

    for (let i = 0; i < pieceCount; i++) {
      const start = i * pieceSize;
      const end = Math.min(start + pieceSize, size);
      const pieceBuffer = fileBuffer.slice(start, end);
      const hash = StorageManager.hash(pieceBuffer);
      const written = this.writePiece(torrentId, i, pieceBuffer);
      if (!written) throw new Error(`Failed to write piece ${i}`);
      pieces.push({ index: i, hash, size: pieceBuffer.length });
    }

    return { size, pieceCount, pieces };
  }

  /**
   * Reconstruct a file from verified pieces.
   * Returns the output path.
   */
  reconstructFile(torrentId, pieceCount, outputPath, pieceSize = PIECE_SIZE) {
    const chunks = [];
    let totalSize = 0;
    for (let i = 0; i < pieceCount; i++) {
      const data = this.readPiece(torrentId, i);
      if (!data) throw new Error(`Missing piece ${i} during reconstruction`);
      chunks.push(data);
      totalSize += data.length;
    }
    const fileBuffer = Buffer.concat(chunks, totalSize);
    fs.mkdirSync(path.dirname(outputPath), { recursive: true });
    fs.writeFileSync(outputPath, fileBuffer);
    return outputPath;
  }
}

module.exports = { StorageManager, PIECE_SIZE };
