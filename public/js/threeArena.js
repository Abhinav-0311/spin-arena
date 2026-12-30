import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { ARENA_CONFIG, PLAYER_SLOT_COLORS, getBladeById, getStageById } from '/shared/blades.js';
import { getBladeSprite } from './sprites.js';
import {
  buildBloomHalo,
  buildContactAORing,
  buildDeckRailingRing,
  buildFernRing,
  buildFractalTree,
  buildHangingVines,
  buildWaterfallMist,
  createWaterFlowTexture,
  getRockTextures,
  getWoodTexture,
} from './threePolish.js';
import {
  bakeSkyIBL,
  buildClipmapTerrain,
  buildCrepuscularRays,
  buildRayleighSkyDome,
  buildWFCSanctuaryRing,
  createInteriorMappingMaterial,
} from './envAdvanced.js';
import { InteractionParticleSystem } from './particleSystem.js';

const WORLD_SCALE = 0.03;
const BOWL_HEIGHT = 1.55;

function toWorld(x, y) {
  return { wx: x * WORLD_SCALE, wz: y * WORLD_SCALE };
}

function bowlHeight(x, y) {
  const r = Math.hypot(x, y);
  const t = Math.min(1.06, r / ARENA_CONFIG.RADIUS);
  return t * t * BOWL_HEIGHT;
}

function makeBrushedMetalTexture(baseHex = '#2E343E', lineHex = '#566070') {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 512;
  const ctx = c.getContext('2d');
  ctx.fillStyle = baseHex;
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 64; i++) {
    ctx.fillStyle = i % 2 === 0 ? lineHex : 'rgba(0,0,0,0.08)';
    ctx.globalAlpha = 0.22;
    ctx.fillRect(0, (i / 64) * 512, 512, 2);
  }
  ctx.globalAlpha = 1;
  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  return tex;
}

function makeSkylineWindowTexture(accent = '#38BDF8') {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#1B2432';
  ctx.fillRect(0, 0, 128, 256);
  for (let y = 12; y < 248; y += 18) {
    for (let x = 10; x < 118; x += 18) {
      if (Math.random() > 0.35) {
        ctx.fillStyle = Math.random() > 0.8 ? accent : '#FFE4A3';
        ctx.globalAlpha = 0.55 + Math.random() * 0.4;
        ctx.fillRect(x, y, 10, 10);
      }
    }
  }
  ctx.globalAlpha = 1;
  return new THREE.CanvasTexture(c);
}

