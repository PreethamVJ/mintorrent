# MiniTorrent — Genuine P2P File Sharing System

A real peer-to-peer file-sharing system built with **Node.js** and **React**. Files are split into SHA-256-hashed pieces and transferred **directly between peers over TCP sockets** — the central tracker only handles coordination, never file data.

## Architecture

Three components, separate roles:

| Component | Responsibility | Never does |
|-----------|---------------|------------|
| **Tracker** | Peer registration, torrent metadata, piece availability discovery | Store or transfer file pieces |
| **Peer** | TCP server + TCP client, piece storage, download management | Rely on tracker for file data |
| **Frontend (React)** | UI to browse, seed, download, reconstruct files | Handle any file data |

### Data flow (the key distinction):

1. **Discovery** (metadata only): Peer asks tracker via HTTP/Socket.io → Tracker returns peer IP:TCP port
2. **Transfer** (file data only): Peer A connects directly to Peer B via `net.createConnection()` → Piece bytes flow over TCP socket

**The tracker never sees, stores, or relays any file data.**

## Project Structure

```
mintorrent/
├── tracker/              # Central tracker (coordination only)
│   ├── server.js         # Express API + Socket.io hub
│   ├── peerRegistry.js   # Online peers and their IP:TCP port
│   └── torrentRegistry.js# Torrent metadata + piece availability
├── peer/                 # Independent peer node (TCP P2P)
│   ├── index.js          # Entry point: Express + Socket.io + TCP server
│   ├── tcpServer.js      # Listens for incoming peer connections
│   ├── tcpClient.js      # Connects to remote peers to request pieces
│   ├── protocol.js       # Length-prefixed TCP message framing
│   ├── storageManager.js # Read/write piece files to disk
│   ├── pieceManager.js   # Track piece states (MISSING, VERIFIED, etc.)
│   ├── downloadManager.js# Orchestrate multi-peer piece downloads
│   ├── torrentManager.js # Seed files, load torrents, reconstruct files
│   ├── peerManager.js    # Track known peers
│   └── trackerClient.js  # Socket.io client to tracker
├── client/               # React + Vite frontend
│   ├── src/
│   │   ├── App.jsx       # 3-view router
│   │   ├── pages/
│   │   │   ├── BrowsePage.jsx   # Available torrents
│   │   │   ├── SeedPage.jsx     # Seed a new file
│   │   │   └── DownloadPage.jsx # Download, resume, reconstruct
│   │   ├── components/
│   │   │   └── Navbar.jsx
│   │   └── services/api.js      # HTTP client to local peer
│   └── package.json
└── README.md
```

## TCP Message Protocol

Length-prefixed framing: `[4-byte header length][JSON header][binary payload]`

Message types:
- `HANDSHAKE` — Identify peer on connection
- `BITFIELD` — Announce which pieces you have
- `REQUEST_PIECE` — Request a specific piece
- `PIECE_DATA` — Send piece binary data
- `PIECE_ERROR` — Report error (piece not available, hash mismatch)
## How to Run

### 1. Start the tracker
```bash
cd tracker
npm install
node server.js
# Runs on http://localhost:5000
```

### 2. Start Peer A (seeder)
```bash
cd peer
npm install
PEER_ID=peerA PEER_TCP_PORT=4000 PEER_HTTP_PORT=3000 node index.js
# HTTP/Socket.io on :3000, TCP on :4000
```

### 3. Start Peer B (downloader)
```bash
cd peer
npm install
PEER_ID=peerB PEER_TCP_PORT=4001 PEER_HTTP_PORT=3001 node index.js
# HTTP/Socket.io on :3001, TCP on :4001
```

### 4. Open the frontend
```bash
cd client
npm install
npm run dev
# Opens at http://localhost:5173
```

### 5. Demo flow
1. **Peer A**: Seed a file via `/api/torrents/seed` (absolute file path + name)
2. **Peer B**: Browse torrents → see Peer A's file → click Download
3. **Peer B**: Pieces download directly from Peer A via TCP, each SHA-256 verified
4. **Peer B**: Reconstruct the complete file when all pieces are verified
5. **Restart Peer B**: Download state persists — resume from missing pieces only

## Core Features

- ✅ **Genuine P2P** — File bytes travel directly over TCP between peers
- ✅ **Tracker coordination only** — No file data through the tracker
- ✅ **Piece-level SHA-256 integrity** — Every piece verified before saving
- ✅ **Resumable downloads** — Piece state persisted to disk; resume after restart
- ✅ **Peer failure recovery** — Retry from another peer if one disconnects
- ✅ **File reconstruction** — Reassemble verified pieces into original file
- ✅ **Concurrent transfers** — Multiple pieces download simultaneously

## API Reference (Peer HTTP)

Base: `http://localhost:<PEER_HTTP_PORT>/api`

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/peer/info` | This peer's ID, IP, TCP port |
| `GET` | `/torrents` | List torrents (local + tracker discovery) |
| `GET` | `/torrents/:id` | Torrent details + piece states |
| `POST` | `/torrents/seed` | Seed a file (`{filePath, fileName}`) |
| `POST` | `/torrents/:id/load` | Load torrent for resume |
| `POST` | `/torrents/:id/download` | Start/resume download |
| `POST` | `/torrents/:id/reconstruct` | Reconstruct completed file |
| `GET` | `/peers` | Connected peers |

## Design Decisions (for interview discussion)

- **Separate processes**: Tracker and each peer run as independent Node.js processes — demonstrates real distributed architecture
- **TCP sockets**: Native `net` module for direct peer-to-peer transfer, no HTTP proxying of file data
- **Length-prefixed framing**: Handles partial/multiple TCP messages correctly
- **No external database**: JSON file storage for simplicity
- **Piece states**: MISSING → REQUESTED → DOWNLOADING → VERIFIED → FAILED

## Limitations (honest interview talking points)

- **NAT/firewall**: Peers need reachable TCP ports (works on localhost/same network)
- **Single tracker**: Central point for discovery (could be made distributed later)
- **Simple download strategy**: Sequential download (could add rarest-first)

## License

MIT — free to use for learning and interviews.
