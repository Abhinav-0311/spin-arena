// WebSocket client with configurable WSS backend, cold-start wake recovery,
// opaque reconnect tokens, and RTT ping loop (matching Moto's $0 release architecture).

const TOKEN_STORAGE_KEY = 'spin_arena_online_session_v1';

export function resolveBackendConfig() {
  const cfg = (typeof window !== 'undefined' && window.SPIN_ARENA_NET) || {};
  const isLocalHost =
    typeof location !== 'undefined' &&
    (location.hostname === 'localhost' || location.hostname === '127.0.0.1');

  const rawApi = String(cfg.apiBase || '').trim().replace(/\/+$/, '');
  const rawWs = String(cfg.wsUrl || '').trim().replace(/\/+$/, '');

  if (rawWs) {
    const api = rawApi || rawWs.replace(/^wss:/i, 'https:').replace(/^ws:/i, 'http:');
    return { configured: true, apiBase: api, wsUrl: rawWs };
  }
  if (rawApi) {
    const ws = rawApi.replace(/^https:/i, 'wss:').replace(/^http:/i, 'ws:');
    return { configured: true, apiBase: rawApi, wsUrl: ws };
  }
  if (isLocalHost) {
    const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
    return {
      configured: true,
      apiBase: location.origin,
      wsUrl: `${proto}//${location.host}`,
    };
  }
  return { configured: false, apiBase: '', wsUrl: '' };
}

export function saveOnlineSession(code, token, playerId) {
  try {
    sessionStorage.setItem(
      TOKEN_STORAGE_KEY,
      JSON.stringify({ code, token, playerId, savedAt: Date.now() })
    );
  } catch {}
}

export function loadOnlineSession() {
  try {
    const raw = sessionStorage.getItem(TOKEN_STORAGE_KEY);
    if (!raw) return null;
    const data = JSON.parse(raw);
    if (!data?.code || !data?.token) return null;
    if (Date.now() - (data.savedAt || 0) > 15 * 60 * 1000) return null;
    return data;
  } catch {
    return null;
  }
}

