import { ARENA_CONFIG, getBladeById } from '/shared/blades.js';
import { getBladeSprite } from './sprites.js';
import { EnvironmentRenderer } from './environmentRenderer.js';

// True 2.5D / Isometric 3D Camera Constants
const TILT_Y = 0.56;       // ~34 deg elevation from horizontal -> strong isometric 3D depth
const BOWL_DEPTH = 46;     // Physical concavity depth of the Beystadium bowl
const Z_SCALE = 1.05;      // Vertical height exaggeration for dramatic stacked tops

function bowlZ(x, y) {
  const r = Math.hypot(x, y);
  const t = Math.min(1.08, r / ARENA_CONFIG.RADIUS);
  // Parabolic stadium dish rising steeply near the rim
  return t * t * BOWL_DEPTH;
}

export class ArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.particles = []; // 3D particles {x,y,z,vx,vy,vz,life,maxLife,size,color}
    this.debris = [];    // 3D burst shards
    this.shockwaves = [];
    this.scuffs = [];
    this.callouts = [];
    this.trails = new Map(); // playerId -> [{x,y,z}]
    this.shake = 0;
    this.hitstopTimer = 0;
    this.flashAlpha = 0;
    this.camZoom = 1.0;
    this.camX = 0;
    this.camY = 0;
    this.width = 0;
    this.height = 0;
    this.dpr = 1;
    this._stadiumCache = new Map();
    this.env = new EnvironmentRenderer();
    this.resize();
  }

  resize() {
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.width = window.innerWidth;
    this.height = window.innerHeight;
    this.canvas.width = Math.round(this.width * this.dpr);
    this.canvas.height = Math.round(this.height * this.dpr);
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
  }

  project(x, y, z = 0) {
    return {
      sx: x,
      sy: y * TILT_Y - z * Z_SCALE,
    };
  }

  clearMatchEffects() {
    this.particles.length = 0;
    this.debris.length = 0;
    this.shockwaves.length = 0;
    this.scuffs.length = 0;
    this.callouts.length = 0;
    this.trails.clear();
    this.flashAlpha = 0;
    this.camZoom = 1.0;
    this.camX = 0;
    this.camY = 0;
  }

  addCallout(x, y, text, color = '#FF5722', size = 20) {
    this.callouts.push({
      x,
      y,
      z: bowlZ(x, y) + 48,
      vz: 65,
      text,
      color,
      size,
      life: 0.9,
      maxLife: 0.9,
    });
  }

  addImpact(x, y, intensity = 0.7, heavy = false) {
    const baseZ = bowlZ(x, y) + 16;
    const count = Math.round(16 + intensity * 30);
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = 110 + Math.random() * (280 + intensity * 320);
      this.particles.push({
        x,
        y,
        z: baseZ + Math.random() * 8,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 180 + Math.random() * (280 + intensity * 240), // Arc upward in 3D!
        life: 0.28 + Math.random() * 0.36,
        maxLife: 0.64,
        size: 1.8 + Math.random() * 2.4,
        color: i % 4 === 0 ? '#FFFFFF' : i % 2 === 0 ? '#FF5722' : '#FACC15',
      });
    }

    this.scuffs.push({
      x,
      y,
      r: 9 + intensity * 16,
      life: 5.0,
      maxLife: 5.0,
    });
    if (this.scuffs.length > 26) this.scuffs.shift();

    this.shockwaves.push({
      x,
      y,
      z: baseZ,
      r: 12,
      maxR: 68 + intensity * 105,
      life: 0.34,
      maxLife: 0.34,
      color: heavy ? '#FF5722' : '#FBBF24',
    });

    this.shake = Math.min(16, this.shake + (heavy ? 11.5 : 4.2));
    if (heavy) {
      this.hitstopTimer = 0.026;
      this.flashAlpha = 0.24;
      this.addCallout(x, y, 'CLASH!', '#FACC15', 22);
    }
  }

  addBurst(x, y) {
    this.addImpact(x, y, 1.0, true);
    const bz = bowlZ(x, y) + 20;
    this.flashAlpha = 0.45;

    // Physical 3D exploding blade shards
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2 + Math.random() * 0.3;
      const spd = 160 + Math.random() * 220;
      this.debris.push({
        x,
        y,
        z: bz,
        vx: Math.cos(a) * spd,
        vy: Math.sin(a) * spd,
        vz: 300 + Math.random() * 260,
        rot: Math.random() * Math.PI * 2,
        vrot: (Math.random() - 0.5) * 18,
        size: 6 + Math.random() * 8,
        color: i % 2 === 0 ? '#FF5722' : '#CBD5E1',
        life: 1.2 + Math.random() * 0.5,
        maxLife: 1.7,
      });
    }

    this.shockwaves.push({
      x,
      y,
      z: bz,
      r: 16,
      maxR: 260,
      life: 0.65,
      maxLife: 0.65,
      color: '#FF5722',
    });
    this.shockwaves.push({
      x,
      y,
      z: bz + 12,
      r: 8,
      maxR: 180,
      life: 0.45,
      maxLife: 0.45,
      color: '#FFFFFF',
    });
    this.addCallout(x, y, 'BURST FINISH!', '#FF5722', 28);
    this.shake = 20;
  }

  setCameraTarget(zoom = 1.0, x = 0, y = 0) {
    this.camZoom += (zoom - this.camZoom) * 0.1;
    this.camX += (x - this.camX) * 0.1;
    this.camY += (y - this.camY) * 0.1;
  }

  stepEffects(dt, players = []) {
    this.env.step(dt);
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
    }
    this.shake = Math.max(0, this.shake - dt * 38);
    this.flashAlpha = Math.max(0, this.flashAlpha - dt * 1.5);

    // 3D trails following curved bowl height
    for (const p of players) {
      if (!p.alive || p.rpm < 150) {
        this.trails.delete(p.id);
        continue;
      }
      let arr = this.trails.get(p.id);
      if (!arr) {
        arr = [];
        this.trails.set(p.id, arr);
      }
      arr.push({ x: p.x, y: p.y, z: bowlZ(p.x, p.y) + 12 });
      if (arr.length > 16) arr.shift();
    }

    // 3D sparks with gravity & floor bounce
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vz -= 1050 * dt;
      p.z += p.vz * dt;
      const floor = bowlZ(p.x, p.y) + 2;
      if (p.z < floor) {
        p.z = floor;
        p.vz = Math.abs(p.vz) * 0.42;
        p.vx *= 0.72;
        p.vy *= 0.72;
      }
      p.life -= dt;
      if (p.life <= 0) this.particles.splice(i, 1);
    }

    // 3D burst debris shards
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.x += d.vx * dt;
      d.y += d.vy * dt;
      d.vz -= 980 * dt;
      d.z += d.vz * dt;
      d.rot += d.vrot * dt;
      const floor = bowlZ(d.x, d.y) + 4;
      if (d.z < floor) {
        d.z = floor;
        d.vz = Math.abs(d.vz) * 0.48;
        d.vx *= 0.78;
        d.vy *= 0.78;
      }
      d.life -= dt;
      if (d.life <= 0) this.debris.splice(i, 1);
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const s = this.shockwaves[i];
      s.life -= dt;
      const t = 1 - s.life / s.maxLife;
      const eased = 1 - Math.pow(1 - t, 3);
      s.r = 12 + (s.maxR - 12) * eased;
      if (s.life <= 0) this.shockwaves.splice(i, 1);
    }

    for (let i = this.scuffs.length - 1; i >= 0; i--) {
      this.scuffs[i].life -= dt;
      if (this.scuffs[i].life <= 0) this.scuffs.splice(i, 1);
    }

    for (let i = this.callouts.length - 1; i >= 0; i--) {
      const c = this.callouts[i];
      c.z += c.vz * dt;
      c.vz *= 0.94;
      c.life -= dt;
      if (c.life <= 0) this.callouts.splice(i, 1);
    }
  }

  _getStadiumCache(isDark) {
    const key = isDark ? 'dark' : 'light';
    if (this._stadiumCache.has(key)) return this._stadiumCache.get(key);

    const R = ARENA_CONFIG.RADIUS;
    const outer = ARENA_CONFIG.RIM_OUTER;
    const w = 1040;
    const h = 760;
    const cx = w / 2;
    const cy = h / 2 - 8;

    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    const ctx = c.getContext('2d');

    ctx.save();
    ctx.translate(cx, cy);

    // 1. Massive grounded cast shadow below the 3D stadium chassis
    ctx.beginPath();
    ctx.ellipse(0, 74, outer + 52, (outer + 46) * TILT_Y, 0, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.68)' : 'rgba(0,0,0,0.22)';
    ctx.fill();

    // 2. Extruded lower 3D armor chassis wall (thick front vertical skirt)
    const wallHeight = 56;
    const skirtGrad = ctx.createLinearGradient(-outer - 22, 0, outer + 22, 0);
    if (isDark) {
      skirtGrad.addColorStop(0, '#1C1D22');
      skirtGrad.addColorStop(0.28, '#2D3038');
      skirtGrad.addColorStop(0.5, '#3E424C');
      skirtGrad.addColorStop(0.75, '#25272E');
      skirtGrad.addColorStop(1, '#141519');
    } else {
      skirtGrad.addColorStop(0, '#B9B2A4');
      skirtGrad.addColorStop(0.3, '#DDD8CE');
      skirtGrad.addColorStop(0.5, '#F5F2EB');
      skirtGrad.addColorStop(0.78, '#CFC8BA');
      skirtGrad.addColorStop(1, '#A9A192');
    }

    // Draw extruded side cylinder wall from top rim down by wallHeight
    ctx.beginPath();
    ctx.ellipse(0, -18, outer + 30, (outer + 30) * TILT_Y, 0, 0, Math.PI, false);
    ctx.lineTo(-(outer + 30), wallHeight - 18);
    ctx.ellipse(0, wallHeight - 18, outer + 30, (outer + 30) * TILT_Y, 0, Math.PI, 0, true);
    ctx.closePath();
    ctx.fillStyle = skirtGrad;
    ctx.fill();
    ctx.lineWidth = 2;
    ctx.strokeStyle = isDark ? '#101114' : '#9E9688';
    ctx.stroke();

    // Glowing orange energy vents on the front 3D stadium wall
    [-190, 0, 190].forEach((angOffset) => {
      const a = Math.PI / 2 + angOffset * 0.003;
      const vx = Math.cos(a) * (outer + 29);
      const vy = Math.sin(a) * (outer + 29) * TILT_Y + 12;
      ctx.fillStyle = '#FF5722';
      ctx.globalAlpha = 0.85;
      ctx.beginPath();
      ctx.roundRect(vx - 26, vy - 5, 52, 10, 4);
      ctx.fill();
      ctx.globalAlpha = 1;
    });

    // 3. Top beveled octagonal/circular armored stadium deck
    const topDeckY = -BOWL_DEPTH * Z_SCALE;
    const deckGrad = ctx.createLinearGradient(0, topDeckY - outer * TILT_Y, 0, topDeckY + outer * TILT_Y);
    if (isDark) {
      deckGrad.addColorStop(0, '#464A55');
      deckGrad.addColorStop(0.5, '#2E3138');
      deckGrad.addColorStop(1, '#23252B');
    } else {
      deckGrad.addColorStop(0, '#FFFFFF');
      deckGrad.addColorStop(0.5, '#E8E4DA');
      deckGrad.addColorStop(1, '#CFC8BA');
    }
    ctx.beginPath();
    ctx.ellipse(0, topDeckY, outer + 30, (outer + 30) * TILT_Y, 0, 0, Math.PI * 2);
    ctx.fillStyle = deckGrad;
    ctx.fill();
    ctx.lineWidth = 3;
    ctx.strokeStyle = isDark ? '#5A5E6A' : '#BCB4A4';
    ctx.stroke();

    // 4. 4 Heavy 3D corner anchor clamps rising above deck
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const lx = Math.cos(a) * (outer + 6);
      const ly = Math.sin(a) * (outer + 6) * TILT_Y + topDeckY;
      // Vertical clamp pillar shadow
      ctx.fillStyle = isDark ? '#181A1F' : '#ABA393';
      ctx.beginPath();
      ctx.roundRect(lx - 26, ly - 16, 52, 34, 8);
      ctx.fill();
      // Top bevel face
      ctx.fillStyle = isDark ? '#3B3E47' : '#EFECE4';
      ctx.strokeStyle = isDark ? '#585C68' : '#BDB5A4';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(lx - 26, ly - 24, 52, 26, 8);
      ctx.fill();
      ctx.stroke();
      // Orange safety stripe
      ctx.fillStyle = '#FF5722';
      ctx.fillRect(lx - 14, ly - 14, 28, 4);
    }

    // 5. Recessed inner concave 3D bowl wall (visible deep curved interior!)
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(0, topDeckY, R + 4, (R + 4) * TILT_Y, 0, 0, Math.PI * 2);
    ctx.clip();

    // Inner back wall drop gradient (shows deep vertical bowl drop!)
    const innerWallGrad = ctx.createLinearGradient(0, topDeckY - R * TILT_Y, 0, topDeckY + R * TILT_Y);
    if (isDark) {
      innerWallGrad.addColorStop(0, '#0F1013');
      innerWallGrad.addColorStop(0.32, '#1D1F25');
      innerWallGrad.addColorStop(0.62, '#2B2E36');
      innerWallGrad.addColorStop(1, '#373B45');
    } else {
      innerWallGrad.addColorStop(0, '#BEB7A8');
      innerWallGrad.addColorStop(0.35, '#DBD6CA');
      innerWallGrad.addColorStop(0.68, '#F2EFE8');
      innerWallGrad.addColorStop(1, '#FFFFFF');
    }
    ctx.fillStyle = innerWallGrad;
    ctx.fillRect(-R - 10, topDeckY - R * TILT_Y - 10, (R + 10) * 2, (R * TILT_Y + 20) * 2);

    // Draw true 3D contour rings stepping down the curved parabolic dish!
    for (let step = 14; step >= 0; step--) {
      const frac = step / 14;
      const rr = frac * R;
      const zz = frac * frac * BOWL_DEPTH;
      const ringY = -zz * Z_SCALE;

      ctx.beginPath();
      ctx.ellipse(0, ringY, rr, rr * TILT_Y, 0, 0, Math.PI * 2);

      // Subtle shading between rings for unmistakable concave bowl depth
      if (step % 2 === 0) {
        ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.055)' : 'rgba(0,0,0,0.065)';
        ctx.lineWidth = 1.4;
        ctx.stroke();
      }
      if (step === 11) {
        ctx.strokeStyle = isDark ? 'rgba(255,87,34,0.32)' : 'rgba(234,88,12,0.28)';
        ctx.lineWidth = 2.5;
        ctx.stroke();
      }
    }

    // Center floor dish bright pool light
    const pool = ctx.createRadialGradient(0, 0, 12, 0, 0, R * 0.62);
    if (isDark) {
      pool.addColorStop(0, 'rgba(255,255,255,0.11)');
      pool.addColorStop(0.55, 'rgba(255,87,34,0.06)');
      pool.addColorStop(1, 'rgba(0,0,0,0)');
    } else {
      pool.addColorStop(0, 'rgba(255,255,255,0.72)');
      pool.addColorStop(1, 'rgba(255,255,255,0)');
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, R * 0.62, R * 0.62 * TILT_Y, 0, 0, Math.PI * 2);
    ctx.fillStyle = pool;
    ctx.fill();

    // Isometric arena grid lines projected onto curved bowl
    ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
    ctx.lineWidth = 1.5;
    for (let deg = 0; deg < 180; deg += 45) {
      const a = (deg * Math.PI) / 180;
      ctx.beginPath();
      for (let s = -20; s <= 20; s++) {
        const d = (s / 20) * R;
        const x = Math.cos(a) * d;
        const y = Math.sin(a) * d;
        const p = this.project(x, y, bowlZ(x, y));
        if (s === -20) ctx.moveTo(p.sx, p.sy);
        else ctx.lineTo(p.sx, p.sy);
      }
      ctx.stroke();
    }

    // Center clash rings at bowl bottom (z = 0)
    ctx.beginPath();
    ctx.ellipse(0, 0, 52, 52 * TILT_Y, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isDark ? 'rgba(255,87,34,0.55)' : 'rgba(234,88,12,0.45)';
    ctx.lineWidth = 2.6;
    ctx.stroke();

    ctx.beginPath();
    ctx.ellipse(0, 0, 22, 22 * TILT_Y, 0, 0, Math.PI * 2);
    ctx.strokeStyle = isDark ? 'rgba(34,197,94,0.48)' : 'rgba(21,128,61,0.38)';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.restore();

    // 6. Sharp glowing top ring-out lip rim
    ctx.beginPath();
    ctx.ellipse(0, topDeckY, R + 4, (R + 4) * TILT_Y, 0, 0, Math.PI * 2);
    ctx.strokeStyle = '#FF5722';
    ctx.globalAlpha = 0.6;
    ctx.lineWidth = 3.5;
    ctx.stroke();
    ctx.globalAlpha = 1;

    ctx.restore();
    this._stadiumCache.set(key, { canvas: c, cx, cy });
    return this._stadiumCache.get(key);
  }

  render(players, localId, isDark = true, isClash = false) {
    const ctx = this.ctx;
    const w = this.width;
    const h = this.height;

    // 11-technique procedural mountain cliff, waterfall, deck, reflection, mist & bloom environment
    this.env.render(ctx, w, h, isDark);

    const cx = w / 2;
    const cy = h / 2 + 12;
    const baseScale = Math.max(0.45, Math.min(1.16, Math.min((w - 28) / 860, (h - 140) / 560)));

    // Dynamic isometric camera zoom during Clash Struggle
    if (isClash && players.length >= 2) {
      const mx = (players[0].x + players[1].x) * 0.5;
      const my = (players[0].y + players[1].y) * 0.5;
      const mp = this.project(mx, my, bowlZ(mx, my));
      this.setCameraTarget(1.32, mp.sx * 0.55, mp.sy * 0.55);
    } else {
      this.setCameraTarget(1.0, 0, 0);
    }

    const scale = baseScale * this.camZoom;
    const shakeX = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 1.5 : 0;
    const shakeY = this.shake > 0 ? (Math.random() - 0.5) * this.shake * 1.5 : 0;

    ctx.save();
    ctx.translate(cx + shakeX, cy + shakeY);
    ctx.scale(scale, scale);
    ctx.translate(-this.camX, -this.camY);

    // Draw cached isometric 3D stadium
    const st = this._getStadiumCache(isDark);
    ctx.drawImage(st.canvas, -st.cx, -st.cy);

    // Projected scorch marks on curved bowl floor
    for (const sc of this.scuffs) {
      const p = this.project(sc.x, sc.y, bowlZ(sc.x, sc.y));
      ctx.globalAlpha = Math.max(0, (sc.life / sc.maxLife) * 0.28);
      ctx.fillStyle = isDark ? '#FF5722' : '#57534E';
      ctx.beginPath();
      ctx.ellipse(p.sx, p.sy, sc.r, sc.r * TILT_Y, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // 3D velocity ribbon trails
    for (const pl of players) {
      const pts = this.trails.get(pl.id);
      if (!pts || pts.length < 3) continue;
      const blade = getBladeById(pl.bladeId);
      ctx.save();
      ctx.lineCap = 'round';
      for (let i = 1; i < pts.length; i++) {
        const a = this.project(pts[i - 1].x, pts[i - 1].y, pts[i - 1].z);
        const b = this.project(pts[i].x, pts[i].y, pts[i].z);
        const t = i / pts.length;
        ctx.beginPath();
        ctx.moveTo(a.sx, a.sy);
        ctx.lineTo(b.sx, b.sy);
        ctx.strokeStyle = pl.abilityActive ? '#FF5722' : blade.colors.primary;
        ctx.globalAlpha = t * 0.44;
        ctx.lineWidth = t * (pl.abilityActive ? 22 : 13);
        ctx.stroke();
      }
      ctx.restore();
    }

    // 3D isometric shockwave rings along the stadium surface
    for (const s of this.shockwaves) {
      const p = this.project(s.x, s.y, s.z);
      const alpha = Math.max(0, s.life / s.maxLife);
      ctx.beginPath();
      ctx.ellipse(p.sx, p.sy, s.r, s.r * TILT_Y, 0, 0, Math.PI * 2);
      ctx.strokeStyle = s.color;
      ctx.globalAlpha = alpha * 0.85;
      ctx.lineWidth = 4.5 * alpha + 1;
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // Depth-sorted blades (painter's algorithm by world y so front blade overlaps back blade!)
    const sorted = [...players].filter((p) => p.alive || p.rpm > 0).sort((a, b) => a.y - b.y);
    for (const p of sorted) {
      this._drawBlade3D(ctx, p, p.id === localId, isDark);
    }

    // 3D burst debris shards
    for (const d of this.debris) {
      const p = this.project(d.x, d.y, d.z);
      const alpha = Math.min(1, (d.life / d.maxLife) * 2);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.sx, p.sy);
      ctx.rotate(d.rot);
      ctx.fillStyle = d.color;
      ctx.strokeStyle = '#111215';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(-d.size, -d.size * 0.4);
      ctx.lineTo(d.size, 0);
      ctx.lineTo(-d.size * 0.4, d.size * 0.6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // 3D volumetric spark streaks arcing upward
    ctx.save();
    for (const pt of this.particles) {
      const p1 = this.project(pt.x, pt.y, pt.z);
      const p2 = this.project(pt.x - pt.vx * 0.036, pt.y - pt.vy * 0.036, pt.z - pt.vz * 0.036);
      const alpha = Math.max(0, pt.life / pt.maxLife);
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = pt.color;
      ctx.lineWidth = pt.size;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(p1.sx, p1.sy);
      ctx.lineTo(p2.sx, p2.sy);
      ctx.stroke();
    }
    ctx.restore();

    // Floating 3D combat callouts
    for (const c of this.callouts) {
      const p = this.project(c.x, c.y, c.z);
      const alpha = Math.min(1, (c.life / c.maxLife) * 1.6);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = `800 ${c.size}px "Instrument Sans", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4.5;
      ctx.strokeStyle = 'rgba(0,0,0,0.72)';
      ctx.strokeText(c.text, p.sx, p.sy);
      ctx.fillStyle = c.color;
      ctx.fillText(c.text, p.sx, p.sy);
      ctx.restore();
    }

    ctx.restore();

    if (this.flashAlpha > 0.01) {
      ctx.fillStyle = `rgba(255,255,255,${this.flashAlpha * 0.42})`;
      ctx.fillRect(0, 0, w, h);
    }
  }

  _drawBlade3D(ctx, p, isLocal, isDark) {
    const blade = getBladeById(p.bladeId);
    const sprite = getBladeSprite(blade, 192);
    const r = ARENA_CONFIG.BLADE_RADIUS;
    const groundZ = bowlZ(p.x, p.y);
    const wobX = p.wobble > 0 ? Math.sin(performance.now() * 0.044) * p.wobble * 6 : 0;
    const wobY = p.wobble > 0 ? Math.cos(performance.now() * 0.039) * p.wobble * 4 : 0;

    // 1. Contact shadow on the curved bowl floor
    const ground = this.project(p.x, p.y, groundZ);
    ctx.beginPath();
    ctx.ellipse(ground.sx + 2, ground.sy + 4, r * 1.12, r * 1.12 * TILT_Y, 0, 0, Math.PI * 2);
    ctx.fillStyle = isDark ? 'rgba(0,0,0,0.62)' : 'rgba(0,0,0,0.24)';
    ctx.fill();

    // 2. Orbiting Charge / Ability / Defense ring projected flat on bowl surface
    if (isLocal) {
      ctx.beginPath();
      ctx.ellipse(
        ground.sx,
        ground.sy,
        r * 1.38,
        r * 1.38 * TILT_Y,
        0,
        -Math.PI / 2,
        -Math.PI / 2 + (Math.PI * 2 * (p.charge || 0)) / 100
      );
      ctx.strokeStyle = p.charge >= 65 ? '#FF5722' : '#22C55E';
      ctx.lineWidth = 3.5;
      ctx.stroke();
    }

    if (p.abilityActive || p.defenseActive) {
      const pulse = 1.48 + Math.sin(performance.now() * 0.024) * 0.1;
      ctx.beginPath();
      ctx.ellipse(ground.sx, ground.sy, r * pulse, r * pulse * TILT_Y, 0, 0, Math.PI * 2);
      ctx.strokeStyle = p.abilityActive ? '#FF5722' : '#22C55E';
      ctx.lineWidth = 4;
      ctx.globalAlpha = 0.85;
      ctx.stroke();
      ctx.globalAlpha = 1;
    }

    // 3. Performance Tip (Driver) cone touching bowl floor at z=0..8
    const tipBase = this.project(p.x + wobX * 0.3, p.y + wobY * 0.3, groundZ);
    const tipTop = this.project(p.x + wobX * 0.5, p.y + wobY * 0.5, groundZ + 9);
    ctx.beginPath();
    ctx.moveTo(tipBase.sx, tipBase.sy);
    ctx.lineTo(tipTop.sx - 11, tipTop.sy);
    ctx.lineTo(tipTop.sx + 11, tipTop.sy);
    ctx.closePath();
    ctx.fillStyle = blade.colors.accent;
    ctx.fill();
    ctx.strokeStyle = '#111215';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 4. Spin Track cylindrical mid-tier (z = 8..13)
    const trackMid = this.project(p.x + wobX * 0.65, p.y + wobY * 0.65, groundZ + 11);
    ctx.beginPath();
    ctx.ellipse(trackMid.sx, trackMid.sy, r * 0.68, r * 0.68 * TILT_Y, 0, 0, Math.PI * 2);
    ctx.fillStyle = blade.colors.secondary;
    ctx.fill();
    ctx.strokeStyle = '#0F1013';
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // 5. True 3D Extruded Fusion Wheel (7 stacked isometric sprite slices from z=13 to z=26!)
    const drawSize = r * 2.48;
    const slices = 7;
    for (let s = 0; s < slices; s++) {
      const zSlice = groundZ + 12 + s * 2.1;
      const sp = this.project(p.x + wobX, p.y + wobY, zSlice);
      ctx.save();
      ctx.translate(sp.sx, sp.sy);
      ctx.scale(1, TILT_Y); // Perspective foreshortening of each stacked disc!
      ctx.rotate(p.angle);
      if (s < slices - 1) {
        // Slightly darken lower extruded metal slices for crisp 3D volume
        ctx.globalAlpha = 0.78 + (s / slices) * 0.22;
      } else {
        ctx.globalAlpha = 1;
      }
      ctx.drawImage(sprite, -drawSize / 2, -drawSize / 2, drawSize, drawSize);
      ctx.restore();
    }

    // 6. Raised top Face Bolt dome cap (z = 27..30)
    const capPos = this.project(p.x + wobX, p.y + wobY, groundZ + 27);
    const capGrad = ctx.createRadialGradient(capPos.sx - 4, capPos.sy - 3, 1, capPos.sx, capPos.sy, 11);
    capGrad.addColorStop(0, '#FFFFFF');
    capGrad.addColorStop(0.55, blade.colors.core);
    capGrad.addColorStop(1, blade.colors.accent);
    ctx.beginPath();
    ctx.ellipse(capPos.sx, capPos.sy, 10.5, 10.5 * TILT_Y + 2, 0, 0, Math.PI * 2);
    ctx.fillStyle = capGrad;
    ctx.fill();
    ctx.lineWidth = 1.5;
    ctx.strokeStyle = '#18181B';
    ctx.stroke();

    // Hit flash on collision
    if (p.hitFlash) {
      const fp = this.project(p.x + wobX, p.y + wobY, groundZ + 22);
      ctx.beginPath();
      ctx.ellipse(fp.sx, fp.sy, r * 1.15, r * 1.15 * TILT_Y, 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,255,255,0.62)';
      ctx.fill();
    }

    // Name tag cleanly positioned above the 3D spinning top
    const labelPos = this.project(p.x, p.y, groundZ + 48);
    ctx.font = '700 11px "Instrument Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.lineWidth = 3;
    ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.75)' : 'rgba(255,255,255,0.85)';
    ctx.strokeText(p.name, labelPos.sx, labelPos.sy);
    ctx.fillStyle = isDark ? '#F5F5F4' : '#171717';
    ctx.fillText(p.name, labelPos.sx, labelPos.sy);
  }
}
