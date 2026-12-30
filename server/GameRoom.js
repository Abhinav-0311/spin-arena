import crypto from 'node:crypto';
import {
  ARENA_CONFIG,
  BLADES,
  DEFAULT_STAGE_ID,
  DEFAULT_TOP_ID,
  STAGES,
  getBladeById,
} from '../shared/blades.js';
import {
  QTE_BEAT_MS,
  QTE_TOTAL_BEATS,
  applyLaunchResult,
  clamp,
  computeLaunchNeedlePos,
  computeQteRingScale,
  createBladeState,
  gradeLaunchPos,
  gradeQteScale,
  stepBladePhysics,
} from '../shared/physics.js';

const BOT_NAMES = ['RIVAL_BOT_1', 'RIVAL_BOT_2', 'RIVAL_BOT_3', 'RIVAL_BOT_4'];
const VALID_STAGE_IDS = new Set(STAGES.map((s) => s.id));
const VALID_BLADE_IDS = new Set(BLADES.map((b) => b.id));

export const COUNTDOWN_SECONDS = 3.0;
export const INPUT_STALE_MS = 450;
export const RECONNECT_GRACE_MS = 15000;
export const CLASH_MASH_COOLDOWN_MS = 45;

export function sanitizeDisplayName(raw) {
  const cleaned = String(raw ?? '')
    .trim()
    .replace(/[^\w\s\-]/g, '')
    .replace(/\s+/g, ' ')
    .slice(0, 16)
    .toUpperCase();
  return cleaned || `SPINNER_${crypto.randomInt(10, 99)}`;
}

export class GameRoom {
  constructor({
    code,
    hostId,
    mode = '1v1',
    arenaId = DEFAULT_STAGE_ID,
    fillBots = false,
    isPublic = false,
    reconnectGraceMs = RECONNECT_GRACE_MS,
  }) {
    this.code = code;
    this.hostId = hostId;
    this.mode = mode === 'ffa' ? 'ffa' : '1v1';
    this.arenaId = VALID_STAGE_IDS.has(arenaId) ? arenaId : DEFAULT_STAGE_ID;
    this.fillBots = Boolean(fillBots);
    this.maxPlayers = this.mode === 'ffa' ? 4 : 2;
    this.isPublic = Boolean(isPublic);
    this.reconnectGraceMs = reconnectGraceMs;

    // lobby | countdown | launch | battle | qte | clash | round_end | match_end
    this.phase = 'lobby';
    this.round = 1;
    this.roundTimeLeft = ARENA_CONFIG.ROUND_TIME_SEC;
    this.phaseTimer = 0;
    this.countdownLastInt = 4;

    this.players = new Map(); // id -> { state, ws, token, ready, connected, forfeited, disconnectedAt, joinedAt, lastInputAt, lastMashAt, launchSubmitted }
    this.launchMeta = null;   // { startAt, greenCenter, durationMs }
    this.clash = null;
    this.qte = null;
    this.lastResults = null;

    this.lastActivityAt = Date.now();
    this._loop = null;
    this._lastTick = Date.now();
    this._snapshotCounter = 0;
  }

  touch() {
    this.lastActivityAt = Date.now();
  }

  humanEntries() {
    return [...this.players.values()].filter((e) => !e.state.isBot);
  }

  connectedHumanEntries() {
    return [...this.players.values()].filter((e) => !e.state.isBot && e.connected && !e.forfeited);
  }

  activeHumanEntries() {
    return [...this.players.values()].filter((e) => !e.state.isBot && !e.forfeited);
  }

  humanCount() {
    return this.connectedHumanEntries().length;
  }

  totalHumanSlots() {
    return this.humanEntries().filter((e) => !e.forfeited).length;
  }

  hasActiveGrace() {
    if (this.phase === 'lobby' || this.phase === 'match_end') return false;
    const now = Date.now();
    return this.humanEntries().some(
      (e) => !e.connected && !e.forfeited && e.disconnectedAt && now - e.disconnectedAt < this.reconnectGraceMs
    );
  }

  getPublicInfo() {
    return {
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      players: this.humanCount(),
      maxPlayers: this.maxPlayers,
      phase: this.phase,
    };
  }

  getPlayerByToken(token) {
    if (!token || typeof token !== 'string') return null;
    for (const entry of this.players.values()) {
      if (!entry.state.isBot && entry.token === token) return entry;
    }
    return null;
  }

  broadcast(obj) {
    const text = JSON.stringify(obj);
    for (const entry of this.players.values()) {
      if (entry.connected && entry.ws && !entry.ws.closed) {
        entry.ws.sendText(text);
      }
    }
  }

  sendTo(playerId, obj) {
    const entry = this.players.get(playerId);
    if (entry && entry.connected && entry.ws && !entry.ws.closed) {
      entry.ws.sendJSON(obj);
    }
  }