export function clearOnlineSession() {
  try {
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {}
}

export class NetClient {
  constructor(onMessage, onStatus) {
    this.onMessage = onMessage;
    this.onStatus = onStatus;
    this.config = resolveBackendConfig();
    this.ws = null;
    this.connected = false;
    this.playerId = null;
    this.token = null;
    this.roomCode = null;
    this.rttMs = null;
    this.status = 'idle'; // idle | waking | connecting | online | reconnecting | offline | unavailable
    this.manualClose = false;
    this.reconnectAttempts = 0;
    this.reconnectTimer = null;
    this.pingTimer = null;
  }

  _setStatus(status, detail = '') {
    this.status = status;
    this.connected = status === 'online';
    this.onStatus?.(this.connected, { status, detail, rttMs: this.rttMs });
  }

  connect() {
    return this.wakeAndConnect({ maxAttempts: 2, retryDelayMs: 1200 });
  }

  async wakeAndConnect({ maxAttempts = 10, retryDelayMs = 2500 } = {}) {
    this.config = resolveBackendConfig();
    if (!this.config.configured) {
      this._setStatus('unavailable', 'Online server URL is not configured for this build.');
      return false;
    }
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this._setStatus('online', '');
      return true;
    }

    this.manualClose = false;
    let awake = false;
    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      if (this.manualClose) return false;
      this._setStatus(
        attempt === 1 ? 'connecting' : 'waking',
        attempt === 1 ? 'Connecting to server...' : `Waking server (${attempt}/${maxAttempts})...`
      );
      try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 8000);
        const res = await fetch(`${this.config.apiBase}/api/health`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
        clearTimeout(tid);
        if (res.ok) {
          awake = true;
          break;
        }
      } catch {
        // Render Free instance may still be waking from sleep
      }
      if (attempt < maxAttempts) {
        await new Promise((r) => setTimeout(r, retryDelayMs));
      }
    }

    if (!awake) {
      this._setStatus('offline', 'Could not reach the online server. Play vs AI is ready.');
      return false;
    }
    return this._openSocket();
  }

  _openSocket() {
    return new Promise((resolve) => {
      if (this.ws) {
        try {
          this.ws.close();
        } catch {}
        this.ws = null;
      }
      this._setStatus(
        this.reconnectAttempts > 0 ? 'reconnecting' : 'connecting',
        this.reconnectAttempts > 0 ? `Reconnecting (${this.reconnectAttempts}/6)...` : 'Opening live socket...'
      );

      let settled = false;
      const finish = (ok) => {
        if (!settled) {
          settled = true;
          resolve(ok);
        }
      };

      let ws;
      try {
        ws = new WebSocket(this.config.wsUrl);
      } catch {
        this._setStatus('offline', 'Unable to open WebSocket connection.');
        finish(false);
        return;
      }
      this.ws = ws;

      const openTimeout = setTimeout(() => {
        if (!settled) {
          try {
            ws.close();
          } catch {}
          this._setStatus('offline', 'Connection timed out.');
          finish(false);
        }
      }, 9000);

      ws.addEventListener('open', () => {
        clearTimeout(openTimeout);
        if (this.manualClose) {
          ws.close();
          finish(false);
          return;
        }
        this.reconnectAttempts = 0;
        this._setStatus('online', '');
        this._startPingLoop();
        if (this.roomCode && this.token) {
          this.send({ type: 'reconnect_room', code: this.roomCode, token: this.token });
        }
        finish(true);
      });

      ws.addEventListener('message', (ev) => {
        let msg;
        try {
          msg = JSON.parse(ev.data);
        } catch {
          return;
        }
        if (msg.type === 'welcome' && !this.roomCode) {
          this.playerId = msg.playerId;
        } else if (msg.type === 'pong') {
          this.rttMs = Math.max(1, Math.round(performance.now() - Number(msg.t || 0)));
          this.onStatus?.(true, { status: 'online', detail: '', rttMs: this.rttMs });
          return;
        } else if (msg.type === 'room_joined') {
          this.playerId = msg.playerId;
          this.token = msg.token;
          this.roomCode = msg.room?.code || this.roomCode;
          if (this.roomCode && this.token) {
            saveOnlineSession(this.roomCode, this.token, this.playerId);
          }
        } else if (msg.type === 'left_room') {
          this.roomCode = null;
          this.token = null;
          clearOnlineSession();
        }
        this.onMessage(msg);
      });

      ws.addEventListener('close', () => {
        clearTimeout(openTimeout);
        this._stopPingLoop();
        if (this.ws === ws) this.ws = null;
        if (this.manualClose) {
          this._setStatus('idle', '');
          finish(false);
          return;
        }
        if (this.roomCode && this.token && this.reconnectAttempts < 6) {
          this.reconnectAttempts += 1;
          this._setStatus('reconnecting', `Reconnecting (${this.reconnectAttempts}/6)...`);
          this.reconnectTimer = setTimeout(() => {
            if (!this.manualClose && !this.connected) this._openSocket();
          }, 1500);
        } else {
          this._setStatus('offline', 'Disconnected from server.');
        }
        finish(false);
      });

      ws.addEventListener('error', () => {
        clearTimeout(openTimeout);
        if (!settled) finish(false);
      });
    });
  }

  _startPingLoop() {
    this._stopPingLoop();
    const sendPing = () => {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.send({ type: 'ping', t: performance.now() });
      }
    };
    sendPing();
    this.pingTimer = setInterval(sendPing, 3500);
  }

  _stopPingLoop() {
    if (this.pingTimer) {
      clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  send(obj) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(obj));
      return true;
    }
    return false;
  }

  reconnectStored() {
    const saved = loadOnlineSession();
    if (!saved) return false;
    this.roomCode = saved.code;
    this.token = saved.token;
    this.playerId = saved.playerId;
    return this.send({ type: 'reconnect_room', code: saved.code, token: saved.token });
  }

  leaveRoom() {
    clearOnlineSession();
    this.send({ type: 'leave_room' });
    this.roomCode = null;
    this.token = null;
  }

  forfeitMatch() {
    clearOnlineSession();
    this.send({ type: 'forfeit' });
    this.roomCode = null;
    this.token = null;
  }

  disconnect() {
    this.manualClose = true;
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    this._stopPingLoop();
    if (this.ws) {
      try {
        this.ws.close();
      } catch {}
      this.ws = null;
    }
    this._setStatus('idle', '');
  }
}
