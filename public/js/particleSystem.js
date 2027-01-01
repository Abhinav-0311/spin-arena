import * as THREE from 'three';

// Molten "Chingari" Grinding-Wheel / Sparkler VFX Engine
// - Real blackbody cooling ramp: incandescent white -> yellow-gold -> fiery orange -> deep ember red
// - Mid-air forking/crackle starbursts (heavy steel sparks split into 2-3 sizzling sub-sparks!)
// - Tangential dual-fan sprays along the spinning steel contact seam
// - Floor bounce micro-showers off the curved stadium bowl
// - Warm molten PointLight flashes lighting up the metal tops & rim

const MAX_STREAKS = 640;
const MAX_EMBERS = 480;
const MAX_BURSTS = 24;
const MAX_LIGHTS = 4;

// Physically inspired molten steel blackbody cooling color curve (t = 1 hot -> 0 cool)
function sampleBlackbody(t, outColor, boost = 1.65) {
  if (t > 0.72) {
    // Incandescent white-hot -> blinding yellow-white
    const k = (t - 0.72) / 0.28;
    outColor.setRGB(1.0 * boost, (0.94 + 0.06 * k) * boost, (0.68 + 0.32 * k) * boost);
  } else if (t > 0.40) {
    // Bright sparkler gold -> blazing molten amber-orange
    const k = (t - 0.40) / 0.32;
    outColor.setRGB(1.0 * boost, (0.50 + 0.44 * k) * boost, (0.10 + 0.58 * k) * boost);
  } else {
    // Deep fiery ember orange -> dying crimson
    const k = Math.max(0, t / 0.40);
    outColor.setRGB((0.55 + 0.45 * k) * boost * k, (0.08 + 0.42 * k) * boost * k, 0.03 * k);
  }
}

