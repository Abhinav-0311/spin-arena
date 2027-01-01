import {
  ARENA_CONFIG,
  BLADES,
  BLADE_CATEGORIES,
  DEFAULT_STAGE_ID,
  DEFAULT_TOP_ID,
  PLAYER_SLOT_COLORS,
  STAGES,
  getBladeById,
  getStageById,
} from '/shared/blades.js';
import { applyLaunchResult, createBladeState, stepBladePhysics } from '/shared/physics.js';
import { SoundEngine } from './audio.js';
import { getBladeSprite } from './sprites.js';
import { ThreeArenaRenderer } from './threeArena.js';
import { MiniGameController } from './minigames.js';
import { NetClient, loadOnlineSession } from './netClient.js';

// ---- SESSION RECORD (localStorage) ----
const REC_KEY = 'spin-arena-session-record';
const PREF_KEY = 'spin-arena-prefs';
function loadRecord() {
  try {
    const raw = localStorage.getItem(REC_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return { matches: 0, wins: 0, ko: 0, deaths: 0, streak: 0, bestStreak: 0 };
}
function saveRecord(rec) {
  try { localStorage.setItem(REC_KEY, JSON.stringify(rec)); } catch {}
}
function loadPrefs() {
  try {
    const raw = localStorage.getItem(PREF_KEY);
    if (raw) return JSON.parse(raw);
  } catch {}
  return {
    reducedMotion: Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches),
    quality: 'auto',
  };
}
function savePrefs(p) {
  try { localStorage.setItem(PREF_KEY, JSON.stringify(p)); } catch {}
}

// ---- APP STATE ----
const sound = new SoundEngine();
const canvas = document.getElementById('gameCanvas');
let webglAvailable = true;
let renderer;
try {
  renderer = new ThreeArenaRenderer(canvas);
} catch {
  webglAvailable = false;
  renderer = {
    hitstopTimer: 0,
    setStage() {},
    setQuality() {},
    setReducedMotion() {},
    resize() {},
    addAnticipationPulse() {},
    addImpact() {},
    addDashFX() {},
    addSupernova() {},
    addBurst() {},
    clearMatchEffects() {},
    stepEffects() {},
    render() {},
  };
}
const minigames = new MiniGameController(sound);

let sessionRec = loadRecord();
let prefs = loadPrefs();
renderer.setReducedMotion(prefs.reducedMotion);
renderer.setQuality(prefs.quality);

let selectedBladeId = DEFAULT_TOP_ID;
let selectedStageId = DEFAULT_STAGE_ID;
let selectedMode = '1v1';
let onlineMode = '1v1';
let aiDifficulty = 'blader';
let activeFilter = 'all';
let screen = 'lobby'; // lobby | online | wait | playing | result
let paused = false;
let rotateDismissed = false;
let useLocalMode = false;
let localRoom = null;
let netState = { phase: 'lobby', players: [], round: 1, timeLeft: 60, clash: null };
let roomState = null;
let roomCode = null;
let isHost = false;
let myReady = false;
let lastInputSent = 0;

let matchStats = { maxRpm: 0, clashes: 0, parries: 0 };
let slowMoTimer = 0;
let timeScale = 1.0;
let smashSeq = null;
let pendingDash = null;
let coachTimer = null;

// Input state (always cleared on blur / pointercancel / rotation / transitions!)
const keys = new Set();
let stickX = 0;
let stickY = 0;
let stickTouchId = null;

// DOM Refs
const connPill = document.getElementById('connPill');
const connText = document.getElementById('connText');
const pingPill = document.getElementById('pingPill');
const roomCodeBadge = document.getElementById('roomCodeBadge');
const roomCodeValue = document.getElementById('roomCodeValue');
const pauseBtn = document.getElementById('pauseBtn');
const settingsBtn = document.getElementById('settingsBtn');
const muteToggleBtn = document.getElementById('muteToggleBtn');
const soundIconOn = document.getElementById('soundIconOn');
const soundIconOff = document.getElementById('soundIconOff');
const errorToast = document.getElementById('errorToast');

const lobbyOverlay = document.getElementById('lobbyOverlay');
const onlineOverlay = document.getElementById('onlineOverlay');
const roomWaitOverlay = document.getElementById('roomWaitOverlay');
const arenaHud = document.getElementById('arenaHud');
const pauseOverlay = document.getElementById('pauseOverlay');
const resultOverlay = document.getElementById('resultOverlay');
const rotatePrompt = document.getElementById('rotatePrompt');

const heroTopLabel = document.getElementById('heroTopLabel');
const heroStageLabel = document.getElementById('heroStageLabel');
const playerNameInput = document.getElementById('playerNameInput');
const onlineNameInput = document.getElementById('onlineNameInput');
const joinCodeInput = document.getElementById('joinCodeInput');
const onlineWakeBanner = document.getElementById('onlineWakeBanner');
const onlineWakeText = document.getElementById('onlineWakeText');
const onlineRetryBtn = document.getElementById('onlineRetryBtn');

const stagePicker = document.getElementById('stagePicker');
const bladeFilterBar = document.getElementById('bladeFilterBar');
const bladeGrid = document.getElementById('bladeGrid');

const roomPhaseKicker = document.getElementById('roomPhaseKicker');
const waitRoomCode = document.getElementById('waitRoomCode');
const copyFallbackWrap = document.getElementById('copyFallbackWrap');
const copyFallbackInput = document.getElementById('copyFallbackInput');
const roomPlayerCount = document.getElementById('roomPlayerCount');
const roomMaxPlayers = document.getElementById('roomMaxPlayers');
const roomReadyCount = document.getElementById('roomReadyCount');
const waitRoster = document.getElementById('waitRoster');
const roomTopSelect = document.getElementById('roomTopSelect');
const roomArenaSelect = document.getElementById('roomArenaSelect');
const roomMode1v1Btn = document.getElementById('roomMode1v1Btn');
const roomModeFfaBtn = document.getElementById('roomModeFfaBtn');
const roomLockLabel = document.getElementById('roomLockLabel');
const fillBotsToggle = document.getElementById('fillBotsToggle');
const fillBotsRow = document.getElementById('fillBotsRow');
const roomStartHint = document.getElementById('roomStartHint');
const roomCountdownBanner = document.getElementById('roomCountdownBanner');
const readyRoomBtn = document.getElementById('readyRoomBtn');
const startRoomMatchBtn = document.getElementById('startRoomMatchBtn');

const hudLeftName = document.getElementById('hudLeftName');
const hudLeftBlade = document.getElementById('hudLeftBlade');
const hudLeftAvatar = document.getElementById('hudLeftAvatar');
const hudLeftRpm = document.getElementById('hudLeftRpm');
const hudLeftIntegrity = document.getElementById('hudLeftIntegrity');
const hudLeftCharge = document.getElementById('hudLeftCharge');

const hudRightName = document.getElementById('hudRightName');
const hudRightBlade = document.getElementById('hudRightBlade');
const hudRightAvatar = document.getElementById('hudRightAvatar');
const hudRightRpm = document.getElementById('hudRightRpm');
const hudRightIntegrity = document.getElementById('hudRightIntegrity');
const hudRightCharge = document.getElementById('hudRightCharge');

const hudTimer = document.getElementById('hudTimer');
const hudScoreLeft = document.getElementById('hudScoreLeft');
const hudScoreRight = document.getElementById('hudScoreRight');
const hudRoundLabel = document.getElementById('hudRoundLabel');
const abilityPillBtn = document.getElementById('abilityPillBtn');
const abilityPillText = document.getElementById('abilityPillText');
const coachBanner = document.getElementById('coachBanner');

const cornerLeftCard = document.getElementById('cornerLeftCard');
const cornerLeftImg = document.getElementById('cornerLeftImg');
const cornerLeftName = document.getElementById('cornerLeftName');
const cornerRightCard = document.getElementById('cornerRightCard');
const cornerRightImg = document.getElementById('cornerRightImg');
const cornerRightName = document.getElementById('cornerRightName');
const impactBanner = document.getElementById('impactBanner');
const impactBannerText = document.getElementById('impactBannerText');

const pauseKicker = document.getElementById('pauseKicker');
const pauseTitle = document.getElementById('pauseTitle');
const pauseOnlineNote = document.getElementById('pauseOnlineNote');
const pauseLeaveBtn = document.getElementById('pauseLeaveBtn');
const reducedMotionBtn = document.getElementById('reducedMotionBtn');

const resultKicker = document.getElementById('resultKicker');
const resultTitle = document.getElementById('resultTitle');
const resultSub = document.getElementById('resultSub');
const resultStats = document.getElementById('resultStats');
const resultActions = document.getElementById('resultActions');
const rematchBtn = document.getElementById('rematchBtn');
const backToLobbyBtn = document.getElementById('backToLobbyBtn');

const stickArea = document.getElementById('touchStickArea');
const stickKnob = document.getElementById('touchStickKnob');

function clearAllInputs() {
  keys.clear();
  stickX = 0;
  stickY = 0;
  stickTouchId = null;
  pendingDash = null;
  if (stickKnob) stickKnob.style.transform = 'translate(-50%, -50%)';
}

function updateOrientationPrompt() {
  const isTouch = window.matchMedia?.('(pointer: coarse)').matches || window.innerWidth <= 760;
  const isPortrait = window.innerHeight > window.innerWidth;
  const show = screen === 'playing' && isTouch && isPortrait && !rotateDismissed;
  rotatePrompt.classList.toggle('hidden', !show);
}

function showCoachBanner(text, ms = 5500) {
  if (!coachBanner) return;
  coachBanner.textContent = text;
  coachBanner.classList.remove('hidden');
  clearTimeout(coachTimer);
  coachTimer = setTimeout(() => coachBanner.classList.add('hidden'), ms);
}

function syncHeroLabels() {
  if (heroTopLabel) heroTopLabel.textContent = getBladeById(selectedBladeId).name;
  if (heroStageLabel) heroStageLabel.textContent = getStageById(selectedStageId).name;
}

function showImpactBanner(text, color = '#FF5722') {
  impactBannerText.textContent = text;
  impactBanner.style.background = color;
  impactBanner.classList.remove('hidden');
  impactBanner.style.animation = 'none';
  void impactBanner.offsetWidth;
  impactBanner.style.animation = '';
  clearTimeout(showImpactBanner._t);
  showImpactBanner._t = setTimeout(() => impactBanner.classList.add('hidden'), 680);
}

function triggerSlowMo(durationSec = 0.24, scale = 0.55, allowFinisher = false) {
  if (prefs.reducedMotion) return;
  slowMoTimer = Math.max(slowMoTimer, durationSec);
  const minScale = allowFinisher ? 0.22 : 0.55;
  const clamped = Math.max(minScale, scale);
  timeScale = allowFinisher ? Math.min(timeScale, clamped) : clamped;
}

function playThreeHitSmash(attacker, defender, onDone) {
  if (!attacker || !defender || prefs.reducedMotion) {
    onDone();
    return;
  }
  smashSeq = {
    attacker,
    defender,
    elapsed: 0,
    duration: 1.66,
    hitsFired: 0,
    anticipationsFired: 0,
    onDone,
  };
}

function renderRecord() {
  document.getElementById('recMatches').textContent = sessionRec.matches;
  document.getElementById('recWins').textContent = sessionRec.wins;
  const kd = sessionRec.deaths > 0 ? (sessionRec.ko / sessionRec.deaths).toFixed(1) : sessionRec.ko.toFixed(1);
  document.getElementById('recKd').textContent = kd;
  document.getElementById('recStreak').textContent = sessionRec.bestStreak;
}

function showError(msg) {
  errorToast.textContent = msg;
  errorToast.classList.remove('hidden');
  clearTimeout(showError._t);
  showError._t = setTimeout(() => errorToast.classList.add('hidden'), 3400);
}

function syncPrefsUI() {
  reducedMotionBtn.textContent = prefs.reducedMotion ? 'ON' : 'OFF';
  reducedMotionBtn.classList.toggle('btn-primary', prefs.reducedMotion);
  reducedMotionBtn.classList.toggle('btn-secondary', !prefs.reducedMotion);
  document.querySelectorAll('.qual-btn').forEach((b) => {
    b.classList.toggle('active', b.dataset.qual === prefs.quality);
  });
}

function openPauseDialog(forSettingsOnly = false) {
  paused = !forSettingsOnly && useLocalMode && screen === 'playing';
  pauseKicker.textContent = forSettingsOnly ? 'SETTINGS' : 'PAUSED';
  pauseTitle.textContent = forSettingsOnly ? 'PREFERENCES' : screen === 'playing' && !useLocalMode ? 'ONLINE MATCH' : 'MATCH ON HOLD';
  const showOnlineForfeit = !useLocalMode && screen === 'playing';
  pauseOnlineNote.classList.toggle('hidden', !showOnlineForfeit);
  pauseLeaveBtn.textContent = showOnlineForfeit ? 'FORFEIT & LEAVE' : screen === 'playing' ? 'BACK TO LOBBY' : 'CLOSE';
  pauseLeaveBtn.classList.toggle('hidden', forSettingsOnly);
  syncPrefsUI();
  pauseOverlay.classList.remove('hidden');
  clearAllInputs();
}

function closePauseDialog() {
  paused = false;
  pauseOverlay.classList.add('hidden');
}

// ---- POPULATE ROOM SELECTORS ----
function populateRoomSelects() {
  roomTopSelect.innerHTML = BLADES.map((b) => `<option value="${b.id}">${b.name} (${b.class})</option>`).join('');
  roomArenaSelect.innerHTML = STAGES.map((s) => `<option value="${s.id}">${s.name}</option>`).join('');
}
populateRoomSelects();

// ---- COPY WITH MANUAL FALLBACK ----
async function copyTextWithFallback(text, label) {
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      copyFallbackWrap.classList.add('hidden');
      showError(`${label} copied.`);
      return;
    }
  } catch {}
  copyFallbackInput.value = text;
  copyFallbackWrap.classList.remove('hidden');
  copyFallbackInput.focus();
  copyFallbackInput.select();
  showError(`Copy ${label.toLowerCase()} from the box below.`);
}

