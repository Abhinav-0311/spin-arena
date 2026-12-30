import test from 'node:test';
import assert from 'node:assert/strict';
import { GameRoom } from '../server/GameRoom.js';
import { RoomManager } from '../server/RoomManager.js';
import { createAppServer } from '../server.js';

function makeMockWs() {
  const sent = [];
  return {
    closed: false,
    sent,
    sendText(t) { sent.push(JSON.parse(t)); },
    sendJSON(o) { sent.push(o); },
    close() { this.closed = true; },
    ping() {},
    last(type) {
      for (let i = sent.length - 1; i >= 0; i--) {
        if (sent[i].type === type) return sent[i];
      }
      return null;
    },
    clear() { sent.length = 0; },
  };
}

test('online room enforces ready check, 2-human gate, and explicit bot fill', () => {
  const room = new GameRoom({ code: 'AB123', hostId: 'p1', mode: '1v1', arenaId: 'sanctuary', fillBots: false });
  const ws1 = makeMockWs();
  const ws2 = makeMockWs();

  const j1 = room.addPlayer({ id: 'p1', name: 'ALICE', bladeId: 'vanguard-pegasus', ws: ws1 });
  assert.equal(j1.ok, true);
  assert.equal(room.canStartMatch().ok, false); // only 1 human & not ready

  room.handleMessage('p1', { type: 'set_ready', ready: true });
  assert.equal(room.canStartMatch().ok, false); // still only 1 human and fillBots=false

  // Host explicitly enables fillBots -> allowed!
  room.handleMessage('p1', { type: 'update_settings', fillBots: true });
  assert.equal(room.players.get('p1').ready, false); // changing settings resets ready!
  room.handleMessage('p1', { type: 'set_ready', ready: true });
  assert.equal(room.canStartMatch().ok, true);

  // Switch back to pure PvP & join player 2
  room.handleMessage('p1', { type: 'update_settings', fillBots: false });
  const j2 = room.addPlayer({ id: 'p2', name: 'BOB', bladeId: 'titan-aegis', ws: ws2 });
  assert.equal(j2.ok, true);
  assert.equal(room.canStartMatch().ok, false); // neither ready

  // Room full check (1v1 max 2)
  const j3 = room.addPlayer({ id: 'p3', name: 'CAROL', bladeId: 'blaze-phoenix', ws: makeMockWs() });
  assert.equal(j3.ok, false);
  assert.equal(j3.code, 'ROOM_FULL');

  room.handleMessage('p1', { type: 'set_ready', ready: true });
  room.handleMessage('p2', { type: 'set_ready', ready: true });
  assert.equal(room.canStartMatch().ok, true);

  // Selections lock once countdown starts
  room.handleMessage('p1', { type: 'start_match' });
  assert.equal(room.phase, 'countdown');
  room.handleMessage('p2', { type: 'select_blade', bladeId: 'blaze-phoenix' });
  assert.equal(room.players.get('p2').state.bladeId, 'titan-aegis');
  assert.equal(ws2.last('error')?.code, 'LOCKED');
  room.stopLoop();
});