  addPlayer({ id, name, bladeId = DEFAULT_TOP_ID, ws }) {
    if (this.phase !== 'lobby') {
      return { ok: false, code: 'MATCH_IN_PROGRESS', message: 'Match already in progress.' };
    }
    if (this.totalHumanSlots() >= this.maxPlayers) {
      return { ok: false, code: 'ROOM_FULL', message: `Room is full (${this.maxPlayers}/${this.maxPlayers}).` };
    }
    this.touch();
    const safeName = sanitizeDisplayName(name);
    const blade = getBladeById(VALID_BLADE_IDS.has(bladeId) ? bladeId : DEFAULT_TOP_ID);
    const token = crypto.randomBytes(18).toString('hex');
    const state = createBladeState({
      id,
      name: safeName,
      bladeId: blade.id,
      isBot: false,
      spawnIndex: this.players.size,
      totalPlayers: this.maxPlayers,
    });
    const entry = {
      state,
      ws,
      token,
      ready: false,
      connected: true,
      forfeited: false,
      disconnectedAt: null,
      joinedAt: Date.now(),
      lastInputAt: 0,
      lastMashAt: 0,
      launchSubmitted: false,
      dashCooldown: 0,
    };
    this.players.set(id, entry);
    if (!this.hostId || !this.players.has(this.hostId) || this.players.get(this.hostId)?.state.isBot) {
      this.hostId = id;
    }
    this._broadcastLobby();
    return { ok: true, token, entry };
  }

  reconnectPlayer(token, ws) {
    const entry = this.getPlayerByToken(token);
    if (!entry) {
      return { ok: false, code: 'INVALID_TOKEN', message: 'Reconnect session expired or invalid.' };
    }
    if (entry.forfeited) {
      return { ok: false, code: 'FORFEITED', message: 'Your seat was already forfeited.' };
    }
    entry.ws = ws;
    entry.connected = true;
    entry.disconnectedAt = null;
    entry.state.inputX = 0;
    entry.state.inputY = 0;
    entry.lastInputAt = 0;
    this.touch();
    this._broadcastLobby();
    if (this.phase === 'launch' && this.launchMeta) {
      this.sendTo(entry.state.id, {
        type: 'round_launch',
        round: this.round,
        durationMs: this.launchMeta.durationMs,
        greenCenter: this.launchMeta.greenCenter,
        elapsedMs: Math.max(0, Date.now() - this.launchMeta.startAt),
        roster: this._serializeRoster(),
      });
    } else if (this.phase === 'battle' || this.phase === 'clash' || this.phase === 'qte') {
      this._broadcastState();
      if (this.phase === 'qte' && this.qte) {
        this.sendTo(entry.state.id, this._serializeQteStart());
      } else if (this.phase === 'clash' && this.clash) {
        this.sendTo(entry.state.id, { type: 'clash_start', clash: this.clash });
      }
    } else if (this.phase === 'match_end' && this.lastResults) {
      this.sendTo(entry.state.id, this.lastResults);
    }
    return { ok: true, playerId: entry.state.id, token: entry.token };
  }

  disconnectPlayer(id) {
    const entry = this.players.get(id);
    if (!entry || entry.state.isBot) return;
    entry.connected = false;
    entry.disconnectedAt = Date.now();
    entry.ws = null;
    entry.state.inputX = 0;
    entry.state.inputY = 0;
    this.touch();

    if (this.phase === 'lobby' || this.phase === 'match_end') {
      this.removePlayer(id, { explicit: false });
      return;
    }

    if (this.hostId === id) {
      this._promoteNextHost();
    }
    this._broadcastLobby();
  }

  removePlayer(id, { explicit = false } = {}) {
    const entry = this.players.get(id);
    if (!entry) return;
    const wasHost = this.hostId === id;
    this.touch();

    const inMatch = ['countdown', 'launch', 'battle', 'qte', 'clash', 'round_end'].includes(this.phase);
    if (inMatch && !entry.state.isBot) {
      entry.connected = false;
      entry.ws = null;
      entry.forfeited = true;
      entry.state.alive = false;
      entry.state.rpm = 0;
      entry.state.inputX = 0;
      entry.state.inputY = 0;
      if (wasHost) this._promoteNextHost();

      this.broadcast({
        type: 'player_forfeit',
        playerId: id,
        name: entry.state.name,
        reason: explicit ? 'left' : 'disconnected',
      });

      const remaining = this.activeHumanEntries();
      if (remaining.length === 0) {
        this.phase = 'match_end';
        return;
      }
      const activeBots = [...this.players.values()].filter((e) => e.state.isBot && e.state.alive).length;
      if (this.mode === '1v1' || (remaining.length === 1 && activeBots === 0)) {
        const winner = remaining[0];
        winner.state.score = Math.max(winner.state.score, ARENA_CONFIG.POINTS_TO_WIN);
        this.qte = null;
        this.clash = null;
        this._emitMatchEnd(winner.state, 'FORFEIT FINISH', 2);
        return;
      }
      // If forfeiter was in active QTE or clash during 4P FFA, abort cleanly back to battle
      if (this.phase === 'qte' && this.qte && (this.qte.attackerId === id || this.qte.defenderId === id)) {
        this.qte = null;
        this.phase = 'battle';
      }
      if (this.phase === 'clash' && this.clash && (this.clash.attackerId === id || this.clash.defenderId === id)) {
        this.clash = null;
        this.phase = 'battle';
      }
      this._broadcastState();
      return;
    }

    this.players.delete(id);
    if (wasHost) this._promoteNextHost();
    if (this.phase === 'lobby' || this.phase === 'match_end') {
      this._broadcastLobby();
    }
  }