// ---- ARENA PICKER & TOP GRID ----
function renderStagePicker() {
  stagePicker.innerHTML = '';
  STAGES.forEach((stage) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'stage-card' + (stage.id === selectedStageId ? ' active' : '');
    btn.innerHTML = `
      <span class="stage-tag" style="color:${stage.accent}">${stage.tag}</span>
      <span class="stage-name">${stage.name}</span>
      <span class="stage-desc">${stage.desc}</span>
    `;
    btn.addEventListener('click', () => {
      sound.unlock();
      sound.playTick();
      selectedStageId = stage.id;
      renderer.setStage(selectedStageId, true);
      syncHeroLabels();
      renderStagePicker();
    });
    stagePicker.appendChild(btn);
  });
}

function renderFilterBar() {
  bladeFilterBar.innerHTML = '';
  for (const cat of BLADE_CATEGORIES) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'filter-tab' + (activeFilter === cat.id ? ' active' : '');
    btn.textContent = cat.label;
    btn.addEventListener('click', () => {
      sound.unlock();
      sound.playTick();
      activeFilter = cat.id;
      renderFilterBar();
      renderBladeGrid();
    });
    bladeFilterBar.appendChild(btn);
  }
}

function renderBladeGrid() {
  bladeGrid.innerHTML = '';
  const list = activeFilter === 'all' ? BLADES : BLADES.filter((b) => b.filterGroup === activeFilter);
  list.forEach((blade) => {
    const index = BLADES.indexOf(blade) + 1;
    const card = document.createElement('article');
    card.className = 'blade-card' + (blade.id === selectedBladeId ? ' selected' : '');

    const preview = document.createElement('canvas');
    preview.width = 96;
    preview.height = 96;
    preview.style.width = '74px';
    preview.style.height = '74px';
    preview.getContext('2d').drawImage(getBladeSprite(blade, 128), 0, 0, 96, 96);

    const groupAbbr = { Attack: 'ATK', Defense: 'DEF', Stamina: 'STM', Balance: 'BAL' }[blade.filterGroup] || blade.filterGroup.slice(0, 3).toUpperCase();
    card.innerHTML = `
      <img class="blade-mini-avatar" src="${blade.portraitUrl}" alt="${blade.bladerName}" style="border-color:${blade.colors.primary}" />
      <span class="blade-num">${index}</span>
      <div class="blade-preview-wrap"></div>
      <div class="blade-title-row">
        <span class="blade-name">${blade.name.toUpperCase()}</span>
        <span class="blade-class-pill">${blade.class === blade.filterGroup ? blade.class : `${blade.class} · ${groupAbbr}`}</span>
      </div>
      <div class="blade-stats">
        <div class="stat-item"><span>ATK</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${blade.stats.atk}%"></div></div></div>
        <div class="stat-item"><span>DEF</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${blade.stats.def}%"></div></div></div>
        <div class="stat-item"><span>STM</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${blade.stats.stm}%"></div></div></div>
        <div class="stat-item"><span>WGT</span><div class="stat-bar"><div class="stat-bar-fill" style="width:${blade.stats.wgt}%"></div></div></div>
      </div>
      <div class="blade-trait"><strong style="color:${blade.colors.primary}">${blade.bladerName} · ${blade.traitName}</strong><br/>${blade.traitDesc}</div>
      <button class="equip-btn" type="button">${blade.id === selectedBladeId ? 'EQUIPPED' : 'SELECT'}</button>
    `;
    card.querySelector('.blade-preview-wrap').appendChild(preview);

    card.addEventListener('click', () => {
      sound.unlock();
      sound.playTick();
      selectedBladeId = blade.id;
      syncHeroLabels();
      renderBladeGrid();
    });
    bladeGrid.appendChild(card);
  });
}

