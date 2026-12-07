'use strict';

const { TCPClient } = require('./tcpClient');
const { PieceState } = require('./pieceManager');

/**
 * DownloadManager - orchestrates downloading pieces from remote peers.
 */
class DownloadManager {
  constructor(peerId, storageManager, pieceManager, trackerClient) {
    this.peerId = peerId;
    this.storageManager = storageManager;
    this.pieceManager = pieceManager;
    this.trackerClient = trackerClient;

    this.tcpClients = new Map();

    this.maxSimultaneousDownloads = 4;
    this.maxRetriesPerPiece = 3;
    this.requestTimeout = 30000;
  }

  setLimits(maxSimultaneousDownloads, maxRetriesPerPiece, requestTimeout) {
    this.maxSimultaneousDownloads = maxSimultaneousDownloads;
    this.maxRetriesPerPiece = maxRetriesPerPiece;
    this.requestTimeout = requestTimeout;
  }

  async downloadTorrent(torrentId, peers, onProgress) {
    const missing = this.pieceManager.getMissingPieces(torrentId);
    if (missing.length === 0) {
      if (onProgress) onProgress({ torrentId, progress: 100, complete: true });
      return { ok: true, message: 'All pieces already verified' };
    }

    console.log(`[Peer ${this.peerId}] Downloading ${missing.length} missing pieces for ${torrentId}`);

    const queue = [...missing];
    const total = this.pieceManager.getVerifiedCount(torrentId) + missing.length;
    const concurrency = Math.min(this.maxSimultaneousDownloads, queue.length);

    const workers = [];
    for (let i = 0; i < concurrency; i++) {
      workers.push(this._downloadWorker(torrentId, queue, peers, onProgress));
    }

    await Promise.all(workers);

    const verifiedCount = this.pieceManager.getVerifiedCount(torrentId);
    const progress = Math.round((verifiedCount / total) * 100);
    const complete = verifiedCount >= total;

    if (onProgress) {
      onProgress({ torrentId, progress, complete, verifiedCount, pieceCount: total });
    }

    return { ok: true, complete, verifiedCount, pieceCount: total, progress };
  }

  async _downloadWorker(torrentId, queue, peers, onProgress) {
    while (queue.length > 0) {
      const pieceIndex = queue.shift();
      const entry = this.pieceManager.getPieceEntry(torrentId, pieceIndex);
      if (entry && entry.state === 'VERIFIED') continue;

      this.pieceManager.markRequested(torrentId, pieceIndex);

      const targetPeer = await this._findPeerForPiece(torrentId, pieceIndex, peers);
      if (!targetPeer) {
        queue.push(pieceIndex);
        this.pieceManager.setState(torrentId, pieceIndex, 'MISSING', { requestedAt: null });
        await new Promise((r) => setTimeout(r, 2000));
        continue;
      }

      const { peerId: targetPeerId, ip, tcpPort } = targetPeer;

      try {
        const data = await this._downloadPieceFromPeer(
          torrentId,
          pieceIndex,
          targetPeerId,
          ip,
          tcpPort
        );
        const written = this.storageManager.writePiece(torrentId, pieceIndex, data);
        if (!written) throw new Error('Failed to write to disk');

        const hash = require('./storageManager').StorageManager.hash(data);
        const pieceEntry = this.pieceManager.getPieceEntry(torrentId, pieceIndex);
        if (pieceEntry && pieceEntry.hash && hash !== pieceEntry.hash) {
          throw new Error('Hash mismatch');
        }

        this.pieceManager.markVerified(torrentId, pieceIndex);

        if (onProgress) {
          const verifiedCount = this.pieceManager.getVerifiedCount(torrentId);
          const pieceCount = this.pieceManager.getAllPieces(torrentId).length;
          onProgress({
            torrentId,
            progress: Math.round((verifiedCount / pieceCount) * 100),
            complete: verifiedCount >= pieceCount,
            verifiedCount,
            pieceCount,
            justDownloaded: pieceIndex,
          });
        }

        if (this.trackerClient) {
          await this.trackerClient.announcePieces(torrentId, [pieceIndex]);
        }
      } catch (err) {
        console.error(`[Peer ${this.peerId}] Failed to download piece ${pieceIndex} from ${targetPeerId}:`, err.message);
        this.pieceManager.markFailed(torrentId, pieceIndex);

        const failEntry = this.pieceManager.getPieceEntry(torrentId, pieceIndex);
        if (failEntry && (failEntry.failCount || 0) < this.maxRetriesPerPiece) {
          queue.push(pieceIndex);
        }
      }
    }
  }

  async _findPeerForPiece(torrentId, pieceIndex, peers) {
    const peerIds = Object.keys(peers);
    for (let i = peerIds.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [peerIds[i], peerIds[j]] = [peerIds[j], peerIds[i]];
    }

    for (const peerId of peerIds) {
      if (peerId === this.peerId) continue;
      const peerInfo = peers[peerId];
      if (peerInfo) {
        return { peerId, ip: peerInfo.ip, tcpPort: peerInfo.tcpPort };
      }
    }
    return null;
  }

  async _downloadPieceFromPeer(torrentId, pieceIndex, peerId, ip, tcpPort) {
    let client = null;
    for (const [c, info] of this.tcpClients.entries()) {
      if (info.peerId === peerId && info.connected) {
        client = c;
        break;
      }
    }

    if (!client) {
      client = new TCPClient(this.peerId, this.storageManager, this.pieceManager);
      await client.connect(ip, tcpPort);
      this.tcpClients.set(client, { peerId, ip, tcpPort, connected: true });
    }

    const data = await client.requestPiece(torrentId, pieceIndex);
    return data;
  }

  getStatus(torrentId, pieceCount) {
    const verified = this.pieceManager.getVerifiedCount(torrentId);
    const missing = this.pieceManager.getMissingPieces(torrentId).length;
    return {
      torrentId,
      verified,
      missing,
      progress: pieceCount > 0 ? Math.round((verified / pieceCount) * 100) : 0,
      complete: verified >= pieceCount,
    };
  }

  closeAll() {
    for (const [client] of this.tcpClients.entries()) {
      client.disconnect();
    }
    this.tcpClients.clear();
  }
}

module.exports = { DownloadManager };