  _promoteNextHost() {
    const candidates = [...this.players.values()]
      .filter((e) => !e.state.isBot && e.connected && !e.forfeited)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    const fallback = [...this.players.values()]
      .filter((e) => !e.state.isBot && !e.forfeited)
      .sort((a, b) => a.joinedAt - b.joinedAt);
    this.hostId = (candidates[0] || fallback[0])?.state.id || null;
  }

  _resetReadyFlags() {
    for (const e of this.players.values()) {
      if (!e.state.isBot) e.ready = false;
    }
  }

  canStartMatch() {
    const humans = this.connectedHumanEntries();
    if (humans.length === 0) return { ok: false, reason: 'No connected players.' };
    if (!this.fillBots && humans.length < 2) {
      return { ok: false, reason: 'Need at least 2 players (or enable Fill with AI bots).' };
    }
    const allReady = humans.every((e) => e.ready);
    if (!allReady) return { ok: false, reason: 'All players must ready up first.' };
    return { ok: true };
  }

  handleMessage(playerId, msg) {
    this.touch();
    const entry = this.players.get(playerId);
    if (!entry) return;

    if (msg.type === 'select_blade') {
      if (this.phase !== 'lobby') {
        this.sendTo(playerId, { type: 'error', code: 'LOCKED', message: 'Selections lock once the countdown begins.' });
        return;
      }
      if (VALID_BLADE_IDS.has(msg.bladeId)) {
        if (entry.state.bladeId !== msg.bladeId) {
          entry.state.bladeId = msg.bladeId;
          entry.ready = false;
        }
        this._broadcastLobby();
      }
      return;
    }

    if (msg.type === 'set_ready') {
      if (this.phase !== 'lobby') return;
      entry.ready = Boolean(msg.ready);
      this._broadcastLobby();
      return;
    }

    if (msg.type === 'update_settings') {
      if (playerId !== this.hostId) {
        this.sendTo(playerId, { type: 'error', code: 'NOT_HOST', message: 'Only the host can change room settings.' });
        return;
      }
      if (this.phase !== 'lobby') {
        this.sendTo(playerId, { type: 'error', code: 'LOCKED', message: 'Settings are locked during a match.' });
        return;
      }
      let changed = false;
      if (msg.mode === '1v1' || msg.mode === 'ffa') {
        const nextMax = msg.mode === 'ffa' ? 4 : 2;
        if (this.totalHumanSlots() > nextMax) {
          this.sendTo(playerId, { type: 'error', code: 'TOO_MANY_PLAYERS', message: 'Too many players in room for 1v1.' });
          return;
        }
        if (this.mode !== msg.mode) {
          this.mode = msg.mode;
          this.maxPlayers = nextMax;
          changed = true;
        }
      }
      if (msg.arenaId && VALID_STAGE_IDS.has(msg.arenaId) && this.arenaId !== msg.arenaId) {
        this.arenaId = msg.arenaId;
        changed = true;
      }
      if (typeof msg.fillBots === 'boolean' && this.fillBots !== msg.fillBots) {
        this.fillBots = msg.fillBots;
        changed = true;
      }
      if (changed) this._resetReadyFlags();
      this._broadcastLobby();
      return;
    }

    if (msg.type === 'start_match') {
      if (playerId !== this.hostId) {
        this.sendTo(playerId, { type: 'error', code: 'NOT_HOST', message: 'Only the host can start the match.' });
        return;
      }
      if (this.phase !== 'lobby') return;
      const check = this.canStartMatch();
      if (!check.ok) {
        this.sendTo(playerId, { type: 'error', code: 'CANNOT_START', message: check.reason });
        return;
      }
      this.startCountdown();
      return;
    }

    if (msg.type === 'input' && this.phase === 'battle') {
      entry.state.inputX = clamp(Number(msg.ix) || 0, -1, 1);
      entry.state.inputY = clamp(Number(msg.iy) || 0, -1, 1);
      entry.lastInputAt = Date.now();
      return;
    }

    if (msg.type === 'dash_trigger' && this.phase === 'battle') {
      if (!entry.state.alive || entry.state.rpm <= 220 || entry.dashCooldown > 0) return;
      let dx = clamp(Number(msg.dx) || entry.state.inputX || 0, -1, 1);
      let dy = clamp(Number(msg.dy) || entry.state.inputY || 0, -1, 1);
      if (dx === 0 && dy === 0) {
        dx = -entry.state.x;
        dy = -entry.state.y;
      }
      const len = Math.hypot(dx, dy) || 1;
      entry.state.vx += (dx / len) * 320;
      entry.state.vy += (dy / len) * 320;
      entry.state.rpm = Math.max(80, entry.state.rpm - 75);
      entry.dashCooldown = 0.65;
      this.broadcast({
        type: 'dash_fx',
        playerId,
        x: entry.state.x,
        y: entry.state.y,
        dx: dx / len,
        dy: dy / len,
      });
      return;
    }

    // Server-authoritative Launch Tap (ignores client-supplied quality!)
    if ((msg.type === 'launch_tap' || msg.type === 'launch_submit') && this.phase === 'launch' && !entry.launchSubmitted && this.launchMeta) {
      entry.launchSubmitted = true;
      const elapsed = Math.max(0, Date.now() - this.launchMeta.startAt);
      const needlePos = computeLaunchNeedlePos(elapsed);
      const graded = gradeLaunchPos(needlePos, this.launchMeta.greenCenter);
      const result = applyLaunchResult(entry.state, graded.quality);
      this.broadcast({
        type: 'launch_result',
        playerId,
        needlePos,
        result: { ...result, cls: graded.cls },
      });
      this._checkAllLaunched();
      return;
    }

    if (msg.type === 'ability_trigger' && this.phase === 'battle') {
      if (entry.state.alive && entry.state.charge >= 65 && entry.state.abilityCooldown <= 0) {
        const defenderEntry = [...this.players.values()].find(
          (e) => e.state.id !== playerId && e.state.alive
        );
        if (!defenderEntry) return;
        this._beginQte(entry, defenderEntry);
      }
      return;
    }

    // Server-authoritative QTE Tap (ignores client-supplied multiplier!)
    if ((msg.type === 'qte_tap' || msg.type === 'qte_submit') && this.phase === 'qte' && this.qte) {
      const now = Date.now();
      let side = null;
      if (playerId === this.qte.attackerId && !this.qte.attackerDone) side = 'attacker';
      else if (playerId === this.qte.defenderId && !this.qte.defenderDone) side = 'defender';
      if (!side) return;

      const beatElapsed = now - this.qte[`${side}BeatStartAt`];
      const scale = computeQteRingScale(beatElapsed);
      const graded = gradeQteScale(scale);
      this.qte[`${side}Score`] += graded.score;
      this.qte[`${side}Beat`] += 1;
      this.qte[`${side}BeatStartAt`] = now;

      this.broadcast({
        type: 'qte_beat',
        playerId,
        role: side === 'attacker' ? 'attack' : 'defense',
        beat: this.qte[`${side}Beat`],
        totalBeats: QTE_TOTAL_BEATS,
        score: graded.score,
        label: graded.label,
        cls: graded.cls,
        progressPct: Math.round((this.qte[`${side}Score`] / QTE_TOTAL_BEATS) * 100),
      });

      if (this.qte[`${side}Beat`] >= QTE_TOTAL_BEATS) {
        this.qte[`${side}Done`] = true;
      }
      if (this.qte.attackerDone && this.qte.defenderDone) {
        this._resolveQte();
      }
      return;
    }

    if (msg.type === 'clash_mash' && this.phase === 'clash' && this.clash) {
      const now = Date.now();
      if (now - entry.lastMashAt < CLASH_MASH_COOLDOWN_MS) return;
      entry.lastMashAt = now;
      if (playerId === this.clash.attackerId) {
        this.clash.balance = clamp(this.clash.balance + 0.055, 0, 1);
        this.clash.attackerTaps++;
      } else if (playerId === this.clash.defenderId) {
        this.clash.balance = clamp(this.clash.balance - 0.055, 0, 1);
        this.clash.defenderTaps++;
      }
      return;
    }

    if ((msg.type === 'rematch' || msg.type === 'request_rematch') && this.phase === 'match_end') {
      // Remove bots & forfeited seats, return connected humans to lobby for clean rematch
      for (const [pid, e] of [...this.players.entries()]) {
        if (e.state.isBot || e.forfeited || !e.connected) {
          this.players.delete(pid);
        } else {
          e.state.score = 0;
          e.ready = false;
          e.launchSubmitted = false;
        }
      }
      this.round = 1;
      this.clash = null;
      this.qte = null;
      this.lastResults = null;
      this.phase = 'lobby';
      if (!this.players.has(this.hostId)) this._promoteNextHost();
      this.broadcast({ type: 'rematch_lobby', room: this.getLobbyPayload() });
      this._broadcastLobby();
    }
  }

