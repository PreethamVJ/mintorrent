# MiniTorrent — Peer-to-Peer File Distribution System

A simple, interview-friendly P2P file-sharing system built with **Node.js, Express, Socket.io** (server/tracker) and **React + Vite** (frontend). Files are split into SHA-256-hashed pieces, distributed peer-to-peer, and support resumable downloads with integrity verification.

## Features

| Feature | Description |
|---------|-------------|
| 📦 File seeding | Upload a file → split into 256 KB pieces, each hashed with SHA-256, tracked by the server |
| ⬇️ P2P piece download | Peers request pieces from connected holders; tracker verifies each hash before saving |
| 🔁 Resumable downloads | Piece-level state persisted to disk; interrupted transfers resume where they left off |
| ✅ Integrity checks | Every transferred piece re-hashed and compared to the original; mismatches rejected |
| 🛡️ Peer failure recovery | Peers go online/offline via Socket.io; downloads only from connected holders |
| 📊 Live UI | Browse torrents, seed files, piece grid (missing/downloading/verified), progress bar, log |

## Tech stack

- **Server:** Node.js, Express, Socket.io, Multer, UUID, crypto (built-in)
- **Client:** React 18, Vite, Socket.io-client, vanilla CSS
- **No external database** — metadata in JSON file; piece files on disk

## Project structure

```
mintorrent/
├── server/
│   ├── index.js          # Tracker: REST API + Socket.io hub + piece storage
│   └── package.json
├── client/
│   ├── index.html
│   ├── vite.config.js
│   ├── package.json
│   └── src/
│       ├── App.jsx          # 3-view router: Browse / Seed / Download
│       ├── main.jsx
│       ├── index.css
│       ├── services/api.js  # REST + Socket.io client
│       └── components/
│           ├── Navbar.jsx
│           ├── Home.jsx     # Browse available torrents
│           ├── Create.jsx   # Seed a new file
│           └── Download.jsx # Download/resume with piece grid
├── .gitignore
└── README.md
```

## How it works

### 1. Seeding (Create)
A peer uploads a file. The server splits it into 256 KB pieces, computes a SHA-256 hash per piece, writes each piece to `server/storage/<peerId>/<torrentId>/piece_<index>.bin`, records torrent metadata in `server/data/torrents.json`, and marks the seeding peer online.

### 2. Downloading
A peer selects a torrent and clicks **Download** on a missing piece:
1. Client finds a connected holder that has the piece
2. Calls `POST /api/torrents/:id/pieces/:index/request` with `from` (holder) and `to` (requester)
3. Server reads the holder's piece, re-hashes it, compares to stored hash
4. If hash matches → piece saved to requester and announced via Socket.io
5. If hash mismatches → transfer rejected (integrity check)

### 3. Resume
On reconnect/refresh, `GET /api/torrents/:id/peer-status?peerId=...` returns pieces the peer already has. Download resumes from missing pieces only.

## API reference

Base URL: `http://localhost:5000/api`

| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/torrents` | List all torrents (name, size, piece count, seeders) |
| `GET` | `/torrents/:id` | Full torrent metadata + per-peer piece info |
| `POST` | `/torrents` | Seed a file (`multipart/form-data`: `file`, `peerId`) |
| `GET` | `/torrents/:id/peer-status?peerId=x` | Pieces a peer already has (used for resume) |
| `POST` | `/torrents/:id/pieces/:index/request` | Request a piece from a holder (`{from, to}`) |
| `GET` | `/peers` | Overview of all peers and their torrents |

Socket.io events (room `torrent:<id>`):
- `peer:join` — announce a peer joined a torrent with its pieces
- `peer:joined` — broadcast when a new peer joins
- `peer:announce_piece` — broadcast when a peer verifies a new piece
- `peer:leave` / `disconnect` — mark a peer offline

## Running locally

### 1. Start the server
```bash
cd server
npm install          # express, cors, multer, socket.io, uuid
node index.js        # http://localhost:5000
```

### 2. Start the client
```bash
cd client
npm install          # react, react-dom, socket.io-client, vite
npm run dev          # http://localhost:3000
```

### 3. Demo flow (interview talking points)
1. Open the client in two browser tabs → two peers
2. **Tab A:** Seed a file (image/PDF). Note the Torrent ID.
3. **Tab B:** Enter the same Torrent ID on the Download page.
4. Click **Download** on individual pieces. Watch them turn green (verified) and the progress bar grow.
5. Refresh Tab B → progress is preserved (resume).
6. Stop/refresh Tab A → Tab B can no longer download pieces held only by A (peer failure recovery).

## Design decisions (kept simple for an interview)

- **Central tracker, not full DHT:** A single Node server coordinates peers and holds the piece index. Easy to read while still demonstrating P2P piece exchange.
- **Piece files on disk:** Each peer's pieces stored in `server/storage/<peerId>/<torrentId>/`. In production these live on each peer's machine.
- **SHA-256 per piece:** Guarantees the reconstructed file is byte-identical to the original (integrity checks).
- **No build step on the server:** Plain Node/Express — runs with `node index.js`.
- **Vanilla CSS:** No UI framework, minimal interface, fewer dependencies to explain.

## Future improvements (if you have more time)

- True peer-to-peer transfer (WebRTC) instead of server-mediated piece copy
- Piece selection strategy (rarest-first) instead of sequential
- Persistent peer state across server restarts
- File reassembly/download button on the client
- Authentication and peer identity (public keys)
- Upload progress bars and retry/backoff for failed pieces

## License

MIT — free to use for learning and interviews.