// ---- NETWORK CLIENT ----
const net = new NetClient(
  (msg) => handleServerMessage(msg),
  (ok, info = {}) => {
    const status = info.status || (ok ? 'online' : 'offline');
    connPill.classList.toggle('status-ready', ok);
    connPill.classList.toggle('status-offline', !ok);
    if (ok) {
      connText.textContent = 'ONLINE';
      if (info.rttMs) {
        pingPill.textContent = `${info.rttMs} ms`;
        pingPill.classList.remove('hidden');
      }
      onlineWakeBanner.classList.add('hidden');
    } else {
      pingPill.classList.add('hidden');
      if (status === 'waking' || status === 'connecting' || status === 'reconnecting') {
        connText.textContent = status === 'waking' ? 'WAKING...' : 'CONNECTING...';
        onlineWakeText.textContent = info.detail || 'Connecting to online server...';
        onlineRetryBtn.classList.add('hidden');
        onlineWakeBanner.classList.remove('hidden');
      } else if (status === 'unavailable' || status === 'offline') {
        connText.textContent = 'SOLO READY';
        if (screen === 'online') {
          onlineWakeText.textContent = info.detail || 'Server unreachable. Play vs AI is ready.';
          onlineRetryBtn.classList.toggle('hidden', status === 'unavailable');
          onlineWakeBanner.classList.remove('hidden');
        }
      } else {
        connText.textContent = 'SOLO READY';
      }
    }
  }
);

function setScreen(next) {
  screen = next;
  clearAllInputs();
  paused = false;
  pauseOverlay.classList.add('hidden');
  lobbyOverlay.classList.toggle('hidden', next !== 'lobby');
  onlineOverlay.classList.toggle('hidden', next !== 'online');
  roomWaitOverlay.classList.toggle('hidden', next !== 'wait');
  arenaHud.classList.toggle('hidden', next !== 'playing' && next !== 'result');
  pauseBtn.classList.toggle('hidden', next !== 'playing');
  settingsBtn.classList.toggle('hidden', next === 'playing');
  if (next !== 'result') resultOverlay.classList.add('hidden');
  if (next === 'lobby' || next === 'online' || next === 'wait' || next === 'result') {
    sound.stopMatchAudio();
  }
  if (next === 'lobby' || next === 'online') {
    smashSeq = null;
    slowMoTimer = 0;
    timeScale = 1.0;
    minigames.hideAll();
    renderer.clearMatchEffects();
    rotateDismissed = false;
  }
  updateOrientationPrompt();
}

function renderRoomLobby(room) {
  roomState = room;
  roomCode = room.code;
  isHost = room.hostId === net.playerId;
  const locked = room.phase === 'countdown';

  roomCodeValue.textContent = `#${room.code}`;
  roomCodeBadge.classList.remove('hidden');
  waitRoomCode.textContent = `#${room.code}`;
  roomPhaseKicker.textContent = locked ? 'MATCH LOCKED' : 'ROOM CODE';

  roomPlayerCount.textContent = `${room.roster.filter((p) => !p.isBot).length}`;
  roomMaxPlayers.textContent = `${room.maxPlayers}`;
  const readyHumans = room.roster.filter((p) => !p.isBot && p.ready).length;
  roomReadyCount.textContent = `${readyHumans} READY`;

  waitRoster.innerHTML = room.roster
    .map((p, i) => {
      const top = getBladeById(p.bladeId);
      const slotColor = PLAYER_SLOT_COLORS[i % PLAYER_SLOT_COLORS.length];
      const tag = p.isBot ? 'AI BOT' : !p.connected ? 'OFFLINE' : p.ready ? 'READY' : 'WAITING';
      const cls = !p.connected ? 'offline' : p.ready || p.isBot ? 'ready' : '';
      const hostTag = p.id === room.hostId ? ' (HOST)' : '';
      return `<div class="roster-row" style="border-left:3px solid ${slotColor}">
        <div><strong>${p.name}${hostTag}</strong><br/><span class="muted-note">${top.name}</span></div>
        <span class="roster-status ${cls}">${tag}</span>
      </div>`;
    })
    .join('');

  const me = room.roster.find((p) => p.id === net.playerId);
  myReady = Boolean(me?.ready);
  if (me) roomTopSelect.value = me.bladeId;
  roomTopSelect.disabled = locked;

  roomArenaSelect.value = room.arenaId || DEFAULT_STAGE_ID;
  roomArenaSelect.disabled = !isHost || locked;
  if (room.arenaId && room.arenaId !== selectedStageId) {
    selectedStageId = room.arenaId;
    renderer.setStage(selectedStageId, true);
  }
  roomMode1v1Btn.classList.toggle('active', room.mode === '1v1');
  roomModeFfaBtn.classList.toggle('active', room.mode === 'ffa');
  roomMode1v1Btn.disabled = !isHost || locked;
  roomModeFfaBtn.disabled = !isHost || locked;

  fillBotsToggle.checked = Boolean(room.fillBots);
  fillBotsToggle.disabled = !isHost || locked;
  fillBotsRow.style.opacity = isHost ? '1' : '0.72';
  roomLockLabel.textContent = locked ? 'LOCKED' : isHost ? 'HOST CONTROLS' : 'HOST SETS ARENA';

  readyRoomBtn.disabled = locked;
  readyRoomBtn.textContent = myReady ? 'UNREADY' : 'READY UP';

  startRoomMatchBtn.disabled = !isHost || !room.canStart || locked;
  startRoomMatchBtn.textContent = locked ? 'STARTING...' : isHost ? 'START MATCH' : 'WAITING FOR HOST';
  roomStartHint.textContent = locked
    ? 'Selections locked — get ready to launch.'
    : room.canStart
    ? room.fillBots
      ? 'Ready! Empty seats will fill with AI bots.'
      : 'All players ready! Host can start.'
    : room.startBlockedReason || 'Waiting for players to ready up.';

  if (locked) roomCountdownBanner.classList.remove('hidden');
  else roomCountdownBanner.classList.add('hidden');
}