  _beginQte(atkEntry, defEntry) {
    this.phase = 'qte';
    atkEntry.state.charge = 0;
    atkEntry.state.abilityCooldown = 6.5;
    const now = Date.now();
    this.qte = {
      attackerId: atkEntry.state.id,
      defenderId: defEntry.state.id,
      attackerName: atkEntry.state.name,
      defenderName: defEntry.state.name,
      attackerBladeId: atkEntry.state.bladeId,
      defenderBladeId: defEntry.state.bladeId,
      abilityName: getBladeById(atkEntry.state.bladeId).abilityName,
      attackerDone: false,
      defenderDone: false,
      attackerBeat: 0,
      defenderBeat: 0,
      attackerScore: 0,
      defenderScore: 0,
      attackerBeatStartAt: now,
      defenderBeatStartAt: now,
      startAt: now,
      timer: ARENA_CONFIG.POWER_SMASH_DURATION_MS / 1000 + 0.8,
      botNextAtkBeatAt: now + 1350,
      botNextDefBeatAt: now + 1450,
    };
    this.broadcast(this._serializeQteStart());
  }

  _serializeQteStart() {
    return {
      type: 'qte_start',
      attackerId: this.qte.attackerId,
      defenderId: this.qte.defenderId,
      attackerName: this.qte.attackerName,
      defenderName: this.qte.defenderName,
      attackerBladeId: this.qte.attackerBladeId,
      defenderBladeId: this.qte.defenderBladeId,
      abilityName: this.qte.abilityName,
      durationMs: ARENA_CONFIG.POWER_SMASH_DURATION_MS,
      beatMs: QTE_BEAT_MS,
      totalBeats: QTE_TOTAL_BEATS,
    };
  }

