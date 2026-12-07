'use strict';

/**
 * PeerRegistry - tracks which peers are online and their contact info.
 * The tracker NEVER stores or handles file pieces.
 */
class PeerRegistry {
  constructor() {
    // peerId => { peerId, ip, tcpPort, socketId, connectedAt, lastSeen }
    this.peers = new Map();
    // socketId => peerId (for cleanup on disconnect)
    this.socketToPeer = new Map();
  }

  register(peerId, info) {
    const entry = {
      peerId,
      ip: info.ip,
      tcpPort: info.tcpPort,
      socketId: info.socketId,
      connectedAt: Date.now(),
      lastSeen: Date.now(),
    };
    this.peers.set(peerId, entry);
    this.socketToPeer.set(info.socketId, peerId);
    return entry;
  }

  updateHeartbeat(peerId) {
    const entry = this.peers.get(peerId);
    if (entry) {
      entry.lastSeen = Date.now();
    }
  }

  get(peerId) {
    return this.peers.get(peerId);
  }

  getAll() {
    return Array.from(this.peers.values());
  }

  removeBySocket(socketId) {
    const peerId = this.socketToPeer.get(socketId);
    if (peerId) {
      this.socketToPeer.delete(socketId);
      this.peers.delete(peerId);
      return peerId;
    }
    return null;
  }

  remove(peerId) {
    const entry = this.peers.get(peerId);
    if (entry && entry.socketId) {
      this.socketToPeer.delete(entry.socketId);
    }
    return this.peers.delete(peerId);
  }

  getPeerIdsForTorrent(torrentId) {
    // Return all currently connected peerIds.
    // (Piece availability is tracked in TorrentRegistry; this just lists online peers.)
    return Array.from(this.peers.keys());
  }
}

module.exports = { PeerRegistry };