test('server-authoritative launch & QTE ignore client-spoofed quality/multiplier', () => {
  const room = new GameRoom({ code: 'CD456', hostId: 'p1', mode: '1v1', fillBots: false });
  const ws1 = makeMockWs();
  const ws2 = makeMockWs();
  room.addPlayer({ id: 'p1', name: 'P1', bladeId: 'vanguard-pegasus', ws: ws1 });
  room.addPlayer({ id: 'p2', name: 'P2', bladeId: 'titan-aegis', ws: ws2 });
  room.startMatch();
  assert.equal(room.phase, 'launch');

  // Pin greenCenter far away from needlePos at elapsed=0 (needlePos=0)
  room.launchMeta.greenCenter = 0.78;
  room.launchMeta.startAt = Date.now();
  // Client tries to spoof quality: 0.99! Server MUST ignore it and grade from server clock -> 1500 RPM!
  room.handleMessage('p1', { type: 'launch_submit', quality: 0.99 });
  assert.equal(room.players.get('p1').state.rpm, 1500);

  // Enter battle & start QTE
  room._enterBattle();
  room.players.get('p1').state.charge = 100;
  room.handleMessage('p1', { type: 'ability_trigger' });
  assert.equal(room.phase, 'qte');

  // Client tries to spoof multiplier: 2.2 on beat 0 right after start (scale ~2.05 -> MISS 0.2!)
  room.qte.attackerBeatStartAt = Date.now();
  room.handleMessage('p1', { type: 'qte_submit', multiplier: 2.2 });
  const beatEvt = ws1.last('qte_beat');
  assert.equal(beatEvt.label, 'MISS');
  assert.equal(room.qte.attackerScore, 0.2);

  // Removed legacy parry_result handler must not grant free defense buff
  room.phase = 'battle';
  room.players.get('p2').state.defenseBuffTimer = 0;
  room.handleMessage('p2', { type: 'parry_result', defenseMult: 2.1 });
  assert.equal(room.players.get('p2').state.defenseBuffTimer, 0);
  room.stopLoop();
});

test('reconnect token, 1v1 forfeit finish, and rematch reset work cleanly', () => {
  const mgr = new RoomManager({ maxRooms: 5, reconnectGraceMs: 5000 });
  const room = mgr.createRoom({ hostId: 'p1', mode: '1v1', isPublic: false });
  const ws1 = makeMockWs();
  const ws2 = makeMockWs();
  const j1 = room.addPlayer({ id: 'p1', name: 'HOST', bladeId: 'vanguard-pegasus', ws: ws1 });
  const j2 = room.addPlayer({ id: 'p2', name: 'GUEST', bladeId: 'titan-aegis', ws: ws2 });

  room.startMatch();
  // Mid-match disconnect preserves seat & promotes host
  room.disconnectPlayer('p1');
  assert.equal(room.hostId, 'p2');
  assert.equal(room.hasActiveGrace(), true);

  // Reconnect with opaque token restores player 1
  const ws1New = makeMockWs();
  const rec = room.reconnectPlayer(j1.token, ws1New);
  assert.equal(rec.ok, true);
  assert.equal(room.players.get('p1').connected, true);

  // Invalid token rejected
  assert.equal(room.reconnectPlayer('bad-token', makeMockWs()).ok, false);

  // Explicit forfeit in 1v1 awards instant FORFEIT FINISH victory to remaining player
  room.removePlayer('p1', { explicit: true });
  assert.equal(room.phase, 'match_end');
  assert.equal(ws2.last('match_end')?.finishType, 'FORFEIT FINISH');
  assert.equal(ws2.last('match_end')?.winnerId, 'p2');

  // Rematch resets room cleanly back to lobby with unready connected player
  room.handleMessage('p2', { type: 'request_rematch' });
  assert.equal(room.phase, 'lobby');
  assert.equal(room.players.get('p2').ready, false);
  assert.equal(room.players.get('p2').state.score, 0);
  mgr.stopCleanup();
});

test('4P FFA sends spectator QTE context to the other two players', () => {
  const room = new GameRoom({ code: 'FF444', hostId: 'p1', mode: 'ffa', fillBots: false });
  const ws = ['p1', 'p2', 'p3', 'p4'].map(() => makeMockWs());
  ['p1', 'p2', 'p3', 'p4'].forEach((id, i) => {
    room.addPlayer({ id, name: `P${i + 1}`, bladeId: 'vanguard-pegasus', ws: ws[i] });
  });
  room.startMatch();
  room._enterBattle();
  room.players.get('p1').state.charge = 100;
  room.handleMessage('p1', { type: 'ability_trigger' });
  assert.equal(room.phase, 'qte');

  const qteStartForSpectator = ws[2].last('qte_start');
  assert.ok(qteStartForSpectator);
  assert.equal(qteStartForSpectator.attackerId, 'p1');
  assert.notEqual(qteStartForSpectator.attackerId, 'p3');
  assert.notEqual(qteStartForSpectator.defenderId, 'p3');
  room.stopLoop();
});

