import test from 'node:test';
import assert from 'node:assert/strict';
import { BLADES, getBladeById, getBladeDerivedStats, ARENA_CONFIG } from '../shared/blades.js';
import { createBladeState, applyLaunchResult, stepBladePhysics, gradeLaunchPos, gradeQteScale } from '../shared/physics.js';
import { RoomManager, normalizeRoomCode } from '../server/RoomManager.js';
import { createAppServer } from '../server.js';

test('arsenal defines 10 unique blades with valid stats', () => {
  assert.equal(BLADES.length, 10);
  const ids = new Set(BLADES.map((b) => b.id));
  assert.equal(ids.size, 10);
  for (const b of BLADES) {
    assert.ok(b.name.length > 2);
    assert.ok(b.stats.atk >= 0 && b.stats.atk <= 100);
    assert.ok(b.stats.def >= 0 && b.stats.def <= 100);
    assert.ok(b.stats.stm >= 0 && b.stats.stm <= 100);
    assert.ok(b.stats.wgt >= 0 && b.stats.wgt <= 100);
  }
});

test('apex chimera adapts bonus stats against opponent weakness', () => {
  const chimera = getBladeById('apex-chimera');
  const pegasus = getBladeById('vanguard-pegasus'); // high atk, low def
  const aegis = getBladeById('titan-aegis'); // low atk, high def

  const vsPegasus = getBladeDerivedStats(chimera, pegasus);
  const vsAegis = getBladeDerivedStats(chimera, aegis);

  assert.equal(vsPegasus.stats.atk, chimera.stats.atk + 10);
  assert.equal(vsAegis.stats.def, chimera.stats.def + 10);
});

test('launch mini-game grants 3500 RPM and 2.5x multiplier on perfect pull', () => {
  const p = createBladeState({ id: 'p1', name: 'BEY_BOY', bladeId: 'vanguard-pegasus' });
  const res = applyLaunchResult(p, 0.94);
  assert.equal(res.tier, 'PERFECT!');
  assert.equal(p.rpm, 3500);
  assert.equal(p.launchMult, 2.5);

  // Authoritative grading helpers
  assert.equal(gradeLaunchPos(0.5, 0.5).rpm, 3500);
  assert.equal(gradeLaunchPos(0.62, 0.5).rpm, 2500);
  assert.equal(gradeLaunchPos(0.95, 0.5).rpm, 1500);
  assert.equal(gradeQteScale(1.0).label, 'PERFECT!');
  assert.equal(gradeQteScale(1.3).label, 'GREAT!');
  assert.equal(gradeQteScale(2.0).label, 'MISS');
});

test('physics step handles collision, ring-out, and survivor spin-out', () => {
  const a = createBladeState({ id: 'a', name: 'A', bladeId: 'vanguard-pegasus' });
  const b = createBladeState({ id: 'b', name: 'B', bladeId: 'blaze-phoenix' });
  a.x = -15;
  b.x = 15;
  a.y = 0;
  b.y = 0;
  a.vx = 300;
  b.vx = -300;

  const events = stepBladePhysics([a, b], 0.016);
  assert.ok(events.some((e) => e.type === 'collision'));

  // Ring-out check
  a.x = ARENA_CONFIG.RADIUS + ARENA_CONFIG.BLADE_RADIUS;
  a.y = 0;
  const roEvents = stepBladePhysics([a, b], 0.016);
  assert.ok(roEvents.some((e) => e.type === 'ring_out' && e.loserId === 'a'));

  // Survivor spin-out check
  b.rpm = 0.1;
  const soEvents = stepBladePhysics([b], 0.1);
  assert.ok(soEvents.some((e) => e.type === 'spin_out' && e.loserId === 'b'));
});

test('room manager generates 5-char room codes and cleans up empty rooms', () => {
  const mgr = new RoomManager({ maxRooms: 5 });
  const room = mgr.createRoom({ hostId: 'h1', mode: '1v1', isPublic: true });
  assert.ok(room);
  assert.equal(room.code.length, 5);
  assert.equal(normalizeRoomCode(`  ${room.code.toLowerCase()}  `), room.code);
  assert.equal(mgr.getRoom(room.code), room);
  room.addPlayer({ id: 'h1', name: 'HOST', bladeId: 'vanguard-pegasus', ws: null });
  assert.equal(mgr.listPublicRooms().length, 1);
  mgr.removePlayerFromRoom(room.code, 'h1');
  assert.equal(mgr.getRoom(room.code), null);
  mgr.stopCleanup();
});

test('HTTP server responds on /api/health and serves index.html', async () => {
  const { httpServer, roomManager } = createAppServer();
  await new Promise((resolve) => httpServer.listen(0, resolve));
  const { port } = httpServer.address();

  try {
    const healthRes = await fetch(`http://127.0.0.1:${port}/api/health`);
    assert.equal(healthRes.status, 200);
    const body = await healthRes.json();
    assert.equal(body.ok, true);

    const htmlRes = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('Spin Arena'));
    assert.ok(html.includes('https://slop-studios.vercel.app/#games'));

    const cfgRes = await fetch(`http://127.0.0.1:${port}/net-config.js`);
    assert.equal(cfgRes.status, 200);
    assert.ok((await cfgRes.text()).includes('SPIN_ARENA_NET'));
  } finally {
    roomManager.stopCleanup();
    await new Promise((resolve) => httpServer.close(resolve));
  }
});
