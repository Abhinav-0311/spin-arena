import * as THREE from 'three';

// =========================================================================
// 8 Advanced Real-Time 3D Environment Techniques (Zero External Assets!)
// 1. Hydraulic Erosion       -> Iterative droplet simulation carving gullies
// 2. Geometry Clipmaps       -> Concentric nested-detail terrain rings
// 3. Texture Splatting       -> Elevation + slope-normal multi-biome blending
// 4. Rayleigh Scattering     -> Physical GLSL sky dome + Mie sun disc
// 5. Image Based Lighting    -> PMREMGenerator baking live sky into PBR metals
// 6. Crepuscular Rays        -> Sun-anchored angled god-ray shafts
// 7. Wavefunction Collapse   -> Constraint-based modular ring architecture
// 8. Interior Mapping        -> GLSL ray-cube parallax 3D rooms in windows
// =========================================================================

// Deterministic PRNG for reproducible erosion & WFC layouts
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Smooth value noise for initial mountain ridge field
function hash2(ix, iz) {
  const s = Math.sin(ix * 127.1 + iz * 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

function fbm2(x, z) {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let o = 0; o < 4; o++) {
    const px = x * freq;
    const pz = z * freq;
    const ix = Math.floor(px);
    const iz = Math.floor(pz);
    const fx = px - ix;
    const fz = pz - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const a = hash2(ix, iz);
    const b = hash2(ix + 1, iz);
    const c = hash2(ix, iz + 1);
    const d = hash2(ix + 1, iz + 1);
    sum += amp * (a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz);
    freq *= 2.05;
    amp *= 0.48;
  }
  return sum;
}

// ---- 1. HYDRAULIC EROSION ----
export function generateErodedHeightfield(size = 64, droplets = 1200) {
  const h = new Float32Array(size * size);
  const rand = mulberry32(8192);

  // Seed a ring-shaped mountain caldera surrounding the central Beystadium
  for (let z = 0; z < size; z++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / (size - 1)) * 2 - 1;
      const nz = (z / (size - 1)) * 2 - 1;
      const dist = Math.hypot(nx, nz);
      const ridge = Math.max(0, (dist - 0.34) * 1.45);
      // Carve front camera sightline corridor (+Z) lower so mountains never block view!
      const cameraMask = nz > 0.28 ? Math.max(0.18, 1 - (nz - 0.28) * 1.8) : 1.0;
      h[z * size + x] = (ridge * ridge * 13.5 + fbm2(nx * 3.1, nz * 3.1) * ridge * 9.0) * cameraMask;
    }
  }

  // Iterative hydraulic droplet erosion (carves crisp gullies & drainage valleys)
  for (let d = 0; d < droplets; d++) {
    let px = 1 + rand() * (size - 3);
    let pz = 1 + rand() * (size - 3);
    let dirX = 0;
    let dirZ = 0;
    let speed = 1.0;
    let water = 1.0;
    let sediment = 0.0;

    for (let step = 0; step < 26; step++) {
      const ix = Math.floor(px);
      const iz = Math.floor(pz);
      if (ix < 1 || iz < 1 || ix >= size - 2 || iz >= size - 2) break;
      const fx = px - ix;
      const fz = pz - iz;

      const idx = iz * size + ix;
      const h00 = h[idx];
      const h10 = h[idx + 1];
      const h01 = h[idx + size];
      const h11 = h[idx + size + 1];

      const gx = (h10 - h00) * (1 - fz) + (h11 - h01) * fz;
      const gz = (h01 - h00) * (1 - fx) + (h11 - h10) * fx;

      dirX = dirX * 0.28 - gx * 0.72;
      dirZ = dirZ * 0.28 - gz * 0.72;
      const len = Math.hypot(dirX, dirZ) || 1;
      dirX /= len;
      dirZ /= len;

      const npx = px + dirX;
      const npz = pz + dirZ;
      const nix = Math.floor(npx);
      const niz = Math.floor(npz);
      if (nix < 1 || niz < 1 || nix >= size - 2 || niz >= size - 2) break;

      const oldH = h00 * (1 - fx) * (1 - fz) + h10 * fx * (1 - fz) + h01 * (1 - fx) * fz + h11 * fx * fz;
      const newH = h[niz * size + nix];
      const deltaH = newH - oldH;
      const cap = Math.max(-deltaH, 0.02) * speed * water * 3.8;

      if (sediment > cap || deltaH > 0) {
        const dep = deltaH > 0 ? Math.min(deltaH, sediment) : (sediment - cap) * 0.3;
        sediment -= dep;
        h[idx] += dep * (1 - fx) * (1 - fz);
        h[idx + 1] += dep * fx * (1 - fz);
        h[idx + size] += dep * (1 - fx) * fz;
        h[idx + size + 1] += dep * fx * fz;
      } else {
        const ero = Math.min((cap - sediment) * 0.32, -deltaH);
        sediment += ero;
        h[idx] -= ero * (1 - fx) * (1 - fz);
        h[idx + 1] -= ero * fx * (1 - fz);
        h[idx + size] -= ero * (1 - fx) * fz;
        h[idx + size + 1] -= ero * fx * fz;
      }

      speed = Math.sqrt(Math.max(0.01, speed * speed - deltaH));
      water *= 0.96;
      px = npx;
      pz = npz;
    }
  }
  return h;
}