function handleServerMessage(msg) {
  if (msg.type === 'error') {
    showError(msg.message || 'Online error.');
    return;
  }

  if (msg.type === 'room_joined' || msg.type === 'lobby_update') {
    useLocalMode = false;
    const payload = msg.room || msg;
    renderRoomLobby(payload);
    if (screen !== 'playing' && screen !== 'result') {
      setScreen('wait');
    }
    return;
  }

  if (msg.type === 'countdown') {
    roomCountdownBanner.textContent = `STARTING IN ${msg.value}...`;
    roomCountdownBanner.classList.remove('hidden');
    sound.playCountdown(msg.value);
    return;
  }

  if (msg.type === 'left_room') {
    roomCode = null;
    roomState = null;
    roomCodeBadge.classList.add('hidden');
    setScreen('lobby');
    return;
  }

  if (msg.type === 'rematch_lobby') {
    renderRoomLobby(msg.room);
    setScreen('wait');
    return;
  }

  if (msg.type === 'player_forfeit') {
    showError(`${msg.name} ${msg.reason === 'disconnected' ? 'disconnected' : 'left the match'}.`);
    return;
  }

  if (msg.type === 'round_launch') {
    setScreen('playing');
    renderer.clearMatchEffects();
    hudRoundLabel.textContent = `ROUND ${msg.round}`;
    if (msg.roster) updateHud(msg.roster.map((r) => ({ ...r, rpm: 0, integrity: 100, charge: 0 })), net.playerId, ARENA_CONFIG.ROUND_TIME_SEC, msg.round);
    minigames.startLaunch(msg.durationMs || ARENA_CONFIG.LAUNCH_DURATION_MS, null, {
      authoritative: true,
      greenCenter: msg.greenCenter,
      elapsedMs: msg.elapsedMs || 0,
      onTap: () => net.send({ type: 'launch_tap' }),
    });
    return;
  }

  if (msg.type === 'launch_result' && msg.playerId === net.playerId) {
    minigames.applyServerLaunchResult(msg.needlePos, msg.result);
    return;
  }

  if (msg.type === 'battle_start') {
    minigames.hideAll();
    showCoachBanner('Steer with WASD / Stick · SHIFT to Dash · Build charge to STRIKE');
    return;
  }

  if (msg.type === 'dash_fx') {
    const p = netState.players?.find((x) => x.id === msg.playerId);
    const col = p ? getBladeById(p.bladeId).colors.primary : '#38BDF8';
    renderer.addDashFX(msg.x, msg.y, msg.dx, msg.dy, col);
    sound.playDash();
    return;
  }

  if (msg.type === 'qte_start') {
    const isAttacker = msg.attackerId === net.playerId;
    const isDefender = msg.defenderId === net.playerId;
    const dur = msg.durationMs || ARENA_CONFIG.POWER_SMASH_DURATION_MS;
    const atkBlade = getBladeById(msg.attackerBladeId);
    const defBlade = getBladeById(msg.defenderBladeId);
    const cutinMeta = {
      leftBlade: atkBlade,
      rightBlade: defBlade,
      leftRole: isAttacker ? 'YOU · ATTACKER' : `${msg.attackerName} · ATK`,
      rightRole: isDefender ? 'YOU · DEFENDER' : `${msg.defenderName} · DEF`,
    };
    const atkPlayer = netState.players?.find((p) => p.id === msg.attackerId);
    const defPlayer = netState.players?.find((p) => p.id === msg.defenderId);
    const openQte = () => {
      if (isAttacker) {
        minigames.startPowerSmash(null, dur, cutinMeta, {
          authoritative: true,
          onTap: () => net.send({ type: 'qte_tap' }),
        });
      } else if (isDefender) {
        minigames.startShieldParry(null, dur, cutinMeta, {
          authoritative: true,
          onTap: () => net.send({ type: 'qte_tap' }),
        });
      } else {
        minigames.showSpectator(`STRIKE DUEL: ${msg.attackerName} vs ${msg.defenderName}`, 'Watching live — battle resumes right after');
      }
    };
    playThreeHitSmash(atkPlayer, defPlayer, openQte);
    return;
  }

  if (msg.type === 'qte_beat' && msg.playerId === net.playerId) {
    minigames.applyServerQteBeat(msg);
    return;
  }

  if (msg.type === 'qte_resolved') {
    minigames.hideAll();
    const dmg = msg.rpmDamage || 400;
    if (dmg >= 950) triggerSlowMo(0.65, 0.22, true);
    else triggerSlowMo(0.42, 0.55);
    sound.playBurst();
    showImpactBanner(`-${dmg} RPM`, dmg >= 850 ? '#FF5722' : '#FACC15');
    return;
  }

  if (msg.type === 'state') {
    netState = msg;
    if (msg.arenaId && msg.arenaId !== selectedStageId) {
      selectedStageId = msg.arenaId;
      renderer.setStage(selectedStageId, true);
    }
    if (msg.events) {
      for (const e of msg.events) {
        if (e.type === 'collision') {
          const pA = msg.players?.find((p) => p.id === e.aId);
          const pB = msg.players?.find((p) => p.id === e.bId);
          const cA = pA ? getBladeById(pA.bladeId).colors.primary : '#FF5722';
          const cB = pB ? getBladeById(pB.bladeId).colors.primary : '#38BDF8';
          const dirX = pA && pB ? pB.x - pA.x : 0;
          const dirY = pA && pB ? pB.y - pA.y : 0;
          renderer.addImpact(e.x, e.y, e.intensity, e.heavy, cA, cB, dirX, dirY);
          sound.playClang(e.intensity, e.heavy ? 1.08 : 0.96);
          if (e.heavy) triggerSlowMo(0.26, 0.55);
        } else if (e.type === 'burst') {
          renderer.addBurst(e.x, e.y);
          sound.playBurst();
          triggerSlowMo(0.65, 0.22, true);
        }
      }
    }
    if (msg.phase === 'clash' && msg.clash) {
      minigames.showClash(msg.clash, net.playerId);
    } else if (minigames.active === 'clash' || (minigames.active === 'spectator' && msg.phase === 'battle')) {
      minigames.hideAll();
    }
    updateHud(msg.players, net.playerId, msg.timeLeft, msg.round);
    return;
  }

  if (msg.type === 'clash_start') {
    minigames.showClash(msg.clash, net.playerId);
    sound.playClang(1.0);
    return;
  }

  if (msg.type === 'clash_resolved') {
    minigames.hideAll();
    triggerSlowMo(0.55, 0.35);
    sound.playBurst();
    return;
  }

  if (msg.type === 'round_end' || msg.type === 'match_end') {
    minigames.hideAll();
    const isMatchEnd = msg.type === 'match_end';
    const isFinisher = isMatchEnd || /BURST|RING-OUT|FORFEIT/i.test(msg.finishType || '');
    triggerSlowMo(isFinisher ? 0.65 : 0.45, isFinisher ? 0.22 : 0.55, isFinisher);
    const didWin = msg.winnerId === net.playerId;
    if (isMatchEnd) recordMatchOutcome(didWin);
    showResult(isMatchEnd, msg.finishType, `${msg.winnerName} +${msg.points} pts`, didWin);
    if (!isMatchEnd) {
      setTimeout(() => resultOverlay.classList.add('hidden'), 2600);
    }
  }
}

function recordMatchOutcome(didWin) {
  sessionRec.matches++;
  if (didWin) {
    sessionRec.wins++;
    sessionRec.ko++;
    sessionRec.streak++;
    sessionRec.bestStreak = Math.max(sessionRec.bestStreak, sessionRec.streak);
  } else {
    sessionRec.deaths++;
    sessionRec.streak = 0;
  }
  saveRecord(sessionRec);
  renderRecord();
}

function showResult(isMatchEnd, title, sub, didWin) {
  sound.stopMatchAudio();
  if (isMatchEnd) {
    screen = 'result';
    if (didWin) sound.playVictory();
    else sound.playDefeat();
  } else {
    sound.playChime(didWin ? 780 : 340, 0.22, 0.075);
  }
  resultKicker.textContent = isMatchEnd ? (didWin ? 'VICTORY' : 'DEFEAT') : 'ROUND COMPLETE';
  resultKicker.className = `kicker ${didWin ? 'ok-text' : 'accent-text'}`;
  resultTitle.textContent = title;
  resultSub.textContent = sub;
  if (isMatchEnd) {
    document.getElementById('statMaxRpm').textContent = Math.round(matchStats.maxRpm);
    document.getElementById('statClashes').textContent = matchStats.clashes;
    document.getElementById('statParries').textContent = matchStats.parries;
    rematchBtn.textContent = useLocalMode ? 'REMATCH' : 'BACK TO ROOM';
    backToLobbyBtn.textContent = useLocalMode ? 'CHANGE TOP' : 'LEAVE ROOM';
  }
  resultStats.classList.toggle('hidden', !isMatchEnd);
  resultActions.classList.toggle('hidden', !isMatchEnd);
  resultOverlay.classList.remove('hidden');
}

// ---- LOCAL SOLO / AI ENGINE ----
function startLocalMatch() {
  useLocalMode = true;
  roomCode = 'LOCAL';
  roomCodeBadge.classList.add('hidden');
  renderer.clearMatchEffects();
  matchStats = { maxRpm: 0, clashes: 0, parries: 0 };
  const myName = (playerNameInput.value.trim() || 'SPINNER_1').toUpperCase();
  const oppBlade = BLADES.find((b) => b.id !== selectedBladeId) || BLADES[1];
  const players = [
    createBladeState({ id: 'local-p1', name: myName, bladeId: selectedBladeId, isBot: false, spawnIndex: 0, totalPlayers: selectedMode === 'ffa' ? 4 : 2 }),
    createBladeState({ id: 'bot-1', name: 'IRON_RIVAL', bladeId: oppBlade.id, isBot: true, spawnIndex: 1, totalPlayers: selectedMode === 'ffa' ? 4 : 2 }),
  ];
  if (selectedMode === 'ffa') {
    players.push(createBladeState({ id: 'bot-2', name: 'VIPER_BOT', bladeId: BLADES[2].id, isBot: true, spawnIndex: 2, totalPlayers: 4 }));
    players.push(createBladeState({ id: 'bot-3', name: 'SOLAR_BOT', bladeId: BLADES[3].id, isBot: true, spawnIndex: 3, totalPlayers: 4 }));
  }
  players.forEach((p, idx) => { p.slot = idx; });
  localRoom = {
    phase: 'launch',
    round: 1,
    timeLeft: ARENA_CONFIG.ROUND_TIME_SEC,
    players,
    clash: null,
  };
  beginLocalRound();
}