export class InteractionParticleSystem {
  constructor(scene, bowlHeightFn, worldScale) {
    this.scene = scene;
    this.bowlHeightFn = bowlHeightFn;
    this.worldScale = worldScale;

    const loader = new THREE.TextureLoader();
    this.streakTex = loader.load('/assets/vfx/chingari_streak.png');
    this.streakTex.colorSpace = THREE.SRGBColorSpace;
    this.emberTex = loader.load('/assets/vfx/chingari_ember.png');
    this.emberTex.colorSpace = THREE.SRGBColorSpace;
    this.burstTex = loader.load('/assets/vfx/chingari_burst.png');
    this.burstTex.colorSpace = THREE.SRGBColorSpace;

    this._tmpColor = new THREE.Color();
    this._tmpVec = new THREE.Vector3();
    this._axisX = new THREE.Vector3(1, 0, 0);
    this._dummy = new THREE.Object3D();

    // ---- 1. Razor-Thin Molten Chingari Streaks (InstancedMesh) ----
    const sGeo = new THREE.PlaneGeometry(1, 0.145);
    sGeo.translate(-0.44, 0, 0); // anchor near bright white head so tail trails cleanly behind!
    const sMat = new THREE.MeshBasicMaterial({
      map: this.streakTex,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.streaks = new THREE.InstancedMesh(sGeo, sMat, MAX_STREAKS);
    this.streaks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.streaks.frustumCulled = false;

    this.nX = new Float32Array(MAX_STREAKS);
    this.nY = new Float32Array(MAX_STREAKS);
    this.nZ = new Float32Array(MAX_STREAKS);
    this.nVx = new Float32Array(MAX_STREAKS);
    this.nVy = new Float32Array(MAX_STREAKS);
    this.nVz = new Float32Array(MAX_STREAKS);
    this.nLife = new Float32Array(MAX_STREAKS);
    this.nMaxLife = new Float32Array(MAX_STREAKS);
    this.nGrav = new Float32Array(MAX_STREAKS);
    this.nLen = new Float32Array(MAX_STREAKS);
    this.nForked = new Uint8Array(MAX_STREAKS);
    this.nCanFork = new Uint8Array(MAX_STREAKS);
    this.nTint = new Float32Array(MAX_STREAKS); // 0 = pure molten chingari, 1 = blade accent blend
    this.nR = new Float32Array(MAX_STREAKS);
    this.nG = new Float32Array(MAX_STREAKS);
    this.nB = new Float32Array(MAX_STREAKS);
    this.nCursor = 0;

    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_STREAKS; i++) {
      this.streaks.setMatrixAt(i, this._dummy.matrix);
      this.streaks.setColorAt(i, new THREE.Color('#FFF4C2'));
    }
    this.scene.add(this.streaks);

    // ---- 2. Hot Floating Molten Pin-Dot Embers ----
    this.ePos = new Float32Array(MAX_EMBERS * 3);
    this.eCol = new Float32Array(MAX_EMBERS * 3);
    this.eVx = new Float32Array(MAX_EMBERS);
    this.eVy = new Float32Array(MAX_EMBERS);
    this.eVz = new Float32Array(MAX_EMBERS);
    this.eLife = new Float32Array(MAX_EMBERS);
    this.eMaxLife = new Float32Array(MAX_EMBERS);
    this.eGrav = new Float32Array(MAX_EMBERS);
    this.ePhase = new Float32Array(MAX_EMBERS);
    this.eCursor = 0;
    for (let i = 0; i < MAX_EMBERS; i++) this.ePos[i * 3 + 1] = -999;

    this.emberGeo = new THREE.BufferGeometry();
    this.emberPosAttr = new THREE.BufferAttribute(this.ePos, 3);
    this.emberColAttr = new THREE.BufferAttribute(this.eCol, 3);
    this.emberPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberColAttr.setUsage(THREE.DynamicDrawUsage);
    this.emberGeo.setAttribute('position', this.emberPosAttr);
    this.emberGeo.setAttribute('color', this.emberColAttr);

    this.emberPoints = new THREE.Points(
      this.emberGeo,
      new THREE.PointsMaterial({
        size: 0.34,
        map: this.emberTex,
        vertexColors: true,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    this.emberPoints.frustumCulled = false;
    this.scene.add(this.emberPoints);

    // ---- 3. Brief White-Hot Chingari Contact Starbursts (at exact steel seam!) ----
    this.bursts = [];
    for (let i = 0; i < MAX_BURSTS; i++) {
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.burstTex,
          color: '#FFF4C2',
          transparent: true,
          opacity: 0,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        })
      );
      sp.visible = false;
      this.scene.add(sp);
      this.bursts.push({ sprite: sp, life: 0, maxLife: 0.16, startS: 1.0, endS: 3.4 });
    }
    this.burstCursor = 0;

    // ---- 4. Warm Molten Specular Impact Flash Lights ----
    this.flashLights = [];
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const pt = new THREE.PointLight('#FFB04A', 0, 15, 1.5);
      pt.position.set(0, -50, 0);
      this.scene.add(pt);
      this.flashLights.push({ light: pt, life: 0, maxLife: 0.22, peak: 0 });
    }
    this.lightCursor = 0;
  }

  _flashLight(wx, wy, wz, colorHex, intensity = 20, duration = 0.24) {
    const slot = this.flashLights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % MAX_LIGHTS;
    slot.light.color.set(colorHex);
    slot.light.position.set(wx, wy + 0.52, wz);
    slot.light.intensity = intensity;
    slot.peak = intensity;
    slot.life = duration;
    slot.maxLife = duration;
  }

  _spawnBurst(wx, wy, wz, startScale = 1.1, endScale = 3.2, life = 0.16) {
    const b = this.bursts[this.burstCursor];
    this.burstCursor = (this.burstCursor + 1) % MAX_BURSTS;
    b.sprite.position.set(wx, wy, wz);
    b.sprite.scale.set(startScale, startScale, 1);
    b.sprite.material.rotation = Math.random() * Math.PI * 2;
    b.sprite.material.opacity = 1.0;
    b.sprite.visible = true;
    b.startS = startScale;
    b.endS = endScale;
    b.life = life;
    b.maxLife = life;
  }

