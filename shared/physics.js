import { ARENA_CONFIG, getBladeById, getBladeDerivedStats } from './blades.js';

export function clamp(val, min, max) {
  return val < min ? min : val > max ? max : val;
}

// Shared authoritative timing constants (server & client use identical curves!)
export const LAUNCH_SWEEP_SPEED = 0.0029;
export const LAUNCH_GREEN_HALF = 0.068;
export const LAUNCH_YELLOW_HALF = 0.17;
export const QTE_TOTAL_BEATS = 3;
export const QTE_BEAT_MS = 1950;
export const QTE_PERFECT_DIST = 0.19;
export const QTE_GREAT_DIST = 0.38;

export function computeLaunchNeedlePos(elapsedMs) {
  const t = Math.max(0, Number(elapsedMs) || 0);
  return clamp((Math.sin(t * LAUNCH_SWEEP_SPEED - Math.PI / 2) + 1) * 0.5, 0, 1);
}

export function gradeLaunchPos(needlePos, greenCenter) {
  const dist = Math.abs(clamp(needlePos, 0, 1) - clamp(greenCenter, 0.18, 0.82));
  if (dist <= LAUNCH_GREEN_HALF) {
    return { quality: 0.96, rpm: 3500, tier: 'PERFECT!', multiplier: 2.5, powerPct: 100, cls: 'stamp-perfect' };
  }
  if (dist <= LAUNCH_YELLOW_HALF) {
    return { quality: 0.7, rpm: 2500, tier: 'GREAT!', multiplier: 1.6, powerPct: 72, cls: 'stamp-great' };
  }
  return { quality: 0.2, rpm: 1500, tier: 'NORMAL', multiplier: 1.0, powerPct: 43, cls: 'stamp-miss' };
}

export function computeQteRingScale(elapsedInBeatMs) {
  const p = clamp((Number(elapsedInBeatMs) || 0) / QTE_BEAT_MS, 0, 1);
  return 2.05 - p * 1.32;
}

export function gradeQteScale(scale) {
  const dist = Math.abs(Number(scale) - 1.0);
  if (dist <= QTE_PERFECT_DIST) {
    return { score: 1.0, label: 'PERFECT!', cls: 'stamp-perfect' };
  }
  if (dist <= QTE_GREAT_DIST) {
    return { score: 0.68, label: 'GREAT!', cls: 'stamp-great' };
  }
  return { score: 0.2, label: 'MISS', cls: 'stamp-miss' };
}

export function createBladeState({
  id,
  name,
  bladeId = 'vanguard-pegasus',
  isBot = false,
  spawnIndex = 0,
  totalPlayers = 2,
}) {
  const blade = getBladeById(bladeId);
  const angle = (spawnIndex / Math.max(1, totalPlayers)) * Math.PI * 2 + (totalPlayers === 2 ? Math.PI : 0);
  const dist = totalPlayers === 2 ? 155 : 175;
  return {
    id,
    name,
    bladeId: blade.id,
    isBot,
    x: Math.cos(angle) * dist,
    y: Math.sin(angle) * dist,
    vx: 0,
    vy: 0,
    rpm: 2600,
    maxRpm: 3500,
    integrity: 100, // Burst meter: hits 0 -> Burst Finish
    charge: 0, // 0..100 for Special Ability
    angle: 0,
    abilityTimer: 0,
    abilityCooldown: 0,
    defenseBuffTimer: 0,
    attackBuffTimer: 0,
    attackMult: 1.0,
    defenseMult: 1.0,
    launchMult: 1.0,
    wobble: 0,
    alive: true,
    ringOut: false,
    bursted: false,
    inputX: 0,
    inputY: 0,
    clashCooldown: 0,
    score: 0,
    hitFlash: 0,
    lastHitBy: null,
  };
}

export function applyLaunchResult(player, pullQuality) {
  // Exact 3-tier launch mapping from 180° Arc Gauge:
  // Green sweet spot -> 3500 RPM (PERFECT!, 2.5x)
  // Yellow flanks    -> 2500 RPM (GREAT!, 1.6x)
  // Outside arc      -> 1500 RPM (NORMAL, 1.0x)
  const q = clamp(pullQuality, 0, 1);
  if (q >= 0.88) {
    player.rpm = 3500;
    player.maxRpm = 3500;
    player.launchMult = 2.5;
    player.charge = 30;
    return { tier: 'PERFECT!', rpm: 3500, multiplier: 2.5, powerPct: 100 };
  }
  if (q >= 0.5) {
    player.rpm = 2500;
    player.maxRpm = 3500;
    player.launchMult = 1.6;
    player.charge = 16;
    return { tier: 'GREAT!', rpm: 2500, multiplier: 1.6, powerPct: 72 };
  }
  player.rpm = 1500;
  player.maxRpm = 3500;
  player.launchMult = 1.0;
  player.charge = 5;
  return { tier: 'NORMAL', rpm: 1500, multiplier: 1.0, powerPct: 43 };
}

