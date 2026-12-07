'use strict';

const { io } = require('socket.io-client');
const http = require('http');

/**
 * TrackerClient - Socket.io client from a peer to the central tracker.
 * Only metadata + coordination; no file piece data.
 */
class TrackerClient {
  constructor(peerId, ip, tcpPort, trackerUrl) {
    this.peerId = peerId;
    this.ip = ip;
    this.tcpPort = tcpPort;
    this.trackerUrl = trackerUrl;
    this.socket = null;
    this.connected = false;
    this.handlers = {};
  }

  connect() {
    return new Promise((resolve, reject) => {
      this.socket = io(this.trackerUrl, { transports: ['websocket', 'polling'] });

      this.socket.on('connect', () => {
        this.connected = true;
        console.log(`[Peer ${this.peerId}] Connected to tracker at ${this.trackerUrl}`);
        resolve();
      });

      this.socket.on('disconnect', () => {
        this.connected = false;
        console.log(`[Peer ${this.peerId}] Disconnected from tracker`);
      });

      this.socket.on('peers:updated', (peers) => {
        if (this.handlers.onPeersUpdated) {
          this.handlers.onPeersUpdated(peers);
        }
      });

      this.socket.on('peer:announce_piece', (data) => {
        if (this.handlers.onPeerAnnouncePiece) {
          this.handlers.onPeerAnnouncePiece(data);
        }
      });

      this.socket.on('peer:registered', (data) => {
        if (this.handlers.onPeerRegistered) {
          this.handlers.onPeerRegistered(data);
        }
      });

      this.socket.on('connect_error', (err) => {
        console.error(`[Peer ${this.peerId}] Tracker connection error:`, err.message);
        reject(err);
      });
    });
  }

  /**
   * HTTP: Register this peer with the tracker.
   */
  registerPeer() {
    return this._request('POST', '/api/peers/register', {
      peerId: this.peerId,
      ip: this.ip,
      tcpPort: this.tcpPort,
    });
  }

  /**
   * HTTP: Register torrent metadata with the tracker.
   */
  registerTorrent(torrentInfo) {
    return this._request('POST', '/api/torrents', torrentInfo);
  }

  /**
   * HTTP: Announce pieces to the tracker.
   */
  announcePieces(torrentId, pieceIndexes) {
    return this._request('POST', `/api/torrents/${encodeURIComponent(torrentId)}/announce`, {
      peerId: this.peerId,
      pieceIndexes,
    });
  }

  /**
   * Socket.io: Announce peer join to a torrent room.
   */
  joinTorrentRoom(torrentId) {
    if (!this.socket || !this.connected) return Promise.resolve();
    this.socket.emit('peer:join', {
      peerId: this.peerId,
      ip: this.ip,
      tcpPort: this.tcpPort,
      torrentId,
    });
    return Promise.resolve({ ok: true });
  }

  /**
   * Socket.io: Announce piece via real-time broadcast.
   */
  announcePiecesSocket(torrentId, pieceIndexes) {
    if (!this.socket || !this.connected) return Promise.resolve();
    this.socket.emit('peer:announce_piece', {
      peerId: this.peerId,
      torrentId,
      pieceIndexes,
    });
    return Promise.resolve({ ok: true });
  }

  _request(method, path, body) {
    return new Promise((resolve, reject) => {
      const url = new URL(path, this.trackerUrl);
      const req = http.request(
        {
          hostname: url.hostname,
          port: url.port,
          path: url.pathname,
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

  /**
   * Leave a torrent / disconnect.
   */
  leave(torrentId) {
    if (!this.socket || !this.connected) return;
    this.socket.emit('peer:leave', { peerId: this.peerId, torrentId });
  }

  disconnect() {
    if (this.socket) {
      this.socket.disconnect();
      this.connected = false;
    }
  }

  on(event, handler) {
    this.handlers[event] = handler;
  }
}

module.exports = { TrackerClient };
