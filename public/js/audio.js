// Real-Recording Web Audio SoundEngine for Spin Arena
// Uses 100% real recorded Foley MP3 stems (public/assets/audio/*.mp3) — see ATTRIBUTIONS.md.

const SFX_FILES = {
  clang1: '/assets/audio/clang_1.mp3',
  clang2: '/assets/audio/clang_2.mp3',
  clang3: '/assets/audio/clang_3.mp3',
  clangHeavy: '/assets/audio/clang_heavy.mp3',
  parryRing: '/assets/audio/parry_ring.mp3',
  metalClatter: '/assets/audio/metal_clatter.mp3',
  uiTick: '/assets/audio/ui_tick.mp3',
  burst1: '/assets/audio/burst_1.mp3',
  burst2: '/assets/audio/burst_2.mp3',
  dashWhoosh: '/assets/audio/dash_whoosh.mp3',
  spinHum: '/assets/audio/spin_hum.mp3',
  ambience: '/assets/audio/ambience.mp3',
  scrape: '/assets/audio/scrape.mp3',
};

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.buffers = new Map();
    this._loadingPromise = null;
    this._spinSrc = null;
    this._spinGain = null;
    this._ambSrc = null;
    this._ambGain = null;
    this._lastClangAt = 0;
    this._lastScrapeAt = 0;
    this._clangIdx = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.muted ? 0 : 0.78;
      this.master.connect(this.ctx.destination);
      this._preloadAll();
    } else if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  _preloadAll() {
    if (this._loadingPromise || !this.ctx) return this._loadingPromise;
    const entries = Object.entries(SFX_FILES);
    this._loadingPromise = Promise.all(
      entries.map(async ([key, url]) => {
        try {
          const res = await fetch(url);
          if (!res.ok) return;
          const arr = await res.arrayBuffer();
          const buf = await this.ctx.decodeAudioData(arr);
          this.buffers.set(key, buf);
        } catch {
          // Non-fatal: missing audio file simply skips playback
        }
      })
    ).then(() => {
      this._startLoops();
    });
    return this._loadingPromise;
  }

  _startLoops() {
    if (!this.ctx || !this.master) return;
    if (!this._spinSrc && this.buffers.has('spinHum')) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.get('spinHum');
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 780;
      src.connect(lp);
      lp.connect(g);
      g.connect(this.master);
      src.start();
      this._spinSrc = src;
      this._spinGain = g;
    }
    if (!this._ambSrc && this.buffers.has('ambience')) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.buffers.get('ambience');
      src.loop = true;
      const g = this.ctx.createGain();
      g.gain.value = 0;
      src.connect(g);
      g.connect(this.master);
      src.start();
      this._ambSrc = src;
      this._ambGain = g;
    }
  }

  _play(key, { gain = 0.7, rate = 1.0, filterFreq = 0, filterType = 'lowpass' } = {}) {
    if (!this.ctx || this.muted) return false;
    const buf = this.buffers.get(key);
    if (!buf) return false;
    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = Math.max(0.4, Math.min(2.2, rate));

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(gain, now);

    if (filterFreq > 0) {
      const f = this.ctx.createBiquadFilter();
      f.type = filterType;
      f.frequency.value = filterFreq;
      src.connect(f);
      f.connect(g);
    } else {
      src.connect(g);
    }
    g.connect(this.master);
    src.start(now);
    return true;
  }

  setMuted(muted) {
    this.muted = Boolean(muted);
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(this.muted ? 0 : 0.78, this.ctx.currentTime, 0.04);
    }
    if (this.muted) this.stopMatchAudio();
  }

  stopMatchAudio() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this._spinGain) this._spinGain.gain.setTargetAtTime(0, now, 0.08);
    if (this._ambGain) this._ambGain.gain.setTargetAtTime(0, now, 0.12);
  }

  setAmbienceActive(active) {
    if (!this.ctx || !this._ambGain) return;
    const target = active && !this.muted ? 0.055 : 0;
    this._ambGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.18);
  }

  updateSpinHum(rpm, active) {
    if (!this.ctx || !this._spinGain || !this._spinSrc) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted || rpm <= 120) {
      this._spinGain.gain.setTargetAtTime(0, now, 0.09);
      return;
    }
    const rNorm = Math.min(1.25, rpm / 2800);
    const rate = 0.65 + rNorm * 0.72;
    const vol = Math.min(0.085, 0.018 + rNorm * 0.055);
    this._spinSrc.playbackRate.setTargetAtTime(rate, now, 0.08);
    this._spinGain.gain.setTargetAtTime(vol, now, 0.09);
  }

  playClang(intensity = 0.7, pitchMult = 1.0) {
    if (!this.ctx || this.muted) return;
    const nowMs = performance.now();
    if (nowMs - this._lastClangAt < 55) return;
    this._lastClangAt = nowMs;

    const keys = ['clang1', 'clang2', 'clang3'];
    const pick = keys[this._clangIdx % keys.length];
    this._clangIdx++;

    const jitter = 0.94 + Math.random() * 0.12;
    const vol = Math.min(0.95, 0.34 + intensity * 0.56);
    this._play(pick, { gain: vol, rate: pitchMult * jitter });

    if (intensity >= 0.72) {
      // Layer real resonant heavy metallic ring + subtle grit clatter!
      this._play('clangHeavy', { gain: vol * 0.62, rate: (0.9 + Math.random() * 0.16) * pitchMult });
      this._play('scrape', { gain: vol * 0.28, rate: 1.05 * jitter });
    }
  }

  playAnticipationCharge() {
    this._play('dashWhoosh', { gain: 0.24, rate: 0.72, filterFreq: 950, filterType: 'bandpass' });
  }

  playDash() {
    this._play('dashWhoosh', { gain: 0.62, rate: 1.18 + Math.random() * 0.18 });
    this._play('scrape', { gain: 0.22, rate: 1.25 });
  }

  playRipcord(quality = 0.7) {
    const rate = quality >= 0.9 ? 1.32 : quality >= 0.5 ? 1.08 : 0.88;
    this._play('dashWhoosh', { gain: 0.55, rate });
    this._play(quality >= 0.9 ? 'parryRing' : 'metalClatter', { gain: 0.42, rate: quality >= 0.9 ? 1.15 : 0.95 });
  }

  playBurst() {
    this._play('burst1', { gain: 0.78, rate: 0.94 + Math.random() * 0.14 });
    this._play('clangHeavy', { gain: 0.72, rate: 0.85 });
    this._play('metalClatter', { gain: 0.52, rate: 1.05 });
  }

  playParry(success = true) {
    if (success) {
      this._play('parryRing', { gain: 0.68, rate: 1.12 });
      this._play('clang1', { gain: 0.45, rate: 1.2 });
    } else {
      this._play('metalClatter', { gain: 0.34, rate: 0.72, filterFreq: 1400 });
    }
  }

  playComboHit(step = 1) {
    const pitch = 0.92 + Math.min(4, step) * 0.09;
    this.playClang(0.88, pitch);
    this._play('parryRing', { gain: 0.32, rate: pitch });
  }

  playTick() {
    this._play('uiTick', { gain: 0.38, rate: 1.05 + Math.random() * 0.1 });
  }

  playCountdown(sec) {
    const rate = sec <= 0 ? 1.32 : 0.92 + (3 - Math.min(3, sec)) * 0.08;
    this._play(sec <= 0 ? 'parryRing' : 'uiTick', { gain: sec <= 0 ? 0.58 : 0.42, rate });
  }

  playChime(freq = 660, dur = 0.2, vol = 0.4) {
    this._play('parryRing', { gain: Math.min(0.65, vol * 4.5), rate: Math.max(0.65, Math.min(1.5, freq / 580)) });
  }

  playVictory() {
    this._play('parryRing', { gain: 0.55, rate: 1.0 });
    setTimeout(() => this._play('parryRing', { gain: 0.55, rate: 1.25 }), 150);
    setTimeout(() => this._play('burst2', { gain: 0.48, rate: 1.15 }), 260);
  }

  playDefeat() {
    this._play('metalClatter', { gain: 0.52, rate: 0.72 });
    setTimeout(() => this._play('burst2', { gain: 0.4, rate: 0.65 }), 140);
  }

  playRimScrape() {
    const nowMs = performance.now();
    if (nowMs - this._lastScrapeAt < 180) return;
    this._lastScrapeAt = nowMs;
    this._play('scrape', { gain: 0.2, rate: 0.95 + Math.random() * 0.25 });
  }
}