function beginLocalRound() {
  const total = localRoom.players.length;
  localRoom.players.forEach((p, i) => {
    const score = p.score;
    const fresh = createBladeState({ id: p.id, name: p.name, bladeId: p.bladeId, isBot: p.isBot, spawnIndex: i, totalPlayers: total });
    fresh.score = score;
    fresh.slot = i;
    localRoom.players[i] = fresh;
  });
  localRoom.phase = 'launch';
  localRoom.timeLeft = ARENA_CONFIG.ROUND_TIME_SEC;
  localRoom.clash = null;
  pendingDash = null;
  smashSeq = null;
  slowMoTimer = 0;
  timeScale = 1.0;
  setScreen('playing');
  hudRoundLabel.textContent = `ROUND ${localRoom.round}`;
  updateHud(localRoom.players, 'local-p1', localRoom.timeLeft, localRoom.round);
  minigames.startLaunch(ARENA_CONFIG.LAUNCH_DURATION_MS, (q) => {
    const res = applyLaunchResult(localRoom.players[0], q);
    matchStats.maxRpm = Math.max(matchStats.maxRpm, res.rpm);
    const botMin = aiDifficulty === 'champion' ? 0.68 : aiDifficulty === 'blader' ? 0.48 : 0.25;
    for (let i = 1; i < localRoom.players.length; i++) {
      applyLaunchResult(localRoom.players[i], botMin + Math.random() * 0.3);
    }
    localRoom.phase = 'battle';
    showCoachBanner('Steer with WASD / Stick · SHIFT to Dash · Build charge to STRIKE');
    updateHud(localRoom.players, 'local-p1', localRoom.timeLeft, localRoom.round);
  });
}

function triggerDash() {
  if (screen !== 'playing' || minigames.active || pendingDash || smashSeq || paused) return;
  if (!useLocalMode) {
    let dx = stickX;
    let dy = stickY;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    net.send({ type: 'dash_trigger', dx, dy });
    return;
  }
  if (localRoom?.phase !== 'battle') return;
  const me = localRoom.players[0];
  if (me && me.alive && me.rpm > 220) {
    let dx = stickX;
    let dy = stickY;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) dx -= 1;
    if (keys.has('KeyD') || keys.has('ArrowRight')) dx += 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) dy -= 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) dy += 1;
    if (dx === 0 && dy === 0) { dx = -me.x; dy = -me.y; }
    const len = Math.hypot(dx, dy) || 1;
    const ndx = dx / len;
    const ndy = dy / len;
    me.vx -= ndx * 65;
    me.vy -= ndy * 65;
    renderer.addAnticipationPulse(me.id);
    sound.playAnticipationCharge();
    pendingDash = { timer: 0.11, dx: ndx, dy: ndy };
  }
}

function triggerSpecialAbility() {
  const me = useLocalMode
    ? localRoom?.players[0]
    : netState.players?.find((p) => p.id === net.playerId);
  if (!me || !me.alive || me.charge < 65 || minigames.active || smashSeq || paused) return;

  if (!useLocalMode) {
    net.send({ type: 'ability_trigger' });
    return;
  }

  if (!localRoom) return;
  const opp = localRoom.players.find((p) => p.id !== me.id && p.alive);
  if (!opp) return;
  localRoom.phase = 'qte';
  me.charge = 0;

  const myBlade = getBladeById(me.bladeId);
  const oppBlade = getBladeById(opp.bladeId);
  const cutinMeta = {
    leftBlade: myBlade,
    rightBlade: oppBlade,
    leftRole: 'YOU · ATTACKER',
    rightRole: 'RIVAL · DEFENDER',
  };

  playThreeHitSmash(me, opp, () => {
    minigames.startPowerSmash((atkMult) => {
      const defMult = Number((1.05 + Math.random() * 0.55).toFixed(2));
      const rawDamage = atkMult >= 1.98
        ? ARENA_CONFIG.POWER_MOVE_RPM_DAMAGE
        : Math.round(((atkMult - 1.0) / 1.2) * ARENA_CONFIG.POWER_MOVE_RPM_DAMAGE);
      const mitigation = Math.min(0.6, (defMult - 1.0) / 1.4);
      const rpmDamage = atkMult >= 1.98 ? 1000 : Math.max(180, Math.round(rawDamage * (1 - mitigation)));

      me.abilityTimer = 3.8;
      me.attackBuffTimer = 3.8;
      me.attackMult = atkMult;
      opp.defenseBuffTimer = 3.8;
      opp.defenseMult = defMult;
      opp.rpm = Math.max(0, opp.rpm - rpmDamage);
      if (opp.rpm <= 0) opp.alive = false;

      renderer.addSupernova(0, 0, myBlade.colors.primary, oppBlade.colors.primary);
      sound.playBurst();
      showImpactBanner(`-${rpmDamage} RPM`, rpmDamage >= 900 ? '#FF5722' : '#FACC15');
      if (rpmDamage >= 950) triggerSlowMo(0.65, 0.22, true);
      else triggerSlowMo(0.42, 0.55);
      localRoom.phase = 'battle';
    }, ARENA_CONFIG.POWER_SMASH_DURATION_MS, cutinMeta);
  });
}

