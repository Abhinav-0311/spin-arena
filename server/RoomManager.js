import crypto from 'node:crypto';
import { GameRoom } from './GameRoom.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function normalizeRoomCode(code) {
  return String(code || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 5);
}

export class RoomManager {
  constructor({ maxRooms = 40, idleMs = 900000, reconnectGraceMs = 15000 } = {}) {
    this.maxRooms = maxRooms;
    this.idleMs = idleMs;
    this.reconnectGraceMs = reconnectGraceMs;
    this.rooms = new Map();
    this._cleanupTimer = null;
  }

  startCleanup() {
    if (this._cleanupTimer) return;
    this._cleanupTimer = setInterval(() => this.cleanupIdleRooms(), 30000);
    this._cleanupTimer.unref?.();
  }

  stopCleanup() {
    if (this._cleanupTimer) {
      clearInterval(this._cleanupTimer);
      this._cleanupTimer = null;
    }
    for (const room of this.rooms.values()) {
      room.stopLoop();
    }
  }

  _generateCode() {
    for (let attempt = 0; attempt < 30; attempt++) {
      let code = '';
      for (let i = 0; i < 5; i++) {
        code += CODE_ALPHABET[crypto.randomInt(0, CODE_ALPHABET.length)];
      }
      if (!this.rooms.has(code)) return code;
    }
    return `S${Date.now().toString(36).slice(-4).toUpperCase()}`;
  }

  createRoom({ hostId, mode = '1v1', arenaId = 'sanctuary', fillBots = false, isPublic = false } = {}) {
    if (this.rooms.size >= this.maxRooms) {
      this.cleanupIdleRooms();
      if (this.rooms.size >= this.maxRooms) return null;
    }
    const code = this._generateCode();
    const room = new GameRoom({
      code,
      hostId,
      mode,
      arenaId,
      fillBots,
      isPublic,
      reconnectGraceMs: this.reconnectGraceMs,
    });
    room.startLoop();
    this.rooms.set(code, room);
    return room;
  }

  getRoom(code) {
    const clean = normalizeRoomCode(code);
    if (!clean) return null;
    return this.rooms.get(clean) || null;
  }

  listPublicRooms() {
    const out = [];
    for (const room of this.rooms.values()) {
      if (room.isPublic && room.phase === 'lobby' && room.totalHumanSlots() < room.maxPlayers) {
        out.push(room.getPublicInfo());
      }
    }
    return out;
  }

  removePlayerFromRoom(code, playerId, { explicit = true } = {}) {
    const room = this.getRoom(code);
    if (!room) return;
    if (explicit) room.removePlayer(playerId, { explicit: true });
    else room.disconnectPlayer(playerId);

    if (room.humanCount() === 0 && !room.hasActiveGrace()) {
      room.stopLoop();
      this.rooms.delete(room.code);
    }
  }

  cleanupIdleRooms() {
    const now = Date.now();
    for (const [code, room] of this.rooms.entries()) {
      const noHumans = room.humanCount() === 0 && !room.hasActiveGrace();
      const stale = now - room.lastActivityAt > this.idleMs;
      if (noHumans || stale) {
        room.stopLoop();
        this.rooms.delete(code);
      }
    }
  }
}
