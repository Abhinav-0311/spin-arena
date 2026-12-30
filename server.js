import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { attachWebSocketServer } from './server/wsServer.js';
import { RoomManager, normalizeRoomCode } from './server/RoomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PUBLIC_DIR = path.join(__dirname, 'public');
const SHARED_DIR = path.join(__dirname, 'shared');
const VENDOR_DIR = path.join(__dirname, 'node_modules', 'three', 'build');
const ADDONS_DIR = path.join(__dirname, 'node_modules', 'three', 'examples', 'jsm');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.glb': 'model/gltf-binary',
  '.gltf': 'model/gltf+json',
  '.wasm': 'application/wasm',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
};

const COMPRESSIBLE = new Set(['.html', '.css', '.js', '.mjs', '.json', '.svg', '.glb', '.gltf']);
const gzipCache = new Map();

function safeResolve(baseDir, relPath) {
  const clean = path.normalize(relPath).replace(/^(\.\.(\/|\\|$))+/, '');
  const full = path.join(baseDir, clean);
  if (!full.startsWith(baseDir)) return null;
  return full;
}

export function createAppServer({
  maxRooms = Number(process.env.MAX_ROOMS) || 40,
  maxConnPerIp = Number(process.env.MAX_CONN_PER_IP) || 12,
  idleMs = Number(process.env.LOBBY_IDLE_MS) || 900000,
  maxWsMsgPerSec = Number(process.env.MAX_WS_MSG_PER_SEC) || 60,
  maxCreatesPerMin = Number(process.env.MAX_CREATES_PER_MIN) || 10,
  reconnectGraceMs = Number(process.env.RECONNECT_GRACE_MS) || 15000,
  allowedOrigins = process.env.ALLOWED_ORIGINS ?? '*',
} = {}) {
  const origins = String(allowedOrigins)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  const startedAt = Date.now();
  const roomManager = new RoomManager({ maxRooms, idleMs, reconnectGraceMs });
  roomManager.startCleanup();

  const connByIp = new Map();
  const createsByIp = new Map();
  const sessions = new Set();

  function setCorsHeaders(req, res) {
    const reqOrigin = req.headers.origin;
    if (origins.includes('*')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
    } else if (reqOrigin && origins.includes(reqOrigin)) {
      res.setHeader('Access-Control-Allow-Origin', reqOrigin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  }

  function allowRoomCreate(ip) {
    const now = Date.now();
    const recent = (createsByIp.get(ip) || []).filter((t) => now - t < 60000);
    if (recent.length >= maxCreatesPerMin) {
      createsByIp.set(ip, recent);
      return false;
    }
    recent.push(now);
    createsByIp.set(ip, recent);
    return true;
  }

  const pingTimer = setInterval(() => {
    for (const ws of sessions) {
      if (ws.isAlive === false) {
        ws.close(1001);
        continue;
      }
      ws.isAlive = false;
      ws.ping?.();
    }
  }, 25000);
  pingTimer.unref?.();

  const httpServer = http.createServer((req, res) => {
    const url = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);

    if (req.method === 'OPTIONS' && url.pathname.startsWith('/api/')) {
      setCorsHeaders(req, res);
      res.writeHead(204);
      res.end();
      return;
    }

    if (url.pathname === '/api/health') {
      setCorsHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(
        JSON.stringify({
          ok: true,
          game: 'spin-arena',
          online: true,
          rooms: roomManager.rooms.size,
          maxRooms,
          connections: sessions.size,
          uptimeSec: Math.floor((Date.now() - startedAt) / 1000),
        })
      );
      return;
    }

    if (url.pathname === '/api/rooms') {
      setCorsHeaders(req, res);
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify({ rooms: roomManager.listPublicRooms() }));
      return;
    }

    if (url.pathname === '/net-config.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
      res.end('window.SPIN_ARENA_NET = { apiBase: "", wsUrl: "" };\n');
      return;
    }

    let decoded;
    try {
      decoded = decodeURIComponent(url.pathname);
    } catch {
      res.writeHead(400);
      res.end('Bad Request');
      return;
    }

    let targetPath;
    if (decoded.startsWith('/addons/')) {
      targetPath = safeResolve(ADDONS_DIR, decoded.slice('/addons/'.length));
    } else if (decoded.startsWith('/vendor/')) {
      targetPath = safeResolve(VENDOR_DIR, decoded.slice('/vendor/'.length));
    } else if (decoded.startsWith('/shared/')) {
      targetPath = safeResolve(SHARED_DIR, decoded.slice('/shared/'.length));
    } else {
      const cleanPath = decoded === '/' ? 'index.html' : decoded.slice(1);
      targetPath = safeResolve(PUBLIC_DIR, cleanPath);
    }

    if (!targetPath || !fs.existsSync(targetPath) || fs.statSync(targetPath).isDirectory()) {
      res.writeHead(404, { 'Content-Type': 'text/plain' });
      res.end('Not found');
      return;
    }

    const stat = fs.statSync(targetPath);
    const ext = path.extname(targetPath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const isMedia = ext === '.glb' || ext === '.mp3' || ext === '.png' || ext === '.jpg' || ext === '.webp';
    const cacheControl = isMedia ? 'public, max-age=86400' : 'no-cache';

    const acceptGzip = /\bgzip\b/i.test(String(req.headers['accept-encoding'] || ''));
    if (acceptGzip && COMPRESSIBLE.has(ext) && stat.size > 1024) {
      const cacheKey = `${targetPath}|${stat.mtimeMs}|${stat.size}`;
      let gz = gzipCache.get(cacheKey);
      if (!gz) {
        gz = zlib.gzipSync(fs.readFileSync(targetPath), { level: 6 });
        if (gzipCache.size > 64) gzipCache.clear();
        gzipCache.set(cacheKey, gz);
      }
      res.writeHead(200, {
        'Content-Type': contentType,
        'Content-Encoding': 'gzip',
        'Content-Length': gz.length,
        Vary: 'Accept-Encoding',
        'Cache-Control': cacheControl,
      });
      res.end(gz);
      return;
    }

    res.writeHead(200, {
      'Content-Type': contentType,
      'Content-Length': stat.size,
      'Cache-Control': cacheControl,
    });
    fs.createReadStream(targetPath).pipe(res);
  });

  attachWebSocketServer(httpServer, (ws, req) => {
    const ip = req.headers['x-forwarded-for']?.split(',')[0]?.trim() || req.socket.remoteAddress || 'unknown';
    const currentCount = connByIp.get(ip) || 0;
    if (currentCount >= maxConnPerIp) {
      ws.sendJSON({ type: 'error', code: 'RATE_LIMITED', message: 'Too many connections from this network.' });
      ws.close(1008);
      return;
    }
    connByIp.set(ip, currentCount + 1);
    ws.isAlive = true;
    sessions.add(ws);

    let playerId = `p_${crypto.randomBytes(6).toString('hex')}`;
    let currentRoomCode = null;
    let msgWindowStart = Date.now();
    let msgCount = 0;

    ws.sendJSON({ type: 'welcome', playerId });

    ws.on('message', (raw) => {
      const now = Date.now();
      if (now - msgWindowStart > 1000) {
        msgWindowStart = now;
        msgCount = 0;
      }
      msgCount++;
      if (msgCount > maxWsMsgPerSec) return;

      let msg;
      try {
        msg = JSON.parse(raw);
      } catch {
        return;
      }
      if (!msg || typeof msg.type !== 'string') return;

      if (msg.type === 'ping') {
        ws.isAlive = true;
        ws.sendJSON({ type: 'pong', t: Number(msg.t) || now, s: now });
        return;
      }

      if (msg.type === 'create_room') {
        if (!allowRoomCreate(ip)) {
          ws.sendJSON({ type: 'error', code: 'RATE_LIMITED', message: 'Too many rooms created. Wait a moment.' });
          return;
        }
        if (currentRoomCode) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId, { explicit: true });
          currentRoomCode = null;
        }
        const room = roomManager.createRoom({
          hostId: playerId,
          mode: msg.mode,
          arenaId: msg.arenaId,
          fillBots: Boolean(msg.fillBots),
          isPublic: Boolean(msg.isPublic),
        });
        if (!room) {
          ws.sendJSON({ type: 'error', code: 'SERVER_FULL', message: 'Server room capacity reached.' });
          return;
        }
        const joined = room.addPlayer({ id: playerId, name: msg.name, bladeId: msg.bladeId, ws });
        currentRoomCode = room.code;
        ws.sendJSON({
          type: 'room_joined',
          playerId,
          token: joined.token,
          room: room.getLobbyPayload(),
        });
        return;
      }

      if (msg.type === 'join_room') {
        const cleanCode = normalizeRoomCode(msg.code);
        if (!/^[A-Z0-9]{4,5}$/.test(cleanCode)) {
          ws.sendJSON({ type: 'error', code: 'INVALID_CODE', message: 'Enter a valid 5-character room code.' });
          return;
        }
        const room = roomManager.getRoom(cleanCode);
        if (!room) {
          ws.sendJSON({ type: 'error', code: 'ROOM_NOT_FOUND', message: `Room #${cleanCode} not found or expired.` });
          return;
        }
        if (currentRoomCode && currentRoomCode !== room.code) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId, { explicit: true });
        }
        const joined = room.addPlayer({ id: playerId, name: msg.name, bladeId: msg.bladeId, ws });
        if (!joined.ok) {
          ws.sendJSON({ type: 'error', code: joined.code, message: joined.message });
          return;
        }
        currentRoomCode = room.code;
        ws.sendJSON({
          type: 'room_joined',
          playerId,
          token: joined.token,
          room: room.getLobbyPayload(),
        });
        return;
      }

      if (msg.type === 'reconnect_room') {
        const cleanCode = normalizeRoomCode(msg.code);
        const room = roomManager.getRoom(cleanCode);
        if (!room) {
          ws.sendJSON({ type: 'error', code: 'ROOM_NOT_FOUND', message: 'Room expired.' });
          return;
        }
        const res = room.reconnectPlayer(msg.token, ws);
        if (!res.ok) {
          ws.sendJSON({ type: 'error', code: res.code, message: res.message });
          return;
        }
        playerId = res.playerId;
        currentRoomCode = room.code;
        ws.sendJSON({
          type: 'room_joined',
          reconnected: true,
          playerId,
          token: res.token,
          room: room.getLobbyPayload(),
        });
        return;
      }

      if (msg.type === 'leave_room' || msg.type === 'forfeit') {
        if (currentRoomCode) {
          roomManager.removePlayerFromRoom(currentRoomCode, playerId, { explicit: true });
          currentRoomCode = null;
        }
        ws.sendJSON({ type: 'left_room' });
        return;
      }

      if (currentRoomCode) {
        const room = roomManager.getRoom(currentRoomCode);
        if (room) room.handleMessage(playerId, msg);
      }
    });

    ws.on('close', () => {
      sessions.delete(ws);
      const count = connByIp.get(ip) || 1;
      if (count <= 1) connByIp.delete(ip);
      else connByIp.set(ip, count - 1);
      if (currentRoomCode) {
        roomManager.removePlayerFromRoom(currentRoomCode, playerId, { explicit: false });
      }
    });
  });

  function close() {
    clearInterval(pingTimer);
    roomManager.stopCleanup();
    for (const ws of sessions) ws.close?.(1001);
    return new Promise((resolve) => httpServer.close(() => resolve()));
  }

  return { httpServer, roomManager, close };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === __filename;
if (isMain) {
  const port = Number(process.env.PORT) || 3001;
  const host = process.env.HOST || '0.0.0.0';
  const { httpServer } = createAppServer();
  httpServer.listen(port, host, () => {
    console.log(`Spin Arena server listening on http://${host}:${port}`);
  });
}
