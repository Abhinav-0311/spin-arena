// Refined Zero-Asset Procedural Web Audio SoundEngine for BEYBLADE
// Warm, crisp, non-fatiguing arcade foley (no harsh sawtooth buzz or shrill square waves)

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.humOsc = null;
    this.humGain = null;
    this.ambGain = null;
    this.noiseBuffer = null;
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    this.ctx = new AudioCtx();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.65;
    this.master.connect(this.ctx.destination);

    this._createNoiseBuffer();
    this._setupHum();
    this._setupAmbience();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.ctx && this.master) {
      this.master.gain.setTargetAtTime(muted ? 0 : 0.65, this.ctx.currentTime, 0.04);
    }
    if (muted) this.stopMatchAudio();
  }

  stopMatchAudio() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    if (this.humGain) this.humGain.gain.setTargetAtTime(0, now, 0.08);
    if (this.ambGain) this.ambGain.gain.setTargetAtTime(0, now, 0.12);
  }

  setAmbienceActive(active) {
    if (!this.ctx || !this.ambGain) return;
    const target = active && !this.muted ? 0.011 : 0; // Very soft, warm whisper
    this.ambGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.16);
  }

  _createNoiseBuffer() {
    if (!this.ctx) return;
    const len = this.ctx.sampleRate * 2;
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      data[i] = (last + 0.03 * white) / 1.03;
      last = data[i];
      data[i] *= 2.2;
    }
    this.noiseBuffer = buf;
  }

  _setupHum() {
    if (!this.ctx || this.humOsc) return;
    // Soft triangle wave through lowpass instead of harsh sawtooth buzz
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 82;
    filter.type = 'lowpass';
    filter.frequency.value = 210;
    gain.gain.value = 0;
    osc.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    osc.start();
    this.humOsc = osc;
    this.humGain = gain;
  }

  _setupAmbience() {
    if (!this.ctx || !this.noiseBuffer || this.ambGain) return;
    const src = this.ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;

    const gain = this.ctx.createGain();
    gain.gain.value = 0; // Starts silent until active match

    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.master);
    src.start();
    this.ambGain = gain;
  }

  updateSpinHum(rpm, active) {
    if (!this.ctx || !this.humGain || !this.humOsc) return;
    const now = this.ctx.currentTime;
    if (!active || this.muted || rpm <= 100) {
      this.humGain.gain.setTargetAtTime(0, now, 0.08);
      return;
    }
    const freq = 62 + (rpm / 3500) * 110;
    const vol = Math.min(0.024, 0.006 + (rpm / 3500) * 0.018); // Gentle subtle hum
    this.humOsc.frequency.setTargetAtTime(freq, now, 0.08);
    this.humGain.gain.setTargetAtTime(vol, now, 0.09);
  }

  playClang(intensity = 0.7, pitchMult = 1.0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = Math.min(2600, 1750 + intensity * 650);

    const gain = this.ctx.createGain();
    const base = (510 + Math.random() * 190) * pitchMult;
    const vol = Math.min(0.17, 0.048 + intensity * 0.115);

    // Layer 1: Warm metallic crack / bell harmonics (triangle + sine only)
    [1, 1.49, 2.38].forEach((ratio, idx) => {
      const osc = this.ctx.createOscillator();
      osc.type = idx === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(base * ratio, now);
      osc.frequency.exponentialRampToValueAtTime(base * ratio * 0.78, now + 0.15);
      const subGain = this.ctx.createGain();
      subGain.gain.value = idx === 0 ? 0.54 : idx === 1 ? 0.26 : 0.14;
      osc.connect(subGain);
      subGain.connect(filter);
      osc.start(now);
      osc.stop(now + 0.17);
    });

    // Layer 2: Low-end punchy bass thud
    const thump = this.ctx.createOscillator();
    const tg = this.ctx.createGain();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(150 * Math.min(1.2, pitchMult), now);
    thump.frequency.exponentialRampToValueAtTime(48, now + 0.095);
    tg.gain.setValueAtTime(vol * 1.05, now);
    tg.gain.exponentialRampToValueAtTime(0.001, now + 0.105);
    thump.connect(tg);
    tg.connect(this.master);
    thump.start(now);
    thump.stop(now + 0.115);

    // Layer 3: Subtle high filtered spark hiss / scrape shimmer on heavier hits
    if (this.noiseBuffer && intensity >= 0.45) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400 * pitchMult, now);
      bp.Q.value = 1.6;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(vol * 0.42, now);
      ng.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.master);
      n.start(now);
      n.stop(now + 0.085);
    }

    filter.connect(gain);
    gain.connect(this.master);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  }

  playAnticipationCharge() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(190, now);
    osc.frequency.exponentialRampToValueAtTime(480, now + 0.12);
    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(0.045, now + 0.04);
    g.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
    osc.connect(g);
    g.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  playDash() {
    if (!this.ctx || this.muted || !this.noiseBuffer) return;
    const now = this.ctx.currentTime;
    const n = this.ctx.createBufferSource();
    n.buffer = this.noiseBuffer;
    const bp = this.ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(280, now);
    bp.frequency.exponentialRampToValueAtTime(1250, now + 0.14);
    bp.Q.value = 1.4;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    n.connect(bp);
    bp.connect(g);
    g.connect(this.master);
    n.start(now);
    n.stop(now + 0.18);
  }

  playRipcord(quality = 0.8) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const ticks = 8;
    for (let i = 0; i < ticks; i++) {
      const t = now + i * 0.03;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(260 + i * 65, t);
      gain.gain.setValueAtTime(0.055, t);
      gain.gain.exponentialRampToValueAtTime(0.001, t + 0.024);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t);
      osc.stop(t + 0.028);
    }
    if (quality >= 0.85) {
      [523.25, 659.25, 783.99].forEach((f, i) => {
        this.playChime(f, 0.22, 0.065, i * 0.045);
      });
    }
  }

  playCountdown(step) {
    if (step > 0) this.playChime(392 + (3 - step) * 65, 0.09, 0.045);
    else this.playChime(784, 0.18, 0.08);
  }

  playParry(perfect = true) {
    if (perfect) {
      this.playChime(784, 0.16, 0.08);
      this.playChime(1174.66, 0.2, 0.055, 0.035);
    } else {
      this.playChime(190, 0.12, 0.06);
    }
  }

  playComboHit(combo = 1) {
    const notes = [440, 493.88, 587.33, 659.25, 783.99];
    const freq = notes[Math.min(notes.length - 1, Math.max(0, combo - 1))];
    this.playChime(freq, 0.14, 0.075);
  }

  playVictory() {
    this.stopMatchAudio();
    [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
      this.playChime(f, 0.28, 0.075, i * 0.09);
    });
  }

  playDefeat() {
    this.stopMatchAudio();
    [330, 293.66, 261.63, 196].forEach((f, i) => {
      this.playChime(f, 0.28, 0.06, i * 0.1);
    });
  }

  playChime(freq = 660, duration = 0.16, vol = 0.06, delay = 0) {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(vol, now + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + duration + 0.02);
  }

  playBurst() {
    if (!this.ctx || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(160, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.36);
    gain.gain.setValueAtTime(0.18, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
    osc.connect(gain);
    gain.connect(this.master);
    osc.start(now);
    osc.stop(now + 0.4);
    this.playClang(0.85);
  }

  playTick() {
    this.playChime(520, 0.045, 0.032);
  }
}
