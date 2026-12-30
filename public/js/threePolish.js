import * as THREE from 'three';

// 11-Technique Real Three.js 3D Procedural Environment Polish Toolkit
// 1. Displacement mapping (cracked cliff vertex displacementMap + bumpMap)
// 2. Fractal trees (recursive 3D depth-4 branching trunks & limbs)
// 3. Alpha masking (cutout leaf clusters, ferns & cascading cliff vines)
// 4. Procedural textures (wood grain, bark, moss, rock strata)
// 5. Soft shadows (PCSS-style feathered PCFSoftShadowMap railings shading deck)
// 6. Ambient occlusion (darkened contact rings & plank seams)
// 7. Planar reflection (Reflector mirror pool wired in threeArena.js)
// 8. Flow map (animated scrolling UV ripples & foam following current)
// 9. Particle system (dense rising waterfall mist & spray plumes under falls)
// 10. Volumetric lighting (soft god-ray shafts catching haze)
// 11. Bloom (UnrealBloomPass HDR glow + additive lantern halos)

const texCache = new Map();

function cachedTexture(key, makeFn) {
  if (texCache.has(key)) return texCache.get(key);
  const t = makeFn();
  texCache.set(key, t);
  return t;
}

// ---- 4. PROCEDURAL TEXTURES: Rich Wood Grain ----
export function getWoodTexture() {
  return cachedTexture('wood', () => {
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#7A5438';
    ctx.fillRect(0, 0, 256, 256);
    for (let y = 0; y < 256; y += 32) {
      ctx.fillStyle = (y / 32) % 2 === 0 ? '#916747' : '#6D4A30';
      ctx.fillRect(0, y, 256, 29);
      ctx.strokeStyle = 'rgba(36,18,8,0.34)';
      ctx.lineWidth = 1.6;
      for (let g = 0; g < 5; g++) {
        ctx.beginPath();
        for (let x = 0; x <= 256; x += 12) {
          const wy = y + 5 + g * 5.2 + Math.sin(x * 0.05 + g * 1.7 + y) * 1.8;
          if (x === 0) ctx.moveTo(x, wy);
          else ctx.lineTo(x, wy);
        }
        ctx.stroke();
      }
      // Subtle wood knot
      ctx.fillStyle = 'rgba(42,22,10,0.32)';
      ctx.beginPath();
      ctx.ellipse((y * 3 + 48) % 220 + 18, y + 15, 7, 3.2, 0, 0, Math.PI * 2);
      ctx.fill();
      // Plank seam AO
      ctx.fillStyle = 'rgba(0,0,0,0.52)';
      ctx.fillRect(0, y + 29, 256, 3);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(5, 3);
    return tex;
  });
}

// ---- 1 & 4. DISPLACEMENT MAP + BUMP + MOSSY CRACKED ROCK TEXTURE ----
export function getRockTextures() {
  return cachedTexture('rock', () => {
    const colorCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    colorCanvas.width = bumpCanvas.width = 256;
    colorCanvas.height = bumpCanvas.height = 256;
    const cc = colorCanvas.getContext('2d');
    const bc = bumpCanvas.getContext('2d');

    cc.fillStyle = '#4B554E';
    cc.fillRect(0, 0, 256, 256);
    bc.fillStyle = '#909090';
    bc.fillRect(0, 0, 256, 256);

    // Carved horizontal strata fissures & moss deposits
    for (let i = 0; i < 20; i++) {
      const y = (i / 20) * 256;
      const isMoss = i % 3 === 0;
      cc.strokeStyle = isMoss ? 'rgba(48,118,62,0.68)' : 'rgba(18,22,20,0.62)';
      cc.lineWidth = isMoss ? 8 : 4;
      bc.strokeStyle = i % 2 === 0 ? '#141414' : '#ECECEC';
      bc.lineWidth = 6;
      cc.beginPath();
      bc.beginPath();
      for (let x = 0; x <= 256; x += 20) {
        const ny = y + Math.sin(x * 0.045 + i * 2.1) * 12;
        if (x === 0) {
          cc.moveTo(x, ny);
          bc.moveTo(x, ny);
        } else {
          cc.lineTo(x, ny);
          bc.lineTo(x, ny);
        }
      }
      cc.stroke();
      bc.stroke();
    }

    // Sharp vertical carved crack veins in displacement map
    for (let c = 0; c < 8; c++) {
      let cx = (c * 31 + 17) % 240;
      let cy = 0;
      cc.strokeStyle = 'rgba(12,14,12,0.75)';
      cc.lineWidth = 3;
      bc.strokeStyle = '#080808';
      bc.lineWidth = 5;
      cc.beginPath();
      bc.beginPath();
      cc.moveTo(cx, cy);
      bc.moveTo(cx, cy);
      for (let s = 0; s < 10; s++) {
        cx += Math.sin(c * 7 + s * 3.1) * 14;
        cy += 28;
        cc.lineTo(cx, cy);
        bc.lineTo(cx, cy);
      }
      cc.stroke();
      bc.stroke();
    }

    const map = new THREE.CanvasTexture(colorCanvas);
    const bumpMap = new THREE.CanvasTexture(bumpCanvas);
    map.wrapS = map.wrapT = bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
    return { map, bumpMap, displacementMap: bumpMap };
  });
}

// ---- 4. PROCEDURAL BARK TEXTURE ----
export function getBarkTexture() {
  return cachedTexture('bark', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#4E3726';
    ctx.fillRect(0, 0, 128, 128);
    for (let x = 0; x < 128; x += 8) {
      ctx.strokeStyle = x % 16 === 0 ? 'rgba(20,12,6,0.52)' : 'rgba(120,90,60,0.22)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      for (let y = 0; y <= 128; y += 14) {
        const wx = x + Math.sin(y * 0.08 + x) * 2.8;
        if (y === 0) ctx.moveTo(wx, y);
        else ctx.lineTo(wx, y);
      }
      ctx.stroke();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    return tex;
  });
}

