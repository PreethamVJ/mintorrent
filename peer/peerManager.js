'use strict';

/**
 * PeerManager - tracks known peers and their connection info.
 * peerId => { ip, tcpPort, connected, lastSeen }
 */
class PeerManager {
  constructor() {
    this.peers = new Map();
  }

  addOrUpdate(peerId, ip, tcpPort) {
    this.peers.set(peerId, { peerId, ip, tcpPort, connected: true, lastSeen: Date.now() });
  }

  get(peerId) {
    return this.peers.get(peerId);
  }

  getAll() {
    return Array.from(this.peers.values());
  }

  remove(peerId) {
    const p = this.peers.get(peerId);
    if (p) p.connected = false;
    return this.peers.delete(peerId);
  }

  getConnected() {
    return Array.from(this.peers.values()).filter((p) => p.connected);
  }

  clear() {
    this.peers.clear();
  }
}

module.exports = { PeerManager };
