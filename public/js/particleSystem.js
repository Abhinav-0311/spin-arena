import * as THREE from 'three';

// High-Resolution Sparkle & Velocity-Stretched Metal Sparks VFX System
// Replaces chunky blobs & boxy cubes with:
// 1. Crisp 256x256 diffraction star sparkles (public/assets/vfx/sparkle_star.png)
// 2. Camera-facing tapered incandescent needle-spark quads (spark_streak.png)
// 3. Dynamic HDR PointLight impact flashes that genuinely light up both metal tops & bowl!

const MAX_SPARKLES = 420;
const MAX_NEEDLES = 360;
const MAX_LIGHTS = 4;

export class InteractionParticleSystem {
  constructor(scene, bowlHeightFn, worldScale) {
    this.scene = scene;
    this.bowlHeightFn = bowlHeightFn;
    this.worldScale = worldScale;

    const loader = new THREE.TextureLoader();
    this.starTex = loader.load('/assets/vfx/sparkle_star.png');
    this.starTex.colorSpace = THREE.SRGBColorSpace;
    this.needleTex = loader.load('/assets/vfx/spark_streak.png');
    this.needleTex.colorSpace = THREE.SRGBColorSpace;

    this._tmpColor = new THREE.Color();
    this._tmpVec = new THREE.Vector3();

    // ---- 1. Crisp Star Sparkles Layer (fine incandescent stars, NOT giant blobs) ----
    this.sPos = new Float32Array(MAX_SPARKLES * 3);
    this.sCol = new Float32Array(MAX_SPARKLES * 3);
    this.sVx = new Float32Array(MAX_SPARKLES);
    this.sVy = new Float32Array(MAX_SPARKLES);
    this.sVz = new Float32Array(MAX_SPARKLES);
    this.sLife = new Float32Array(MAX_SPARKLES);
    this.sMaxLife = new Float32Array(MAX_SPARKLES);
    this.sGrav = new Float32Array(MAX_SPARKLES);
    this.sDrag = new Float32Array(MAX_SPARKLES);
    this.sBr = new Float32Array(MAX_SPARKLES);
    this.sBg = new Float32Array(MAX_SPARKLES);
    this.sBb = new Float32Array(MAX_SPARKLES);
    this.sPhase = new Float32Array(MAX_SPARKLES);
    this.sCursor = 0;

    for (let i = 0; i < MAX_SPARKLES; i++) this.sPos[i * 3 + 1] = -999;

    this.starGeo = new THREE.BufferGeometry();
    this.starPosAttr = new THREE.BufferAttribute(this.sPos, 3);
    this.starColAttr = new THREE.BufferAttribute(this.sCol, 3);
    this.starPosAttr.setUsage(THREE.DynamicDrawUsage);
    this.starColAttr.setUsage(THREE.DynamicDrawUsage);
    this.starGeo.setAttribute('position', this.starPosAttr);
    this.starGeo.setAttribute('color', this.starColAttr);

    this.starPoints = new THREE.Points(
      this.starGeo,
      new THREE.PointsMaterial({
        size: 0.72,
        map: this.starTex,
        vertexColors: true,
        transparent: true,
        opacity: 1.0,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        sizeAttenuation: true,
      })
    );
    this.starPoints.frustumCulled = false;
    this.scene.add(this.starPoints);

    // ---- 2. Razor-Sharp Tapered Needle Spark Quads (InstancedMesh / Billboarded Quad Pool) ----
    const qGeo = new THREE.PlaneGeometry(1, 0.24);
    qGeo.translate(-0.42, 0, 0); // anchor near hot head so tail stretches backward cleanly!
    const qMat = new THREE.MeshBasicMaterial({
      map: this.needleTex,
      transparent: true,
      opacity: 1.0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.needles = new THREE.InstancedMesh(qGeo, qMat, MAX_NEEDLES);
    this.needles.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.needles.frustumCulled = false;

    this.nX = new Float32Array(MAX_NEEDLES);
    this.nY = new Float32Array(MAX_NEEDLES);
    this.nZ = new Float32Array(MAX_NEEDLES);
    this.nVx = new Float32Array(MAX_NEEDLES);
    this.nVy = new Float32Array(MAX_NEEDLES);
    this.nVz = new Float32Array(MAX_NEEDLES);
    this.nLife = new Float32Array(MAX_NEEDLES);
    this.nMaxLife = new Float32Array(MAX_NEEDLES);
    this.nGrav = new Float32Array(MAX_NEEDLES);
    this.nBr = new Float32Array(MAX_NEEDLES);
    this.nBg = new Float32Array(MAX_NEEDLES);
    this.nBb = new Float32Array(MAX_NEEDLES);
    this.nLen = new Float32Array(MAX_NEEDLES);
    this.nCursor = 0;

    this._dummy = new THREE.Object3D();
    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_NEEDLES; i++) {
      this.needles.setMatrixAt(i, this._dummy.matrix);
      this.needles.setColorAt(i, new THREE.Color('#FFFFFF'));
    }
    this.scene.add(this.needles);

    // ---- 3. Dynamic HDR Impact Flash Lights (real specular bounce off steel tops!) ----
    this.flashLights = [];
    for (let i = 0; i < MAX_LIGHTS; i++) {
      const pt = new THREE.PointLight('#FFF3C4', 0, 14, 1.6);
      pt.position.set(0, -50, 0);
      this.scene.add(pt);
      this.flashLights.push({ light: pt, life: 0, maxLife: 0.2, peak: 0 });
    }
    this.lightCursor = 0;
  }

  _flashLight(wx, wy, wz, colorHex, intensity = 16, duration = 0.22) {
    const slot = this.flashLights[this.lightCursor];
    this.lightCursor = (this.lightCursor + 1) % MAX_LIGHTS;
    slot.light.color.set(colorHex);
    slot.light.position.set(wx, wy + 0.55, wz);
    slot.light.intensity = intensity;
    slot.peak = intensity;
    slot.life = duration;
    slot.maxLife = duration;
  }

  _spawnSparkle(x, y, z, vx, vy, vz, life, colorHex, grav = 14, drag = 0.94, boost = 1.15) {
    const i = this.sCursor;
    this.sCursor = (this.sCursor + 1) % MAX_SPARKLES;
    this._tmpColor.set(colorHex);
    this.sPos[i * 3] = x;
    this.sPos[i * 3 + 1] = y;
    this.sPos[i * 3 + 2] = z;
    this.sVx[i] = vx;
    this.sVy[i] = vy;
    this.sVz[i] = vz;
    this.sLife[i] = life;
    this.sMaxLife[i] = life;
    this.sGrav[i] = grav;
    this.sDrag[i] = drag;
    this.sBr[i] = this._tmpColor.r * boost;
    this.sBg[i] = this._tmpColor.g * boost;
    this.sBb[i] = this._tmpColor.b * boost;
    this.sPhase[i] = Math.random() * Math.PI * 2;
  }

  _spawnNeedle(x, y, z, vx, vy, vz, life, colorHex, grav = 22, len = 1.1) {
    const i = this.nCursor;
    this.nCursor = (this.nCursor + 1) % MAX_NEEDLES;
    this._tmpColor.set(colorHex);
    this.nX[i] = x;
    this.nY[i] = y;
    this.nZ[i] = z;
    this.nVx[i] = vx;
    this.nVy[i] = vy;
    this.nVz[i] = vz;
    this.nLife[i] = life;
    this.nMaxLife[i] = life;
    this.nGrav[i] = grav;
    this.nLen[i] = len;
    this.nBr[i] = this._tmpColor.r;
    this.nBg[i] = this._tmpColor.g;
    this.nBb[i] = this._tmpColor.b;
  }

  clear() {
    for (let i = 0; i < MAX_SPARKLES; i++) {
      this.sLife[i] = 0;
      this.sPos[i * 3 + 1] = -999;
    }
    this._dummy.position.set(0, -999, 0);
    this._dummy.scale.set(0, 0, 0);
    this._dummy.updateMatrix();
    for (let i = 0; i < MAX_NEEDLES; i++) {
      this.nLife[i] = 0;
      this.needles.setMatrixAt(i, this._dummy.matrix);
    }
    for (const fl of this.flashLights) {
      fl.life = 0;
      fl.light.intensity = 0;
    }
    this.starPosAttr.needsUpdate = true;
    this.starColAttr.needsUpdate = true;
    this.needles.instanceMatrix.needsUpdate = true;
  }

  emitCollision(ax, ay, intensity = 0.7, heavy = false, colorA = '#FF7A18', colorB = '#FDE047') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.85;

    // Bright real specular flash lighting up BOTH steel tops & the stadium bowl!
    this._flashLight(wx, wy, wz, heavy ? '#FFF6D6' : '#FFE0A3', heavy ? 22 : 11, heavy ? 0.28 : 0.16);

    // Hot white-gold diffraction sparkles right at the exact contact seam
    const sCount = Math.round(heavy ? 36 : 14 + intensity * 12);
    for (let i = 0; i < sCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 2.8 + Math.random() * (heavy ? 12 : 7.5);
      const up = 2.8 + Math.random() * (heavy ? 10 : 6);
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE68A' : colorA;
      this._spawnSparkle(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.24 + Math.random() * 0.28, col, 16, 0.93, i % 3 === 0 ? 1.5 : 1.15);
    }

    // Razor-sharp incandescent steel needle sparks shooting outward & bouncing off bowl!
    const nCount = Math.round(heavy ? 48 : 20 + intensity * 16);
    for (let i = 0; i < nCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 8.5 + Math.random() * (heavy ? 18 : 11);
      const up = 3.5 + Math.random() * (heavy ? 13 : 8);
      const col = i % 4 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : i % 3 === 0 ? colorA : colorB;
      this._spawnNeedle(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.26 + Math.random() * 0.28, col, 24, heavy ? 1.15 : 0.82);
    }
  }