// ---- 2 & 3. GEOMETRY CLIPMAPS + TEXTURE SPLATTING ----
const erodedCache = new Map();

export function buildClipmapTerrain(stageId, isDark = true) {
  const group = new THREE.Group();
  const size = 64;
  if (!erodedCache.has(stageId)) {
    erodedCache.set(stageId, generateErodedHeightfield(size, 1200));
  }
  const hfield = erodedCache.get(stageId);

  // Stage biome splat colors: [lowValley, flatMoss/Top, steepRock, highPeak]
  const biomes = {
    sanctuary: isDark
      ? [new THREE.Color('#274038'), new THREE.Color('#315D3E'), new THREE.Color('#474E4B'), new THREE.Color('#6F827B')]
      : [new THREE.Color('#5A8270'), new THREE.Color('#4F8A4E'), new THREE.Color('#7C7A72'), new THREE.Color('#C8D4CE')],
    volcano: [
      new THREE.Color('#6E2610'),
      new THREE.Color('#3D251D'),
      new THREE.Color('#2B1D19'),
      new THREE.Color('#7D584B'),
    ],
    rooftop: [
      new THREE.Color('#1B2330'),
      new THREE.Color('#253142'),
      new THREE.Color('#334155'),
      new THREE.Color('#4F6787'),
    ],
    glacier: [
      new THREE.Color('#4C7B99'),
      new THREE.Color('#8BC3DF'),
      new THREE.Color('#5E7A8F'),
      new THREE.Color('#EAF6FC'),
    ],
  };
  const [cLow, cFlat, cRock, cPeak] = biomes[stageId] || biomes.sanctuary;

  function sampleH(wx, wz, worldSpan) {
    const u = Math.max(0, Math.min(size - 1, ((wx / worldSpan) + 0.5) * (size - 1)));
    const v = Math.max(0, Math.min(size - 1, ((wz / worldSpan) + 0.5) * (size - 1)));
    const ix = Math.floor(u);
    const iz = Math.floor(v);
    const fx = u - ix;
    const fz = v - iz;
    const ix1 = Math.min(size - 1, ix + 1);
    const iz1 = Math.min(size - 1, iz + 1);
    return (
      hfield[iz * size + ix] * (1 - fx) * (1 - fz) +
      hfield[iz * size + ix1] * fx * (1 - fz) +
      hfield[iz1 * size + ix] * (1 - fx) * fz +
      hfield[iz1 * size + ix1] * fx * fz
    );
  }

  // Two nested Clipmap rings (high-detail inner basin + sweeping outer mountain horizon)
  const rings = [
    { span: 68, segs: 56, minR: 16.5, yOff: -1.7 },
    { span: 148, segs: 40, minR: 32.0, yOff: -2.2 },
  ];
  const tmpColor = new THREE.Color();

  for (const ring of rings) {
    const geo = new THREE.PlaneGeometry(ring.span, ring.span, ring.segs, ring.segs);
    geo.rotateX(-Math.PI / 2);
    const pos = geo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const elev = r < ring.minR ? -0.4 : sampleH(x, z, ring.span) * (ring.span > 100 ? 1.5 : 1.0);
      pos.setY(i, elev + ring.yOff);
    }
    geo.computeVertexNormals();

    // 3. Texture Splatting by vertex elevation & surface slope normal!
    const norm = geo.attributes.normal;
    const colors = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const elev = pos.getY(i) - ring.yOff;
      const ny = Math.max(0, norm.getY(i)); // 1 = flat, 0 = vertical cliff
      const steepness = Math.min(1, (1 - ny) * 2.4);
      const peakMix = Math.max(0, Math.min(1, (elev - 7.5) / 8.0));
      const valleyMix = Math.max(0, Math.min(1, 1 - elev / 3.5));

      tmpColor.copy(cFlat);
      tmpColor.lerp(cLow, valleyMix * 0.65);
      tmpColor.lerp(cRock, steepness);
      tmpColor.lerp(cPeak, peakMix * (1 - steepness * 0.4));

      colors[i * 3] = tmpColor.r;
      colors[i * 3 + 1] = tmpColor.g;
      colors[i * 3 + 2] = tmpColor.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      roughness: stageId === 'glacier' ? 0.35 : 0.88,
      metalness: stageId === 'rooftop' ? 0.25 : 0.06,
      flatShading: ring.span > 100,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.receiveShadow = true;
    mesh.castShadow = false;
    group.add(mesh);
  }
  return group;
}