test('HTTP server exposes CORS health check and blocks unknown routes cleanly', async () => {
  const app = createAppServer({ allowedOrigins: 'https://spin-arena.pages.dev' });
  await new Promise((resolve) => app.httpServer.listen(0, resolve));
  const { port } = app.httpServer.address();
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, {
      headers: { Origin: 'https://spin-arena.pages.dev' },
    });
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('access-control-allow-origin'), 'https://spin-arena.pages.dev');
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.game, 'spin-arena');

    const miss = await fetch(`http://127.0.0.1:${port}/nonexistent.glb`);
    assert.equal(miss.status, 404);
  } finally {
    await app.close();
  }
});

// Helper for live RFC 6455 WebSocket E2E tests using Node's built-in WebSocket
function openTestWs(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    const queue = [];
    const waiters = [];
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      const idx = waiters.findIndex((w) => w.pred(msg));
      if (idx >= 0) {
        const [w] = waiters.splice(idx, 1);
        clearTimeout(w.timer);
        w.resolve(msg);
      } else {
        queue.push(msg);
      }
    });
    ws.addEventListener('open', () => resolve({
      ws,
      send: (obj) => ws.send(JSON.stringify(obj)),
      next(pred, timeoutMs = 4500) {
        const qIdx = queue.findIndex(pred);
        if (qIdx >= 0) return Promise.resolve(queue.splice(qIdx, 1)[0]);
        return new Promise((res, rej) => {
          const timer = setTimeout(() => rej(new Error(`WS timeout waiting for message`)), timeoutMs);
          waiters.push({ pred, resolve: res, timer });
        });
      },
      close: () => new Promise((res) => {
        if (ws.readyState >= 2) return res();
        ws.addEventListener('close', () => res(), { once: true });
        ws.close();
      }),
    }));
    ws.addEventListener('error', (err) => reject(err));
  });
}

