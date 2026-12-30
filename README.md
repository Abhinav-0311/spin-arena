# Spin Arena — Slop Studios

Zero-install 3D browser spinning-top battle arena featuring **10 original tops**, **4 selectable 3D arenas**, **Solo vs AI** (1v1 & 4P FFA), and **server-authoritative Online PvP** private rooms.

## Local Development

```bash
npm ci
npm run server   # starts static frontend + authoritative WebSocket server on http://127.0.0.1:3001
```

Run tests & build the static Cloudflare Pages bundle:

```bash
npm test
npm run build    # outputs dist/ (frontend, shared/, Three.js vendor/addons only — never server/)
```

## Production Hosting ($0 Free Stack — Same as Moto)

- **Frontend (Cloudflare Pages):**
  - Branch: `main`
  - Build command: `npm run build`
  - Output directory: `dist`
  - Environment variable: `SPIN_ARENA_BACKEND_URL=https://<your-render-service>.onrender.com`
  - Emits `dist/net-config.js` (`Cache-Control: no-store`) with `apiBase` & `wsUrl`.
- **Backend (Render Free Node WebSocket):**
  - Blueprint: [`render.yaml`](./render.yaml) (`plan: free`, `region: singapore`, Node `24`)
  - Health endpoint: `GET /api/health`
  - Zero runtime dependencies (built-in `node:http` + RFC 6455 `server/wsServer.js`).
  - Render Free sleeps after 15 min idle. The client pings `/api/health` on entry and shows **Waking server...** with bounded retries and a working **Back to Solo** fallback.

## Assets & Provenance

See [`public/assets/ATTRIBUTIONS.md`](./public/assets/ATTRIBUTIONS.md).
