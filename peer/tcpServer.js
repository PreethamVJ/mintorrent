'use strict';

const net = require('net');
const { frameMessage, parseStream, MessageType } = require('./protocol');
const { StorageManager } = require('./storageManager');

/**
 * TCPServer - listens for incoming connections from other peers.
 * Handles HANDSHAKE, BITFIELD, REQUEST_PIECE, KEEP_ALIVE.
 * Serves piece data directly from local disk over TCP.
 */
class TCPServer {
  constructor(peerId, tcpPort, storageManager, pieceManager, onPeerConnected, onPeerDisconnected) {
    this.peerId = peerId;
    this.tcpPort = tcpPort;
    this.storageManager = storageManager;
    this.pieceManager = pieceManager;
    this.onPeerConnected = onPeerConnected;
    this.onPeerDisconnected = onPeerDisconnected;

    this.server = null;
    this.connections = new Map();
  }

  start() {
    return new Promise((resolve, reject) => {
      this.server = net.createServer((socket) => {
        this._handleConnection(socket);
      });
      this.server.listen(this.tcpPort, () => {
        const actualPort = this.server.address().port;
        this.tcpPort = actualPort;
        console.log(`[Peer ${this.peerId}] TCP server listening on port ${actualPort}`);
        resolve(actualPort);
      });
      this.server.on('error', (err) => {
        console.error(`[Peer ${this.peerId}] TCP server error:`, err.message);
        reject(err);
      });
    });
  }

  stop() {
    return new Promise((resolve) => {
      if (this.server) {
        this.server.close(() => {
          for (const [socket] of this.connections.entries()) {
            socket.destroy();
          }
          this.connections.clear();
          resolve();
        });
      } else {
        resolve();
      }
    });
  }

  _handleConnection(socket) {
    const remote = `${socket.remoteAddress}:${socket.remotePort}`;
    console.log(`[Peer ${this.peerId}] Incoming TCP connection from ${remote}`);

    let buffer = Buffer.alloc(0);
    let connectedPeerId = null;

    socket.setTimeout(60000);
    socket.on('timeout', () => {
      console.log(`[Peer ${this.peerId}] Socket timeout from ${remote}`);
      socket.destroy();
    });

    socket.on('data', (data) => {
      buffer = Buffer.concat([buffer, data]);
      const { messages, remaining } = parseStream(buffer);
      buffer = remaining;
      for (const { header, payload } of messages) {
        this._handleMessage(socket, header, payload);
      }
    });

    socket.on('close', () => {
      const conn = this.connections.get(socket);
      const connectedPeerId = conn ? conn.peerId : null;
      console.log(`[Peer ${this.peerId}] Connection closed from ${remote}`);
      if (connectedPeerId) {
        this.connections.delete(socket);
        if (this.onPeerDisconnected) {
          this.onPeerDisconnected(connectedPeerId);
        }
      }
    });

    socket.on('error', (err) => {
      console.error(`[Peer ${this.peerId}] Socket error from ${remote}:`, err.message);
      socket.destroy();
    });

    this.connections.set(socket, { buffer, peerId: connectedPeerId });
  }

  _handleMessage(socket, header, payload) {
    const { type } = header;
    const senderPeerId = header.peerId;

    switch (type) {
      case MessageType.HANDSHAKE: {
        const connectedPeerId = senderPeerId || `unknown-${socket.remoteAddress}:${socket.remotePort}`;
        const conn = this.connections.get(socket);
        if (conn) conn.peerId = connectedPeerId;

        socket.write(
          frameMessage(MessageType.HANDSHAKE, null, {
            peerId: this.peerId,
          })
        );
        console.log(`[Peer ${this.peerId}] Handshake with ${connectedPeerId}`);
        if (this.onPeerConnected) {
          this.onPeerConnected(connectedPeerId, socket);
        }
        break;
      }

      case MessageType.REQUEST_PIECE: {
        const { torrentId, pieceIndex } = header;
        const entry = this.pieceManager.getPieceEntry(torrentId, pieceIndex);
        if (!entry || entry.state !== 'VERIFIED') {
          socket.write(
            frameMessage(MessageType.PIECE_ERROR, null, {
              peerId: this.peerId,
              torrentId,
              pieceIndex,
              error: 'Piece not available or not verified',
            })
          );
          return;
        }

        const data = this.storageManager.readPiece(torrentId, pieceIndex);
        if (!data) {
          socket.write(
            frameMessage(MessageType.PIECE_ERROR, null, {
              peerId: this.peerId,
              torrentId,
              pieceIndex,
              error: 'Piece file not found on disk',
            })
          );
          return;
        }

        const hash = require('./storageManager').StorageManager.hash(data);
        if (hash !== entry.hash) {
          socket.write(
            frameMessage(MessageType.PIECE_ERROR, null, {
              peerId: this.peerId,
              torrentId,
              pieceIndex,
              error: 'Hash mismatch on disk',
            })
          );
          return;
        }

        socket.write(
          frameMessage(MessageType.PIECE_DATA, data, {
            peerId: this.peerId,
            torrentId,
            pieceIndex,
          })
        );
        console.log(`[Peer ${this.peerId}] Served piece ${pieceIndex} of ${torrentId} to ${senderPeerId}`);
        break;
      }

      case MessageType.BITFIELD: {
        console.log(`[Peer ${this.peerId}] Received BITFIELD from ${senderPeerId}`);
        break;
      }

      case MessageType.KEEP_ALIVE: {
        socket.write(
          frameMessage(MessageType.KEEP_ALIVE, null, { peerId: this.peerId })
        );
        break;
      }

      default:
        console.warn(`[Peer ${this.peerId}] Unknown message type: ${type}`);
    }
  }

  send(socket, type, payload, meta = {}) {
    if (!socket || socket.destroyed) return false;
    socket.write(frameMessage(type, payload, { peerId: this.peerId, ...meta }));
    return true;
  }

  getConnectedPeers() {
    return Array.from(this.connections.entries())
      .filter(([, conn]) => conn.peerId)
      .map(([, conn]) => conn.peerId);
  }
}

module.exports = { TCPServer };