function updateHud(players, localId, timeLeft, round) {
  if (!players || players.length === 0) return;
  const me = players.find((p) => p.id === localId) || players[0];
  const opp = players.find((p) => p.id !== me.id) || players[0];

  const myBlade = getBladeById(me.bladeId);
  const oppBlade = getBladeById(opp.bladeId);

  hudLeftName.textContent = me.name;
  hudLeftBlade.textContent = myBlade.name;
  hudLeftAvatar.textContent = me.name.slice(0, 2);
  hudLeftAvatar.style.background = myBlade.colors.primary;
  hudLeftRpm.textContent = Math.round(me.rpm || 0);
  hudLeftIntegrity.style.width = `${Math.max(0, me.integrity ?? 100)}%`;
  hudLeftCharge.style.width = `${Math.min(100, me.charge || 0)}%`;
  hudLeftCharge.style.background = myBlade.colors.primary;

  hudRightName.textContent = opp.name;
  hudRightBlade.textContent = oppBlade.name;
  hudRightAvatar.textContent = opp.name.slice(0, 2);
  hudRightAvatar.style.background = oppBlade.colors.primary;
  hudRightRpm.textContent = Math.round(opp.rpm || 0);
  hudRightIntegrity.style.width = `${Math.max(0, opp.integrity ?? 100)}%`;
  hudRightCharge.style.width = `${Math.min(100, opp.charge || 0)}%`;
  hudRightCharge.style.background = oppBlade.colors.primary;

  cornerLeftImg.src = myBlade.portraitUrl;
  cornerLeftName.textContent = myBlade.bladerName;
  cornerLeftCard.style.borderColor = myBlade.colors.primary;
  cornerRightImg.src = oppBlade.portraitUrl;
  cornerRightName.textContent = oppBlade.bladerName;
  cornerRightCard.style.borderColor = oppBlade.colors.primary;

  const sec = Math.max(0, Math.ceil(timeLeft || 0));
  hudTimer.textContent = `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
  hudScoreLeft.textContent = me.score || 0;
  hudScoreRight.textContent = opp.score || 0;
  hudRoundLabel.textContent = `ROUND ${round || 1}`;

  const ready = me.charge >= 65;
  abilityPillBtn.disabled = !ready;
  abilityPillBtn.classList.toggle('ready', ready);
  abilityPillText.textContent = ready ? `${myBlade.abilityName.toUpperCase()} READY` : `CHARGING ${Math.round(me.charge)}%`;

  const activeAudio = screen === 'playing' && !paused && me.alive && !minigames.active;
  sound.updateSpinHum(me.rpm, activeAudio);
  sound.setAmbienceActive(screen === 'playing' && !paused);
}

// ---- CONTROLS & BUTTON WIRING ----
muteToggleBtn.addEventListener('click', () => {
  sound.unlock();
  const nextMuted = !sound.muted;
  sound.setMuted(nextMuted);
  soundIconOn.classList.toggle('hidden', nextMuted);
  soundIconOff.classList.toggle('hidden', !nextMuted);
  if (!nextMuted) sound.playTick();
});

pauseBtn.addEventListener('click', () => {
  if (pauseOverlay.classList.contains('hidden')) openPauseDialog(false);
  else closePauseDialog();
});
settingsBtn.addEventListener('click', () => openPauseDialog(true));
document.getElementById('resumeBtn').addEventListener('click', closePauseDialog);
pauseLeaveBtn.addEventListener('click', () => {
  closePauseDialog();
  if (!useLocalMode) net.forfeitMatch();
  localRoom = null;
  roomCode = null;
  roomCodeBadge.classList.add('hidden');
  setScreen('lobby');
});

reducedMotionBtn.addEventListener('click', () => {
  prefs.reducedMotion = !prefs.reducedMotion;
  renderer.setReducedMotion(prefs.reducedMotion);
  savePrefs(prefs);
  syncPrefsUI();
});

document.querySelectorAll('.qual-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    prefs.quality = btn.dataset.qual;
    renderer.setQuality(prefs.quality);
    savePrefs(prefs);
    syncPrefsUI();
  });
});

document.getElementById('dismissRotateBtn').addEventListener('click', () => {
  rotateDismissed = true;
  rotatePrompt.classList.add('hidden');
});

document.querySelectorAll('.seg-btn[data-mode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.unlock();
    sound.playTick();
    selectedMode = btn.dataset.mode;
    document.querySelectorAll('.seg-btn[data-mode]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

document.querySelectorAll('.seg-btn[data-omode]').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.unlock();
    sound.playTick();
    onlineMode = btn.dataset.omode;
    document.querySelectorAll('.seg-btn[data-omode]').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

document.querySelectorAll('.diff-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.unlock();
    sound.playTick();
    aiDifficulty = btn.dataset.diff;
    document.querySelectorAll('.diff-btn').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

document.getElementById('quickPlayBtn').addEventListener('click', () => {
  sound.unlock();
  sound.playTick();
  startLocalMatch();
});

document.getElementById('openOnlineBtn').addEventListener('click', () => {
  sound.unlock();
  sound.playTick();
  onlineNameInput.value = playerNameInput.value || 'SPINNER_1';
  setScreen('online');
  net.wakeAndConnect({ maxAttempts: 10, retryDelayMs: 2500 });
});

document.getElementById('onlineRetryBtn').addEventListener('click', () => {
  net.wakeAndConnect({ maxAttempts: 10, retryDelayMs: 2500 });
});

document.getElementById('onlineBackBtn').addEventListener('click', () => {
  setScreen('lobby');
});

document.getElementById('createRoomBtn').addEventListener('click', async () => {
  sound.unlock();
  sound.playTick();
  if (!net.connected) {
    const ok = await net.wakeAndConnect({ maxAttempts: 6, retryDelayMs: 2000 });
    if (!ok) {
      showError('Online server unavailable. You can still Play vs AI.');
      return;
    }
  }
  const name = onlineNameInput.value.trim() || playerNameInput.value.trim() || 'SPINNER_1';
  playerNameInput.value = name;
  net.send({
    type: 'create_room',
    name,
    bladeId: selectedBladeId,
    mode: onlineMode,
    arenaId: selectedStageId,
    fillBots: false,
    isPublic: false,
  });
});

document.getElementById('joinRoomBtn').addEventListener('click', async () => {
  sound.unlock();
  sound.playTick();
  const code = joinCodeInput.value.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (code.length < 4) {
    showError('Enter a valid 5-character room code.');
    return;
  }
  if (!net.connected) {
    const ok = await net.wakeAndConnect({ maxAttempts: 6, retryDelayMs: 2000 });
    if (!ok) {
      showError('Online server unavailable. Try Play vs AI.');
      return;
    }
  }
  const name = onlineNameInput.value.trim() || playerNameInput.value.trim() || 'SPINNER_1';
  playerNameInput.value = name;
  net.send({ type: 'join_room', code, name, bladeId: selectedBladeId });
});

roomTopSelect.addEventListener('change', () => {
  selectedBladeId = roomTopSelect.value;
  net.send({ type: 'select_blade', bladeId: selectedBladeId });
});
roomArenaSelect.addEventListener('change', () => {
  net.send({ type: 'update_settings', arenaId: roomArenaSelect.value });
});
roomMode1v1Btn.addEventListener('click', () => net.send({ type: 'update_settings', mode: '1v1' }));
roomModeFfaBtn.addEventListener('click', () => net.send({ type: 'update_settings', mode: 'ffa' }));
fillBotsToggle.addEventListener('change', () => net.send({ type: 'update_settings', fillBots: fillBotsToggle.checked }));

readyRoomBtn.addEventListener('click', () => {
  sound.unlock();
  sound.playTick();
  net.send({ type: 'set_ready', ready: !myReady });
});

startRoomMatchBtn.addEventListener('click', () => {
  sound.unlock();
  net.send({ type: 'start_match' });
});

document.getElementById('leaveRoomBtn').addEventListener('click', () => {
  net.leaveRoom();
  roomCode = null;
  roomState = null;
  roomCodeBadge.classList.add('hidden');
  setScreen('lobby');
});

document.getElementById('copyRoomCodeBtn').addEventListener('click', () => {
  if (roomCode) copyTextWithFallback(roomCode, 'Room code');
});

document.getElementById('copyRoomLinkBtn').addEventListener('click', () => {
  if (!roomCode) return;
  const link = `${location.origin}${location.pathname}?room=${encodeURIComponent(roomCode)}`;
  copyTextWithFallback(link, 'Invite link');
});

document.getElementById('brandHomeBtn').addEventListener('click', () => {
  if (screen === 'playing' && !useLocalMode) {
    openPauseDialog(false);
    return;
  }
  if (screen !== 'lobby') {
    if (!useLocalMode && roomCode) net.leaveRoom();
    localRoom = null;
    roomCode = null;
    roomCodeBadge.classList.add('hidden');
    setScreen('lobby');
  }
});

rematchBtn.addEventListener('click', () => {
  sound.unlock();
  resultOverlay.classList.add('hidden');
  if (useLocalMode) startLocalMatch();
  else net.send({ type: 'request_rematch' });
});

backToLobbyBtn.addEventListener('click', () => {
  if (!useLocalMode && roomCode) net.leaveRoom();
  localRoom = null;
  roomCode = null;
  roomCodeBadge.classList.add('hidden');
  setScreen('lobby');
});

abilityPillBtn.addEventListener('click', triggerSpecialAbility);
document.getElementById('clashMashBtn').addEventListener('click', () => handleClashTap());

function handleClashTap() {
  sound.unlock();
  sound.playClang(0.45);
  if (useLocalMode && localRoom?.clash) {
    localRoom.clash.balance = Math.min(1, localRoom.clash.balance + 0.065);
    localRoom.clash.attackerTaps++;
  } else {
    net.send({ type: 'clash_mash' });
  }
}

// Unified Keyboard Input
window.addEventListener('keydown', (e) => {
  if (e.code === 'Escape' || e.code === 'KeyP') {
    if (screen === 'playing') {
      e.preventDefault();
      if (pauseOverlay.classList.contains('hidden')) openPauseDialog(false);
      else closePauseDialog();
    } else if (!pauseOverlay.classList.contains('hidden')) {
      closePauseDialog();
    }
    return;
  }
  if (document.activeElement?.tagName === 'INPUT' || document.activeElement?.tagName === 'SELECT') return;
  const code = e.code;

  if (code === 'KeyM') {
    muteToggleBtn.click();
    return;
  }
  if (code === 'Space') {
    e.preventDefault();
    sound.unlock();
    if (minigames.active === 'launch') minigames.triggerLaunchTap();
    else if (minigames.active === 'attack') minigames.triggerAttackTap();
    else if (minigames.active === 'defense') minigames.triggerDefenseTap();
    else if (minigames.active === 'clash') handleClashTap();
    else if (screen === 'playing') triggerSpecialAbility();
    return;
  }
  if (code === 'ShiftLeft' || code === 'ShiftRight') {
    triggerDash();
    return;
  }
  keys.add(code);
});

window.addEventListener('keyup', (e) => keys.delete(e.code));
window.addEventListener('blur', () => {
  clearAllInputs();
  sound.stopMatchAudio();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    clearAllInputs();
    sound.stopMatchAudio();
  }
});
window.addEventListener('resize', () => {
  clearAllInputs();
  renderer.resize();
  updateOrientationPrompt();
});
window.addEventListener('orientationchange', () => {
  clearAllInputs();
  setTimeout(() => {
    renderer.resize();
    updateOrientationPrompt();
  }, 150);
});

// Mobile virtual joystick + Dash + Strike (clears cleanly on pointercancel!)
function resetStick() {
  stickTouchId = null;
  stickX = 0;
  stickY = 0;
  stickKnob.style.transform = 'translate(-50%, -50%)';
}
stickArea.addEventListener('pointerdown', (e) => {
  stickTouchId = e.pointerId;
  stickArea.setPointerCapture?.(e.pointerId);
  updateStick(e);
});
stickArea.addEventListener('pointermove', (e) => {
  if (e.pointerId === stickTouchId) updateStick(e);
});
stickArea.addEventListener('pointerup', resetStick);
stickArea.addEventListener('pointercancel', resetStick);
stickArea.addEventListener('lostpointercapture', resetStick);

function updateStick(e) {
  const rect = stickArea.getBoundingClientRect();
  const dx = e.clientX - (rect.left + rect.width / 2);
  const dy = e.clientY - (rect.top + rect.height / 2);
  const maxR = 34;
  const dist = Math.hypot(dx, dy);
  const clamped = Math.min(maxR, dist);
  const ang = Math.atan2(dy, dx);
  stickX = dist > 4 ? (Math.cos(ang) * clamped) / maxR : 0;
  stickY = dist > 4 ? (Math.sin(ang) * clamped) / maxR : 0;
  stickKnob.style.transform = `translate(calc(-50% + ${stickX * maxR}px), calc(-50% + ${stickY * maxR}px))`;
}

document.getElementById('touchDashBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sound.unlock();
  triggerDash();
});
document.getElementById('touchActionBtn').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  sound.unlock();
  if (minigames.active === 'clash') handleClashTap();
  else triggerSpecialAbility();
});

// ---- MAIN 3D RAF LOOP ----
let lastFrame = performance.now();
let demoAngle = 0;
function loop(now) {
  const rawDt = Math.min(0.05, (now - lastFrame) / 1000);
  lastFrame = now;

  if (slowMoTimer > 0) {
    slowMoTimer = Math.max(0, slowMoTimer - rawDt);
    if (slowMoTimer <= 0) timeScale = 1.0;
  } else {
    timeScale += (1.0 - timeScale) * 0.14;
  }
  const dt = paused ? 0 : rawDt * timeScale;

  let ix = stickX;
  let iy = stickY;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iy -= 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iy += 1;

  if (useLocalMode && localRoom && !paused && renderer.hitstopTimer <= 0) {
    if (localRoom.phase === 'battle') {
      if (pendingDash) {
        pendingDash.timer -= rawDt;
        if (pendingDash.timer <= 0) {
          const me = localRoom.players[0];
          if (me && me.alive && me.rpm > 120) {
            me.vx += pendingDash.dx * 330;
            me.vy += pendingDash.dy * 330;
            me.rpm = Math.max(80, me.rpm - 75);
            renderer.addDashFX(me.x, me.y, pendingDash.dx, pendingDash.dy, getBladeById(me.bladeId).colors.primary);
            sound.playDash();
          }
          pendingDash = null;
        }
      }
      localRoom.timeLeft -= dt;
      localRoom.players[0].inputX = ix;
      localRoom.players[0].inputY = iy;

      for (let i = 1; i < localRoom.players.length; i++) {
        const b = localRoom.players[i];
        if (!b.alive) continue;
        const target = localRoom.players.find((p) => p.id !== b.id && p.alive);
        if (target) {
          const fc = Math.hypot(b.x, b.y);
          if (fc > ARENA_CONFIG.RADIUS * 0.76) {
            b.inputX = -b.x / fc;
            b.inputY = -b.y / fc;
          } else {
            const dx = target.x - b.x;
            const dy = target.y - b.y;
            const d = Math.hypot(dx, dy) || 1;
            const orbMix = d > 120 ? 0.45 : 0.15;
            b.inputX = (dx / d) * (1 - orbMix) + (-dy / d) * orbMix;
            b.inputY = (dy / d) * (1 - orbMix) + (dx / d) * orbMix;
          }

          if (b.charge >= 94 && b.abilityCooldown <= 0 && !minigames.active && !smashSeq) {
            const player = localRoom.players[0];
            if (player && player.alive) {
              b.charge = 0;
              b.abilityCooldown = 12.0;
              localRoom.phase = 'qte';
              const atkMult = Number((1.4 + Math.random() * 0.65).toFixed(2));
              const cutinMeta = {
                leftBlade: getBladeById(b.bladeId),
                rightBlade: getBladeById(player.bladeId),
                leftRole: 'RIVAL · ATTACKER',
                rightRole: 'YOU · DEFENDER',
              };
              playThreeHitSmash(b, player, () => {
                minigames.startShieldParry((defMult) => {
                  if (defMult >= 1.55) matchStats.parries++;
                  const rawDmg = atkMult >= 1.9 ? 1000 : 720;
                  const blockRatio = Math.min(0.75, (defMult - 1.0) / 1.1);
                  const rpmDamage = Math.max(120, Math.round(rawDmg * (1 - blockRatio)));
                  player.rpm = Math.max(0, player.rpm - rpmDamage);
                  if (player.rpm <= 0) player.alive = false;
                  b.abilityTimer = 3.8;
                  b.attackBuffTimer = 3.8;
                  b.attackMult = atkMult;
                  player.defenseBuffTimer = 3.8;
                  player.defenseMult = defMult;
                  showImpactBanner(defMult >= 1.8 ? `PARRIED -${rpmDamage}` : `-${rpmDamage} RPM`, defMult >= 1.8 ? '#22C55E' : '#FF5722');
                  triggerSlowMo(0.4, 0.58);
                  localRoom.phase = 'battle';
                }, ARENA_CONFIG.SHIELD_PARRY_DURATION_MS, cutinMeta);
              });
            }
          }
        }
      }

      const events = stepBladePhysics(localRoom.players, dt);
      for (const e of events) {
        if (e.type === 'collision') {
          const pA = localRoom.players.find((p) => p.id === e.aId);
          const pB = localRoom.players.find((p) => p.id === e.bId);
          const cA = pA ? getBladeById(pA.bladeId).colors.primary : '#FF5722';
          const cB = pB ? getBladeById(pB.bladeId).colors.primary : '#38BDF8';
          const dirX = pA && pB ? pB.x - pA.x : 0;
          const dirY = pA && pB ? pB.y - pA.y : 0;
          renderer.addImpact(e.x, e.y, e.intensity, e.heavy, cA, cB, dirX, dirY);
          sound.playClang(e.intensity, e.heavy ? 1.08 : 0.96);
          if (e.heavy) triggerSlowMo(0.26, 0.55);
        } else if (e.type === 'burst') {
          renderer.addBurst(e.x, e.y);
          sound.playBurst();
          triggerSlowMo(0.65, 0.22, true);
        } else if (e.type === 'clash_trigger') {
          matchStats.clashes++;
          localRoom.phase = 'clash';
          localRoom.clash = { attackerId: 'local-p1', defenderId: 'bot-1', attackerName: localRoom.players[0].name, defenderName: localRoom.players[1].name, balance: 0.5, timer: ARENA_CONFIG.CLASH_DURATION_MS / 1000, attackerTaps: 0, defenderTaps: 0 };
          minigames.showClash(localRoom.clash, 'local-p1');
        }
      }

      const alive = localRoom.players.filter((p) => p.alive);
      if (alive.length <= 1 || localRoom.timeLeft <= 0) {
        const winner = alive[0] || [...localRoom.players].sort((a, b) => b.rpm - a.rpm)[0];
        const burst = events.some((e) => e.type === 'burst');
        const ringOut = events.some((e) => e.type === 'ring_out');
        const finishType = burst ? 'BURST FINISH' : ringOut ? 'RING-OUT FINISH' : 'SURVIVOR FINISH';
        const reason = burst ? 'SHATTERED' : ringOut ? 'KNOCKED OUT' : 'OUTSPUN';
        const pts = burst || ringOut ? 2 : 1;
        winner.score += pts;
        const isFinisher = burst || ringOut;
        triggerSlowMo(isFinisher ? 0.65 : 0.42, isFinisher ? 0.22 : 0.55, isFinisher);
        const matchOver = winner.score >= ARENA_CONFIG.POINTS_TO_WIN || localRoom.round >= ARENA_CONFIG.MAX_ROUNDS;
        localRoom.phase = matchOver ? 'match_end' : 'round_end';
        const didWin = winner.id === 'local-p1';
        if (matchOver) recordMatchOutcome(didWin);
        showResult(matchOver, finishType, `${winner.name} +${pts} pts · ${reason}`, didWin);
        if (!matchOver) {
          setTimeout(() => {
            if (localRoom?.phase === 'round_end') {
              resultOverlay.classList.add('hidden');
              localRoom.round++;
              beginLocalRound();
            }
          }, 2600);
        }
      }
      updateHud(localRoom.players, 'local-p1', localRoom.timeLeft, localRoom.round);
    } else if (localRoom.phase === 'clash' && localRoom.clash) {
      localRoom.clash.timer -= rawDt;
      const aiMashRate = aiDifficulty === 'champion' ? 7.4 : aiDifficulty === 'blader' ? 5.6 : 3.6;
      if (Math.random() < rawDt * aiMashRate) {
        localRoom.clash.balance = Math.max(0, localRoom.clash.balance - 0.044);
        localRoom.clash.defenderTaps++;
      }
      minigames.showClash(localRoom.clash, 'local-p1');
      if (localRoom.clash.timer <= 0) {
        const won = localRoom.clash.balance >= 0.5;
        const loser = won ? localRoom.players[1] : localRoom.players[0];
        const winner = won ? localRoom.players[0] : localRoom.players[1];
        const dx = loser.x - winner.x || 1;
        const dy = loser.y - winner.y || 0;
        const d = Math.hypot(dx, dy) || 1;
        loser.vx = (dx / d) * 460;
        loser.vy = (dy / d) * 460;
        loser.integrity = Math.max(0, loser.integrity - 26);
        loser.rpm = Math.max(0, loser.rpm - 380);
        renderer.addBurst((winner.x + loser.x) / 2, (winner.y + loser.y) / 2);
        sound.playBurst();
        triggerSlowMo(0.6, 0.28);
        minigames.hideAll();
        localRoom.clash = null;
        localRoom.phase = 'battle';
      }
    }
  } else if (!useLocalMode && screen === 'playing' && now - lastInputSent > 33) {
    lastInputSent = now;
    net.send({ type: 'input', ix, iy });
  }

  let renderPlayers = useLocalMode ? localRoom?.players || [] : netState.players || [];
  const isLobby = screen === 'lobby' || screen === 'online' || screen === 'wait';
  if (isLobby) {
    demoAngle += rawDt * 0.65;
    const opp = BLADES.find((b) => b.id !== selectedBladeId) || BLADES[1];
    renderPlayers = [
      { id: 'demo-1', name: 'P1', bladeId: selectedBladeId, slot: 0, x: Math.cos(demoAngle) * 120, y: Math.sin(demoAngle) * 120, rpm: 2800, angle: now * 0.015, charge: 100, alive: true, wobble: 0, vx: -Math.sin(demoAngle) * 120, vy: Math.cos(demoAngle) * 120 },
      { id: 'demo-2', name: 'RIVAL', bladeId: opp.id, slot: 1, x: -Math.cos(demoAngle) * 120, y: -Math.sin(demoAngle) * 120, rpm: 2800, angle: -now * 0.015, charge: 0, alive: true, wobble: 0, vx: Math.sin(demoAngle) * 120, vy: -Math.cos(demoAngle) * 120 },
    ];
  }

  if (smashSeq && !paused) {
    if (renderer.hitstopTimer <= 0) smashSeq.elapsed += rawDt;
    const t = smashSeq.elapsed;
    const { attacker, defender } = smashSeq;
    const contactDist = ARENA_CONFIG.BLADE_RADIUS * 2; // Exact rim-to-rim touching distance (88 units)!
    const halfD = ARENA_CONFIG.BLADE_RADIUS;           // 44 units from midpoint

    if (t < 0.56) {
      // Beat 1 (Left -> Right): Attacker coils back, slams DIRECTLY into defender's left rim, then defender recoils!
      const p = t / 0.56;
      if (smashSeq.anticipationsFired < 1) {
        smashSeq.anticipationsFired = 1;
        renderer.addAnticipationPulse(attacker.id);
        sound.playAnticipationCharge();
      }
      if (p < 0.24) {
        const w = p / 0.24;
        attacker.x = -190 - w * 45;
        defender.x = halfD;
      } else if (p < 0.72) {
        const s = (p - 0.24) / 0.48;
        const ease = s * s * (3 - 2 * s);
        attacker.x = -235 + ease * (235 - halfD);
        defender.x = halfD;
      } else {
        const r = (p - 0.72) / 0.28;
        const ease = 1 - Math.pow(1 - r, 2);
        attacker.x = -halfD - ease * 62;
        defender.x = halfD + ease * 118;
      }
      attacker.y = defender.y = 0;
      if (p >= 0.71 && smashSeq.hitsFired < 1) {
        smashSeq.hitsFired = 1;
        renderer.addImpact(0, 0, 0.95, true, getBladeById(attacker.bladeId).colors.primary, getBladeById(defender.bladeId).colors.primary, 1, 0);
        sound.playClang(0.92, 0.92);
        showImpactBanner('HIT 1', '#38BDF8');
      }
    } else if (t < 1.12) {
      // Beat 2 (Right -> Left): Defender coils back, slams DIRECTLY into attacker's right rim, then attacker recoils!
      const p = (t - 0.56) / 0.56;
      if (smashSeq.anticipationsFired < 2) {
        smashSeq.anticipationsFired = 2;
        renderer.addAnticipationPulse(defender.id);
        sound.playAnticipationCharge();
      }
      const impactMidX = -32;
      if (p < 0.24) {
        const w = p / 0.24;
        defender.x = 162 + w * 68;
        attacker.x = impactMidX - halfD;
      } else if (p < 0.72) {
        const s = (p - 0.24) / 0.48;
        const ease = s * s * (3 - 2 * s);
        defender.x = 230 - ease * (230 - (impactMidX + halfD));
        attacker.x = impactMidX - halfD;
      } else {
        const r = (p - 0.72) / 0.28;
        const ease = 1 - Math.pow(1 - r, 2);
        defender.x = impactMidX + halfD + ease * 128;
        attacker.x = impactMidX - halfD - ease * 112;
      }
      attacker.y = defender.y = 0;
      if (p >= 0.71 && smashSeq.hitsFired < 2) {
        smashSeq.hitsFired = 2;
        renderer.addImpact(impactMidX, 0, 1.0, true, getBladeById(defender.bladeId).colors.primary, getBladeById(attacker.bladeId).colors.primary, -1, 0);
        sound.playClang(0.98, 1.08);
        showImpactBanner('HIT 2', '#FACC15');
      }
    } else {
      // Beat 3 (Dead Center Head-On Clash): Both rocket straight in to EXACT rim-on-rim contact (dist = 88)!
      const p = Math.min(1, (t - 1.12) / 0.54);
      if (smashSeq.anticipationsFired < 3) {
        smashSeq.anticipationsFired = 3;
        renderer.addAnticipationPulse(attacker.id);
        renderer.addAnticipationPulse(defender.id);
        sound.playAnticipationCharge();
      }
      if (p < 0.24) {
        const w = p / 0.24;
        attacker.x = -188 - w * 42;
        defender.x = 188 + w * 42;
      } else if (p < 0.76) {
        const s = (p - 0.24) / 0.52;
        const ease = s * s * s;
        attacker.x = -230 + ease * (230 - halfD);
        defender.x = 230 - ease * (230 - halfD);
      } else {
        // Hold locked edge-to-edge while vibrating violently at exact contactDist!
        const vib = Math.sin(now * 0.08) * 3.5;
        attacker.x = -halfD + vib;
        defender.x = halfD - vib;
      }
      attacker.y = defender.y = 0;
      if (p >= 0.75 && smashSeq.hitsFired < 3) {
        smashSeq.hitsFired = 3;
        // Exact midpoint seam between rims: (attacker.x + defender.x)/2 === 0
        renderer.addSupernova(0, 0, getBladeById(attacker.bladeId).colors.primary, getBladeById(defender.bladeId).colors.primary);
        sound.playClang(1.0, 1.24);
        sound.playBurst();
        showImpactBanner('CLASH', '#FF5722');
      }
    }

    if (t >= smashSeq.duration) {
      const cb = smashSeq.onDone;
      smashSeq = null;
      cb();
    }
  }

  const isClash = minigames.active === 'clash' || Boolean(smashSeq) || minigames.active === 'attack' || minigames.active === 'defense' || minigames.active === 'spectator';
  if (!paused) renderer.stepEffects(dt, renderPlayers, rawDt);
  renderer.render(renderPlayers, useLocalMode ? 'local-p1' : net.playerId, true, isClash, isLobby);
  requestAnimationFrame(loop);
}

// Check ?room=CODE invite URL param or stored reconnect session
const inviteCode = new URLSearchParams(location.search).get('room');
if (inviteCode) {
  joinCodeInput.value = inviteCode.toUpperCase().slice(0, 5);
  setScreen('online');
  net.wakeAndConnect({ maxAttempts: 10, retryDelayMs: 2500 });
} else if (loadOnlineSession()) {
  net.wakeAndConnect({ maxAttempts: 4, retryDelayMs: 2000 }).then((ok) => {
    if (ok) net.reconnectStored();
  });
}

renderRecord();
syncHeroLabels();
syncPrefsUI();
renderStagePicker();
renderFilterBar();
renderBladeGrid();
if (!webglAvailable) {
  showError('3D WebGL is disabled in this browser — running in UI fallback mode.');
}
requestAnimationFrame(loop);