// ---- 3. ALPHA-MASKED FOLIAGE / FERN / VINE CARD TEXTURES ----
export function getLeafCardTexture() {
  return cachedTexture('leafCard', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    for (let i = 0; i < 10; i++) {
      ctx.save();
      ctx.translate(64, 64);
      ctx.rotate((i / 10) * Math.PI * 2);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.quadraticCurveTo(22, -17, 56, 0);
      ctx.quadraticCurveTo(22, 17, 0, 0);
      ctx.closePath();
      ctx.fillStyle = i % 3 === 0 ? '#277A4A' : i % 2 === 0 ? '#379E5B' : '#58C46D';
      ctx.fill();
      ctx.restore();
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

export function getFernCardTexture() {
  return cachedTexture('fernCard', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    ctx.strokeStyle = '#2F7D43';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(64, 124);
    ctx.lineTo(64, 10);
    ctx.stroke();
    for (let y = 110; y >= 18; y -= 12) {
      const span = 12 + (y / 110) * 38;
      ctx.fillStyle = y % 24 === 0 ? '#389E54' : '#54BF6A';
      [-1, 1].forEach((s) => {
        ctx.beginPath();
        ctx.moveTo(64, y);
        ctx.quadraticCurveTo(64 + s * span * 0.55, y - 9, 64 + s * span, y - 2);
        ctx.quadraticCurveTo(64 + s * span * 0.55, y + 6, 64, y);
        ctx.closePath();
        ctx.fill();
      });
    }
    const tex = new THREE.CanvasTexture(c);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  });
}

// ---- 8. FLOW MAP: Animated Waterfall & Pool Current Ripples ----
export function createWaterFlowTexture(colorA = '#1E707D', colorB = '#B5F6FF') {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = colorA;
  ctx.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 28; i++) {
    const x = (i * 29) % 256;
    const y = (i * 47) % 256;
    ctx.strokeStyle = i % 3 === 0 ? '#FFFFFF' : colorB;
    ctx.globalAlpha = i % 3 === 0 ? 0.65 : 0.42;
    ctx.lineWidth = i % 3 === 0 ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + Math.sin(i) * 14, y + 32, x, y + 68);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(2, 2);
  return tex;
}

// ---- 11. BLOOM GLOW SPRITE TEXTURE ----
export function getBloomSpriteTexture() {
  return cachedTexture('bloom', () => {
    const c = document.createElement('canvas');
    c.width = 128;
    c.height = 128;
    const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,248,220,1.0)');
    g.addColorStop(0.28, 'rgba(255,148,68,0.62)');
    g.addColorStop(1, 'rgba(255,87,34,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return new THREE.CanvasTexture(c);
  });
}

// ---- 2. FRACTAL 3D BRANCHING TREE (Depth 4 with Alpha-Masked Canopy!) ----
export function buildFractalTree(x, y, z, scale = 1.0) {
  const group = new THREE.Group();
  const barkMat = new THREE.MeshStandardMaterial({ map: getBarkTexture(), roughness: 0.88 });
  const leafMat = new THREE.MeshBasicMaterial({
    map: getLeafCardTexture(),
    alphaTest: 0.42,
    side: THREE.DoubleSide,
  });

  function branch(parent, len, rad, depth) {
    const cyl = new THREE.Mesh(new THREE.CylinderGeometry(rad * 0.65, rad, len, 6), barkMat);
    cyl.position.y = len / 2;
    cyl.castShadow = true;
    parent.add(cyl);

    if (depth <= 1) {
      const card1 = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 3.2), leafMat);
      card1.position.y = len + 0.25;
      const card2 = card1.clone();
      card2.rotation.y = Math.PI / 2;
      const card3 = card1.clone();
      card3.rotation.x = Math.PI / 3;
      parent.add(card1, card2, card3);
      return;
    }

    const tip = new THREE.Group();
    tip.position.y = len * 0.9;
    parent.add(tip);

    const splits = depth === 4 ? 3 : 2;
    for (let i = 0; i < splits; i++) {
      const sub = new THREE.Group();
      const ang = (i / splits) * Math.PI * 2 + depth * 0.8;
      sub.rotation.z = 0.48 + (i % 2) * 0.14;
      sub.rotation.y = ang;
      tip.add(sub);
      branch(sub, len * 0.72, rad * 0.64, depth - 1);
    }
  }

  branch(group, 3.6 * scale, 0.42 * scale, 4);
  group.position.set(x, y, z);
  return group;
}