  _fillWithBots() {
    // Clear any stale bots first
    for (const [pid, e] of [...this.players.entries()]) {
      if (e.state.isBot) this.players.delete(pid);
    }
    if (!this.fillBots) return;
    let idx = 0;
    while (this.players.size < this.maxPlayers) {
      const botId = `bot-${idx + 1}`;
      const usedBlades = new Set([...this.players.values()].map((e) => e.state.bladeId));
      const available = BLADES.filter((b) => !usedBlades.has(b.id));
      const pick = available[idx % available.length] || BLADES[idx % BLADES.length];
      const botState = createBladeState({
        id: botId,
        name: BOT_NAMES[idx % BOT_NAMES.length],
        bladeId: pick.id,
        isBot: true,
        spawnIndex: this.players.size,
        totalPlayers: this.maxPlayers,
      });
      this.players.set(botId, {
        state: botState,
        ws: null,
        token: null,
        ready: true,
        connected: true,
        forfeited: false,
        disconnectedAt: null,
        joinedAt: Date.now(),
        lastInputAt: 0,
        lastMashAt: 0,
        launchSubmitted: false,
        dashCooldown: 0,
      });
      idx++;
    }
  }

  startCountdown() {
    this._fillWithBots();
    this.round = 1;
    for (const e of this.players.values()) e.state.score = 0;
    this.phase = 'countdown';
    this.phaseTimer = COUNTDOWN_SECONDS;
    this.countdownLastInt = 4;
    this._broadcastLobby();
  }

  startMatch() {
    // Direct test/helper shortcut
    this._fillWithBots();
    this.round = 1;
    for (const e of this.players.values()) e.state.score = 0;
    this._beginRound();
  }

  _beginRound() {
    const entries = [...this.players.values()].filter((e) => !e.forfeited);
    const total = entries.length;
    entries.forEach((e, i) => {
      const keepScore = e.state.score;
      e.state = createBladeState({
        id: e.state.id,
        name: e.state.name,
        bladeId: e.state.bladeId,
        isBot: e.state.isBot,
        spawnIndex: i,
        totalPlayers: total,
      });
      e.state.score = keepScore;
      e.launchSubmitted = false;
      e.dashCooldown = 0;
    });
    this.phase = 'launch';
    const greenCenter = Number((0.22 + Math.random() * 0.56).toFixed(3));
    this.launchMeta = {
      startAt: Date.now(),
      greenCenter,
      durationMs: ARENA_CONFIG.LAUNCH_DURATION_MS,
    };
    this.phaseTimer = ARENA_CONFIG.LAUNCH_DURATION_MS / 1000 + 0.55;
    this.roundTimeLeft = ARENA_CONFIG.ROUND_TIME_SEC;
    this.clash = null;
    this.qte = null;
    this.broadcast({
      type: 'round_launch',
      round: this.round,
      durationMs: this.launchMeta.durationMs,
      greenCenter,
      elapsedMs: 0,
      roster: this._serializeRoster(),
    });
  }

  _checkAllLaunched() {
    for (const e of this.players.values()) {
      if (!e.state.isBot && !e.forfeited && !e.launchSubmitted) return;
    }
    if (this.phase === 'launch') {
      this._enterBattle();
    }
  }

