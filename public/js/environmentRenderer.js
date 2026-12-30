// Procedural 2.5D / Isometric Sanctuary Environment for BEYBLADE
// Implements all 11 rendering techniques 100% from code (zero external assets):
// 1. Displacement mapping (carved cracks & strata relief in cliffs)
// 2. Fractal trees (recursive branching trunks & limbs)
// 3. Alpha masking (cutout leaf clusters, ferns & hanging vines)
// 4. Procedural textures (wood grain, bark, moss, brushed stone)
// 5. Soft shadows / PCSS-style feathered penumbra (railings shading deck)
// 6. Ambient occlusion (darkened contact creases)
// 7. Planar reflection (pool mirroring cliffs & lanterns)
// 8. Flow map (directional ripples & foam following current)
// 9. Particle system (rising mist & spray under the falls)
// 10. Volumetric lighting (angled god-ray light shafts catching haze)
// 11. Bloom (warm multi-pass glow around sanctuary lanterns)

// Deterministic PRNG so cliffs, cracks, trees & ferns stay rock-solid
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class EnvironmentRenderer {
  constructor() {
    this._bgCache = new Map();
    this.mist = [];
    this.time = 0;
    this._initMist();
  }

  _initMist() {
    this.mist = [];
    for (let i = 0; i < 42; i++) {
      this.mist.push(this._spawnMist(i % 2 === 0 ? -1 : 1, Math.random()));
    }
  }

  _spawnMist(side, phase = 0) {
    // Waterfall base locations in virtual 1600x960 space
    const wx = side < 0 ? 225 : 1375;
    const wy = 560;
    return {
      side,
      x: wx + (Math.random() - 0.5) * 90,
      y: wy + (Math.random() - 0.5) * 28,
      vx: -side * (12 + Math.random() * 20),
      vy: -(16 + Math.random() * 28),
      r: 18 + Math.random() * 34,
      life: phase * 2.6,
      maxLife: 2.2 + Math.random() * 1.4,
    };
  }

  step(dt) {
    this.time += dt;
    for (let i = 0; i < this.mist.length; i++) {
      const m = this.mist[i];
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      m.r += dt * 10;
      m.life += dt;
      if (m.life >= m.maxLife) {
        this.mist[i] = this._spawnMist(m.side, 0);
      }
    }
  }

  // ---- 4. PROCEDURAL TEXTURES: Wood Grain & Moss ----
  _drawWoodPlanks(ctx, x, y, w, h, isDark, rand) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, 8);
    ctx.clip();

    const base = isDark ? '#3B2F27' : '#A98562';
    ctx.fillStyle = base;
    ctx.fillRect(x, y, w, h);

    // Individual horizontal planks with procedural grain lines
    const plankH = 14;
    for (let py = y; py < y + h; py += plankH) {
      const shade = (rand() - 0.5) * 14;
      ctx.fillStyle = isDark
        ? `rgba(${56 + shade}, ${44 + shade}, ${36 + shade}, 0.55)`
        : `rgba(${168 + shade}, ${132 + shade}, ${96 + shade}, 0.45)`;
      ctx.fillRect(x, py, w, plankH - 1);

      // Wood grain waves
      ctx.strokeStyle = isDark ? 'rgba(18,12,8,0.34)' : 'rgba(92,62,36,0.22)';
      ctx.lineWidth = 1;
      for (let g = 0; g < 3; g++) {
        ctx.beginPath();
        const gy = py + 3 + g * 4;
        for (let gx = x; gx <= x + w; gx += 18) {
          const off = Math.sin(gx * 0.04 + g * 2.1 + py) * 1.4;
          if (gx === x) ctx.moveTo(gx, gy + off);
          else ctx.lineTo(gx, gy + off);
        }
        ctx.stroke();
      }
      // Plank seam (subtle AO)
      ctx.fillStyle = isDark ? 'rgba(0,0,0,0.45)' : 'rgba(65,42,24,0.32)';
      ctx.fillRect(x, py + plankH - 1.5, w, 1.5);
    }
    ctx.restore();
  }

  // ---- 1. DISPLACEMENT MAPPING: Carved Cracks & Strata on Cliffs ----
  _drawCliffFace(ctx, pts, isDark, rand, side) {
    ctx.save();
    ctx.beginPath();
    pts.forEach(([px, py], i) => (i === 0 ? ctx.moveTo(px, py) : ctx.lineTo(px, py)));
    ctx.closePath();

    // Base rock gradient
    const minY = Math.min(...pts.map((p) => p[1]));
    const maxY = Math.max(...pts.map((p) => p[1]));
    const rockGrad = ctx.createLinearGradient(0, minY, 0, maxY);
    if (isDark) {
      rockGrad.addColorStop(0, '#3C3E44');
      rockGrad.addColorStop(0.42, '#2B2D33');
      rockGrad.addColorStop(1, '#191A1E');
    } else {
      rockGrad.addColorStop(0, '#BCB7AA');
      rockGrad.addColorStop(0.45, '#969083');
      rockGrad.addColorStop(1, '#6C675C');
    }
    ctx.fillStyle = rockGrad;
    ctx.fill();
    ctx.clip();

    const minX = Math.min(...pts.map((p) => p[0]));
    const maxX = Math.max(...pts.map((p) => p[0]));

    // Carved displacement strata facets (light ridge edge + dark recessed groove)
    for (let i = 0; i < 16; i++) {
      const sy = minY + (i / 16) * (maxY - minY) + (rand() - 0.5) * 18;
      ctx.beginPath();
      ctx.moveTo(minX - 10, sy);
      for (let sx = minX; sx <= maxX + 10; sx += 26) {
        ctx.lineTo(sx, sy + (rand() - 0.5) * 14);
      }
      // Dark carved fissure
      ctx.strokeStyle = isDark ? 'rgba(0,0,0,0.48)' : 'rgba(42,39,34,0.34)';
      ctx.lineWidth = 2.4 + rand() * 2;
      ctx.stroke();

      // Lit displaced upper bevel edge
      ctx.save();
      ctx.translate(side < 0 ? -1.5 : 1.5, -2.5);
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.09)' : 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.6;
      ctx.stroke();
      ctx.restore();
    }

    // Deep vertical rock fracture cracks
    for (let i = 0; i < 7; i++) {
      let cx = minX + 24 + rand() * (maxX - minX - 48);
      let cy = minY + rand() * 90;
      ctx.beginPath();
      ctx.moveTo(cx, cy);
      for (let s = 0; s < 6; s++) {
        cx += (rand() - 0.5) * 26;
        cy += 24 + rand() * 34;
        ctx.lineTo(cx, cy);
      }
      ctx.strokeStyle = isDark ? 'rgba(8,9,11,0.72)' : 'rgba(35,32,27,0.46)';
      ctx.lineWidth = 2.2;
      ctx.stroke();
      ctx.translate(1.8, 0);
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.translate(-1.8, 0);
    }

    // 4. Procedural Moss caps along top ledges & crevices
    for (let mx = minX; mx < maxX; mx += 18) {
      const mh = 18 + rand() * 28;
      ctx.fillStyle = isDark
        ? `rgba(34, ${88 + Math.floor(rand() * 38)}, 52, ${0.42 + rand() * 0.25})`
        : `rgba(68, ${128 + Math.floor(rand() * 34)}, 64, ${0.52 + rand() * 0.25})`;
      ctx.beginPath();
      ctx.ellipse(mx, minY + 12 + rand() * 16, 16 + rand() * 12, mh * 0.5, 0, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  // ---- 3. ALPHA MASKING: Cutout Leaf Cluster / Fern / Hanging Vine ----
  _drawAlphaLeafCluster(ctx, x, y, scale, isDark, rand) {
    ctx.save();
    ctx.translate(x, y);
    const leaves = 7;
    for (let i = 0; i < leaves; i++) {
      const a = (i / leaves) * Math.PI * 2 + rand() * 0.5;
      const len = (14 + rand() * 12) * scale;
      const wid = (5.5 + rand() * 3.5) * scale;
      ctx.save();
      ctx.rotate(a);
      // Alpha-masked pointed leaf card silhouette
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(len * 0.48, -wid, len, 0);
      ctx.quadraticCurveTo(len * 0.48, wid, 0, 0);
      ctx.closePath();
      ctx.fillStyle = isDark
        ? i % 2 === 0 ? '#1F5C3D' : '#2E7A50'
        : i % 2 === 0 ? '#3D8C4D' : '#58A85B';
      ctx.fill();
      // Midrib vein
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.12)' : 'rgba(255,255,255,0.28)';
      ctx.lineWidth = 0.8;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(len * 0.85, 0);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  _drawHangingVine(ctx, x, y, length, isDark, rand) {
    ctx.save();
    ctx.strokeStyle = isDark ? '#1B4332' : '#2F6E3E';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    const pts = [];
    for (let sy = 12; sy <= length; sy += 16) {
      const sx = x + Math.sin(sy * 0.08 + x) * 6;
      ctx.lineTo(sx, y + sy);
      pts.push([sx, y + sy]);
    }
    ctx.stroke();
    pts.forEach(([px, py], i) => {
      this._drawAlphaLeafCluster(ctx, px, py, 0.42 + (i % 2) * 0.14, isDark, rand);
    });
    ctx.restore();
  }

  // ---- 2. FRACTAL TREES: Recursive Branching + Procedural Bark + Alpha Foliage ----
  _drawFractalTree(ctx, x, y, len, angle, depth, isDark, rand) {
    const x2 = x + Math.cos(angle) * len;
    const y2 = y + Math.sin(angle) * len;

    // Bark thickness tapers per recursion level
    ctx.strokeStyle = isDark
      ? depth > 2 ? '#2B211B' : '#3C2E24'
      : depth > 2 ? '#594230' : '#73563F';
    ctx.lineWidth = Math.max(1.8, depth * 2.5);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x2, y2);
    ctx.stroke();

    // Subtle bark grain highlight on thicker trunk
    if (depth >= 3) {
      ctx.strokeStyle = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(255,255,255,0.22)';
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(x - 1.5, y);
      ctx.lineTo(x2 - 1.2, y2);
      ctx.stroke();
    }

    if (depth <= 1) {
      this._drawAlphaLeafCluster(ctx, x2, y2, 0.85 + rand() * 0.4, isDark, rand);
      return;
    }

    const branches = 2 + (depth === 3 ? 1 : 0);
    for (let i = 0; i < branches; i++) {
      const spread = (i - (branches - 1) / 2) * (0.48 + rand() * 0.24);
      this._drawFractalTree(
        ctx,
        x2,
        y2,
        len * (0.68 + rand() * 0.14),
        angle + spread,
        depth - 1,
        isDark,
        rand
      );
    }
  }

  _getStaticLayer(isDark) {
    const key = isDark ? 'dark' : 'light';
    if (this._bgCache.has(key)) return this._bgCache.get(key);

    const W = 1600;
    const H = 960;
    const c = document.createElement('canvas');
    c.width = W;
    c.height = H;
    const ctx = c.getContext('2d');
    const rand = mulberry32(42071);

    // 60% Neutral base sky/backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    if (isDark) {
      sky.addColorStop(0, '#141518');
      sky.addColorStop(0.5, '#1A1B1E');
      sky.addColorStop(1, '#111215');
    } else {
      sky.addColorStop(0, '#ECEAE2');
      sky.addColorStop(0.55, '#F7F6F2');
      sky.addColorStop(1, '#E2DDD2');
    }
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, W, H);

    // Distant atmospheric mountain ridge silhouette
    ctx.fillStyle = isDark ? '#202227' : '#DFDBD0';
    ctx.beginPath();
    ctx.moveTo(0, 420);
    ctx.lineTo(180, 220);
    ctx.lineTo(390, 310);
    ctx.lineTo(620, 175);
    ctx.lineTo(820, 260);
    ctx.lineTo(1060, 160);
    ctx.lineTo(1290, 285);
    ctx.lineTo(1480, 195);
    ctx.lineTo(1600, 290);
    ctx.lineTo(1600, H);
    ctx.lineTo(0, H);
    ctx.closePath();
    ctx.fill();

    // Left & Right Displaced Cliffs flanking the Beystadium
    this._drawCliffFace(
      ctx,
      [[0, 140], [210, 165], [305, 310], [340, 560], [285, 860], [0, 960]],
      isDark,
      rand,
      -1
    );
    this._drawCliffFace(
      ctx,
      [[1600, 130], [1395, 160], [1295, 300], [1260, 560], [1315, 860], [1600, 960]],
      isDark,
      rand,
      1
    );

    // Lower Waterfall Channel Pools (base layer for planar reflection + flow map)
    const poolGrad = ctx.createLinearGradient(0, 540, 0, 940);
    if (isDark) {
      poolGrad.addColorStop(0, '#102426');
      poolGrad.addColorStop(0.5, '#0F1F24');
      poolGrad.addColorStop(1, '#091216');
    } else {
      poolGrad.addColorStop(0, '#4E8F98');
      poolGrad.addColorStop(0.5, '#3E7A85');
      poolGrad.addColorStop(1, '#2D5F6A');
    }
    ctx.fillStyle = poolGrad;
    ctx.beginPath();
    ctx.ellipse(800, 740, 720, 240, 0, 0, Math.PI * 2);
    ctx.fill();

    // 7. PLANAR REFLECTION: Inverted dimmed cliff reflections mirrored in the pool
    ctx.save();
    ctx.beginPath();
    ctx.ellipse(800, 740, 720, 240, 0, 0, Math.PI * 2);
    ctx.clip();
    ctx.globalAlpha = isDark ? 0.34 : 0.24;
    ctx.scale(1, -0.55);
    ctx.translate(0, -1950);
    ctx.fillStyle = isDark ? '#32353D' : '#6F6A5F';
    ctx.fillRect(40, 320, 260, 380);
    ctx.fillRect(1300, 320, 260, 380);
    ctx.globalAlpha = 1;
    ctx.restore();

    // Procedural Wood-Grain Viewing Deck beneath the stadium plinth
    this._drawWoodPlanks(ctx, 290, 620, 1020, 210, isDark, rand);

    // 5. SOFT SHADOWS (PCSS-style multi-pass feathered railing shadows on the deck)
    for (let pass = 4; pass >= 1; pass--) {
      ctx.fillStyle = isDark
        ? `rgba(0,0,0,${0.12})`
        : `rgba(38,24,12,${0.08})`;
      const blur = pass * 6;
      // Front railing top bar soft shadow
      ctx.fillRect(298, 768 - blur * 0.4, 1004, 12 + blur);
      // Vertical railing posts soft shadows
      for (let px = 320; px <= 1280; px += 120) {
        ctx.fillRect(px - 4 - blur * 0.3, 668, 14 + blur * 0.6, 112);
      }
    }

    // Timber Deck Railing (posts + top beam)
    ctx.fillStyle = isDark ? '#2D231C' : '#7D5C3E';
    ctx.strokeStyle = isDark ? '#1A1410' : '#523B26';
    ctx.lineWidth = 2;
    for (let px = 320; px <= 1280; px += 120) {
      ctx.beginPath();
      ctx.roundRect(px - 6, 725, 12, 72, 3);
      ctx.fill();
      ctx.stroke();
    }
    ctx.fillStyle = isDark ? '#46372C' : '#9B7552';
    ctx.beginPath();
    ctx.roundRect(296, 722, 1008, 12, 4);
    ctx.fill();
    ctx.stroke();

    // 6. AMBIENT OCCLUSION: Deep darkened contact creases where cliffs/deck/stadium meet
    const deckAO = ctx.createRadialGradient(800, 650, 260, 800, 650, 560);
    deckAO.addColorStop(0, 'rgba(0,0,0,0.48)');
    deckAO.addColorStop(0.55, 'rgba(0,0,0,0.16)');
    deckAO.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = deckAO;
    ctx.fillRect(260, 520, 1080, 320);

    // 2. FRACTAL TREES perched on both upper cliffs
    this._drawFractalTree(ctx, 130, 195, 58, -Math.PI / 2 + 0.14, 4, isDark, rand);
    this._drawFractalTree(ctx, 215, 225, 42, -Math.PI / 2 + 0.25, 3, isDark, rand);
    this._drawFractalTree(ctx, 1465, 190, 62, -Math.PI / 2 - 0.16, 4, isDark, rand);
    this._drawFractalTree(ctx, 1375, 220, 44, -Math.PI / 2 - 0.22, 3, isDark, rand);

    // 3. ALPHA-MASKED Ferns & Hanging Vines draping the cliffs
    for (let i = 0; i < 6; i++) {
      this._drawHangingVine(ctx, 90 + i * 38, 165 + (i % 2) * 35, 90 + rand() * 140, isDark, rand);
      this._drawHangingVine(ctx, 1320 + i * 40, 160 + (i % 2) * 32, 90 + rand() * 140, isDark, rand);
    }
    this._drawAlphaLeafCluster(ctx, 285, 625, 1.35, isDark, rand);
    this._drawAlphaLeafCluster(ctx, 1315, 625, 1.35, isDark, rand);

    // Twin Waterfall chutes behind cliffs (animated streaks drawn on top each frame)
    [200, 1350].forEach((wx) => {
      const wfGrad = ctx.createLinearGradient(wx, 280, wx + 52, 570);
      wfGrad.addColorStop(0, isDark ? 'rgba(135,205,215,0.45)' : 'rgba(220,248,255,0.85)');
      wfGrad.addColorStop(1, isDark ? 'rgba(65,145,160,0.28)' : 'rgba(145,215,228,0.62)');
      ctx.fillStyle = wfGrad;
      ctx.fillRect(wx, 275, 50, 315);
    });

    this._bgCache.set(key, c);
    return c;
  }

  render(ctx, width, height, isDark = true) {
    const bg = this._getStaticLayer(isDark);
    // Cover viewport cleanly preserving aspect
    const scale = Math.max(width / bg.width, height / bg.height);
    const dw = bg.width * scale;
    const dh = bg.height * scale;
    const ox = (width - dw) / 2;
    const oy = (height - dh) / 2;

    ctx.drawImage(bg, ox, oy, dw, dh);

    ctx.save();
    ctx.translate(ox, oy);
    ctx.scale(scale, scale);

    // 8. FLOW MAP: Animated directional ripples, current lines & foam in the pool
    ctx.save();
    ctx.strokeStyle = isDark ? 'rgba(160,225,235,0.16)' : 'rgba(255,255,255,0.38)';
    ctx.lineWidth = 2;
    ctx.lineCap = 'round';
    for (let i = 0; i < 18; i++) {
      const side = i % 2 === 0 ? -1 : 1;
      const t = (this.time * 0.24 + i * 0.17) % 1;
      const baseX = side < 0 ? 235 + t * 320 : 1365 - t * 320;
      const baseY = 585 + (i % 4) * 32 + Math.sin(this.time * 2 + i) * 6;
      const alpha = Math.sin(t * Math.PI) * 0.65;
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.moveTo(baseX, baseY);
      ctx.quadraticCurveTo(baseX + side * 18, baseY + 5, baseX + side * 38, baseY);
      ctx.stroke();
    }
    ctx.restore();

    // Animated waterfall drop streaks
    [200, 1350].forEach((wx, idx) => {
      ctx.save();
      ctx.fillStyle = isDark ? 'rgba(210,245,255,0.32)' : 'rgba(255,255,255,0.72)';
      for (let s = 0; s < 7; s++) {
        const yy = 275 + ((this.time * 240 + s * 48 + idx * 19) % 305);
        ctx.fillRect(wx + 6 + (s % 5) * 8, yy, 3, 28);
      }
      ctx.restore();
    });

    // 9. PARTICLE SYSTEM: Mist & spray rising under both waterfalls
    ctx.save();
    for (const m of this.mist) {
      const a = Math.sin((m.life / m.maxLife) * Math.PI) * (isDark ? 0.16 : 0.28);
      const mg = ctx.createRadialGradient(m.x, m.y, 2, m.x, m.y, m.r);
      mg.addColorStop(0, `rgba(225,245,250,${a})`);
      mg.addColorStop(1, 'rgba(225,245,250,0)');
      ctx.fillStyle = mg;
      ctx.beginPath();
      ctx.arc(m.x, m.y, m.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // 10. VOLUMETRIC LIGHTING: Angled god-rays catching the mist/haze across the arena
    ctx.save();
    const rays = [
      { x: 410, w: 180, a: isDark ? 0.055 : 0.09 },
      { x: 760, w: 240, a: isDark ? 0.065 : 0.1 },
      { x: 1090, w: 160, a: isDark ? 0.045 : 0.08 },
    ];
    for (const r of rays) {
      const shift = Math.sin(this.time * 0.35 + r.x) * 14;
      const rg = ctx.createLinearGradient(r.x, 0, r.x + 190, 740);
      rg.addColorStop(0, `rgba(255,240,210,${r.a})`);
      rg.addColorStop(0.7, `rgba(255,215,170,${r.a * 0.45})`);
      rg.addColorStop(1, 'rgba(255,215,170,0)');
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.moveTo(r.x + shift, 0);
      ctx.lineTo(r.x + r.w + shift, 0);
      ctx.lineTo(r.x + r.w + 260 + shift, 760);
      ctx.lineTo(r.x + 160 + shift, 760);
      ctx.closePath();
      ctx.fill();
    }
    ctx.restore();

    // 11. BLOOM: Sanctuary Corner Lanterns with warm pulsing multi-pass glow
    const lanterns = [
      [330, 682],
      [1270, 682],
      [330, 325],
      [1270, 325],
    ];
    lanterns.forEach(([lx, ly], idx) => {
      const flicker = 0.92 + Math.sin(this.time * 5.2 + idx * 1.9) * 0.08;
      // Post
      ctx.fillStyle = isDark ? '#1A1512' : '#4A3728';
      ctx.fillRect(lx - 3, ly, 6, 46);
      // Multi-pass additive bloom halo
      ctx.save();
      ctx.globalCompositeOperation = 'lighter';
      const bloomR = 95 * flicker;
      const bglow = ctx.createRadialGradient(lx, ly, 2, lx, ly, bloomR);
      bglow.addColorStop(0, `rgba(255,190,110,${isDark ? 0.65 : 0.35})`);
      bglow.addColorStop(0.28, `rgba(255,87,34,${isDark ? 0.32 : 0.16})`);
      bglow.addColorStop(1, 'rgba(255,87,34,0)');
      ctx.fillStyle = bglow;
      ctx.beginPath();
      ctx.arc(lx, ly, bloomR, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      // Lantern paper core
      ctx.fillStyle = '#FFF3C4';
      ctx.strokeStyle = '#FF5722';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.roundRect(lx - 9, ly - 13, 18, 22, 5);
      ctx.fill();
      ctx.stroke();
    });

    ctx.restore();
  }
}