function makeFaceBoltTexture(blade) {
  const sprite = getBladeSprite(blade, 192);
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext('2d');
  ctx.drawImage(sprite, 0, 0, 256, 256);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function makeContactShadowTexture() {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 64;
  const ctx = c.getContext('2d');
  const g = ctx.createRadialGradient(32, 32, 4, 32, 32, 30);
  g.addColorStop(0, 'rgba(0,0,0,0.68)');
  g.addColorStop(0.55, 'rgba(0,0,0,0.28)');
  g.addColorStop(1, 'rgba(0,0,0,0.0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

export class ThreeArenaRenderer {
  constructor(canvas) {
    this.canvas = canvas;
    this.qualityMode = 'auto'; // auto | high | low
    this.isMobileViewport = typeof window !== 'undefined' && (window.innerWidth <= 900 || window.matchMedia?.('(pointer: coarse)').matches);
    this.reducedMotion = typeof window !== 'undefined' && Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: !this.isMobileViewport,
      powerPreference: 'default',
      failIfMajorPerformanceCaveat: false,
    });
    this.renderer.setPixelRatio(this._targetDpr());
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.05; // Balanced for OutputPass + UnrealBloomPass!
    this._contactShadowTex = makeContactShadowTexture();

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(42, window.innerWidth / window.innerHeight, 0.5, 240);
    this.camera.position.set(0, 17, 23);
    this.camera.lookAt(0, 0.5, 0);

    // Generous fill lighting so environments never look pitch black
    this.hemi = new THREE.HemisphereLight('#e6f2fa', '#3d3935', 1.55);
    this.scene.add(this.hemi);

    this.sun = new THREE.DirectionalLight('#fff3dc', 2.8);
    this.sun.position.set(14, 28, 16);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.camera.near = 2;
    this.sun.shadow.camera.far = 70;
    const sc = 18;
    this.sun.shadow.camera.left = -sc;
    this.sun.shadow.camera.right = sc;
    this.sun.shadow.camera.top = sc;
    this.sun.shadow.camera.bottom = -sc;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.radius = 4.5; // Feathered soft PCSS-style shadow penumbra!
    this.scene.add(this.sun);

    this.rimLight = new THREE.DirectionalLight('#ff784e', 1.25);
    this.rimLight.position.set(-16, 12, -18);
    this.scene.add(this.rimLight);

    this.fillLight = new THREE.DirectionalLight('#93c5fd', 0.85);
    this.fillLight.position.set(0, 8, 22);
    this.scene.add(this.fillLight);

    this.stageGroup = new THREE.Group();
    this.scene.add(this.stageGroup);
    this.bladeMeshes = new Map();
    this.crowdFigures = [];
    this.sparks = [];
    this.debris = [];
    this.shockwaves = [];
    this.scorchRings = [];
    this.ambientPoints = null;
    this.currentStageId = 'sanctuary';
    this.isDark = true;
    this.shake = 0;
    this.shakeDirX = 0;
    this.shakeDirZ = 0;
    this.fovTarget = 42;
    this.fovPunch = 0;
    this.stadiumJolt = 0;
    this.hitstopTimer = 0;
    this.time = 0;
    this.camPosTarget = new THREE.Vector3(0, 16, 22);
    this.camLookTarget = new THREE.Vector3(0, 0.4, 0);

    // Pre-allocated shared geometries & materials (eliminates GC stutter / lag!)
    this._sparkGeo = new THREE.BoxGeometry(0.09, 0.09, 0.38);
    this._sparkMats = [
      new THREE.MeshBasicMaterial({ color: '#FFFFFF' }),
      new THREE.MeshBasicMaterial({ color: '#FF5722' }),
      new THREE.MeshBasicMaterial({ color: '#FACC15' }),
    ];
    this._swGeo = new THREE.TorusGeometry(0.55, 0.09, 8, 32);
    this._scorchGeo = new THREE.RingGeometry(0.18, 1.0, 24);
    this._debrisGeo = new THREE.OctahedronGeometry(0.32, 0);
    this._debrisMats = [
      new THREE.MeshStandardMaterial({ color: '#FF5722', metalness: 0.85, roughness: 0.2 }),
      new THREE.MeshStandardMaterial({ color: '#E2E8F0', metalness: 0.85, roughness: 0.2 }),
    ];

    // Zero-GC pooled GPU interaction particle system (wakes, scrapes, clashes, dashes, supernovas!)
    this.fx = new InteractionParticleSystem(this.scene, bowlHeight, WORLD_SCALE);

    // 11. Real selective HDR Bloom (EffectComposer + UnrealBloomPass + OutputPass)
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(
      new THREE.Vector2(window.innerWidth, window.innerHeight),
      0.38, // subtle, crisp glow without washing out the scene
      0.42,
      0.82  // high threshold so only lanterns, rims, magma, neon & fight sparks bloom!
    );
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    // Load real Blender 5.3.0 hero GLB models asynchronously
    this._gltfLoader = new GLTFLoader();
    this._heroBladeTemplates = new Map();
    this._propTemplates = new Map();
    this._audienceTemplates = [];
    this._loadBlenderAssets();

    this.buildStadium();
    this.setStage('sanctuary', true);
    this.resize();
  }

  _loadBlenderAssets() {
    // 1. Load sculpted Blender Beystadium (replaces fallback lathe smoothly)
    this._gltfLoader.load(
      '/assets/models/stadium_hero.glb',
      (gltf) => {
        const root = gltf.scene;
        root.traverse((child) => {
          if (child.isMesh) {
            child.castShadow = true;
            child.receiveShadow = true;
            if (child.material && child.material.name === 'Stadium_Steel') {
              child.material.envMapIntensity = 1.35;
              this.bowlMat = child.material;
            } else if (child.material && child.material.name === 'Stadium_Glow') {
              this.outerLaserMat = child.material;
            }
          }
        });
        if (this._proceduralStadium) this._proceduralStadium.visible = false;
        this.stadiumGroup.add(root);
        this.setStage(this.currentStageId, this.isDark);
      },
      undefined,
      () => {}
    );

    // 2. Load all 10 unique sculpted Blender spinning tops
    const allBladeIds = [
      'vanguard-pegasus', 'titan-aegis', 'vortex-serpent', 'blaze-phoenix', 'chrono-sphinx',
      'reaper-scythe', 'giga-mammoth', 'draco-fang', 'sonic-falcon', 'apex-chimera',
    ];
    allBladeIds.forEach((bladeId) => {
      this._gltfLoader.load(
        `/assets/models/blades/${bladeId}.glb`,
        (gltf) => {
          const model = gltf.scene;
          model.traverse((c) => {
            if (c.isMesh) {
              c.castShadow = true;
              if (c.material) c.material.envMapIntensity = 1.65;
            }
          });
          this._heroBladeTemplates.set(bladeId, model);
          for (const [pid, entry] of this.bladeMeshes.entries()) {
            if (entry.bladeId === bladeId) {
              this._disposeBladeEntry(entry);
              this.bladeMeshes.delete(pid);
            }
          }
        },
        undefined,
        () => {}
      );
    });

    // 3. Load real sculpted Environment Props (Toro lantern, Chochin paper lantern, Brazier, Torii, Steps!)
    const propNames = ['toro_lantern', 'chochin_lantern', 'iron_brazier', 'torii_gate', 'stone_steps'];
    let propsLoaded = 0;
    propNames.forEach((name) => {
      this._gltfLoader.load(
        `/assets/models/props/${name}.glb`,
        (gltf) => {
          gltf.scene.traverse((c) => {
            if (c.isMesh) {
              c.castShadow = true;
              c.receiveShadow = true;
            }
          });
          this._propTemplates.set(name, gltf.scene);
          propsLoaded++;
          if (propsLoaded === propNames.length) {
            this.setStage(this.currentStageId, this.isDark);
          }
        },
        undefined,
        () => {}
      );
    });

    // 4. Load all 4 real sculpted stylized Audience Characters!
    const audNames = ['audience_kid', 'audience_street', 'audience_observer', 'audience_referee'];
    let audLoaded = 0;
    audNames.forEach((name) => {
      this._gltfLoader.load(
        `/assets/models/audience/${name}.glb`,
        (gltf) => {
          gltf.scene.traverse((c) => {
            if (c.isMesh) {
              c.castShadow = true;
              c.receiveShadow = true;
            }
          });
          this._audienceTemplates.push(gltf.scene);
          audLoaded++;
          if (audLoaded === audNames.length) {
            this.setStage(this.currentStageId, this.isDark);
          }
        },
        undefined,
        () => {}
      );
    });
  }

  _isLowQuality() {
    if (this.qualityMode === 'low') return true;
    if (this.qualityMode === 'high') return false;
    return this.isMobileViewport;
  }

  _targetDpr() {
    const raw = window.devicePixelRatio || 1;
    if (this._isLowQuality()) return Math.min(raw, 1.25);
    return Math.min(raw, 2.0);
  }

  setQuality(mode) {
    this.qualityMode = mode === 'high' || mode === 'low' ? mode : 'auto';
    this.renderer.setPixelRatio(this._targetDpr());
    this.renderer.shadowMap.enabled = !this._isLowQuality();
    if (this.bloomPass) {
      this.bloomPass.enabled = !this._isLowQuality();
    }
    this.resize();
    this.setStage(this.currentStageId, this.isDark);
  }

  setReducedMotion(enabled) {
    this.reducedMotion = Boolean(enabled);
    if (this.reducedMotion) {
      this.shake = 0;
      this.fovPunch = 0;
      this.stadiumJolt = 0;
      this.hitstopTimer = 0;
    }
  }

  resize() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.isMobileViewport = w <= 900 || Boolean(window.matchMedia?.('(pointer: coarse)').matches);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this._targetDpr());
    this.renderer.setSize(w, h, false);
    if (this.composer) this.composer.setSize(w, h);
    if (this.bloomPass) {
      this.bloomPass.setSize(w, h);
      this.bloomPass.enabled = !this._isLowQuality();
    }
  }

  buildStadium() {
    this.stadiumGroup = new THREE.Group();
    this._proceduralStadium = new THREE.Group();
    this.stadiumGroup.add(this._proceduralStadium);
    const R = ARENA_CONFIG.RADIUS * WORLD_SCALE;
    const outerR = ARENA_CONFIG.RIM_OUTER * WORLD_SCALE + 0.6;

    const pts = [];
    for (let i = 0; i <= 26; i++) {
      const t = i / 26;
      pts.push(new THREE.Vector2(t * R, t * t * BOWL_HEIGHT));
    }
    pts.push(new THREE.Vector2(outerR, BOWL_HEIGHT + 0.38));
    pts.push(new THREE.Vector2(outerR + 0.7, BOWL_HEIGHT - 0.1));
    pts.push(new THREE.Vector2(outerR + 0.4, -1.65));
    pts.push(new THREE.Vector2(0, -1.65));

    const bowlGeo = new THREE.LatheGeometry(pts, 72);
    const bowlTex = makeBrushedMetalTexture('#353B46', '#586274');
    this.bowlMat = new THREE.MeshStandardMaterial({
      map: bowlTex,
      roughness: 0.36,
      metalness: 0.52,
    });
    const bowlMesh = new THREE.Mesh(bowlGeo, this.bowlMat);
    bowlMesh.receiveShadow = true;
    bowlMesh.castShadow = true;
    this._proceduralStadium.add(bowlMesh);

    // Arena deck radial rings
    this.rimRingMat = new THREE.MeshBasicMaterial({ color: '#FF5722', transparent: true, opacity: 0.75 });
    [1.45, 4.6, 7.6].forEach((rr, idx) => {
      const ring = new THREE.Mesh(new THREE.RingGeometry(rr, rr + 0.12, 64), this.rimRingMat);
      ring.rotation.x = -Math.PI / 2;
      ring.position.y = idx === 0 ? 0.06 : bowlHeight(rr / WORLD_SCALE, 0) + 0.06;
      this.stadiumGroup.add(ring);
    });

    // Glowing top ring-out lip
    this.outerLaserMat = new THREE.MeshStandardMaterial({
      color: '#FF5722',
      emissive: '#FF5722',
      emissiveIntensity: 1.6,
      roughness: 0.2,
    });
    const laserRim = new THREE.Mesh(new THREE.TorusGeometry(R + 0.18, 0.12, 12, 72), this.outerLaserMat);
    laserRim.rotation.x = Math.PI / 2;
    laserRim.position.y = BOWL_HEIGHT + 0.1;
    this.stadiumGroup.add(laserRim);

    // 4 heavy 3D armored clamps
    const clampGeo = new THREE.BoxGeometry(2.2, 1.6, 1.5);
    const clampMat = new THREE.MeshStandardMaterial({ color: '#404654', roughness: 0.38, metalness: 0.68 });
    const stripGeo = new THREE.BoxGeometry(1.4, 0.18, 1.56);
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const g = new THREE.Group();
      const body = new THREE.Mesh(clampGeo, clampMat);
      body.castShadow = true;
      body.receiveShadow = true;
      const strip = new THREE.Mesh(stripGeo, this.outerLaserMat);
      strip.position.y = 0.64;
      g.add(body, strip);
      g.position.set(Math.cos(a) * (outerR - 0.1), BOWL_HEIGHT + 0.28, Math.sin(a) * (outerR - 0.1));
      g.rotation.y = -a + Math.PI / 2;
      this.stadiumGroup.add(g);
    }

    this.scene.add(this.stadiumGroup);
  }

  _addToriiGate(z, color = '#C23B22') {
    const toriiTpl = this._propTemplates.get('torii_gate');
    if (toriiTpl) {
      const gate = toriiTpl.clone(true);
      gate.position.set(0, -1.0, z);
      gate.scale.set(1.05, 1.05, 1.05);
      this.stageGroup.add(gate);
      return;
    }
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0.15 });
    const pillarGeo = new THREE.CylinderGeometry(0.45, 0.55, 11, 12);
    [-4.8, 4.8].forEach((px) => {
      const p = new THREE.Mesh(pillarGeo, mat);
      p.position.set(px, 4.5, 0);
      p.castShadow = true;
      g.add(p);
    });
    const topBeam = new THREE.Mesh(new THREE.BoxGeometry(14.5, 0.9, 1.2), mat);
    topBeam.position.set(0, 10, 0);
    g.add(topBeam);
    g.position.set(0, -1, z);
    this.stageGroup.add(g);
  }

  _addCrowdRing(radius, count, shirtColors) {
    this.crowdFigures = [];
    const hasBlenderCrowd = this._audienceTemplates.length > 0;
    const bodyGeo = new THREE.CapsuleGeometry(0.32, 0.72, 4, 8);
    const headGeo = new THREE.SphereGeometry(0.26, 8, 8);
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      if (Math.sin(a) > 0.72) continue;
      let g;
      let baseY = -0.35;
      if (hasBlenderCrowd) {
        g = this._audienceTemplates[i % this._audienceTemplates.length].clone(true);
        g.scale.set(0.92, 0.92, 0.92);
      } else {
        g = new THREE.Group();
        baseY = 0.3;
        const body = new THREE.Mesh(bodyGeo, new THREE.MeshStandardMaterial({ color: shirtColors[i % shirtColors.length], roughness: 0.8 }));
        const head = new THREE.Mesh(headGeo, new THREE.MeshStandardMaterial({ color: '#E2C0A4', roughness: 0.7 }));
        head.position.y = 0.76;
        g.add(body, head);
      }
      g.position.set(Math.cos(a) * radius, baseY, Math.sin(a) * radius);
      g.lookAt(0, baseY, 0);
      g.userData = { baseY, phase: i * 0.7 };
      this.stageGroup.add(g);
      this.crowdFigures.push(g);
    }
  }

  setStage(stageId, isDark = true) {
    this.currentStageId = stageId;
    this.isDark = isDark;
    const stage = getStageById(stageId);

    while (this.stageGroup.children.length > 0) {
      const child = this.stageGroup.children.pop();
      if (child.geometry) child.geometry.dispose();
    }
    this._crowdFigures = [];
    this.crowdFigures = [];
    this.ambientPoints = null;
    this._mistPoints = null;

    // Richer, brighter atmospheric palettes (never pure black!)
    const skyPalettes = {
      sanctuary: isDark ? '#1E3136' : '#CFE6E8',
      volcano: isDark ? '#3B1A12' : '#6B2F1F',
      rooftop: isDark ? '#1B283D' : '#3C5270',
      glacier: isDark ? '#243C52' : '#D9EFFA',
    };
    const skyHex = skyPalettes[stageId] || stage.skyDark;
    this.scene.background = new THREE.Color(skyHex);
    this.scene.fog = new THREE.FogExp2(skyHex, 0.0058);
    this.sun.color.set(stage.lightColor);
    this.hemi.groundColor.set(stage.ambientColor);
    this.rimLight.color.set(stage.accent);
    this.outerLaserMat.color.set(stage.rimColor);
    this.outerLaserMat.emissive.set(stage.rimColor);
    this.rimRingMat.color.set(stage.rimColor);
    this.bowlMat.color.set(
      isDark
        ? stageId === 'volcano' ? '#3B302C' : stageId === 'glacier' ? '#476178' : '#38414C'
        : '#E4E7EC'
    );

    // Large ground plinth with rich stage color
    const floorColors = {
      sanctuary: isDark ? '#204542' : '#4F9A94',
      volcano: isDark ? '#421C12' : '#6E2F1E',
      rooftop: isDark ? '#232B38' : '#424E63',
      glacier: isDark ? '#4E7B9C' : '#A6D8F0',
    };
    const floor = new THREE.Mesh(
      new THREE.CircleGeometry(72, 64),
      new THREE.MeshStandardMaterial({
        color: floorColors[stageId] || '#2A333E',
        roughness: stageId === 'glacier' || stageId === 'rooftop' ? 0.2 : 0.72,
        metalness: stageId === 'glacier' ? 0.3 : 0.2,
      })
    );
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = -1.68;
    floor.receiveShadow = true;
    this.stageGroup.add(floor);

    // Outer spectator balcony ring (procedural wood grain!) + railing (soft PCSS shadows!) + contact AO
    const balcony = new THREE.Mesh(
      new THREE.RingGeometry(13.2, 16.5, 48),
      new THREE.MeshStandardMaterial({
        map: stageId === 'sanctuary' || stageId === 'rooftop' ? getWoodTexture() : undefined,
        color: isDark ? (stageId === 'sanctuary' ? '#A68366' : '#323842') : '#CFC8BC',
        roughness: 0.72,
      })
    );
    balcony.rotation.x = -Math.PI / 2;
    balcony.position.y = -0.35;
    balcony.receiveShadow = true;
    this.stageGroup.add(balcony);

    // 4. Rayleigh Scattering Sky Dome + 5. Live Image-Based Lighting (PMREMGenerator)
    const { dome } = buildRayleighSkyDome(stageId, isDark);
    this.stageGroup.add(dome);
    bakeSkyIBL(this.renderer, this.scene, stageId, isDark);

    this.scene.fog = new THREE.FogExp2(skyHex, 0.0042);

    // 1 + 2 + 3. Hydraulic Erosion + Geometry Clipmaps + Texture Splatting Terrain!
    this.stageGroup.add(buildClipmapTerrain(stageId, isDark));

    // 7. Wavefunction Collapse (WFC) modular sanctuary perimeter ring!
    this.stageGroup.add(buildWFCSanctuaryRing(17.4, stageId));

    // 6. Ambient Occlusion contact ring where stadium chassis meets plinth
    this.stageGroup.add(buildContactAORing(11.0, 13.6, -1.62, 0.52));

    // 5. Raised deck railing casting soft shadows across the wood deck
    this.stageGroup.add(buildDeckRailingRing(16.1));

    // 6. Crepuscular Rays (Sun-anchored god-ray shafts!)
    this.stageGroup.add(buildCrepuscularRays(stage.lightColor));

    this._flowTextures = [];

    if (stageId === 'sanctuary') {
      this._addToriiGate(-18, '#C83E28');
      this._addCrowdRing(14.8, 22, ['#FF5722', '#22C55E', '#38BDF8', '#FACC15', '#E2E8F0']);

      // 7. REAL PLANAR REFLECTION POOL (auto-falls back to light Fresnel tint on low/mobile!)
      if (!this._isLowQuality()) {
        const poolMirror = new Reflector(new THREE.CircleGeometry(46, 48), {
          clipBias: 0.003,
          textureWidth: 512,
          textureHeight: 512,
          color: isDark ? 0x3b6e75 : 0x7cb8c2,
        });
        poolMirror.rotation.x = -Math.PI / 2;
        poolMirror.position.y = -1.64;
        this.stageGroup.add(poolMirror);
      } else {
        const poolFlat = new THREE.Mesh(
          new THREE.CircleGeometry(46, 36),
          new THREE.MeshStandardMaterial({ color: isDark ? '#27545C' : '#6AA8B5', roughness: 0.22, metalness: 0.35 })
        );
        poolFlat.rotation.x = -Math.PI / 2;
        poolFlat.position.y = -1.64;
        this.stageGroup.add(poolFlat);
      }

      // 8. Flow-Map translucent animated ripples drifting over the mirror pool
      const poolFlow = createWaterFlowTexture('#1F6D78', '#A5EFFA');
      this._flowTextures.push(poolFlow);
      const poolRippleOverlay = new THREE.Mesh(
        new THREE.CircleGeometry(46, 48),
        new THREE.MeshBasicMaterial({ map: poolFlow, transparent: true, opacity: 0.24, depthWrite: false })
      );
      poolRippleOverlay.rotation.x = -Math.PI / 2;
      poolRippleOverlay.position.y = -1.6;
      this.stageGroup.add(poolRippleOverlay);

      // 1 & 4. Subdivided cliffs with REAL vertex DISPLACEMENT MAPPING (carved cracks!) + mossy rock
      const rockTex = getRockTextures();
      const rockMat = new THREE.MeshStandardMaterial({
        map: rockTex.map,
        bumpMap: rockTex.bumpMap,
        bumpScale: 0.72,
        displacementMap: rockTex.displacementMap,
        displacementScale: 0.95,
        roughness: 0.86,
      });
      for (let i = 0; i < 10; i++) {
        const a = (i / 10) * Math.PI * 2 + 0.3;
        if (Math.sin(a) > 0.32) continue; // Keep camera sightline unobstructed!
        const dist = 20 + (i % 2) * 3.5;
        const h = 9 + (i % 3) * 4.5;
        const rock = new THREE.Mesh(new THREE.IcosahedronGeometry(3.3, 3), rockMat);
        rock.scale.set(1.25, h / 4, 1.15);
        rock.position.set(Math.cos(a) * dist, h * 0.28 - 1.5, Math.sin(a) * dist);
        rock.castShadow = true;
        rock.receiveShadow = true;
        this.stageGroup.add(rock);
      }

      // 2. Deeper Fractal branching 3D trees (depth 4) + alpha-masked canopies
      this.stageGroup.add(buildFractalTree(-17.5, 1.6, -11, 1.15));
      this.stageGroup.add(buildFractalTree(17.5, 1.5, -12, 1.2));
      this.stageGroup.add(buildFractalTree(-14, 1.2, -18, 0.98));
      this.stageGroup.add(buildFractalTree(14, 1.2, -18, 1.0));

      // 3. Alpha-masked fern ring & hanging vines draping the cliff walls!
      this.stageGroup.add(buildFernRing(16.6, 18));
      this.stageGroup.add(buildHangingVines(-14, 11.2, -18.8, 5));
      this.stageGroup.add(buildHangingVines(14, 11.2, -18.8, 5));

      // 8. Flow-map animated twin waterfall sheets
      const wfTex = createWaterFlowTexture('#2E7C87', '#A5EFFA');
      this._flowTextures.push(wfTex);
      [-14, 14].forEach((wx) => {
        const wf = new THREE.Mesh(
          new THREE.PlaneGeometry(4.6, 14),
          new THREE.MeshBasicMaterial({ map: wfTex, transparent: true, opacity: 0.86, side: THREE.DoubleSide })
        );
        wf.position.set(wx, 5.2, -19.5);
        this.stageGroup.add(wf);
      });

      // 9. Dense rising Waterfall Mist & Spray particle plumes under BOTH falls!
      this._mistPoints = buildWaterfallMist([
        [-14, -1.4, -18.2],
        [14, -1.4, -18.2],
      ]);
      this.stageGroup.add(this._mistPoints);

      this._addLanterns(6, 13.8, '#FFB85C', '#FF5722');
      this._addAmbientParticles(140, '#E0FFF7', 0.22, 'mist');
    } else if (stageId === 'volcano') {
      this._addCrowdRing(14.8, 18, ['#FF5722', '#F59E0B', '#DC2626', '#78350F']);
      // Bright glowing molten magma moat
      const lava = new THREE.Mesh(
        new THREE.RingGeometry(11.6, 52, 64),
        new THREE.MeshBasicMaterial({ color: '#FF5500', transparent: true, opacity: 0.72 })
      );
      lava.rotation.x = -Math.PI / 2;
      lava.position.y = -1.6;
      this.stageGroup.add(lava);

      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        if (Math.sin(a) > 0.32) continue; // Clear front camera cone on Volcano Foundry!
        const dist = 19 + (i % 3) * 3;
        const h = 8 + (i % 4) * 3.8;
        const col = new THREE.Mesh(
          new THREE.CylinderGeometry(1.3, 2.5, h, 6),
          new THREE.MeshStandardMaterial({ color: '#3D2722', roughness: 0.85 })
        );
        col.position.set(Math.cos(a) * dist, h * 0.35 - 1.6, Math.sin(a) * dist);
        this.stageGroup.add(col);
      }
      this._addLanterns(6, 13.8, '#FF7700', '#FF3300');
      this._addAmbientParticles(160, '#FFAA33', 0.2, 'ember');
    } else if (stageId === 'rooftop') {
      this._addCrowdRing(14.8, 24, ['#38BDF8', '#EC4899', '#F8FAFC', '#FF5722']);
      // 8. Interior Mapping GLSL Shader (real parallax 3D rooms inside skyscraper windows!)
      const interiorMat = createInteriorMappingMaterial('#38BDF8');
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        if (Math.sin(a) > 0.32) continue; // Keep camera sightline unobstructed!
        const dist = 23 + (i % 3) * 4.5;
        const h = 14 + (i % 5) * 5;
        const tw = 3.2 + (i % 2) * 1.6;
        const tower = new THREE.Mesh(
          new THREE.BoxGeometry(tw, h, tw),
          interiorMat
        );
        tower.position.set(Math.cos(a) * dist, h * 0.38 - 2, Math.sin(a) * dist);
        this.stageGroup.add(tower);

        const cap = new THREE.Mesh(
          new THREE.BoxGeometry(tw + 0.14, 0.3, tw + 0.14),
          new THREE.MeshBasicMaterial({ color: i % 2 === 0 ? '#38BDF8' : '#FF5722' })
        );
        cap.position.set(Math.cos(a) * dist, h * 0.78 - 2, Math.sin(a) * dist);
        this.stageGroup.add(cap);
      }
      this._addLanterns(6, 13.8, '#60C5FF', '#38BDF8');
      this._addAmbientParticles(180, '#BAE6FD', 0.14, 'rain');
    } else if (stageId === 'glacier') {
      this._addCrowdRing(14.8, 20, ['#E0F2FE', '#38BDF8', '#818CF8', '#F8FAFC']);
      // Aurora sky ribbons
      const aurora = new THREE.Mesh(
        new THREE.TorusGeometry(32, 1.8, 6, 48, Math.PI),
        new THREE.MeshBasicMaterial({ color: '#38F2B6', transparent: true, opacity: 0.38 })
      );
      aurora.position.set(0, 12, -26);
      aurora.rotation.z = 0.15;
      this.stageGroup.add(aurora);

      const iceMat = new THREE.MeshStandardMaterial({
        color: '#D5F2FC',
        roughness: 0.12,
        metalness: 0.25,
        transparent: true,
        opacity: 0.88,
      });
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        if (Math.sin(a) > 0.32) continue; // Keep camera sightline unobstructed!
        const dist = 18.5 + (i % 2) * 3.5;
        const h = 10 + (i % 3) * 4;
        const spire = new THREE.Mesh(new THREE.ConeGeometry(2.3, h, 5), iceMat);
        spire.position.set(Math.cos(a) * dist, h * 0.36 - 1.5, Math.sin(a) * dist);
        this.stageGroup.add(spire);
      }
      this._addLanterns(6, 13.8, '#E0F2FE', '#7DD3FC');
      this._addAmbientParticles(170, '#FFFFFF', 0.18, 'snow');
    }
  }

  _addLanterns(count, radius, lightHex, coreHex) {
    const toroTpl = this._propTemplates.get('toro_lantern');
    const brazierTpl = this._propTemplates.get('iron_brazier');
    const chochinTpl = this._propTemplates.get('chochin_lantern');
    const isVolcano = this.currentStageId === 'volcano';
    const isSanctuary = this.currentStageId === 'sanctuary';

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.PI / 6;
      const x = Math.cos(a) * radius;
      const z = Math.sin(a) * radius;

      if (isVolcano && brazierTpl) {
        const b = brazierTpl.clone(true);
        b.position.set(x, -0.35, z);
        b.scale.set(1.15, 1.15, 1.15);
        this.stageGroup.add(b);
      } else if (isSanctuary && toroTpl) {
        const t = toroTpl.clone(true);
        t.position.set(x, -0.35, z);
        t.scale.set(0.86, 0.86, 0.86);
        this.stageGroup.add(t);
      } else if (chochinTpl) {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.12, 0.16, 4.1, 8),
          new THREE.MeshStandardMaterial({ color: '#29221E', roughness: 0.75 })
        );
        post.position.set(x, 1.6, z);
        this.stageGroup.add(post);
        const ch = chochinTpl.clone(true);
        ch.position.set(x, 1.65, z);
        ch.scale.set(1.05, 1.05, 1.05);
        this.stageGroup.add(ch);
      } else {
        const post = new THREE.Mesh(
          new THREE.CylinderGeometry(0.14, 0.2, 4.0, 8),
          new THREE.MeshStandardMaterial({ color: '#29221E', roughness: 0.75 })
        );
        post.position.set(x, 0.4, z);
        this.stageGroup.add(post);
        const globe = new THREE.Mesh(
          new THREE.SphereGeometry(0.52, 12, 12),
          new THREE.MeshBasicMaterial({ color: coreHex })
        );
        globe.position.set(x, 2.55, z);
        this.stageGroup.add(globe);
      }

      const pt = new THREE.PointLight(lightHex, 2.1, 22);
      pt.position.set(x, 2.6, z);
      this.stageGroup.add(pt);

      // Additive Bloom Halo around every real lantern!
      this.stageGroup.add(buildBloomHalo(x, isVolcano ? 1.8 : 2.35, z, lightHex, 3.6));
    }

    // Place weathered Blender stone steps leading toward the rear Torii shrine on Sanctuary
    const stepsTpl = this._propTemplates.get('stone_steps');
    if (isSanctuary && stepsTpl) {
      const steps = stepsTpl.clone(true);
      steps.position.set(0, -1.65, -16.8);
      steps.rotation.y = Math.PI;
      this.stageGroup.add(steps);
    }
  }

  _addAmbientParticles(count, colorHex, size, mode) {
    const pos = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      pos[i * 3] = (Math.random() - 0.5) * 40;
      pos[i * 3 + 1] = Math.random() * 16;
      pos[i * 3 + 2] = (Math.random() - 0.5) * 40;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    const mat = new THREE.PointsMaterial({
      color: colorHex,
      size,
      transparent: true,
      opacity: mode === 'mist' ? 0.36 : 0.78,
      depthWrite: false,
    });
    const pts = new THREE.Points(geo, mat);
    pts.userData.mode = mode;
    this.ambientPoints = pts;
    this.stageGroup.add(pts);
  }

  // ---- SCULPTED 3D SPINNING TOP (GLB + Procedural Fallback) ----
  _createBladeMesh(blade) {
    const group = new THREE.Group();
    const { primary, secondary, core, accent, metal } = blade.colors;

    const wheel = new THREE.Group();
    const heroTemplate = this._heroBladeTemplates.get(blade.id);
    if (heroTemplate) {
      // Genuine Blender 5.3.0 sculpted GLB hero mesh catching Rayleigh Sky IBL reflections!
      const clone = heroTemplate.clone(true);
      clone.scale.set(1.06, 1.06, 1.06);
      wheel.add(clone);

      // Textured original center cap emblem seated crisply on top of the sculpted wheel
      const faceTex = makeFaceBoltTexture(blade);
      const facePlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.50, 0.50, 0.08, 28),
        new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.22, metalness: 0.42 })
      );
      facePlate.position.y = 1.24;
      wheel.add(facePlate);
      const capRim = new THREE.Mesh(
        new THREE.TorusGeometry(0.51, 0.045, 8, 28),
        new THREE.MeshBasicMaterial({ color: '#FDFBF7' })
      );
      capRim.rotation.x = Math.PI / 2;
      capRim.position.y = 1.26;
      wheel.add(capRim);
      group.add(wheel);
    } else {
      // 1. Performance Tip (Driver cone + rubber grip collar)
      const tip = new THREE.Mesh(
        new THREE.ConeGeometry(0.32, 0.52, 16),
        new THREE.MeshStandardMaterial({ color: accent, roughness: 0.3, metalness: 0.65 })
      );
      tip.rotation.x = Math.PI;
      tip.position.y = 0.26;
      tip.castShadow = true;
      group.add(tip);

      const collar = new THREE.Mesh(
        new THREE.TorusGeometry(0.34, 0.08, 8, 20),
        new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.6, metalness: 0.25 })
      );
      collar.rotation.x = Math.PI / 2;
      collar.position.y = 0.44;
      group.add(collar);

      // 2. Ribbed Spin Track core
      const track = new THREE.Mesh(
        new THREE.CylinderGeometry(0.62, 0.48, 0.32, 8),
        new THREE.MeshStandardMaterial({ color: secondary, roughness: 0.35, metalness: 0.68 })
      );
      track.position.y = 0.58;
      group.add(track);

      // 3. Rotating Multi-Layer Fusion Wheel + Clear Wheel + Textured Face Bolt
      wheel.position.y = 0.82;

      const baseDisc = new THREE.Mesh(
        new THREE.CylinderGeometry(0.98, 0.9, 0.28, 32),
        new THREE.MeshStandardMaterial({ color: metal, roughness: 0.16, metalness: 0.92, envMapIntensity: 1.5 })
      );
      baseDisc.castShadow = true;
      wheel.add(baseDisc);

      const wingCount = blade.blades || 6;
      for (let i = 0; i < wingCount; i++) {
        const a = (i / wingCount) * Math.PI * 2;
        const wg = new THREE.Group();
        wg.rotation.y = a;

        let wingGeo;
        if (blade.shape === 'shield') wingGeo = new THREE.BoxGeometry(0.56, 0.34, 0.56);
        else if (blade.shape === 'fang') wingGeo = new THREE.ConeGeometry(0.32, 0.82, 4);
        else if (blade.shape === 'scythe') wingGeo = new THREE.BoxGeometry(0.76, 0.18, 0.24);
        else if (blade.shape === 'flame') wingGeo = new THREE.ConeGeometry(0.28, 0.72, 5);
        else wingGeo = new THREE.BoxGeometry(0.64, 0.24, 0.36);

        const wing = new THREE.Mesh(
          wingGeo,
          new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? primary : metal,
            roughness: 0.18,
            metalness: 0.88,
            envMapIntensity: 1.5,
          })
        );
        if (blade.shape === 'fang' || blade.shape === 'flame') wing.rotation.z = -Math.PI / 2;
        wing.position.set(0.84, 0.02, 0);
        wing.castShadow = true;
        wg.add(wing);

        const rivet = new THREE.Mesh(
          new THREE.SphereGeometry(0.11, 8, 8),
          new THREE.MeshStandardMaterial({ color: accent, emissive: accent, emissiveIntensity: 0.35, roughness: 0.2 })
        );
        rivet.position.set(0.92, 0.14, 0);
        wg.add(rivet);

        wheel.add(wg);
      }

      const clearRing = new THREE.Mesh(
        new THREE.TorusGeometry(0.72, 0.15, 12, 36),
        new THREE.MeshStandardMaterial({
          color: primary,
          emissive: primary,
          emissiveIntensity: 0.45,
          roughness: 0.12,
          metalness: 0.35,
          transparent: true,
          opacity: 0.86,
        })
      );
      clearRing.rotation.x = Math.PI / 2;
      clearRing.position.y = 0.16;
      wheel.add(clearRing);

      const faceTex = makeFaceBoltTexture(blade);
      const facePlate = new THREE.Mesh(
        new THREE.CylinderGeometry(0.86, 0.86, 0.08, 32),
        new THREE.MeshStandardMaterial({ map: faceTex, roughness: 0.22, metalness: 0.55 })
      );
      facePlate.position.y = 0.24;
      wheel.add(facePlate);

      const bolt = new THREE.Mesh(
        new THREE.CylinderGeometry(0.32, 0.36, 0.18, 6),
        new THREE.MeshStandardMaterial({ color: core, emissive: accent, emissiveIntensity: 0.35, roughness: 0.15, metalness: 0.7 })
      );
      bolt.position.y = 0.3;
      wheel.add(bolt);

      group.add(wheel);
    }

    // 4. High-RPM Anime Spin-Blur Energy Disc
    const blurDisc = new THREE.Mesh(
      new THREE.RingGeometry(0.98, 1.48, 36),
      new THREE.MeshBasicMaterial({ color: primary, transparent: true, opacity: 0.26, side: THREE.DoubleSide })
    );
    blurDisc.rotation.x = Math.PI / 2;
    blurDisc.position.y = 0.76;
    group.add(blurDisc);

    // 5. Signature Spirit Aura Ring + Energy Spiral Fins
    const auraGeo =
      blade.auraType === 'shield' ? new THREE.TorusGeometry(1.56, 0.1, 6, 6) :
      new THREE.TorusGeometry(1.52, 0.08, 10, 32);
    const aura = new THREE.Mesh(
      auraGeo,
      new THREE.MeshBasicMaterial({ color: accent, transparent: true, opacity: 0.55 })
    );
    aura.rotation.x = Math.PI / 2;
    aura.position.y = 0.68;

    // 3 orbiting anime energy arcs (wind/fire/ice ribbons whipping off the blade)
    const finGeo = new THREE.TorusGeometry(1.38, 0.055, 6, 14, Math.PI * 0.42);
    const finMat = new THREE.MeshBasicMaterial({ color: primary, transparent: true, opacity: 0.8 });
    for (let i = 0; i < 3; i++) {
      const fin = new THREE.Mesh(finGeo, finMat);
      fin.rotation.z = (i / 3) * Math.PI * 2;
      fin.position.z = -0.18;
      aura.add(fin);
    }

    group.add(aura);

    // 6. Distinct Player Slot Floor Marker Ring (orange P1, sky P2, emerald P3, gold P4!)
    const youRing = new THREE.Mesh(
      new THREE.RingGeometry(1.64, 1.88, 36),
      new THREE.MeshBasicMaterial({ color: '#FF5722', transparent: true, opacity: 0.92, side: THREE.DoubleSide })
    );
    youRing.rotation.x = -Math.PI / 2;
    youRing.position.y = 0.08;
    youRing.visible = true;
    group.add(youRing);

    // Contact shadow decal grounding every top directly against the bowl surface
    const contactShadow = new THREE.Mesh(
      new THREE.PlaneGeometry(3.15, 3.15),
      new THREE.MeshBasicMaterial({
        map: this._contactShadowTex,
        transparent: true,
        opacity: 0.72,
        depthWrite: false,
      })
    );
    contactShadow.rotation.x = -Math.PI / 2;
    contactShadow.position.y = 0.03;
    this.scene.add(contactShadow);

    // 7. Low-Integrity / Low-RPM Red Danger Warning Ring
    const dangerRing = new THREE.Mesh(
      new THREE.RingGeometry(1.52, 1.72, 32),
      new THREE.MeshBasicMaterial({ color: '#EF4444', transparent: true, opacity: 0.0, side: THREE.DoubleSide })
    );
    dangerRing.rotation.x = -Math.PI / 2;
    dangerRing.position.y = 0.11;
    group.add(dangerRing);

    // 3D Tapered Additive Ribbon Trail (zero-GC pre-allocated geometry)
    const maxTrailPts = 14;
    const trailPos = new Float32Array(maxTrailPts * 2 * 3);
    const trailCol = new Float32Array(maxTrailPts * 2 * 3);
    const trailIdx = [];
    for (let i = 0; i < maxTrailPts - 1; i++) {
      const a = i * 2;
      const b = a + 1;
      const c = a + 2;
      const d = a + 3;
      trailIdx.push(a, b, c, b, d, c);
    }
    const trailGeo = new THREE.BufferGeometry();
    trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
    trailGeo.setAttribute('color', new THREE.BufferAttribute(trailCol, 3));
    trailGeo.setIndex(trailIdx);
    const trailMat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity: 0.85,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const trailMesh = new THREE.Mesh(trailGeo, trailMat);
    trailMesh.frustumCulled = false;
    trailMesh.visible = false;
    this.scene.add(trailMesh);

    this.scene.add(group);
    return {
      group,
      wheel,
      aura,
      blurDisc,
      youRing,
      contactShadow,
      dangerRing,
      bladeId: blade.id,
      primaryColor: new THREE.Color(blade.colors.primary),
      accentColor: new THREE.Color(blade.colors.accent),
      squashX: 1,
      squashY: 1,
      squashZ: 1,
      squashVelX: 0,
      squashVelY: 0,
      hopY: 0,
      hopVy: 0,
      trailPts: [],
      trailMesh,
      maxTrailPts,
    };
  }

  _disposeBladeEntry(entry) {
    this.scene.remove(entry.group);
    if (entry.contactShadow) {
      this.scene.remove(entry.contactShadow);
      entry.contactShadow.geometry.dispose();
      entry.contactShadow.material.dispose();
      entry.contactShadow = null;
    }
    if (entry.trailMesh) {
      this.scene.remove(entry.trailMesh);
      entry.trailMesh.geometry.dispose();
      entry.trailMesh.material.dispose();
      entry.trailMesh = null;
    }
  }

  addAnticipationPulse(playerId) {
    const entry = this.bladeMeshes.get(playerId);
    if (!entry) return;
    entry.squashY = 0.78;
    entry.squashX = 1.22;
    entry.squashZ = 1.22;
    entry.squashVelX = 0;
    entry.squashVelY = 0;
    entry.aura.material.opacity = 1.0;
    entry.aura.scale.set(1.42, 1.42, 1);
  }

  addImpact(x, y, intensity = 0.7, heavy = false, colorA = '#FF5722', colorB = '#FACC15', dirX = 0, dirY = 0) {
    const { wx, wz } = toWorld(x, y);
    const wy = bowlHeight(x, y) + 0.75;
    this.fx.emitCollision(x, y, intensity, heavy, colorA, colorB);

    const sw = new THREE.Mesh(
      this._swGeo,
      new THREE.MeshBasicMaterial({ color: heavy ? '#FF5722' : '#FBBF24', transparent: true, opacity: 0.85 })
    );
    sw.rotation.x = Math.PI / 2;
    sw.position.set(wx, wy, wz);
    this.scene.add(sw);
    this.shockwaves.push({ mesh: sw, life: 0.34, maxLife: 0.34, maxScale: heavy ? 6.2 : 3.6 });

    // Glowing fading bowl floor scorch ring
    const scorch = new THREE.Mesh(
      this._scorchGeo,
      new THREE.MeshBasicMaterial({
        color: heavy ? '#FF5722' : '#B45309',
        transparent: true,
        opacity: heavy ? 0.72 : 0.42,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
      })
    );
    scorch.rotation.x = -Math.PI / 2;
    const scScale = heavy ? 1.15 : 0.65;
    scorch.scale.set(scScale, scScale, 1);
    scorch.position.set(wx, bowlHeight(x, y) + 0.06, wz);
    this.scene.add(scorch);
    this.scorchRings.push({ mesh: scorch, life: 3.2, maxLife: 3.2, baseOpacity: heavy ? 0.72 : 0.42 });
    if (this.scorchRings.length > 18) {
      const oldest = this.scorchRings.shift();
      this.scene.remove(oldest.mesh);
      oldest.mesh.material.dispose();
    }

    // Directional camera trauma kick + FOV punch + stadium recoil jolt
    const dLen = Math.hypot(dirX, dirY);
    if (dLen > 0.01) {
      this.shakeDirX = dirX / dLen;
      this.shakeDirZ = dirY / dLen;
    } else {
      const ang = Math.random() * Math.PI * 2;
      this.shakeDirX = Math.cos(ang);
      this.shakeDirZ = Math.sin(ang);
    }
    this.shake = this.reducedMotion ? 0 : Math.min(0.85, this.shake + (heavy ? 0.48 : 0.2));
    if (heavy && !this.reducedMotion) {
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.052);
      this.fovPunch = Math.max(this.fovPunch, 4.5);
      this.stadiumJolt = Math.max(this.stadiumJolt, 0.22);
    }

    // Squash & stretch + vertical air-hop on nearby blades
    const hitRadius = heavy ? 5.2 : 3.4;
    for (const entry of this.bladeMeshes.values()) {
      const dist = Math.hypot(entry.group.position.x - wx, entry.group.position.z - wz);
      if (dist <= hitRadius) {
        if (heavy) {
          entry.squashX = 0.80;
          entry.squashZ = 0.80;
          entry.squashY = 1.28;
          entry.hopVy = Math.max(entry.hopVy, 4.2 + intensity * 3.8);
        } else {
          entry.squashX = 1.18;
          entry.squashZ = 1.18;
          entry.squashY = 0.82;
        }
        entry.squashVelX = 0;
        entry.squashVelY = 0;
      }
    }
  }

  addDashFX(x, y, dirX, dirY, colorHex = '#38BDF8') {
    this.fx.emitDash(x, y, dirX, dirY, colorHex);
  }

  addSupernova(x, y, colorA = '#38BDF8', colorB = '#FF5722') {
    this.fx.emitSupernova(x, y, colorA, colorB);
    this.addImpact(x, y, 1.0, true, colorA, colorB);
  }

  addBurst(x, y, colorA = '#FF5722', colorB = '#FACC15') {
    this.fx.emitSupernova(x, y, colorA, colorB);
    this.addImpact(x, y, 1.0, true, colorA, colorB);
    const { wx, wz } = toWorld(x, y);
    const wy = bowlHeight(x, y) + 0.85;
    for (let i = 0; i < 12; i++) {
      const m = new THREE.Mesh(this._debrisGeo, this._debrisMats[i % 2]);
      m.position.set(wx, wy, wz);
      const a = (i / 12) * Math.PI * 2;
      this.scene.add(m);
      this.debris.push({
        mesh: m,
        vx: Math.cos(a) * (5 + Math.random() * 6),
        vy: 7.5 + Math.random() * 6.5,
        vz: Math.sin(a) * (5 + Math.random() * 6),
        life: 1.25,
      });
    }
    if (!this.reducedMotion) {
      this.shake = 0.82;
      this.fovPunch = Math.max(this.fovPunch, 6.5);
      this.stadiumJolt = Math.max(this.stadiumJolt, 0.34);
      this.hitstopTimer = Math.max(this.hitstopTimer, 0.068);
    }
    for (const entry of this.bladeMeshes.values()) {
      const dist = Math.hypot(entry.group.position.x - wx, entry.group.position.z - wz);
      if (dist <= 7.0) {
        entry.hopVy = Math.max(entry.hopVy, 7.2);
      }
    }
  }

  addCallout() {}

  clearMatchEffects() {
    this.fx.clear();
    for (const s of this.sparks) this.scene.remove(s.mesh);
    for (const d of this.debris) this.scene.remove(d.mesh);
    for (const w of this.shockwaves) {
      this.scene.remove(w.mesh);
      if (w.mesh.material) w.mesh.material.dispose();
    }
    for (const sr of this.scorchRings) {
      this.scene.remove(sr.mesh);
      if (sr.mesh.material) sr.mesh.material.dispose();
    }
    this.sparks.length = 0;
    this.debris.length = 0;
    this.shockwaves.length = 0;
    this.scorchRings.length = 0;
    this.fovPunch = 0;
    this.stadiumJolt = 0;
    this.shake = 0;
    this.hitstopTimer = 0;
    for (const entry of this.bladeMeshes.values()) {
      entry.trailPts.length = 0;
      if (entry.trailMesh) entry.trailMesh.visible = false;
      entry.hopY = 0;
      entry.hopVy = 0;
      entry.squashX = entry.squashY = entry.squashZ = 1;
      entry.squashVelX = entry.squashVelY = 0;
    }
  }

  stepEffects(dt, players = [], rawDt = dt) {
    this.time += dt;
    if (this.hitstopTimer > 0) this.hitstopTimer = Math.max(0, this.hitstopTimer - rawDt);
    this.shake = Math.max(0, this.shake - rawDt * 2.5);
    this.fovPunch = Math.max(0, this.fovPunch - rawDt * 18.0);
    this.stadiumJolt *= Math.pow(0.002, rawDt);
    if (this.stadiumJolt < 0.002) this.stadiumJolt = 0;

    // Emit live elemental wake, stadium scrape sparks & danger embers per blade
    for (const p of players) {
      this.fx.emitBladeWake(p, getBladeById(p.bladeId), dt);
    }
    this.fx.step(dt);

    // Squash & stretch spring + air-hop gravity + 3D tapered ribbon trails
    for (const p of players) {
      const entry = this.bladeMeshes.get(p.id);
      if (!entry) continue;

      // Semi-implicit Euler damped spring back to (1,1,1)
      const k = 210;
      const damp = 14;
      const ay = (1 - entry.squashY) * k - entry.squashVelY * damp;
      entry.squashVelY += ay * rawDt;
      entry.squashY = Math.max(0.55, Math.min(1.55, entry.squashY + entry.squashVelY * rawDt));

      const ax = (1 - entry.squashX) * k - entry.squashVelX * damp;
      entry.squashVelX += ax * rawDt;
      const sxz = Math.max(0.62, Math.min(1.48, entry.squashX + entry.squashVelX * rawDt));
      entry.squashX = sxz;
      entry.squashZ = sxz;

      // Vertical 3D knockback air-hop with landing squash!
      if (entry.hopY > 0 || entry.hopVy > 0) {
        entry.hopVy -= 22 * rawDt;
        entry.hopY += entry.hopVy * rawDt;
        if (entry.hopY <= 0) {
          entry.hopY = 0;
          if (entry.hopVy < -2.2) {
            entry.squashY = 0.78;
            entry.squashX = entry.squashZ = 1.20;
            entry.squashVelX = entry.squashVelY = 0;
          }
          entry.hopVy = 0;
        }
      }

      // 3D tapered ribbon trail update
      const { wx, wz } = toWorld(p.x, p.y);
      const wy = bowlHeight(p.x, p.y) + entry.hopY + 0.56;
      const speed = Math.hypot(p.vx || 0, p.vy || 0);
      const showTrail = p.alive && (speed > 85 || p.abilityActive || entry.hopY > 0.08);
      if (showTrail) {
        entry.trailPts.unshift({ x: wx, y: wy, z: wz, age: 0, sp: Math.min(1, speed / 340) });
        if (entry.trailPts.length > entry.maxTrailPts) entry.trailPts.pop();
      }
      for (let i = entry.trailPts.length - 1; i >= 0; i--) {
        entry.trailPts[i].age += rawDt;
        if (entry.trailPts[i].age > 0.24) entry.trailPts.splice(i, 1);
      }

      if (entry.trailMesh) {
        const pts = entry.trailPts;
        if (pts.length >= 2) {
          entry.trailMesh.visible = true;
          const posAttr = entry.trailMesh.geometry.attributes.position;
          const colAttr = entry.trailMesh.geometry.attributes.color;
          const pCount = entry.maxTrailPts;
          for (let i = 0; i < pCount; i++) {
            const idx = Math.min(i, pts.length - 1);
            const cur = pts[idx];
            const prev = pts[Math.max(0, idx - 1)];
            const next = pts[Math.min(pts.length - 1, idx + 1)];
            let tx = prev.x - next.x;
            let tz = prev.z - next.z;
            const tl = Math.hypot(tx, tz) || 1;
            tx /= tl;
            tz /= tl;
            const nx = -tz;
            const nz = tx;
            const t = i / (pCount - 1);
            const fade = i < pts.length ? (1 - t) * Math.max(0, 1 - cur.age / 0.24) : 0;
            const halfW = (0.58 * (0.55 + cur.sp * 0.45)) * (1 - t * 0.92);

            const v = i * 2;
            posAttr.setXYZ(v, cur.x + nx * halfW, cur.y, cur.z + nz * halfW);
            posAttr.setXYZ(v + 1, cur.x - nx * halfW, cur.y, cur.z - nz * halfW);

            const r = (entry.primaryColor.r * (1 - (1 - t) * 0.35) + entry.accentColor.r * (1 - t) * 0.35) * fade * 1.25;
            const g = (entry.primaryColor.g * (1 - (1 - t) * 0.35) + entry.accentColor.g * (1 - t) * 0.35) * fade * 1.25;
            const b = (entry.primaryColor.b * (1 - (1 - t) * 0.35) + entry.accentColor.b * (1 - t) * 0.35) * fade * 1.25;
            colAttr.setXYZ(v, r, g, b);
            colAttr.setXYZ(v + 1, r, g, b);
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
        } else {
          entry.trailMesh.visible = false;
        }
      }
    }

    // Subtle crowd bounce animation
    for (const fig of this.crowdFigures) {
      fig.position.y = fig.userData.baseY + Math.abs(Math.sin(this.time * 3.8 + fig.userData.phase)) * 0.26;
    }

    // 8. Animate scrolling water flow maps
    if (this._flowTextures) {
      for (const tex of this._flowTextures) {
        tex.offset.y = (tex.offset.y + dt * 0.72) % 1;
      }
    }

    // 9. Animate rising Waterfall Mist & Spray plumes
    if (this._mistPoints && this._mistPoints.userData.mistMeta) {
      const pos = this._mistPoints.geometry.attributes.position;
      const meta = this._mistPoints.userData.mistMeta;
      for (let i = 0; i < meta.length; i++) {
        let y = pos.getY(i) + meta[i].speed * dt;
        if (y > meta[i].fy + 4.4) {
          y = meta[i].fy;
          pos.setX(i, meta[i].fx + (Math.random() - 0.5) * 4.5);
        }
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    if (this.ambientPoints) {
      const pos = this.ambientPoints.geometry.attributes.position;
      const mode = this.ambientPoints.userData.mode;
      for (let i = 0; i < pos.count; i++) {
        let y = pos.getY(i);
        if (mode === 'ember' || mode === 'mist') {
          y += dt * (mode === 'ember' ? 2.6 : 0.9);
          if (y > 16) y = 0;
        } else if (mode === 'rain') {
          y -= dt * 18;
          if (y < -1.5) y = 16;
        } else {
          y -= dt * 1.8;
          if (y < -1.5) y = 16;
        }
        pos.setY(i, y);
      }
      pos.needsUpdate = true;
    }

    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.vy -= 26 * dt;
      s.mesh.position.x += s.vx * dt;
      s.mesh.position.y += s.vy * dt;
      s.mesh.position.z += s.vz * dt;
      s.mesh.lookAt(s.mesh.position.x + s.vx, s.mesh.position.y + s.vy, s.mesh.position.z + s.vz);
      if (s.mesh.position.y < 0.2) {
        s.mesh.position.y = 0.2;
        s.vy = Math.abs(s.vy) * 0.42;
      }
      s.life -= dt;
      if (s.life <= 0) {
        this.scene.remove(s.mesh);
        this.sparks.splice(i, 1);
      }
    }

    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.vy -= 24 * dt;
      d.mesh.position.x += d.vx * dt;
      d.mesh.position.y += d.vy * dt;
      d.mesh.position.z += d.vz * dt;
      d.mesh.rotation.x += dt * 7;
      d.mesh.rotation.z += dt * 5;
      if (d.mesh.position.y < 0.25) {
        d.mesh.position.y = 0.25;
        d.vy = Math.abs(d.vy) * 0.45;
      }
      d.life -= dt;
      if (d.life <= 0) {
        this.scene.remove(d.mesh);
        this.debris.splice(i, 1);
      }
    }

    for (let i = this.shockwaves.length - 1; i >= 0; i--) {
      const sw = this.shockwaves[i];
      sw.life -= dt;
      const t = 1 - Math.max(0, sw.life / sw.maxLife);
      const s = 1 + t * sw.maxScale;
      sw.mesh.scale.set(s, s, s);
      sw.mesh.material.opacity = (1 - t) * 0.85;
      if (sw.life <= 0) {
        this.scene.remove(sw.mesh);
        if (sw.mesh.material) sw.mesh.material.dispose();
        this.shockwaves.splice(i, 1);
      }
    }

    for (let i = this.scorchRings.length - 1; i >= 0; i--) {
      const sr = this.scorchRings[i];
      sr.life -= dt;
      const frac = Math.max(0, sr.life / sr.maxLife);
      sr.mesh.material.opacity = frac * sr.baseOpacity;
      if (sr.life <= 0) {
        this.scene.remove(sr.mesh);
        if (sr.mesh.material) sr.mesh.material.dispose();
        this.scorchRings.splice(i, 1);
      }
    }
  }

  render(players, localId, isDark = true, isClash = false, isLobby = false) {
    const activeIds = new Set();
    const vibNow = this.hitstopTimer > 0 ? Math.sin(performance.now() * 0.25) * 0.085 : 0;
    for (const p of players) {
      if (!p.alive && p.rpm <= 0) continue;
      activeIds.add(p.id);
      let entry = this.bladeMeshes.get(p.id);
      if (!entry || entry.bladeId !== p.bladeId) {
        if (entry) this._disposeBladeEntry(entry);
        entry = this._createBladeMesh(getBladeById(p.bladeId));
        this.bladeMeshes.set(p.id, entry);
      }
      const { wx, wz } = toWorld(p.x, p.y);
      const wy = bowlHeight(p.x, p.y) + entry.hopY;
      entry.group.position.set(wx + vibNow, wy, wz - vibNow * 0.7);
      entry.group.scale.set(entry.squashX, entry.squashY, entry.squashZ);
      entry.wheel.rotation.y = p.angle;

      const vx = (p.vx || 0) * 0.00075;
      const vz = (p.vy || 0) * 0.00075;
      const wob = p.wobble > 0 ? Math.sin(this.time * 24) * p.wobble * 0.24 : 0;
      entry.group.rotation.z = -vx + wob;
      entry.group.rotation.x = vz;

      // High-RPM anime spin-blur disc
      const rpmNorm = Math.min(1, (p.rpm || 0) / 3000);
      entry.blurDisc.material.opacity = Math.max(0.05, rpmNorm * 0.36);
      const bs = 0.94 + rpmNorm * 0.14;
      entry.blurDisc.scale.set(bs, bs, 1);

      const auraScale = p.abilityActive ? 1.32 + Math.sin(this.time * 16) * 0.12 : p.defenseActive ? 1.22 : 0.98;
      entry.aura.scale.set(auraScale, auraScale, 1);
      entry.aura.material.opacity = p.abilityActive ? 0.92 : p.defenseActive ? 0.85 : 0.28 + (p.charge || 0) * 0.0045;
      entry.aura.rotation.z = this.time * 3.4;

      // Clear slot-colored floor ring + grounded contact shadow
      const slotColor = PLAYER_SLOT_COLORS[(p.slot ?? 0) % PLAYER_SLOT_COLORS.length] || '#FF5722';
      entry.youRing.visible = !isLobby;
      entry.youRing.material.color.set(p.id === localId ? '#22C55E' : slotColor);
      entry.youRing.material.opacity = p.id === localId ? 0.96 : 0.62;
      if (entry.contactShadow) {
        entry.contactShadow.position.set(wx, bowlHeight(p.x, p.y) + 0.04, wz);
        const hopFade = Math.max(0.28, 1 - entry.hopY * 0.16);
        entry.contactShadow.scale.set(hopFade, hopFade, 1);
        entry.contactShadow.material.opacity = 0.68 * hopFade;
      }

      // Pulsing red danger ring when integrity < 30% or RPM < 700
      const inDanger = !isLobby && p.alive && ((p.integrity ?? 100) < 30 || (p.rpm ?? 2000) < 700);
      entry.dangerRing.material.opacity = inDanger ? 0.45 + Math.sin(this.time * 16) * 0.35 : 0;
    }

    for (const [id, entry] of this.bladeMeshes.entries()) {
      if (!activeIds.has(id)) {
        this._disposeBladeEntry(entry);
        this.bladeMeshes.delete(id);
      }
    }

    // Stadium bowl recoil jolt on heavy clashes & bursts
    if (this.stadiumGroup) {
      this.stadiumGroup.position.y = -this.stadiumJolt;
    }

    if (isLobby) {
      const orb = this.time * 0.16;
      this.camPosTarget.set(Math.sin(orb) * 20.5, 11.8, Math.cos(orb) * 20.5);
      this.camLookTarget.set(0, 1.0, 0);
    } else if (isClash && players.length >= 2) {
      const mx = ((players[0].x + players[1].x) * 0.5) * WORLD_SCALE;
      const mz = ((players[0].y + players[1].y) * 0.5) * WORLD_SCALE;
      this.camPosTarget.set(mx, 8.2, mz + 10.2);
      this.camLookTarget.set(mx, 0.9, mz);
    } else {
      this.camPosTarget.set(0, 15.8, 21.2);
      this.camLookTarget.set(0, 0.4, 0);
    }

    this.camera.position.lerp(this.camPosTarget, 0.06);
    if (this.shake > 0.01) {
      const kick = Math.sin(performance.now() * 0.095) * this.shake * 0.95;
      this.camera.position.x += this.shakeDirX * kick + (Math.random() - 0.5) * this.shake * 0.25;
      this.camera.position.z += this.shakeDirZ * kick * 0.55;
      this.camera.position.y += (Math.random() - 0.5) * this.shake * 0.45;
    }
    const desiredFov = this.fovTarget - this.fovPunch;
    if (Math.abs(this.camera.fov - desiredFov) > 0.02) {
      this.camera.fov = desiredFov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(this.camLookTarget);

    // Continuous head-on Clash Grind spark fountain during locked QTE / Clash fights!
    if (isClash && players.length >= 2) {
      const mx = (players[0].x + players[1].x) * 0.5;
      const my = (players[0].y + players[1].y) * 0.5;
      const cA = getBladeById(players[0].bladeId).colors.primary;
      const cB = getBladeById(players[1].bladeId).colors.primary;
      this.fx.emitClashGrind(mx, my, cA, cB, 0.016);
    }

    if (this.composer && !this._isLowQuality()) {
      this.composer.render();
    } else {
      this.renderer.render(this.scene, this.camera);
    }
  }
}