  _enterBattle() {
    for (const e of this.players.values()) {
      if (!e.launchSubmitted && !e.forfeited) {
        applyLaunchResult(e.state, e.state.isBot ? 0.52 + Math.random() * 0.4 : 0.25);
        e.launchSubmitted = true;
      }
    }
    this.launchMeta = null;
    this.phase = 'battle';
    this.broadcast({ type: 'battle_start', round: this.round });
    this._broadcastState();
  }

  _serializeRoster() {
    return [...this.players.values()].map((e, idx) => ({
      id: e.state.id,
      name: e.state.name,
      bladeId: e.state.bladeId,
      isBot: e.state.isBot,
      ready: Boolean(e.ready),
      connected: Boolean(e.connected),
      forfeited: Boolean(e.forfeited),
      slot: idx,
      score: e.state.score,
    }));
  }

  getLobbyPayload() {
    const check = this.canStartMatch();
    return {
      code: this.code,
      mode: this.mode,
      arenaId: this.arenaId,
      fillBots: this.fillBots,
      hostId: this.hostId,
      phase: this.phase,
      maxPlayers: this.maxPlayers,
      canStart: check.ok,
      startBlockedReason: check.ok ? '' : check.reason,
      roster: this._serializeRoster(),
    };
  }

  _broadcastLobby() {
    this.broadcast({
      type: 'lobby_update',
      ...this.getLobbyPayload(),
    });
  }

  _broadcastState(events = []) {
    const players = [...this.players.values()].map((e, idx) => ({
      id: e.state.id,
      name: e.state.name,
      bladeId: e.state.bladeId,
      isBot: e.state.isBot,
      slot: idx,
      x: Math.round(e.state.x * 10) / 10,
      y: Math.round(e.state.y * 10) / 10,
      vx: Math.round(e.state.vx * 10) / 10,
      vy: Math.round(e.state.vy * 10) / 10,
      rpm: Math.round(e.state.rpm),
      integrity: Math.round(e.state.integrity),
      charge: Math.round(e.state.charge),
      angle: Math.round(e.state.angle * 100) / 100,
      wobble: Math.round(e.state.wobble * 100) / 100,
      alive: e.state.alive,
      score: e.state.score,
      abilityActive: e.state.abilityTimer > 0,
      defenseActive: e.state.defenseBuffTimer > 0,
      hitFlash: e.state.hitFlash > 0,
    }));
    this.broadcast({
      type: 'state',
      phase: this.phase,
      round: this.round,
      arenaId: this.arenaId,
      timeLeft: Math.max(0, Math.ceil(this.roundTimeLeft)),
      players,
      clash: this.clash,
      qte: this.qte
        ? {
            attackerId: this.qte.attackerId,
            defenderId: this.qte.defenderId,
            attackerName: this.qte.attackerName,
            defenderName: this.qte.defenderName,
          }
        : null,
      events,
    });
  }

  startLoop() {
    if (this._loop) return;
    this._lastTick = Date.now();
    this._loop = setInterval(() => this._tick(), Math.round(1000 / ARENA_CONFIG.TICK_HZ));
  }

  stopLoop() {
    if (this._loop) {
      clearInterval(this._loop);
      this._loop = null;
    }
  }