export function stepBladePhysics(players, dt) {
  const events = [];
  const R = ARENA_CONFIG.RADIUS;
  const BR = ARENA_CONFIG.BLADE_RADIUS;

  for (const p of players) {
    if (!p.alive) continue;
    const blade = getBladeById(p.bladeId);
    const d = getBladeDerivedStats(blade);

    // Normalize input
    let ix = clamp(Number(p.inputX) || 0, -1, 1);
    let iy = clamp(Number(p.inputY) || 0, -1, 1);
    const ilen = Math.hypot(ix, iy);
    if (ilen > 1) {
      ix /= ilen;
      iy /= ilen;
    }

    // Steering acceleration scales with RPM health
    const rpmRatio = clamp(p.rpm / 3000, 0.25, 1.25);
    const boostMult = p.abilityTimer > 0 ? 1.48 : p.attackBuffTimer > 0 ? 1.25 : 1.0;
    const accel = d.accel * rpmRatio * boostMult;
    p.vx += ix * accel * dt;
    p.vy += iy * accel * dt;

    // Circular stadium bowl gravity well pulling gently toward center
    const dist = Math.hypot(p.x, p.y);
    if (dist > 1) {
      const pull = ARENA_CONFIG.BOWL_GRAVITY * (0.45 + 0.9 * (dist / R));
      p.vx -= (p.x / dist) * pull * dt;
      p.vy -= (p.y / dist) * pull * dt;
    }

    // Subtle rim lip curb so blades stay in until genuinely smashed out
    if (dist > R - BR * 0.5 && dist < R + 16) {
      const radialSpeed = (p.vx * p.x + p.vy * p.y) / Math.max(1, dist);
      if (radialSpeed < 245) {
        const curb = (245 - radialSpeed) * 0.62;
        p.vx -= (p.x / dist) * curb * dt * 10;
        p.vy -= (p.y / dist) * curb * dt * 10;
      }
    }

    // Gentle tangential bowl swirl so blades naturally circle and breathe around each other
    if (dist > 28 && dist < R) {
      const swirl = 42 * (dist / R);
      p.vx += (-p.y / dist) * swirl * dt;
      p.vy += (p.x / dist) * swirl * dt;
    }

    // Smoother, weightier stadium drag
    const drag = Math.exp(-1.55 * dt);
    p.vx *= drag;
    p.vy *= drag;

    // Clamp max velocity (allow higher bursts when knocked back)
    const speed = Math.hypot(p.vx, p.vy);
    const softCap = d.maxSpeed * boostMult * 1.85;
    if (speed > softCap) {
      p.vx = (p.vx / speed) * softCap;
      p.vy = (p.vy / speed) * softCap;
    }

    p.x += p.vx * dt;
    p.y += p.vy * dt;

    // Visual spin angle proportional to RPM
    p.angle += (p.rpm / 60) * Math.PI * 0.19 * dt;

    // RPM decay
    const decayMult = p.abilityTimer > 0 ? 1.15 : p.defenseBuffTimer > 0 ? 0.72 : 1.0;
    p.rpm = Math.max(0, p.rpm - d.rpmDecayPerSec * decayMult * dt);

    // Low RPM wobble
    p.wobble = p.rpm < 950 ? clamp((950 - p.rpm) / 950, 0, 1) : 0;

    // Charge passive gain
    p.charge = Math.min(100, p.charge + d.chargeRate * 0.35 * dt);

    // Timers
    if (p.abilityTimer > 0) p.abilityTimer = Math.max(0, p.abilityTimer - dt);
    if (p.abilityCooldown > 0) p.abilityCooldown = Math.max(0, p.abilityCooldown - dt);
    if (p.defenseBuffTimer > 0) p.defenseBuffTimer = Math.max(0, p.defenseBuffTimer - dt);
    if (p.attackBuffTimer > 0) p.attackBuffTimer = Math.max(0, p.attackBuffTimer - dt);
    if (p.clashCooldown > 0) p.clashCooldown = Math.max(0, p.clashCooldown - dt);
    if (p.hitFlash > 0) p.hitFlash = Math.max(0, p.hitFlash - dt);

    if (p.attackBuffTimer <= 0) p.attackMult = 1.0;
    if (p.defenseBuffTimer <= 0) p.defenseMult = 1.0;

    // Check Ring-Out
    if (Math.hypot(p.x, p.y) > ARENA_CONFIG.RADIUS + BR * 0.48) {
      p.alive = false;
      p.ringOut = true;
      events.push({ type: 'ring_out', loserId: p.id, killerId: p.lastHitBy });
      continue;
    }

    // Check Survivor (RPM reached 0)
    if (p.rpm <= 0) {
      p.alive = false;
      events.push({ type: 'spin_out', loserId: p.id, killerId: p.lastHitBy });
    }
  }

  // Pairwise circle-to-circle collisions
  const minDist = BR * 2;
  for (let i = 0; i < players.length; i++) {
    for (let j = i + 1; j < players.length; j++) {
      const a = players[i];
      const b = players[j];
      if (!a.alive || !b.alive) continue;

      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const dist = Math.hypot(dx, dy);
      if (dist >= minDist || dist === 0) continue;

      const nx = dx / dist;
      const ny = dy / dist;
      const overlap = minDist - dist;

      const ba = getBladeById(a.bladeId);
      const bb = getBladeById(b.bladeId);
      const da = getBladeDerivedStats(ba, bb);
      const db = getBladeDerivedStats(bb, ba);

      const invMa = 1 / da.mass;
      const invMb = 1 / db.mass;
      const invSum = invMa + invMb;

      // Separate overlap
      a.x -= nx * overlap * (invMa / invSum);
      a.y -= ny * overlap * (invMa / invSum);
      b.x += nx * overlap * (invMb / invSum);
      b.y += ny * overlap * (invMb / invSum);

      // Relative velocity along normal
      const rvx = b.vx - a.vx;
      const rvy = b.vy - a.vy;
      const velAlongNormal = rvx * nx + rvy * ny;

      if (velAlongNormal < 0) {
        const impactSpeed = -velAlongNormal;
        const restitution = 0.92;
        const impulseMag = (-(1 + restitution) * velAlongNormal) / invSum;

        const aAtkBoost = (a.attackBuffTimer > 0 ? a.attackMult : 1.0) * (a.abilityTimer > 0 ? 1.45 : 1.0);
        const bAtkBoost = (b.attackBuffTimer > 0 ? b.attackMult : 1.0) * (b.abilityTimer > 0 ? 1.45 : 1.0);
        const aDefAbsorb = a.defenseBuffTimer > 0 ? Math.min(0.55, 0.25 * a.defenseMult) : 0;
        const bDefAbsorb = b.defenseBuffTimer > 0 ? Math.min(0.55, 0.25 * b.defenseMult) : 0;

        const kbToB = impulseMag * invMb * aAtkBoost * (1 - bDefAbsorb) * db.ringOutResist * 1.38;
        const kbToA = impulseMag * invMa * bAtkBoost * (1 - aDefAbsorb) * da.ringOutResist * 1.38;

        a.vx -= nx * kbToA;
        a.vy -= ny * kbToA;
        b.vx += nx * kbToB;
        b.vy += ny * kbToB;

        // Spin & Burst damage
        const baseDmg = clamp(impactSpeed * 0.085, 4, 34);
        const dmgToB = (baseDmg * (da.stats.atk / 65) * aAtkBoost * (1 - bDefAbsorb)) / db.damageResist;
        const dmgToA = (baseDmg * (db.stats.atk / 65) * bAtkBoost * (1 - aDefAbsorb)) / da.damageResist;

        b.rpm = Math.max(0, b.rpm - dmgToB * 5.2);
        a.rpm = Math.max(0, a.rpm - dmgToA * 5.2);

        b.integrity = Math.max(0, b.integrity - dmgToB * 0.42 * da.burstBonus);
        a.integrity = Math.max(0, a.integrity - dmgToA * 0.42 * db.burstBonus);

        a.charge = Math.min(100, a.charge + 7 + impactSpeed * 0.025);
        b.charge = Math.min(100, b.charge + 7 + impactSpeed * 0.025);

        a.lastHitBy = b.id;
        b.lastHitBy = a.id;
        a.hitFlash = 0.14;
        b.hitFlash = 0.14;

        const mx = (a.x + b.x) * 0.5;
        const my = (a.y + b.y) * 0.5;
        const heavy = impactSpeed > 260;

        events.push({
          type: 'collision',
          x: mx,
          y: my,
          intensity: clamp(impactSpeed / 420, 0.2, 1.0),
          heavy,
          aId: a.id,
          bId: b.id,
        });

        // Reaper Scythe reflection on active defense
        if (a.defenseBuffTimer > 0 && a.bladeId === 'reaper-scythe') {
          b.rpm = Math.max(0, b.rpm - dmgToA * 2.0);
        }
        if (b.defenseBuffTimer > 0 && b.bladeId === 'reaper-scythe') {
          a.rpm = Math.max(0, a.rpm - dmgToB * 2.0);
        }

        // Burst Finish check — cleanly zero out RPM so losing blade visibly stops spinning
        if (b.integrity <= 0 && b.alive) {
          b.alive = false;
          b.bursted = true;
          b.rpm = 0;
          events.push({ type: 'burst', loserId: b.id, killerId: a.id, x: b.x, y: b.y });
        } else if (a.integrity <= 0 && a.alive) {
          a.alive = false;
          a.bursted = true;
          a.rpm = 0;
          events.push({ type: 'burst', loserId: a.id, killerId: b.id, x: a.x, y: a.y });
        } else if (
          heavy &&
          a.clashCooldown <= 0 &&
          b.clashCooldown <= 0 &&
          a.rpm > 1200 &&
          b.rpm > 1200 &&
          Math.hypot(mx, my) < 220
        ) {
          // Chance to trigger dramatic Clash Struggle when two high-RPM blades lock hard
          a.clashCooldown = 8.5;
          b.clashCooldown = 8.5;
          events.push({
            type: 'clash_trigger',
            attackerId: aAtkBoost >= bAtkBoost ? a.id : b.id,
            defenderId: aAtkBoost >= bAtkBoost ? b.id : a.id,
            x: mx,
            y: my,
          });
        }
      }
    }
  }

  return events;
}