  _spawnStreak(x, y, z, vx, vy, vz, life, grav = 24, len = 1.25, canFork = false, tintHex = null, tintMix = 0) {
    const i = this.nCursor;
    this.nCursor = (this.nCursor + 1) % MAX_STREAKS;
    this.nX[i] = x; this.nY[i] = y; this.nZ[i] = z;
    this.nVx[i] = vx; this.nVy[i] = vy; this.nVz[i] = vz;
    this.nLife[i] = life; this.nMaxLife[i] = life;
    this.nGrav[i] = grav;
    this.nLen[i] = len;
    this.nCanFork[i] = canFork ? 1 : 0;
    this.nForked[i] = 0;
    this.nTint[i] = tintHex ? tintMix : 0;
    if (tintHex) {
      this._tmpColor.set(tintHex);
      this.nR[i] = this._tmpColor.r;
      this.nG[i] = this._tmpColor.g;
      this.nB[i] = this._tmpColor.b;
    }
  }

  _spawnEmber(x, y, z, vx, vy, vz, life, grav = 16) {
    const i = this.eCursor;
    this.eCursor = (this.eCursor + 1) % MAX_EMBERS;
    this.ePos[i * 3] = x;
    this.ePos[i * 3 + 1] = y;
    this.ePos[i * 3 + 2] = z;
    this.eVx[i] = vx; this.eVy[i] = vy; this.eVz[i] = vz;
    this.eLife[i] = life; this.eMaxLife[i] = life;
    this.eGrav[i] = grav;
    this.ePhase[i] = Math.random() * Math.PI * 2;
  }

