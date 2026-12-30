import * as THREE from 'three';

// High-Impact Pooled 3D Fight & Interaction Particle System (THREE.Points)
// Drives:
// - Continuous blade wake trails (wind, fire, emerald, gold, violet)
// - Stadium rim scrape sparks & dust when climbing the curved wall
// - High-energy tangential collision spark showers with bowl bounce
// - Continuous head-on Clash Grind spark fountain during QTE / Clash Struggle
// - Dash lunge thrust cones
// - Power Move (-1000 RPM) twin-color supernova & shield parry explosion
// - Low-RPM / low-integrity danger sputter embers

const MAX_PARTICLES = 1200;

function makeGlowSpriteTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 1, 32, 32, 30);
  g.addColorStop(0, 'rgba(255,255,255,1.0)');
  g.addColorStop(0.24, 'rgba(255,250,235,0.92)');
  g.addColorStop(0.56, 'rgba(255,255,255,0.32)');
  g.addColorStop(1, 'rgba(255,255,255,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class InteractionParticleSystem {
  constructor(scene, bowlHeightFn, worldScale) {
    this.scene = scene;
    this.bowlHeightFn = bowlHeightFn;
    this.worldScale = worldScale;

    this.positions = new Float32Array(MAX_PARTICLES * 3);
    this.colors = new Float32Array(MAX_PARTICLES * 3);
    this.vx = new Float32Array(MAX_PARTICLES);
    this.vy = new Float32Array(MAX_PARTICLES);
    this.vz = new Float32Array(MAX_PARTICLES);
    this.life = new Float32Array(MAX_PARTICLES);
    this.maxLife = new Float32Array(MAX_PARTICLES);
    this.gravity = new Float32Array(MAX_PARTICLES);
    this.drag = new Float32Array(MAX_PARTICLES);
    this.baseR = new Float32Array(MAX_PARTICLES);
    this.baseG = new Float32Array(MAX_PARTICLES);
    this.baseB = new Float32Array(MAX_PARTICLES);
    this.cursor = 0;
    this._tmpColor = new THREE.Color();

    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.positions[i * 3 + 1] = -999;
    }

    this.geometry = new THREE.BufferGeometry();
    this.posAttr = new THREE.BufferAttribute(this.positions, 3);
    this.colAttr = new THREE.BufferAttribute(this.colors, 3);
    this.posAttr.setUsage(THREE.DynamicDrawUsage);
    this.colAttr.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setAttribute('position', this.posAttr);
    this.geometry.setAttribute('color', this.colAttr);

    // Bigger luminous sprites that trigger subtle HDR bloom on heavy clashes!
    this.material = new THREE.PointsMaterial({
      size: 0.92,
      map: makeGlowSpriteTexture(),
      vertexColors: true,
      transparent: true,
      opacity: 0.96,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      sizeAttenuation: true,
    });

    this.points = new THREE.Points(this.geometry, this.material);
    this.points.frustumCulled = false;
    this.scene.add(this.points);

    // Pooled velocity-stretched steel spark streaks (THREE.LineSegments — zero GC!)
    this.maxStreaks = 160;
    this.streakPos = new Float32Array(this.maxStreaks * 6);
    this.streakCol = new Float32Array(this.maxStreaks * 6);
    this.sX = new Float32Array(this.maxStreaks);
    this.sY = new Float32Array(this.maxStreaks);
    this.sZ = new Float32Array(this.maxStreaks);
    this.sVx = new Float32Array(this.maxStreaks);
    this.sVy = new Float32Array(this.maxStreaks);
    this.sVz = new Float32Array(this.maxStreaks);
    this.sLife = new Float32Array(this.maxStreaks);
    this.sMaxLife = new Float32Array(this.maxStreaks);
    this.sBr = new Float32Array(this.maxStreaks);
    this.sBg = new Float32Array(this.maxStreaks);
    this.sBb = new Float32Array(this.maxStreaks);
    this.streakCursor = 0;

    for (let i = 0; i < this.maxStreaks; i++) {
      this.streakPos[i * 6 + 1] = -999;
      this.streakPos[i * 6 + 4] = -999;
    }

    this.streakGeo = new THREE.BufferGeometry();
    this.streakPosAttr = new THREE.BufferAttribute(this.streakPos, 3);
    this.streakColAttr = new THREE.BufferAttribute(this.streakCol, 3);
    this.streakPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.streakColAttr.setUsage(THREE.DynamicDrawUsage);
    this.streakGeo.setAttribute('position', this.streakPosAttr);
    this.streakGeo.setAttribute('color', this.streakColAttr);
    this.streakLines = new THREE.LineSegments(
      this.streakGeo,
      new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.96,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      })
    );
    this.streakLines.frustumCulled = false;
    this.scene.add(this.streakLines);
  }

  _spawnStreak(x, y, z, vx, vy, vz, life, colorHex) {
    const i = this.streakCursor;
    this.streakCursor = (this.streakCursor + 1) % this.maxStreaks;
    this._tmpColor.set(colorHex);
    this.sX[i] = x; this.sY[i] = y; this.sZ[i] = z;
    this.sVx[i] = vx; this.sVy[i] = vy; this.sVz[i] = vz;
    this.sLife[i] = life; this.sMaxLife[i] = life;
    this.sBr[i] = this._tmpColor.r; this.sBg[i] = this._tmpColor.g; this.sBb[i] = this._tmpColor.b;
  }

  _spawn(x, y, z, vx, vy, vz, life, colorHex, grav = 22, drag = 0.96, boost = 1.0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX_PARTICLES;

    this._tmpColor.set(colorHex);
    this.positions[i * 3] = x;
    this.positions[i * 3 + 1] = y;
    this.positions[i * 3 + 2] = z;

    this.baseR[i] = this._tmpColor.r * boost;
    this.baseG[i] = this._tmpColor.g * boost;
    this.baseB[i] = this._tmpColor.b * boost;
    this.colors[i * 3] = this.baseR[i];
    this.colors[i * 3 + 1] = this.baseG[i];
    this.colors[i * 3 + 2] = this.baseB[i];

    this.vx[i] = vx;
    this.vy[i] = vy;
    this.vz[i] = vz;
    this.life[i] = life;
    this.maxLife[i] = life;
    this.gravity[i] = grav;
    this.drag[i] = drag;
  }

  clear() {
    for (let i = 0; i < MAX_PARTICLES; i++) {
      this.life[i] = 0;
      this.positions[i * 3 + 1] = -999;
    }
    for (let i = 0; i < this.maxStreaks; i++) {
      this.sLife[i] = 0;
      this.streakPos[i * 6 + 1] = -999;
      this.streakPos[i * 6 + 4] = -999;
    }
    this.posAttr.needsUpdate = true;
    this.colAttr.needsUpdate = true;
    this.streakPosAttr.needsUpdate = true;
    this.streakColAttr.needsUpdate = true;
  }

  // 1. Directional fight collision shower (white-hot HDR core + velocity-stretched spark streaks!)
  emitCollision(ax, ay, intensity = 0.7, heavy = false, colorA = '#FF5722', colorB = '#FACC15') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.82;
    const count = Math.round(heavy ? 88 : 34 + intensity * 28);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * (heavy ? 20 : 12 + intensity * 8);
      const up = 4.8 + Math.random() * (heavy ? 16 : 10);
      const isCore = i % 3 === 0;
      const col = isCore ? '#FFFFFF' : i % 2 === 0 ? colorA : colorB;
      this._spawn(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.34 + Math.random() * 0.44, col, 24, 0.96, isCore ? 1.5 : 1.15);
    }
    // Crisp razor-sharp steel spark streaks flying outward!
    const sCount = Math.round(heavy ? 36 : 14 + intensity * 14);
    for (let i = 0; i < sCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 12 + Math.random() * (heavy ? 24 : 16);
      const up = 5 + Math.random() * (heavy ? 15 : 9);
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : colorA;
      this._spawnStreak(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.22 + Math.random() * 0.22, col);
    }
  }

  // 2. Continuous head-on Clash Grind spark fountain during locked QTE / Clash!
  emitClashGrind(ax, ay, colorA = '#38BDF8', colorB = '#FF5722', dt = 0.016) {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.88;
    const count = Math.max(3, Math.round(dt * 180));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * 14;
      const up = 5.5 + Math.random() * 14;
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? colorA : colorB;
      this._spawn(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.25 + Math.random() * 0.3, col, 22, 0.95, 1.45);
    }
  }

  // 3. Supernova Power Move (-1000 RPM) / Burst / Parry Explosion
  emitSupernova(ax, ay, colorA = '#38BDF8', colorB = '#FF5722') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.95;
    for (let i = 0; i < 84; i++) {
      const a = (i / 84) * Math.PI * 2;
      const spd = 12 + Math.random() * 8;
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? colorA : colorB;
      this._spawn(wx, wy, wz, Math.cos(a) * spd, 1.5 + Math.random() * 4.5, Math.sin(a) * spd, 0.55 + Math.random() * 0.28, col, 5, 0.94, 1.45);
    }
    for (let i = 0; i < 52; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = Math.random() * 0.9;
      const col = i % 2 === 0 ? colorA : colorB;
      this._spawn(wx + Math.cos(a) * r, wy, wz + Math.sin(a) * r, (Math.random() - 0.5) * 3.5, 10 + Math.random() * 16, (Math.random() - 0.5) * 3.5, 0.6 + Math.random() * 0.36, col, 9, 0.97, 1.35);
    }
  }

  // 4. Dash Lunge directional jet cone
  emitDash(ax, ay, dirX, dirY, colorHex = '#38BDF8') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.68;
    const len = Math.hypot(dirX, dirY) || 1;
    const bx = -(dirX / len);
    const bz = -(dirY / len);
    for (let i = 0; i < 32; i++) {
      const spread = (Math.random() - 0.5) * 4.6;
      const spd = 5.5 + Math.random() * 9;
      const col = i % 3 === 0 ? '#FFFFFF' : colorHex;
      this._spawn(wx, wy, wz, bx * spd - bz * spread, 1.8 + Math.random() * 3.5, bz * spd + bx * spread, 0.3 + Math.random() * 0.26, col, 9, 0.92, 1.3);
    }
  }

  // 5. Continuous Blade Wake, Rim Scrape Sparks & Danger Sputter
  emitBladeWake(p, blade, dt) {
    if (!p.alive || (p.rpm || 0) < 120) return;
    const wx = p.x * this.worldScale;
    const wz = p.y * this.worldScale;
    const wy = this.bowlHeightFn(p.x, p.y) + 0.45;
    const dist = Math.hypot(p.x, p.y);
    const speed = Math.hypot(p.vx || 0, p.vy || 0);

    const wakeRate = p.abilityActive ? 4 : speed > 140 ? 2 : 1;
    for (let k = 0; k < wakeRate; k++) {
      if (Math.random() > Math.min(1, dt * 46)) continue;
      const a = Math.random() * Math.PI * 2;
      const rr = 0.85 + Math.random() * 0.6;
      const col = p.defenseActive ? '#22C55E' : p.abilityActive ? '#FFFFFF' : blade.colors.primary;
      const lift = blade.auraType === 'flame' || blade.auraType === 'dragon' ? 3.5 : 1.5;
      this._spawn(
        wx + Math.cos(a) * rr,
        wy + 0.35,
        wz + Math.sin(a) * rr,
        -(p.vx || 0) * 0.008 + Math.cos(a + 1.3) * 2.6,
        lift + Math.random() * 2.2,
        -(p.vy || 0) * 0.008 + Math.sin(a + 1.3) * 2.6,
        0.28 + Math.random() * 0.24,
        col,
        blade.auraType === 'flame' || blade.auraType === 'dragon' ? -2.8 : 4.2,
        0.95,
        p.abilityActive ? 1.45 : 1.0
      );
    }

    // Stadium outer bowl rim scrape sparks!
    if (dist > 228 && speed > 85 && Math.random() < Math.min(1, dt * 42)) {
      this._spawn(
        wx,
        wy - 0.12,
        wz,
        -(p.vx || 0) * 0.015 + (Math.random() - 0.5) * 3.2,
        2.8 + Math.random() * 5.0,
        -(p.vy || 0) * 0.015 + (Math.random() - 0.5) * 3.2,
        0.24 + Math.random() * 0.22,
        '#FDE047',
        20,
        0.94,
        1.35
      );
    }

    // Low-RPM / Low-Integrity danger sputter embers
    if (((p.integrity ?? 100) < 30 || (p.rpm ?? 2000) < 700) && Math.random() < Math.min(1, dt * 24)) {
      this._spawn(
        wx + (Math.random() - 0.5) * 1.1,
        wy + 0.35,
        wz + (Math.random() - 0.5) * 1.1,
        (Math.random() - 0.5) * 4.2,
        3.8 + Math.random() * 5.2,
        (Math.random() - 0.5) * 4.2,
        0.3 + Math.random() * 0.25,
        '#EF4444',
        12,
        0.94,
        1.25
      );
    }
  }

  step(dt) {
    let anyActive = false;
    for (let i = 0; i < MAX_PARTICLES; i++) {
      if (this.life[i] <= 0) continue;
      anyActive = true;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.positions[i * 3 + 1] = -999;
        continue;
      }

      const d = Math.pow(this.drag[i], dt * 60);
      this.vx[i] *= d;
      this.vz[i] *= d;
      this.vy[i] -= this.gravity[i] * dt;

      const x = (this.positions[i * 3] += this.vx[i] * dt);
      let y = (this.positions[i * 3 + 1] += this.vy[i] * dt);
      const z = (this.positions[i * 3 + 2] += this.vz[i] * dt);

      const floorY = this.bowlHeightFn(x / this.worldScale, z / this.worldScale) + 0.14;
      if (y < floorY) {
        y = floorY;
        this.positions[i * 3 + 1] = y;
        this.vy[i] = Math.abs(this.vy[i]) * 0.45;
        this.vx[i] *= 0.8;
        this.vz[i] *= 0.8;
      }

      const fade = Math.max(0, this.life[i] / this.maxLife[i]);
      this.colors[i * 3] = this.baseR[i] * fade;
      this.colors[i * 3 + 1] = this.baseG[i] * fade;
      this.colors[i * 3 + 2] = this.baseB[i] * fade;
    }

    if (anyActive) {
      this.posAttr.needsUpdate = true;
      this.colAttr.needsUpdate = true;
    }

    // Step velocity-stretched metallic spark streaks
    let anyStreak = false;
    for (let i = 0; i < this.maxStreaks; i++) {
      if (this.sLife[i] <= 0) continue;
      anyStreak = true;
      this.sLife[i] -= dt;
      if (this.sLife[i] <= 0) {
        this.streakPos[i * 6 + 1] = -999;
        this.streakPos[i * 6 + 4] = -999;
        continue;
      }
      this.sVy[i] -= 26 * dt;
      this.sVx[i] *= Math.pow(0.95, dt * 60);
      this.sVz[i] *= Math.pow(0.95, dt * 60);
      this.sX[i] += this.sVx[i] * dt;
      this.sY[i] += this.sVy[i] * dt;
      this.sZ[i] += this.sVz[i] * dt;

      const tail = 0.055;
      const base = i * 6;
      this.streakPos[base] = this.sX[i];
      this.streakPos[base + 1] = this.sY[i];
      this.streakPos[base + 2] = this.sZ[i];
      this.streakPos[base + 3] = this.sX[i] - this.sVx[i] * tail;
      this.streakPos[base + 4] = this.sY[i] - this.sVy[i] * tail;
      this.streakPos[base + 5] = this.sZ[i] - this.sVz[i] * tail;

      const fade = Math.max(0, this.sLife[i] / this.sMaxLife[i]);
      this.streakCol[base] = this.sBr[i] * fade * 1.4;
      this.streakCol[base + 1] = this.sBg[i] * fade * 1.4;
      this.streakCol[base + 2] = this.sBb[i] * fade * 1.4;
      this.streakCol[base + 3] = this.sBr[i] * fade * 0.15;
      this.streakCol[base + 4] = this.sBg[i] * fade * 0.15;
      this.streakCol[base + 5] = this.sBb[i] * fade * 0.15;
    }
    if (anyStreak) {
      this.streakPosAttr.needsUpdate = true;
      this.streakColAttr.needsUpdate = true;
    }
  }
}