test('live WebSocket 1v1 E2E: create, join, mid-match reject, reconnect, forfeit, rematch', async () => {
  const app = createAppServer({ reconnectGraceMs: 5000 });
  await new Promise((resolve) => app.httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = app.httpServer.address();
  const wsUrl = `ws://127.0.0.1:${port}`;
  const c1 = await openTestWs(wsUrl);
  const c2 = await openTestWs(wsUrl);
  const c3 = await openTestWs(wsUrl);
  try {
    await c1.next((m) => m.type === 'welcome');
    await c2.next((m) => m.type === 'welcome');
    await c3.next((m) => m.type === 'welcome');

    // Host creates 1v1 room in volcano arena
    c1.send({ type: 'create_room', name: 'HOST1', bladeId: 'vanguard-pegasus', mode: '1v1', arenaId: 'volcano' });
    const j1 = await c1.next((m) => m.type === 'room_joined');
    const code = j1.room.code;
    assert.equal(j1.room.arenaId, 'volcano');

    // Guest joins
    c2.send({ type: 'join_room', code, name: 'GUEST2', bladeId: 'titan-aegis' });
    const j2 = await c2.next((m) => m.type === 'room_joined');
    assert.equal(j2.room.code, code);

    // 3rd client rejected as ROOM_FULL
    c3.send({ type: 'join_room', code, name: 'EXTRA3', bladeId: 'blaze-phoenix' });
    const fullErr = await c3.next((m) => m.type === 'error');
    assert.equal(fullErr.code, 'ROOM_FULL');

    // Invalid code rejected
    c3.send({ type: 'join_room', code: 'ZZZZZ', name: 'EXTRA3' });
    const missErr = await c3.next((m) => m.type === 'error');
    assert.equal(missErr.code, 'ROOM_NOT_FOUND');

    // Both ready -> host starts countdown -> wait for round_launch
    c1.send({ type: 'set_ready', ready: true });
    c2.send({ type: 'set_ready', ready: true });
    await c1.next((m) => m.type === 'lobby_update' && m.canStart === true);

    c1.send({ type: 'start_match' });
    const launch1 = await c1.next((m) => m.type === 'round_launch', 5000);
    const launch2 = await c2.next((m) => m.type === 'round_launch', 5000);
    assert.equal(launch1.greenCenter, launch2.greenCenter);

    // Join mid-match rejected
    c3.send({ type: 'join_room', code, name: 'LATE3' });
    const midErr = await c3.next((m) => m.type === 'error');
    assert.equal(midErr.code, 'MATCH_IN_PROGRESS');

    // Disconnect & reconnect client 1 with opaque token
    await c1.close();
    const c1b = await openTestWs(wsUrl);
    await c1b.next((m) => m.type === 'welcome');
    c1b.send({ type: 'reconnect_room', code, token: j1.token });
    const rec = await c1b.next((m) => m.type === 'room_joined');
    assert.equal(rec.reconnected, true);
    assert.equal(rec.playerId, j1.playerId);

    // Explicit forfeit awards instant FORFEIT FINISH to guest 2
    c1b.send({ type: 'forfeit' });
    const end2 = await c2.next((m) => m.type === 'match_end');
    assert.equal(end2.finishType, 'FORFEIT FINISH');
    assert.equal(end2.winnerId, j2.playerId);

    // Rematch returns guest 2 cleanly to lobby
    c2.send({ type: 'request_rematch' });
    const rematch = await c2.next((m) => m.type === 'rematch_lobby');
    assert.equal(rematch.room.phase, 'lobby');
    assert.equal(rematch.room.roster[0].score, 0);

    await c1b.close();
  } finally {
    await c1.close();
    await c2.close();
    await c3.close();
    await app.close();
  }
});

test('live WebSocket 4P FFA E2E: 4 clients sync launch, server-graded RPM, and shared battle state', async () => {
  const app = createAppServer();
  await new Promise((resolve) => app.httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = app.httpServer.address();
  const wsUrl = `ws://127.0.0.1:${port}`;
  const clients = await Promise.all([0, 1, 2, 3].map(() => openTestWs(wsUrl)));
  try {
    await Promise.all(clients.map((c) => c.next((m) => m.type === 'welcome')));
    clients[0].send({ type: 'create_room', name: 'P1', bladeId: 'vanguard-pegasus', mode: 'ffa', arenaId: 'rooftop' });
    const j0 = await clients[0].next((m) => m.type === 'room_joined');
    const code = j0.room.code;

    for (let i = 1; i < 4; i++) {
      clients[i].send({ type: 'join_room', code, name: `P${i + 1}`, bladeId: 'titan-aegis' });
      await clients[i].next((m) => m.type === 'room_joined');
    }
    for (const c of clients) c.send({ type: 'set_ready', ready: true });
    await clients[0].next((m) => m.type === 'lobby_update' && m.canStart === true);

    clients[0].send({ type: 'start_match' });
    const launches = await Promise.all(clients.map((c) => c.next((m) => m.type === 'round_launch', 5000)));
    const gc = launches[0].greenCenter;
    assert.ok(launches.every((l) => l.greenCenter === gc && l.roster.length === 4));

    // All 4 tap launch -> server enters battle and broadcasts synchronized state
    for (const c of clients) c.send({ type: 'launch_tap' });
    await Promise.all(clients.map((c) => c.next((m) => m.type === 'battle_start', 3000)));
    const states = await Promise.all(clients.map((c) => c.next((m) => m.type === 'state', 3000)));
    assert.ok(states.every((s) => s.players.length === 4 && s.arenaId === 'rooftop'));
  } finally {
    await Promise.all(clients.map((c) => c.close()));
    await app.close();
  }
});
