'use strict';

const HEADER_LENGTH = 4; // 4-byte big-endian length prefix for the JSON header

/**
 * Message types for the MiniTorrent TCP protocol.
 */
const MessageType = {
  HANDSHAKE: 'HANDSHAKE',
  KEEP_ALIVE: 'KEEP_ALIVE',
  BITFIELD: 'BITFIELD',
  REQUEST_PIECE: 'REQUEST_PIECE',
  PIECE_DATA: 'PIECE_DATA',
  PIECE_ERROR: 'PIECE_ERROR',
  HAVE_PIECE: 'HAVE_PIECE',
};

module.exports = { MessageType, HEADER_LENGTH };

/**
 * Frame a message for TCP transport.
 * Format: [4-byte headerLength][JSON header bytes][binary payload bytes]
 * Header JSON: { type, peerId, torrentId, pieceIndex, payloadLength, ... }
 * Returns a single Buffer ready to write to a socket.
 */
function frameMessage(type, payload, meta = {}) {
  const header = {
    type,
    peerId: meta.peerId || '',
    torrentId: meta.torrentId || '',
    pieceIndex: meta.pieceIndex !== undefined ? meta.pieceIndex : -1,
    payloadLength: payload ? payload.length : 0,
    ...meta,
  };
  const headerBuffer = Buffer.from(JSON.stringify(header), 'utf8');
  const lengthBuffer = Buffer.alloc(HEADER_LENGTH);
  lengthBuffer.writeUInt32BE(headerBuffer.length, 0);

  const chunks = [lengthBuffer, headerBuffer];
  if (payload && payload.length > 0) {
    chunks.push(payload);
  }
  return Buffer.concat(chunks);
}

/**
 * Parse a stream buffer and extract complete messages.
 * Returns { messages: Array<{header, payload}>, remaining: Buffer }.
 * Call this repeatedly as data arrives on the socket.
 */
function parseStream(buffer) {
  const messages = [];
  let offset = 0;

  while (offset + HEADER_LENGTH <= buffer.length) {
    const headerLength = buffer.readUInt32BE(offset);
    if (headerLength === 0 || headerLength > 10 * 1024 * 1024) {
      // Invalid header length - skip this byte and resync
      offset += 1;
      continue;
    }

    const headerEnd = offset + HEADER_LENGTH + headerLength;
    if (buffer.length < headerEnd) {
      // Incomplete header - wait for more data
      break;
    }

    const headerBuffer = buffer.slice(offset + HEADER_LENGTH, headerEnd);
    let header;
    try {
      header = JSON.parse(headerBuffer.toString('utf8'));
    } catch (e) {
      offset = headerEnd;
      continue;
    }

    const payloadLength = header.payloadLength || 0;
    const payloadEnd = headerEnd + payloadLength;
    if (buffer.length < payloadEnd) {
      // Incomplete payload - wait for more data
      break;
    }

    const payload = buffer.slice(headerEnd, payloadEnd);
    messages.push({ header, payload });
    offset = payloadEnd;
  }

  const remaining = buffer.slice(offset);
  return { messages, remaining };
}

module.exports.frameMessage = frameMessage;
module.exports.parseStream = parseStream;