  clear() {
    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_STREAKS; i++) {
      this.nLife[i] = 0;
      this.streaks.setMatrixAt(i, this._dummy.matrix);
    }
    for (let i = 0; i < MAX_EMBERS; i++) {
      this.eLife[i] = 0;
      this.ePos[i * 3 + 1] = -999;
    }
    for (const b of this.bursts) {
      b.life = 0;
      b.sprite.visible = false;
    }
    for (const fl of this.flashLights) {
      fl.life = 0;
      fl.light.intensity = 0;
    }
    this.streaks.instanceMatrix.needsUpdate = true;
    this.emberPosAttr.needsUpdate = true;
    this.emberColAttr.needsUpdate = true;
  }

  // Real grinding-wheel CHINGARI burst! Sprays tangential dual-fans along the steel seam!
  emitCollision(ax, ay, intensity = 0.7, heavy = false, colorA = '#FF7A18', colorB = '#FDE047', dirX = 0, dirY = 0) {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.86;

    // Warm molten flash illuminating both metallic tops & curved bowl wall
    this._flashLight(wx, wy, wz, heavy ? '#FFE6B0' : '#FFBA5A', heavy ? 26 : 13, heavy ? 0.30 : 0.18);
    this._spawnBurst(wx, wy, wz, heavy ? 1.15 : 0.65, heavy ? 4.2 : 2.3, heavy ? 0.22 : 0.14);

    // Compute tangent perpendicular to collision normal so chingari spray sideways like real metal grinding!
    const dLen = Math.hypot(dirX, dirY);
    const tx = dLen > 0.01 ? -dirY / dLen : 0;
    const tz = dLen > 0.01 ? dirX / dLen : 1;

    // 1. Tangential dual-fan chingari streams (the signature grinding-wheel arc!)
    const fanCount = Math.round(heavy ? 58 : 24 + intensity * 18);
    for (let i = 0; i < fanCount; i++) {
      const side = i % 2 === 0 ? 1 : -1;
      const spread = (Math.random() - 0.5) * 0.92;
      const baseAngle = Math.atan2(tz * side, tx * side) + spread;
      const spd = (heavy ? 11 : 7.5) + Math.random() * (heavy ? 20 : 12);
      const up = 3.2 + Math.random() * (heavy ? 14.5 : 8.5);
      const canFork = i % 3 === 0;
      const life = 0.32 + Math.random() * (heavy ? 0.42 : 0.28);
      this._spawnStreak(wx, wy, wz, Math.cos(baseAngle) * spd, up, Math.sin(baseAngle) * spd, life, 23, heavy ? 1.45 : 1.05, canFork);
    }

    // 2. Full 360° sparkler shower + tiny floating molten pin-dots
    const radCount = Math.round(heavy ? 36 : 14);
    for (let i = 0; i < radCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4.5 + Math.random() * (heavy ? 13 : 8);
      const up = 4.5 + Math.random() * (heavy ? 16 : 9);
      this._spawnStreak(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.28 + Math.random() * 0.34, 20, 0.95, i % 4 === 0, i % 2 === 0 ? colorA : colorB, 0.22);
    }
    const eCount = Math.round(heavy ? 38 : 16);
    for (let i = 0; i < eCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.0 + Math.random() * (heavy ? 9.5 : 5.5);
      this._spawnEmber(wx, wy, wz, Math.cos(a) * spd, 2.5 + Math.random() * 11, Math.sin(a) * spd, 0.35 + Math.random() * 0.45, 13);
    }
  }

  // Continuous roaring angle-grinder chingari fountain during locked Clash / Strike!
  emitClashGrind(ax, ay, colorA = '#FF7A18', colorB = '#FDE047', dt = 0.016) {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.92;
    if (Math.random() < 0.42) {
      this._flashLight(wx, wy, wz, '#FFC970', 12 + Math.random() * 7, 0.12);
    }
    const count = Math.max(3, Math.round(dt * 210));
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 8 + Math.random() * 18;
      const up = 4.5 + Math.random() * 14;
      this._spawnStreak(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.24 + Math.random() * 0.26, 22, 1.05, i % 5 === 0);
    }
    if (Math.random() < dt * 26) {
      this._spawnBurst(wx, wy, wz, 0.5, 1.9, 0.1);
    }
    if (Math.random() < dt * 45) {
      const a = Math.random() * Math.PI * 2;
      this._spawnEmber(wx, wy, wz, Math.cos(a) * 5, 3 + Math.random() * 8, Math.sin(a) * 5, 0.32 + Math.random() * 0.28, 12);
    }
  }

  // Massive Diwali-style chingari supernova on Strike payoff (-1000 RPM) & Burst Finish!
  emitSupernova(ax, ay, colorA = '#FF7A18', colorB = '#FDE047') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.98;
    this._flashLight(wx, wy, wz, '#FFE4A3', 32, 0.42);
    this._spawnBurst(wx, wy, wz, 1.6, 5.8, 0.28);

    for (let i = 0; i < 96; i++) {
      const a = (i / 96) * Math.PI * 2 + (Math.random() - 0.5) * 0.08;
      const spd = 13 + Math.random() * 14;
      const up = 2.5 + Math.random() * 12;
      this._spawnStreak(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.45 + Math.random() * 0.38, 16, 1.75, i % 3 === 0, i % 2 === 0 ? colorA : colorB, 0.18);
    }
    for (let i = 0; i < 58; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 3 + Math.random() * 12;
      this._spawnEmber(wx, wy, wz, Math.cos(a) * spd, 5 + Math.random() * 14, Math.sin(a) * spd, 0.55 + Math.random() * 0.45, 11);
    }
  }

  emitDash(ax, ay, dirX, dirY, colorHex = '#38BDF8') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.62;
    const len = Math.hypot(dirX, dirY) || 1;
    const bx = -(dirX / len);
    const bz = -(dirY / len);
    this._flashLight(wx, wy, wz, '#FFC46B', 9, 0.16);
    for (let i = 0; i < 28; i++) {
      const spread = (Math.random() - 0.5) * 5.2;
      const spd = 8 + Math.random() * 13;
      this._spawnStreak(wx, wy, wz, bx * spd - bz * spread, 1.2 + Math.random() * 3.8, bz * spd + bx * spread, 0.22 + Math.random() * 0.2, 16, 1.05, false, colorHex, 0.28);
    }
  }

  emitBladeWake(p, blade, dt) {
    if (!p.alive || (p.rpm || 0) < 120) return;
    const wx = p.x * this.worldScale;
    const wz = p.y * this.worldScale;
    const wy = this.bowlHeightFn(p.x, p.y) + 0.36;
    const dist = Math.hypot(p.x, p.y);
    const speed = Math.hypot(p.vx || 0, p.vy || 0);

    // Subtle fiery chingari sparks flicking off high-RPM outer rim while moving fast
    if (p.abilityActive && Math.random() < Math.min(1, dt * 48)) {
      const a = Math.random() * Math.PI * 2;
      this._spawnStreak(wx + Math.cos(a) * 1.15, wy + 0.3, wz + Math.sin(a) * 1.15, -Math.sin(a) * 9, 2 + Math.random() * 4, Math.cos(a) * 9, 0.22 + Math.random() * 0.15, 18, 0.85, false, blade.colors.primary, 0.2);
    }

    // Real outer steel wall rim grind -> blazing tangent chingari stream!
    if (dist > 268 && speed > 75 && Math.random() < Math.min(1, dt * 65)) {
      const nx = p.x / dist;
      const ny = p.y / dist;
      const tx = -ny;
      const ty = nx;
      this._spawnStreak(
        wx + nx * 0.9,
        wy,
        wz + ny * 0.9,
        tx * (8 + Math.random() * 10) - nx * 2.5,
        2.5 + Math.random() * 6.5,
        ty * (8 + Math.random() * 10) - ny * 2.5,
        0.24 + Math.random() * 0.22,
        22,
        0.92,
        Math.random() < 0.22
      );
    }

    // Low-RPM / integrity dying sputter embers
    if (((p.integrity ?? 100) < 30 || (p.rpm ?? 2000) < 700) && Math.random() < Math.min(1, dt * 28)) {
      this._spawnEmber(wx + (Math.random() - 0.5) * 1.1, wy + 0.28, wz + (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 4.2, 2.8 + Math.random() * 5.0, (Math.random() - 0.5) * 4.2, 0.28, 12);
    }
  }

  step(dt) {
    // 1. Dynamic warm molten flash lights
    for (const fl of this.flashLights) {
      if (fl.life <= 0) continue;
      fl.life -= dt;
      const frac = Math.max(0, fl.life / fl.maxLife);
      fl.light.intensity = fl.peak * frac * frac;
    }

    // 2. Contact starburst flashes
    for (const b of this.bursts) {
      if (b.life <= 0) continue;
      b.life -= dt;
      if (b.life <= 0) {
        b.sprite.visible = false;
        continue;
      }
      const p = 1 - b.life / b.maxLife;
      const s = b.startS + (b.endS - b.startS) * (1 - Math.pow(1 - p, 3));
      b.sprite.scale.set(s, s, 1);
      b.sprite.material.opacity = (1 - p) * (1 - p);
    }

    // 3. Velocity-aligned molten chingari streaks + MID-AIR FORKING + BOWL BOUNCES!
    let anyStreak = false;
    for (let i = 0; i < MAX_STREAKS; i++) {
      if (this.nLife[i] <= 0) continue;
      anyStreak = true;
      this.nLife[i] -= dt;
      if (this.nLife[i] <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.streaks.setMatrixAt(i, this._dummy.matrix);
        continue;
      }

      const frac = Math.max(0, this.nLife[i] / this.nMaxLife[i]);

      // Iconic CHINGARI mid-air crackle/fork: split into 2-3 sizzling sub-sparks!
      if (this.nCanFork[i] && !this.nForked[i] && frac < 0.42) {
        this.nForked[i] = 1;
        const forks = 2 + (i % 2);
        for (let k = 0; k < forks; k++) {
          const ang = Math.random() * Math.PI * 2;
          const fs = 4.2 + Math.random() * 6.5;
          this._spawnStreak(
            this.nX[i], this.nY[i], this.nZ[i],
            this.nVx[i] * 0.45 + Math.cos(ang) * fs,
            this.nVy[i] * 0.35 + (Math.random() - 0.15) * 6.5,
            this.nVz[i] * 0.45 + Math.sin(ang) * fs,
            0.16 + Math.random() * 0.12,
            20, 0.58, false
          );
        }
      }

      this.nVy[i] -= this.nGrav[i] * dt;
      const damp = Math.pow(0.955, dt * 60);
      this.nVx[i] *= damp;
      this.nVz[i] *= damp;
      this.nX[i] += this.nVx[i] * dt;
      this.nY[i] += this.nVy[i] * dt;
      this.nZ[i] += this.nVz[i] * dt;

      // Real steel spark bounce off the curved stadium floor (skittering orange sparks!)
      const floorY = this.bowlHeightFn(this.nX[i] / this.worldScale, this.nZ[i] / this.worldScale) + 0.08;
      if (this.nY[i] < floorY) {
        this.nY[i] = floorY;
        this.nVy[i] = Math.abs(this.nVy[i]) * 0.46;
        this.nVx[i] *= 0.84;
        this.nVz[i] *= 0.84;
      }

      const vx = this.nVx[i];
      const vy = this.nVy[i];
      const vz = this.nVz[i];
      const spd = Math.hypot(vx, vy, vz);
      this._dummy.position.set(this.nX[i], this.nY[i], this.nZ[i]);
      if (spd > 0.01) {
        this._tmpVec.set(vx / spd, vy / spd, vz / spd);
        this._dummy.quaternion.setFromUnitVectors(this._axisX, this._tmpVec);
      }
      const stretch = Math.max(0.28, Math.min(2.6, (spd / 10.5) * this.nLen[i])) * (0.4 + frac * 0.6);
      const thick = 0.55 + frac * 0.55;
      this._dummy.scale.set(stretch, thick, 1);
      this._dummy.updateMatrix();
      this.streaks.setMatrixAt(i, this._dummy.matrix);

      // True blackbody cooling color!
      sampleBlackbody(frac, this._tmpColor, 1.72);
      const mix = this.nTint[i];
      if (mix > 0) {
        this._tmpColor.r = this._tmpColor.r * (1 - mix) + this.nR[i] * frac * 1.4 * mix;
        this._tmpColor.g = this._tmpColor.g * (1 - mix) + this.nG[i] * frac * 1.4 * mix;
        this._tmpColor.b = this._tmpColor.b * (1 - mix) + this.nB[i] * frac * 1.4 * mix;
      }
      this.streaks.setColorAt(i, this._tmpColor);
    }
    if (anyStreak) {
      this.streaks.instanceMatrix.needsUpdate = true;
      if (this.streaks.instanceColor) this.streaks.instanceColor.needsUpdate = true;
    }

    // 4. Molten floating pin-dot embers
    let anyEmber = false;
    const tNow = performance.now() * 0.03;
    for (let i = 0; i < MAX_EMBERS; i++) {
      if (this.eLife[i] <= 0) continue;
      anyEmber = true;
      this.eLife[i] -= dt;
      if (this.eLife[i] <= 0) {
        this.ePos[i * 3 + 1] = -999;
        continue;
      }
      const frac = Math.max(0, this.eLife[i] / this.eMaxLife[i]);
      this.eVx[i] *= Math.pow(0.95, dt * 60);
      this.eVz[i] *= Math.pow(0.95, dt * 60);
      this.eVy[i] -= this.eGrav[i] * dt;
      const x = (this.ePos[i * 3] += this.eVx[i] * dt);
      let y = (this.ePos[i * 3 + 1] += this.eVy[i] * dt);
      const z = (this.ePos[i * 3 + 2] += this.eVz[i] * dt);
      const floorY = this.bowlHeightFn(x / this.worldScale, z / this.worldScale) + 0.08;
      if (y < floorY) {
        this.ePos[i * 3 + 1] = floorY;
        this.eVy[i] = Math.abs(this.eVy[i]) * 0.42;
      }
      sampleBlackbody(frac, this._tmpColor, 1.45 * (0.72 + 0.28 * Math.sin(tNow + this.ePhase[i])));
      this.eCol[i * 3] = this._tmpColor.r;
      this.eCol[i * 3 + 1] = this._tmpColor.g;
      this.eCol[i * 3 + 2] = this._tmpColor.b;
    }
    if (anyEmber) {
      this.emberPosAttr.needsUpdate = true;
      this.emberColAttr.needsUpdate = true;
    }
  }
}