  _tick() {
    const now = Date.now();
    const dt = Math.min(0.05, (now - this._lastTick) / 1000);
    this._lastTick = now;

    // Expire disconnected players past reconnect grace window mid-match
    if (this.phase !== 'lobby' && this.phase !== 'match_end') {
      for (const e of [...this.players.values()]) {
        if (!e.state.isBot && !e.connected && !e.forfeited && e.disconnectedAt && now - e.disconnectedAt >= this.reconnectGraceMs) {
          this.removePlayer(e.state.id, { explicit: false });
          if (this.phase === 'match_end') return;
        }
      }
    }

    if (this.phase === 'countdown') {
      this.phaseTimer -= dt;
      const sec = Math.max(0, Math.ceil(this.phaseTimer));
      if (sec !== this.countdownLastInt && sec >= 1) {
        this.countdownLastInt = sec;
        this.broadcast({ type: 'countdown', value: sec });
      }
      if (this.phaseTimer <= 0) {
        this._beginRound();
      }
      return;
    }

    if (this.phase === 'launch') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this._enterBattle();
      }
      return;
    }

    if (this.phase === 'qte' && this.qte) {
      this.qte.timer -= dt;
      const atkEntry = this.players.get(this.qte.attackerId);
      const defEntry = this.players.get(this.qte.defenderId);

      // Timeout overdue beats cleanly for humans & auto-play beats for bots
      if (!this.qte.attackerDone) {
        if (atkEntry?.state.isBot && now >= this.qte.botNextAtkBeatAt) {
          this.qte.attackerScore += Math.random() > 0.4 ? 0.68 : 1.0;
          this.qte.attackerBeat++;
          this.qte.botNextAtkBeatAt = now + 1100;
          if (this.qte.attackerBeat >= QTE_TOTAL_BEATS) this.qte.attackerDone = true;
        } else if (!atkEntry?.state.isBot && now - this.qte.attackerBeatStartAt >= QTE_BEAT_MS) {
          this.qte.attackerScore += 0.15;
          this.qte.attackerBeat++;
          this.qte.attackerBeatStartAt = now;
          if (this.qte.attackerBeat >= QTE_TOTAL_BEATS) this.qte.attackerDone = true;
        }
      }

      if (!this.qte.defenderDone) {
        if (defEntry?.state.isBot && now >= this.qte.botNextDefBeatAt) {
          this.qte.defenderScore += Math.random() > 0.4 ? 0.68 : 1.0;
          this.qte.defenderBeat++;
          this.qte.botNextDefBeatAt = now + 1150;
          if (this.qte.defenderBeat >= QTE_TOTAL_BEATS) this.qte.defenderDone = true;
        } else if (!defEntry?.state.isBot && now - this.qte.defenderBeatStartAt >= QTE_BEAT_MS) {
          this.qte.defenderScore += 0.15;
          this.qte.defenderBeat++;
          this.qte.defenderBeatStartAt = now;
          if (this.qte.defenderBeat >= QTE_TOTAL_BEATS) this.qte.defenderDone = true;
        }
      }

      if ((this.qte.attackerDone && this.qte.defenderDone) || this.qte.timer <= 0) {
        this._resolveQte();
      }
      return;
    }

    if (this.phase === 'clash' && this.clash) {
      this.clash.timer -= dt;
      const attacker = this.players.get(this.clash.attackerId)?.state;
      const defender = this.players.get(this.clash.defenderId)?.state;
      if (attacker?.isBot && Math.random() < dt * 7.5) {
        this.clash.balance = clamp(this.clash.balance + 0.048, 0, 1);
        this.clash.attackerTaps++;
      }
      if (defender?.isBot && Math.random() < dt * 7.5) {
        this.clash.balance = clamp(this.clash.balance - 0.048, 0, 1);
        this.clash.defenderTaps++;
      }
      this._broadcastState();
      if (this.clash.timer <= 0) {
        const attackerWon = this.clash.balance >= 0.5;
        const winner = attackerWon ? attacker : defender;
        const loser = attackerWon ? defender : attacker;
        if (winner && loser) {
          const dx = loser.x - winner.x || 1;
          const dy = loser.y - winner.y || 0;
          const d = Math.hypot(dx, dy) || 1;
          loser.vx = (dx / d) * 480;
          loser.vy = (dy / d) * 480;
          loser.rpm = Math.max(0, loser.rpm - 480);
          loser.integrity = Math.max(0, loser.integrity - 28);
          loser.lastHitBy = winner.id;
          if (loser.integrity <= 0) {
            loser.alive = false;
            loser.bursted = true;
            loser.rpm = 0;
          }
        }
        this.broadcast({
          type: 'clash_resolved',
          winnerId: winner?.id,
          loserId: loser?.id,
          attackerWon,
        });
        this.clash = null;
        this.phase = 'battle';
      }
      return;
    }

    if (this.phase === 'round_end') {
      this.phaseTimer -= dt;
      if (this.phaseTimer <= 0) {
        this.round++;
        this._beginRound();
      }
      return;
    }

    if (this.phase !== 'battle') return;

    this.roundTimeLeft -= dt;

    // Input expiry for stale disconnected clients + dash cooldown tick
    for (const e of this.players.values()) {
      if (e.dashCooldown > 0) e.dashCooldown = Math.max(0, e.dashCooldown - dt);
      if (!e.state.isBot && e.lastInputAt > 0 && now - e.lastInputAt > INPUT_STALE_MS) {
        e.state.inputX = 0;
        e.state.inputY = 0;
      }
    }

    // Simple AI steering
    const allStates = [...this.players.values()].map((e) => e.state);
    for (const s of allStates) {
      if (!s.isBot || !s.alive) continue;
      let target = null;
      let bestDist = Infinity;
      for (const other of allStates) {
        if (other.id === s.id || !other.alive) continue;
        const d = Math.hypot(other.x - s.x, other.y - s.y);
        if (d < bestDist) {
          bestDist = d;
          target = other;
        }
      }
      if (target) {
        const dx = target.x - s.x;
        const dy = target.y - s.y;
        const d = Math.hypot(dx, dy) || 1;
        const fromCenter = Math.hypot(s.x, s.y);
        if (fromCenter > ARENA_CONFIG.RADIUS * 0.78) {
          s.inputX = -s.x / fromCenter;
          s.inputY = -s.y / fromCenter;
        } else {
          s.inputX = dx / d;
          s.inputY = dy / d;
        }
        if (s.charge >= 88 && s.abilityCooldown <= 0 && bestDist < 220) {
          const defenderEntry = [...this.players.values()].find(
            (e) => e.state.id !== s.id && e.state.alive
          );
          if (defenderEntry) {
            this._beginQte(this.players.get(s.id), defenderEntry);
            return;
          }
        }
      }
    }

    const events = stepBladePhysics(allStates, dt);

    const clashEvt = events.find((e) => e.type === 'clash_trigger');
    if (clashEvt) {
      const atk = this.players.get(clashEvt.attackerId)?.state;
      const def = this.players.get(clashEvt.defenderId)?.state;
      this.phase = 'clash';
      this.clash = {
        attackerId: clashEvt.attackerId,
        defenderId: clashEvt.defenderId,
        attackerName: atk?.name || 'ATK',
        defenderName: def?.name || 'DEF',
        balance: 0.5,
        timer: ARENA_CONFIG.CLASH_DURATION_MS / 1000,
        attackerTaps: 0,
        defenderTaps: 0,
      };
      this.broadcast({ type: 'clash_start', clash: this.clash });
      return;
    }

    this._snapshotCounter++;
    if (events.length > 0 || this._snapshotCounter % 2 === 0) {
      this._broadcastState(events);
    }

    const alive = allStates.filter((s) => s.alive);
    if (alive.length <= 1 || this.roundTimeLeft <= 0) {
      this._finishRound(events, alive);
    }
  }

  _resolveQte() {
    if (!this.qte) return;
    const { attackerId, defenderId, attackerScore, defenderScore } = this.qte;
    const atkRatio = clamp(attackerScore / QTE_TOTAL_BEATS, 0, 1);
    const defRatio = clamp(defenderScore / QTE_TOTAL_BEATS, 0, 1);
    const attackMult = Number((1.05 + atkRatio * 1.15).toFixed(2));
    const defenseMult = Number((1.05 + defRatio * 1.15).toFixed(2));

    const atk = this.players.get(attackerId)?.state;
    const def = this.players.get(defenderId)?.state;

    const rawDamage = attackMult >= 1.98
      ? ARENA_CONFIG.POWER_MOVE_RPM_DAMAGE
      : Math.round(((attackMult - 1.0) / 1.2) * ARENA_CONFIG.POWER_MOVE_RPM_DAMAGE);
    const mitigation = clamp((defenseMult - 1.0) / 1.2, 0, 0.72);
    const rpmDamage = Math.max(120, Math.round(rawDamage * (1 - mitigation)));

    if (atk) {
      atk.abilityTimer = 3.5;
      atk.attackBuffTimer = 3.5;
      atk.attackMult = attackMult;
    }
    if (def) {
      def.defenseBuffTimer = 3.5;
      def.defenseMult = defenseMult;
      def.rpm = Math.max(0, def.rpm - rpmDamage);
      if (def.rpm <= 0) def.alive = false;
      if (def.bladeId === 'reaper-scythe' && defenseMult >= 1.7 && atk) {
        atk.rpm = Math.max(0, atk.rpm - Math.round(rpmDamage * 0.35));
      }
    }
    this.broadcast({
      type: 'qte_resolved',
      attackerId,
      defenderId,
      attackMult,
      defenseMult,
      rpmDamage,
    });
    this.qte = null;
    this.phase = 'battle';
    this._broadcastState();
  }

  _emitMatchEnd(winner, finishType, points) {
    const payload = {
      type: 'match_end',
      round: this.round,
      winnerId: winner?.id,
      winnerName: winner?.name || 'DRAW',
      finishType,
      points,
      roster: this._serializeRoster(),
    };
    this.lastResults = payload;
    this.phase = 'match_end';
    this.broadcast(payload);
  }

  _finishRound(events, alive) {
    let winner = alive[0] || null;
    if (!winner) {
      winner = [...this.players.values()]
        .map((e) => e.state)
        .sort((a, b) => b.rpm - a.rpm)[0];
    }
    const burst = events.some((e) => e.type === 'burst');
    const ringOut = events.some((e) => e.type === 'ring_out');
    const finishType = burst ? 'BURST FINISH' : ringOut ? 'RING-OUT FINISH' : 'SURVIVOR FINISH';
    const points = burst || ringOut ? 2 : 1;

    if (winner) winner.score += points;

    const topScorer = [...this.players.values()]
      .map((e) => e.state)
      .sort((a, b) => b.score - a.score)[0];

    const matchOver =
      (topScorer && topScorer.score >= ARENA_CONFIG.POINTS_TO_WIN) ||
      this.round >= ARENA_CONFIG.MAX_ROUNDS;

    if (matchOver) {
      this._emitMatchEnd(winner, finishType, points);
    } else {
      this.broadcast({
        type: 'round_end',
        round: this.round,
        winnerId: winner?.id,
        winnerName: winner?.name || 'DRAW',
        finishType,
        points,
        roster: this._serializeRoster(),
      });
      this.phase = 'round_end';
      this.phaseTimer = 2.8;
    }
  }
}