// ---- 4. RAYLEIGH SCATTERING SKY DOME ----
export function buildRayleighSkyDome(stageId, isDark = true) {
  const palettes = {
    sanctuary: isDark
      ? { zenith: '#0B1D36', horizon: '#365B63', sun: '#FFD6A5', sunDir: [-0.45, 0.32, -0.82] }
      : { zenith: '#2563EB', horizon: '#CFEAF5', sun: '#FFF7D6', sunDir: [-0.4, 0.48, -0.78] },
    volcano: {
      zenith: '#210C09',
      horizon: '#B8421B',
      sun: '#FF9B42',
      sunDir: [0.35, 0.24, -0.88],
    },
    rooftop: {
      zenith: '#0A1329',
      horizon: '#284C7A',
      sun: '#9CD8FF',
      sunDir: [-0.5, 0.28, -0.8],
    },
    glacier: {
      zenith: '#1E4E8C',
      horizon: '#DDF3FF',
      sun: '#FFFFFF',
      sunDir: [0.42, 0.46, -0.78],
    },
  };
  const cfg = palettes[stageId] || palettes.sanctuary;

  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uZenith: { value: new THREE.Color(cfg.zenith) },
      uHorizon: { value: new THREE.Color(cfg.horizon) },
      uSunColor: { value: new THREE.Color(cfg.sun) },
      uSunDir: { value: new THREE.Vector3(...cfg.sunDir).normalize() },
    },
    vertexShader: `
      varying vec3 vWorldDir;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldDir = normalize(position);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uHorizon;
      uniform vec3 uSunColor;
      uniform vec3 uSunDir;
      varying vec3 vWorldDir;
      void main() {
        vec3 d = normalize(vWorldDir);
        float h = clamp(d.y * 0.9 + 0.1, 0.0, 1.0);
        // Rayleigh zenith-to-horizon scatter curve
        vec3 sky = mix(uHorizon, uZenith, pow(h, 0.52));
        // Mie forward scattering halo + crisp solar disc
        float sunDot = max(dot(d, normalize(uSunDir)), 0.0);
        float mie = pow(sunDot, 12.0) * 0.48;
        float disc = pow(sunDot, 220.0) * 1.6;
        sky += uSunColor * (mie + disc);
        gl_FragColor = vec4(sky, 1.0);
      }
    `,
  });

  const dome = new THREE.Mesh(new THREE.SphereGeometry(135, 32, 20), mat);
  return { dome, sunDir: new THREE.Vector3(...cfg.sunDir).normalize() };
}

