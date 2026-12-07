'use strict';

const net = require('net');
const { frameMessage, parseStream, MessageType } = require('./protocol');
const { StorageManager } = require('./storageManager');

/**
 * TCPClient - connects to a remote peer to request pieces.
 * Handles the full request/response cycle over a single TCP socket.
 */
class TCPClient {
  constructor(peerId, storageManager, pieceManager) {
    this.peerId = peerId;
    this.storageManager = storageManager;
    this.pieceManager = pieceManager;
    this.socket = null;
    this.buffer = Buffer.alloc(0);
    this.connected = false;
    this.remotePeerId = null;
    this.pendingRequests = new Map(); // pieceIndex => { resolve, reject, torrentId }
    this.messageHandlers = {};
  }

  /**
   * Connect to a remote peer's TCP server.
   */
  connect(host, port) {
    let rejectCalled = false;
    return new Promise((resolve, reject) => {
      this.socket = net.createConnection({ host, port }, () => {
        this.connected = true;
        console.log(`[Peer ${this.peerId}] Connected to ${host}:${port}`);
        // Send handshake immediately
        this.send(MessageType.HANDSHAKE, null);
        resolve();
      });

      this.socket.on('data', (data) => {
        this.buffer = Buffer.concat([this.buffer, data]);
        const { messages, remaining } = parseStream(this.buffer);
        this.buffer = remaining;
        for (const { header, payload } of messages) {
          this._handleMessage(header, payload);
        }
      });

      this.socket.on('error', (err) => {
        console.error(`[Peer ${this.peerId}] TCP client error:`, err.message);
        this.connected = false;
        if (!rejectCalled) {
          rejectCalled = true;
          reject(err);
        }
      });

      // Connection timeout
      const connectTimeout = setTimeout(() => {
        if (!this.connected) {
          this.socket.destroy();
          if (!rejectCalled) {
            rejectCalled = true;
            reject(new Error(`Connection timeout to ${host}:${port}`));
          }
        }
      }, 10000);

      this.socket.on('close', () => {
        console.log(`[Peer ${this.peerId}] TCP connection closed to ${host}:${port}`);
        this.connected = false;
        clearTimeout(connectTimeout);
        // Reject any pending requests
        for (const [, req] of this.pendingRequests.entries()) {
          req.reject(new Error('Connection closed'));
        }
        this.pendingRequests.clear();
      });

      this.socket.setTimeout(30000);
      this.socket.on('timeout', () => {
        console.log(`[Peer ${this.peerId}] TCP timeout to ${host}:${port}`);
        this.socket.destroy();
      });
    });
  }

  /**
   * Send a framed message.
   */
  send(type, payload, meta = {}) {
    if (!this.socket || this.socket.destroyed || !this.connected) return false;
    this.socket.write(frameMessage(type, payload, { peerId: this.peerId, ...meta }));
    return true;
  }

  /**
   * Request a piece from the connected peer.
   * Returns a promise that resolves with the piece Buffer or rejects.
   */
  requestPiece(torrentId, pieceIndex) {
    return new Promise((resolve, reject) => {
      if (this.pendingRequests.has(pieceIndex)) {
        reject(new Error(`Piece ${pieceIndex} already being requested`));
        return;
      }
      const reqTimeout = setTimeout(() => {
        if (this.pendingRequests.has(pieceIndex)) {
          this.pendingRequests.delete(pieceIndex);
          reject(new Error(`Request timeout for piece ${pieceIndex}`));
        }
      }, 15000);
      this.pendingRequests.set(pieceIndex, { resolve, reject, torrentId, reqTimeout });
      this.send(MessageType.REQUEST_PIECE, null, { torrentId, pieceIndex });
    });
  }

  _handleMessage(header, payload) {
    const { type, pieceIndex, torrentId } = header;

    switch (type) {
      case MessageType.HANDSHAKE: {
        this.remotePeerId = header.peerId;
        console.log(`[Peer ${this.peerId}] Handshake from ${this.remotePeerId}`);
        break;
      }

      case MessageType.PIECE_DATA: {
        const req = this.pendingRequests.get(pieceIndex);
        if (!req) {
          console.warn(`[Peer ${this.peerId}] Received PIECE_DATA for unrequested piece ${pieceIndex}`);
          break;
        }
        this.pendingRequests.delete(pieceIndex);
        if (req.reqTimeout) clearTimeout(req.reqTimeout);

        // Verify hash
        const hash = StorageManager.hash(payload);
        const entry = this.pieceManager.getPieceEntry(torrentId, pieceIndex);
        if (entry && entry.hash && hash !== entry.hash) {
          console.error(`[Peer ${this.peerId}] Hash mismatch for piece ${pieceIndex}`);
          req.reject(new Error(`Hash mismatch for piece ${pieceIndex}`));
          break;
        }

        // Save to disk
        const written = this.storageManager.writePiece(torrentId, pieceIndex, payload);
        if (!written) {
          req.reject(new Error(`Failed to write piece ${pieceIndex} to disk`));
          break;
        }

        // Mark verified
        this.pieceManager.markVerified(torrentId, pieceIndex);
        console.log(`[Peer ${this.peerId}] Verified and saved piece ${pieceIndex} from ${this.remotePeerId}`);
        resolvePiece(req, payload);
        break;
      }

      case MessageType.PIECE_ERROR: {
        const req = this.pendingRequests.get(pieceIndex);
        if (req) {
          this.pendingRequests.delete(pieceIndex);
          if (req.reqTimeout) clearTimeout(req.reqTimeout);
          req.reject(new Error(header.error || 'Piece error'));
        }
        this.pieceManager.markFailed(torrentId, pieceIndex);
        break;
      }

      case MessageType.BITFIELD: {
        console.log(`[Peer ${this.peerId}] Received BITFIELD from ${this.remotePeerId}`);
        break;
      }

      case MessageType.KEEP_ALIVE: {
        this.send(MessageType.KEEP_ALIVE, null);
        break;
      }

      default:
        console.warn(`[Peer ${this.peerId}] Unknown message type: ${type}`);
    }
  }

  disconnect() {
    if (this.socket) {
      this.socket.destroy();
      this.socket = null;
      this.connected = false;
    }
  }
}

function resolvePiece(req, payload) {
  if (req && !req.resolved) {
    req.resolved = true;
    req.resolve(payload);
  }
}

module.exports = { TCPClient };
