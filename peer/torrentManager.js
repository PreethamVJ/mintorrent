'use strict';

const fs = require('fs');
const path = require('path');
const { v4: uuidv4 } = require('uuid');
const { StorageManager, PIECE_SIZE } = require('./storageManager');

/**
 * TorrentManager - handles seeding files and managing torrent metadata locally.
 */
class TorrentManager {
  constructor(peerId, storageManager, pieceManager, trackerClient) {
    this.peerId = peerId;
    this.storageManager = storageManager;
    this.pieceManager = pieceManager;
    this.trackerClient = trackerClient;

    // Active torrents: torrentId => { id, name, size, pieceSize, pieceCount, pieces, createdAt }
    this.torrents = new Map();
  }

  /**
   * Seed a new file: split into pieces, save locally, register with tracker.
   */
  async seedFile(filePath, fileName) {
    const torrentId = uuidv4();
    const result = await this.storageManager.seedFile(filePath, torrentId, PIECE_SIZE);

    const torrentInfo = {
      id: torrentId,
      name: fileName,
      size: result.size,
      pieceSize: PIECE_SIZE,
      pieceCount: result.pieceCount,
      pieces: result.pieces,
      createdAt: new Date().toISOString(),
    };

    this.torrents.set(torrentId, torrentInfo);

    // Initialize piece manager with all pieces as VERIFIED (we seeded them)
    this.pieceManager.initPieces(torrentId, result.pieces);
    for (const p of result.pieces) {
      this.pieceManager.markVerified(torrentId, p.index);
    }

    // Register with tracker
    if (this.trackerClient) {
      await this.trackerClient.registerTorrent(torrentInfo);
      await this.trackerClient.announcePieces(torrentId, result.pieces.map((p) => p.index));
    }

    console.log(`[Peer ${this.peerId}] Seeded ${fileName} as torrent ${torrentId} (${result.pieceCount} pieces)`);
    return { torrentId, torrent: torrentInfo };
  }

  /**
   * Load an existing torrent from local storage (resume).
   */
  async loadTorrent(torrentId, torrentInfo) {
    this.torrents.set(torrentId, torrentInfo);

    this.pieceManager.initPieces(torrentId, torrentInfo.pieces);
    await this.pieceManager.loadFromStorage(torrentId, this.storageManager, torrentInfo.pieces);

    const verified = this.pieceManager.getVerifiedCount(torrentId);
    console.log(`[Peer ${this.peerId}] Loaded torrent ${torrentId}: ${verified}/${torrentInfo.pieceCount} pieces verified`);
    return { torrentId, torrent: torrentInfo, verifiedPieces: verified };
  }

  getTorrent(torrentId) {
    return this.torrents.get(torrentId);
  }

  getAllTorrents() {
    return Array.from(this.torrents.values());
  }

  hasTorrent(torrentId) {
    return this.torrents.has(torrentId);
  }

  /**
   * Reconstruct a completed torrent to an output file.
   */
  reconstruct(torrentId, outputPath) {
    const t = this.torrents.get(torrentId);
    if (!t) throw new Error(`Torrent ${torrentId} not found`);
    if (!this.pieceManager.isComplete(torrentId, t.pieceCount)) {
      throw new Error(`Torrent ${torrentId} is not complete`);
    }
    return this.storageManager.reconstructFile(torrentId, t.pieceCount, outputPath, t.pieceSize);
  }
}

module.exports = { TorrentManager };