// ---- 5. IMAGE BASED LIGHTING (Bake Rayleigh Sky into scene.environment!) ----
export function bakeSkyIBL(renderer, scene, stageId, isDark = true) {
  const pmrem = new THREE.PMREMGenerator(renderer);
  const envScene = new THREE.Scene();
  const { dome } = buildRayleighSkyDome(stageId, isDark);
  envScene.add(dome);
  // Subtle warm ground bounce plane so bottom chrome reflects arena warmth
  const bounce = new THREE.Mesh(
    new THREE.PlaneGeometry(200, 200),
    new THREE.MeshBasicMaterial({ color: stageId === 'volcano' ? '#FF5722' : '#404A56', side: THREE.DoubleSide })
  );
  bounce.rotation.x = Math.PI / 2;
  bounce.position.y = -20;
  envScene.add(bounce);
  const rt = pmrem.fromScene(envScene, 0.04);
  if (scene.environment) scene.environment.dispose();
  scene.environment = rt.texture;
  pmrem.dispose();
}

// ---- 6. CREPUSCULAR RAYS (Sun-anchored god-ray shafts) ----
export function buildCrepuscularRays(colorHex = '#FFE7BD') {
  const group = new THREE.Group();
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 0, 256);
  g.addColorStop(0, 'rgba(255,255,255,0.28)');
  g.addColorStop(0.55, 'rgba(255,240,210,0.11)');
  g.addColorStop(1, 'rgba(255,240,210,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 256);
  const tex = new THREE.CanvasTexture(c);

  const mat = new THREE.MeshBasicMaterial({
    map: tex,
    color: colorHex,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  [-9, -2.5, 4, 10.5].forEach((rx, i) => {
    const shaft = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 28), mat);
    shaft.position.set(rx, 10.5, -11 + (i % 2) * 3);
    shaft.rotation.z = -0.34;
    group.add(shaft);
  });
  return group;
}

// ---- 7. WAVEFUNCTION COLLAPSE (Constraint-based modular perimeter ring) ----
// Tile alphabet with adjacency compatibility rules:
// 0 = PILLAR, 1 = WALL, 2 = ARCH, 3 = LANTERN_POST
const WFC_RULES = {
  0: [1, 2, 3],
  1: [0, 1, 2],
  2: [0, 1],
  3: [0, 1],
};

function runWFCRing(slotCount = 16, seed = 42) {
  const rand = mulberry32(seed);
  const slots = new Array(slotCount).fill(null).map(() => [0, 1, 2, 3]);
  // Collapse lowest-entropy slots iteratively with constraint propagation
  for (let step = 0; step < slotCount; step++) {
    let bestIdx = -1;
    let bestLen = 99;
    for (let i = 0; i < slotCount; i++) {
      if (slots[i].length > 1 && slots[i].length < bestLen) {
        bestLen = slots[i].length;
        bestIdx = i;
      }
    }
    if (bestIdx === -1) break;
    const opts = slots[bestIdx];
    const choice = opts[Math.floor(rand() * opts.length)];
    slots[bestIdx] = [choice];

    // Propagate valid neighbors left & right
    const left = (bestIdx - 1 + slotCount) % slotCount;
    const right = (bestIdx + 1) % slotCount;
    const allowed = new Set(WFC_RULES[choice]);
    slots[left] = slots[left].filter((t) => allowed.has(t));
    if (slots[left].length === 0) slots[left] = [1];
    slots[right] = slots[right].filter((t) => allowed.has(t));
    if (slots[right].length === 0) slots[right] = [1];
  }
  return slots.map((s) => s[0]);
}