  emitClashGrind(ax, ay, colorA = '#38BDF8', colorB = '#FF5722', dt = 0.016) {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.92;
    if (Math.random() < 0.35) {
      this._flashLight(wx, wy, wz, '#FFF1C2', 10 + Math.random() * 6, 0.12);
    }
    const nCount = Math.max(2, Math.round(dt * 120));
    for (let i = 0; i < nCount; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 6.5 + Math.random() * 14;
      const up = 4.2 + Math.random() * 12;
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FDE047' : Math.random() > 0.5 ? colorA : colorB;
      this._spawnNeedle(wx, wy, wz, Math.cos(a) * spd, up, Math.sin(a) * spd, 0.2 + Math.random() * 0.2, col, 22, 0.76);
    }
    if (Math.random() < dt * 28) {
      this._spawnSparkle(wx, wy, wz, (Math.random() - 0.5) * 4, 2 + Math.random() * 4, (Math.random() - 0.5) * 4, 0.18 + Math.random() * 0.14, '#FFFFFF', 6, 0.9, 1.55);
    }
  }

  emitSupernova(ax, ay, colorA = '#38BDF8', colorB = '#FF5722') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.98;
    this._flashLight(wx, wy, wz, '#FFFFFF', 28, 0.38);
    for (let i = 0; i < 64; i++) {
      const a = (i / 64) * Math.PI * 2;
      const spd = 12 + Math.random() * 10;
      const col = i % 3 === 0 ? '#FFFFFF' : i % 2 === 0 ? colorA : colorB;
      this._spawnNeedle(wx, wy, wz, Math.cos(a) * spd, 2 + Math.random() * 8, Math.sin(a) * spd, 0.42 + Math.random() * 0.25, col, 10, 1.55);
    }
    for (let i = 0; i < 42; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 4 + Math.random() * 10;
      this._spawnSparkle(wx, wy, wz, Math.cos(a) * spd, 4 + Math.random() * 12, Math.sin(a) * spd, 0.38 + Math.random() * 0.3, i % 2 === 0 ? '#FFFFFF' : '#FDE047', 12, 0.94, 1.45);
    }
  }

  emitDash(ax, ay, dirX, dirY, colorHex = '#38BDF8') {
    const wx = ax * this.worldScale;
    const wz = ay * this.worldScale;
    const wy = this.bowlHeightFn(ax, ay) + 0.65;
    const len = Math.hypot(dirX, dirY) || 1;
    const bx = -(dirX / len);
    const bz = -(dirY / len);
    this._flashLight(wx, wy, wz, colorHex, 8, 0.16);
    for (let i = 0; i < 20; i++) {
      const spread = (Math.random() - 0.5) * 4.2;
      const spd = 6.5 + Math.random() * 10;
      this._spawnNeedle(wx, wy, wz, bx * spd - bz * spread, 1.2 + Math.random() * 2.5, bz * spd + bx * spread, 0.2 + Math.random() * 0.18, i % 3 === 0 ? '#FFFFFF' : colorHex, 10, 0.9);
    }
  }

  emitBladeWake(p, blade, dt) {
    if (!p.alive || (p.rpm || 0) < 120) return;
    const wx = p.x * this.worldScale;
    const wz = p.y * this.worldScale;
    const wy = this.bowlHeightFn(p.x, p.y) + 0.42;
    const dist = Math.hypot(p.x, p.y);
    const speed = Math.hypot(p.vx || 0, p.vy || 0);

    // Subtle delicate elemental sparkles swirling around fast-moving tops
    if (Math.random() < Math.min(1, dt * (p.abilityActive ? 34 : speed > 130 ? 16 : 6))) {
      const a = Math.random() * Math.PI * 2;
      const rr = 1.05 + Math.random() * 0.35;
      const col = p.defenseActive ? '#22C55E' : p.abilityActive ? '#FFFFFF' : blade.colors.accent;
      this._spawnSparkle(
        wx + Math.cos(a) * rr,
        wy + 0.35,
        wz + Math.sin(a) * rr,
        -(p.vx || 0) * 0.008 + Math.cos(a + 1.4) * 2.2,
        1.2 + Math.random() * 2.0,
        -(p.vy || 0) * 0.008 + Math.sin(a + 1.4) * 2.2,
        0.22 + Math.random() * 0.18,
        col,
        4.0,
        0.94,
        p.abilityActive ? 1.4 : 0.95
      );
    }

    // Crisp rim scrape needles when grinding the outer bowl wall!
    if (dist > 280 && speed > 85 && Math.random() < Math.min(1, dt * 44)) {
      this._spawnNeedle(
        wx,
        wy - 0.05,
        wz,
        -(p.vx || 0) * 0.015 + (Math.random() - 0.5) * 3.8,
        2.6 + Math.random() * 5.2,
        -(p.vy || 0) * 0.015 + (Math.random() - 0.5) * 3.8,
        0.2 + Math.random() * 0.16,
        '#FDE047',
        22,
        0.65
      );
    }

    // Low-RPM / integrity warning sparks
    if (((p.integrity ?? 100) < 30 || (p.rpm ?? 2000) < 700) && Math.random() < Math.min(1, dt * 20)) {
      this._spawnSparkle(wx + (Math.random() - 0.5) * 1.1, wy + 0.35, wz + (Math.random() - 0.5) * 1.1, (Math.random() - 0.5) * 3.5, 3.0 + Math.random() * 4.0, (Math.random() - 0.5) * 3.5, 0.22, '#EF4444', 12, 0.92, 1.15);
    }
  }

  step(dt) {
    // 1. Dynamic impact lights decay smoothly
    for (const fl of this.flashLights) {
      if (fl.life <= 0) continue;
      fl.life -= dt;
      const frac = Math.max(0, fl.life / fl.maxLife);
      fl.light.intensity = fl.peak * frac * frac;
    }

    // 2. Step crisp twinkling star sparkles
    let anyStar = false;
    const tNow = performance.now() * 0.025;
    for (let i = 0; i < MAX_SPARKLES; i++) {
      if (this.sLife[i] <= 0) continue;
      anyStar = true;
      this.sLife[i] -= dt;
      if (this.sLife[i] <= 0) {
        this.sPos[i * 3 + 1] = -999;
        continue;
      }
      const d = Math.pow(this.sDrag[i], dt * 60);
      this.sVx[i] *= d;
      this.sVz[i] *= d;
      this.sVy[i] -= this.sGrav[i] * dt;
      const x = (this.sPos[i * 3] += this.sVx[i] * dt);
      let y = (this.sPos[i * 3 + 1] += this.sVy[i] * dt);
      const z = (this.sPos[i * 3 + 2] += this.sVz[i] * dt);
      const floorY = this.bowlHeightFn(x / this.worldScale, z / this.worldScale) + 0.1;
      if (y < floorY) {
        y = floorY;
        this.sPos[i * 3 + 1] = y;
        this.sVy[i] = Math.abs(this.sVy[i]) * 0.42;
      }
      const fade = Math.max(0, this.sLife[i] / this.sMaxLife[i]);
      const twinkle = 0.72 + 0.28 * Math.sin(tNow + this.sPhase[i]);
      const k = fade * twinkle;
      this.sCol[i * 3] = this.sBr[i] * k;
      this.sCol[i * 3 + 1] = this.sBg[i] * k;
      this.sCol[i * 3 + 2] = this.sBb[i] * k;
    }
    if (anyStar) {
      this.starPosAttr.needsUpdate = true;
      this.starColAttr.needsUpdate = true;
    }

    // 3. Step velocity-aligned razor-sharp tapered needle sparks (with bowl bounce!)
    let anyNeedle = false;
    const axisX = new THREE.Vector3(1, 0, 0);
    for (let i = 0; i < MAX_NEEDLES; i++) {
      if (this.nLife[i] <= 0) continue;
      anyNeedle = true;
      this.nLife[i] -= dt;
      if (this.nLife[i] <= 0) {
        this._dummy.position.set(0, -999, 0);
        this._dummy.scale.set(0, 0, 0);
        this._dummy.updateMatrix();
        this.needles.setMatrixAt(i, this._dummy.matrix);
        continue;
      }
      this.nVy[i] -= this.nGrav[i] * dt;
      const damp = Math.pow(0.955, dt * 60);
      this.nVx[i] *= damp;
      this.nVz[i] *= damp;
      this.nX[i] += this.nVx[i] * dt;
      this.nY[i] += this.nVy[i] * dt;
      this.nZ[i] += this.nVz[i] * dt;

      const floorY = this.bowlHeightFn(this.nX[i] / this.worldScale, this.nZ[i] / this.worldScale) + 0.08;
      if (this.nY[i] < floorY) {
        this.nY[i] = floorY;
        this.nVy[i] = Math.abs(this.nVy[i]) * 0.48;
        this.nVx[i] *= 0.82;
        this.nVz[i] *= 0.82;
      }

      const vx = this.nVx[i];
      const vy = this.nVy[i];
      const vz = this.nVz[i];
      const spd = Math.hypot(vx, vy, vz);
      const fade = Math.max(0, this.nLife[i] / this.nMaxLife[i]);
      this._dummy.position.set(this.nX[i], this.nY[i], this.nZ[i]);
      if (spd > 0.01) {
        this._tmpVec.set(vx / spd, vy / spd, vz / spd);
        this._dummy.quaternion.setFromUnitVectors(axisX, this._tmpVec);
      }
      const stretch = Math.max(0.25, Math.min(2.2, (spd / 12) * this.nLen[i])) * (0.45 + fade * 0.55);
      const thick = 0.55 + fade * 0.55;
      this._dummy.scale.set(stretch, thick, 1);
      this._dummy.updateMatrix();
      this.needles.setMatrixAt(i, this._dummy.matrix);

      this._tmpColor.setRGB(this.nBr[i] * fade * 1.45, this.nBg[i] * fade * 1.45, this.nBb[i] * fade * 1.45);
      this.needles.setColorAt(i, this._tmpColor);
    }
    if (anyNeedle) {
      this.needles.instanceMatrix.needsUpdate = true;
      if (this.needles.instanceColor) this.needles.instanceColor.needsUpdate = true;
    }
  }
}