// ---- 3. ALPHA-MASKED FERNS & HANGING VINES ----
export function buildFernRing(radius, count = 16) {
  const group = new THREE.Group();
  const fernMat = new THREE.MeshBasicMaterial({
    map: getFernCardTexture(),
    alphaTest: 0.4,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + 0.15;
    if (Math.sin(a) > 0.35) continue;
    const tuft = new THREE.Group();
    for (let f = 0; f < 3; f++) {
      const blade = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 2.4), fernMat);
      blade.rotation.y = (f / 3) * Math.PI * 2;
      blade.rotation.x = -0.35;
      blade.position.y = 0.95;
      tuft.add(blade);
    }
    tuft.position.set(Math.cos(a) * radius, -0.5, Math.sin(a) * radius);
    group.add(tuft);
  }
  return group;
}

export function buildHangingVines(x, y, z, count = 5) {
  const group = new THREE.Group();
  const vineMat = new THREE.MeshBasicMaterial({
    map: getFernCardTexture(),
    alphaTest: 0.38,
    side: THREE.DoubleSide,
  });
  for (let i = 0; i < count; i++) {
    const card = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 4.8 + (i % 2) * 2.2), vineMat);
    card.rotation.z = Math.PI; // Hang downward!
    card.position.set(x + (i - count / 2) * 1.4, y - (i % 2) * 0.8, z);
    group.add(card);
  }
  return group;
}

// ---- 9. DENSE WATERFALL MIST & SPRAY PARTICLE PLUMES ----
export function buildWaterfallMist(positions) {
  const perFall = 75;
  const total = positions.length * perFall;
  const arr = new Float32Array(total * 3);
  const meta = [];

  positions.forEach(([fx, fy, fz]) => {
    for (let i = 0; i < perFall; i++) {
      const idx = meta.length;
      const ox = (Math.random() - 0.5) * 4.5;
      const oz = (Math.random() - 0.5) * 2.4;
      const oy = Math.random() * 4.2;
      arr[idx * 3] = fx + ox;
      arr[idx * 3 + 1] = fy + oy;
      arr[idx * 3 + 2] = fz + oz;
      meta.push({ fx, fy, fz, speed: 1.4 + Math.random() * 1.8 });
    }
  });

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
  const mat = new THREE.PointsMaterial({
    map: getBloomSpriteTexture(),
    color: '#DDF9FF',
    size: 2.2,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  const pts = new THREE.Points(geo, mat);
  pts.userData.mistMeta = meta;
  return pts;
}

// ---- 5 & 6. WOODEN RAILING WITH SOFT PCSS-STYLE SHADOWS ----
export function buildDeckRailingRing(radius) {
  const group = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ map: getWoodTexture(), roughness: 0.78 });
  const postGeo = new THREE.BoxGeometry(0.34, 1.4, 0.34);
  const rail = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.17, 8, 48), woodMat);
  rail.rotation.x = Math.PI / 2;
  rail.position.y = 0.96;
  rail.castShadow = true;
  rail.receiveShadow = true;
  group.add(rail);

  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    if (Math.sin(a) > 0.72) continue;
    const post = new THREE.Mesh(postGeo, woodMat);
    post.position.set(Math.cos(a) * radius, 0.32, Math.sin(a) * radius);
    post.castShadow = true;
    post.receiveShadow = true;
    group.add(post);
  }
  return group;
}

// ---- 6. AMBIENT OCCLUSION CONTACT RING ----
export function buildContactAORing(innerR, outerR, y, opacity = 0.5) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(innerR, outerR, 48),
    new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, opacity, depthWrite: false })
  );
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = y;
  return ring;
}

// ---- 11. BLOOM HALO SPRITE FOR LANTERNS ----
export function buildBloomHalo(x, y, z, colorHex = '#FF9944', size = 3.8) {
  const mat = new THREE.SpriteMaterial({
    map: getBloomSpriteTexture(),
    color: colorHex,
    transparent: true,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    opacity: 0.92,
  });
  const s = new THREE.Sprite(mat);
  s.position.set(x, y, z);
  s.scale.set(size, size, 1);
  return s;
}