export function buildWFCSanctuaryRing(radius, stageId) {
  const group = new THREE.Group();
  const tiles = runWFCRing(18, stageId.length * 919);
  const stoneColor =
    stageId === 'volcano' ? '#3B2620' :
    stageId === 'glacier' ? '#84B0CC' :
    stageId === 'rooftop' ? '#252E3D' : '#575D57';
  const accentColor =
    stageId === 'volcano' ? '#FF5722' :
    stageId === 'glacier' ? '#7DD3FC' :
    stageId === 'rooftop' ? '#38BDF8' : '#22C55E';

  const stoneMat = new THREE.MeshStandardMaterial({ color: stoneColor, roughness: 0.72, metalness: 0.15 });
  const accentMat = new THREE.MeshStandardMaterial({ color: accentColor, emissive: accentColor, emissiveIntensity: 0.5 });

  tiles.forEach((tile, i) => {
    const a = (i / tiles.length) * Math.PI * 2;
    if (Math.sin(a) > 0.36) return; // Clear front camera corridor!
    const g = new THREE.Group();
    if (tile === 0) {
      // Modular tall stone pillar
      const p = new THREE.Mesh(new THREE.BoxGeometry(1.1, 3.8, 1.1), stoneMat);
      p.position.y = 1.4;
      const cap = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.25, 1.4), accentMat);
      cap.position.y = 3.35;
      g.add(p, cap);
    } else if (tile === 1) {
      // Low carved parapet wall
      const w = new THREE.Mesh(new THREE.BoxGeometry(3.4, 1.4, 0.8), stoneMat);
      w.position.y = 0.2;
      g.add(w);
    } else if (tile === 2) {
      // Mini gateway arch
      const l = new THREE.Mesh(new THREE.BoxGeometry(0.65, 3.4, 0.7), stoneMat);
      l.position.set(-1.1, 1.2, 0);
      const r = l.clone();
      r.position.x = 1.1;
      const top = new THREE.Mesh(new THREE.BoxGeometry(3.0, 0.55, 0.85), stoneMat);
      top.position.y = 3.0;
      g.add(l, r, top);
    } else {
      // Stone brazier lantern plinth
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.75, 2.2, 6), stoneMat);
      base.position.y = 0.6;
      const orb = new THREE.Mesh(new THREE.SphereGeometry(0.35, 10, 10), accentMat);
      orb.position.y = 2.0;
      g.add(base, orb);
    }
    g.position.set(Math.cos(a) * radius, -0.4, Math.sin(a) * radius);
    g.rotation.y = -a + Math.PI / 2;
    group.add(g);
  });
  return group;
}

// ---- 8. INTERIOR MAPPING (GLSL Ray-Cube Parallax 3D Rooms in Windows!) ----
export function createInteriorMappingMaterial(accentHex = '#38BDF8') {
  return new THREE.ShaderMaterial({
    uniforms: {
      uAccent: { value: new THREE.Color(accentHex) },
      uRoomCount: { value: new THREE.Vector2(4.0, 7.0) },
    },
    vertexShader: `
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vNormalW = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform vec3 uAccent;
      uniform vec2 uRoomCount;
      varying vec2 vUv;
      varying vec3 vWorldPos;
      varying vec3 vNormalW;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
      }

      void main() {
        vec2 grid = vUv * uRoomCount;
        vec2 cell = floor(grid);
        vec2 f = fract(grid);

        // Window frame border
        float frame = step(0.11, f.x) * step(f.x, 0.89) * step(0.13, f.y) * step(f.y, 0.87);
        if (frame < 0.5) {
          gl_FragColor = vec4(0.08, 0.10, 0.14, 1.0);
          return;
        }

        float rnd = hash(cell);
        bool lit = rnd > 0.28;
        if (!lit) {
          gl_FragColor = vec4(0.05, 0.08, 0.12, 1.0);
          return;
        }

        // Pseudo-3D parallax ray-box depth shift based on viewing angle
        vec3 viewDir = normalize(vWorldPos - cameraPosition);
        vec2 roomUv = (f - 0.5) * 1.9 + viewDir.xz * 0.28;

        // Back wall, ceiling & floor shading
        float back = step(abs(roomUv.x), 0.52) * step(abs(roomUv.y), 0.52);
        vec3 warm = mix(vec3(1.0, 0.78, 0.45), uAccent, step(0.66, rnd));
        float ceilingGlow = smoothstep(0.25, 0.65, roomUv.y) * 0.6;
        vec3 roomCol = warm * (0.28 + 0.42 * back + ceilingGlow);

        // Subtle desk/furniture silhouette along lower floor line
        if (roomUv.y < -0.22 && abs(roomUv.x - (rnd - 0.5) * 0.5) < 0.24) {
          roomCol *= 0.35;
        }

        gl_FragColor = vec4(roomCol, 1.0);
      }
    `,
  });
}
