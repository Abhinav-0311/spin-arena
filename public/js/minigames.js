// Unified In-Arena QTE Controller (shares exact curves with authoritative server!)
// 1. Launch: 180-degree semicircular arc gauge with GREEN sweet spot (3500 RPM)
//    flanked by YELLOW zones (2500 RPM) and outside (1500 RPM).
// 2. Strike / Parry: 3 generous in-arena timing ring beats over live 3D tops.
// 3. Clash Struggle: Slim tug-of-war bar pinned beneath zoomed 3D clashing tops.
// 4. Spectator Banner: shown to the other 2 players during a clash/QTE in 4P FFA.

import {
  LAUNCH_GREEN_HALF,
  LAUNCH_YELLOW_HALF,
  QTE_BEAT_MS,
  QTE_TOTAL_BEATS,
  computeLaunchNeedlePos,
  computeQteRingScale,
  gradeLaunchPos,
  gradeQteScale,
} from '/shared/physics.js';

export class MiniGameController {
  constructor(sound) {
    this.sound = sound;
    this.active = null; // 'launch' | 'attack' | 'defense' | 'clash' | 'spectator' | null
    this._raf = null;

    this.overlay = document.getElementById('qteOverlay');

    // 180° Arc Launch refs
    this.launchArcWrap = document.getElementById('launchArcWrap');
    this.launchArcCanvas = document.getElementById('launchArcCanvas');
    this.launchArcCtx = this.launchArcCanvas.getContext('2d');
    this.launchArcTitle = document.getElementById('launchArcTitle');
    this.launchArcStamp = document.getElementById('launchArcStamp');
    this._launchState = null;

    // Timing ring refs
    this.cutinBackdrop = document.getElementById('cutinBackdrop');
    this.cutinLeftImg = document.getElementById('cutinLeftImg');
    this.cutinRightImg = document.getElementById('cutinRightImg');
    this.cutinLeftRole = document.getElementById('cutinLeftRole');
    this.cutinRightRole = document.getElementById('cutinRightRole');
    this.cutinLeftName = document.getElementById('cutinLeftName');
    this.cutinRightName = document.getElementById('cutinRightName');
    this.cutinLeftSpirit = document.getElementById('cutinLeftSpirit');
    this.cutinRightSpirit = document.getElementById('cutinRightSpirit');
    this.rpmBadge = document.getElementById('qteRpmBadge');
    this.kicker = document.getElementById('qteKicker');
    this.title = document.getElementById('qteTitle');
    this.ringWrap = document.getElementById('qteRingWrap');
    this.shrinkingRing = document.getElementById('qteShrinkRing');
    this.targetRing = document.getElementById('qteTargetRing');
    this.centerPrompt = document.getElementById('qteCenterPrompt');
    this.stamp = document.getElementById('qteStamp');
    this.dots = document.getElementById('qteBeatDots');
    this.meterFill = document.getElementById('qteMeterFill');
    this.footerTip = document.getElementById('qteFooterTip');

    // Clash slim bar
    this.clashWrap = document.getElementById('clashHudBar');
    this.clashFill = document.getElementById('clashFillLeft');
    this.clashKnob = document.getElementById('clashKnob');
    this.clashTimer = document.getElementById('clashTimerVal');
    this.clashAtkTaps = document.getElementById('clashAtkTaps');
    this.clashDefTaps = document.getElementById('clashDefTaps');
    this.clashMashBtn = document.getElementById('clashMashBtn');

    // Spectator banner (for the other 2 players in 4P FFA during a duel!)
    this.spectatorBanner = document.getElementById('spectatorBanner');
    this.spectatorTitle = document.getElementById('spectatorTitle');
    this.spectatorSub = document.getElementById('spectatorSub');

    this.overlay.addEventListener('pointerdown', (e) => {
      if (e.target.closest('button')) return;
      if (this.active === 'launch') this.triggerLaunchTap();
      else if (this.active === 'attack') this.triggerAttackTap();
      else if (this.active === 'defense') this.triggerDefenseTap();
    });
  }

  hideAll() {
    this.active = null;
    this._launchState = null;
    this._attackAction = null;
    this._defenseAction = null;
    this._launchAction = null;
    if (this._raf) {
      cancelAnimationFrame(this._raf);
      this._raf = null;
    }
    this.overlay.classList.add('hidden');
    this.launchArcWrap.classList.add('hidden');
    this.ringWrap.classList.add('hidden');
    this.clashWrap.classList.add('hidden');
    if (this.spectatorBanner) this.spectatorBanner.classList.add('hidden');
    if (this.cutinBackdrop) this.cutinBackdrop.classList.add('hidden');
    if (this.rpmBadge) this.rpmBadge.classList.add('hidden');
    const hud = document.getElementById('arenaHud');
    if (hud) hud.classList.remove('hud-dimmed');
    this.stamp.textContent = '';
    this.stamp.className = 'qte-stamp';
    this.launchArcStamp.textContent = '';
    this.launchArcStamp.className = 'qte-stamp';
  }

  showSpectator(title, sub = 'Watch the duel — play resumes next') {
    this.hideAll();
    this.active = 'spectator';
    this.overlay.classList.remove('hidden');
    if (this.spectatorBanner) {
      this.spectatorTitle.textContent = title;
      this.spectatorSub.textContent = sub;
      this.spectatorBanner.classList.remove('hidden');
    }
  }

  _showStamp(el, text, cls) {
    el.textContent = text;
    el.className = `qte-stamp show ${cls}`;
    clearTimeout(el._t);
    el._t = setTimeout(() => el.classList.remove('show'), 650);
  }

  _renderDots(total, done, color) {
    this.dots.innerHTML = '';
    for (let i = 0; i < total; i++) {
      const d = document.createElement('span');
      d.className = 'beat-dot' + (i < done ? ' done' : i === done ? ' current' : '');
      if (i < done) d.style.background = color;
      this.dots.appendChild(d);
    }
  }

  // ---- 1. 180° ARC RPM LAUNCH GAUGE ----
  // Pass { authoritative: true, greenCenter, elapsedMs, onTap } for online PvP!
  startLaunch(durationMs, onComplete, opts = {}) {
    this.hideAll();
    this.active = 'launch';
    this.overlay.classList.remove('hidden');
    this.launchArcWrap.classList.remove('hidden');

    const authoritative = Boolean(opts.authoritative);
    const greenCenter = Number.isFinite(opts.greenCenter) ? opts.greenCenter : 0.22 + Math.random() * 0.56;
    const start = performance.now() - (Number(opts.elapsedMs) || 0);
    let submitted = false;
    let lastSec = -1;
    let needlePos = 0.0;

    this._launchState = { greenCenter, locked: false, needlePos: 0 };

    const lock = (pos) => {
      if (submitted) return;
      submitted = true;
      this._launchState.locked = true;
      if (authoritative) {
        this._launchState.needlePos = pos;
        this.launchArcStamp.textContent = 'LOCKING...';
        this.launchArcStamp.className = 'qte-stamp show stamp-great';
        opts.onTap?.();
        return;
      }
      const g = gradeLaunchPos(pos, greenCenter);
      this.sound.playRipcord(g.quality);
      this._showStamp(this.launchArcStamp, `${g.rpm} RPM · ${g.tier}`, g.cls);
      this._drawLaunchArc(pos, greenCenter, g.rpm);
      setTimeout(() => {
        if (this.active === 'launch') this.hideAll();
        onComplete?.(g.quality, g.rpm);
      }, 700);
    };

    this._launchAction = () => {
      if (!submitted) lock(needlePos);
    };

    const tick = (now) => {
      if (this.active !== 'launch') return;
      const elapsed = now - start;
      const rem = Math.max(0, durationMs - elapsed);
      const sec = Math.ceil(rem / 1000);
      if (sec !== lastSec && sec >= 0 && sec <= 3 && !submitted) {
        lastSec = sec;
        this.sound.playCountdown(sec);
      }
      this.launchArcTitle.textContent = sec > 0 ? `${sec}... LAUNCH!` : 'LAUNCH!';

      if (!submitted) {
        needlePos = computeLaunchNeedlePos(elapsed);
        const live = gradeLaunchPos(needlePos, greenCenter);
        this._drawLaunchArc(needlePos, greenCenter, live.rpm);
      }

      if (elapsed >= durationMs && !submitted && !authoritative) {
        lock(needlePos);
        return;
      }
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);
  }

  applyServerLaunchResult(needlePos, result) {
    if (this.active !== 'launch' || !this._launchState) return;
    this._launchState.locked = true;
    const rpm = result?.rpm || 1500;
    const tier = result?.tier || 'NORMAL';
    const cls = result?.cls || (rpm >= 3500 ? 'stamp-perfect' : rpm >= 2500 ? 'stamp-great' : 'stamp-miss');
    this.sound.playRipcord(rpm >= 3500 ? 0.96 : rpm >= 2500 ? 0.7 : 0.2);
    this._showStamp(this.launchArcStamp, `${rpm} RPM · ${tier}`, cls);
    this._drawLaunchArc(needlePos, this._launchState.greenCenter, rpm);
  }

  _drawLaunchArc(needlePos, greenCenter, rpmLabel) {
    const ctx = this.launchArcCtx;
    const w = this.launchArcCanvas.width;
    const h = this.launchArcCanvas.height;
    const cx = w / 2;
    const cy = h - 34;
    const r = 158;

    ctx.clearRect(0, 0, w, h);

    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, Math.PI * 2, false);
    ctx.strokeStyle = 'rgba(17, 18, 21, 0.90)';
    ctx.lineWidth = 38;
    ctx.lineCap = 'round';
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, Math.PI, Math.PI * 2, false);
    ctx.strokeStyle = '#52525B';
    ctx.lineWidth = 26;
    ctx.lineCap = 'butt';
    ctx.stroke();

    const pToAngle = (p) => Math.PI + Math.max(0, Math.min(1, p)) * Math.PI;

    ctx.beginPath();
    ctx.arc(cx, cy, r, pToAngle(greenCenter - LAUNCH_YELLOW_HALF), pToAngle(greenCenter + LAUNCH_YELLOW_HALF), false);
    ctx.strokeStyle = '#FACC15';
    ctx.lineWidth = 26;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(cx, cy, r, pToAngle(greenCenter - LAUNCH_GREEN_HALF), pToAngle(greenCenter + LAUNCH_GREEN_HALF), false);
    ctx.strokeStyle = '#22C55E';
    ctx.lineWidth = 28;
    ctx.stroke();

    for (let i = 0; i <= 12; i++) {
      const a = Math.PI + (i / 12) * Math.PI;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(a) * (r - 20), cy + Math.sin(a) * (r - 20));
      ctx.lineTo(cx + Math.cos(a) * (r + 18), cy + Math.sin(a) * (r + 18));
      ctx.strokeStyle = i % 3 === 0 ? 'rgba(253,251,247,0.9)' : 'rgba(253,251,247,0.32)';
      ctx.lineWidth = i % 3 === 0 ? 2.5 : 1.2;
      ctx.stroke();
    }

    const na = pToAngle(needlePos);
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(na);
    ctx.beginPath();
    ctx.moveTo(-16, 0);
    ctx.lineTo(r + 14, 0);
    ctx.strokeStyle = '#FDFBF7';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    ctx.stroke();
    ctx.restore();

    ctx.beginPath();
    ctx.arc(cx, cy, 15, 0, Math.PI * 2);
    ctx.fillStyle = rpmLabel === 3500 ? '#22C55E' : rpmLabel === 2500 ? '#FACC15' : '#FF5722';
    ctx.fill();
    ctx.strokeStyle = '#FDFBF7';
    ctx.lineWidth = 3;
    ctx.stroke();

    ctx.font = '800 44px "Instrument Sans", sans-serif';
    ctx.textAlign = 'center';
    ctx.fillStyle = rpmLabel === 3500 ? '#22C55E' : rpmLabel === 2500 ? '#FACC15' : '#FDFBF7';
    ctx.fillText(`${rpmLabel}`, cx, cy - 52);
    ctx.font = '700 13px "DM Sans", sans-serif';
    ctx.fillStyle = 'rgba(253,251,247,0.82)';
    ctx.fillText('RPM', cx, cy - 30);
  }

  // ---- 2. STRIKE / PARRY (3-Beat Timing Ring + Diagonal Tri-Panel Cut-In) ----
  _startThreeBeatRing(mode, onComplete, durationMs = 7500, cutinMeta = null, opts = {}) {
    this.hideAll();
    this.active = mode;
    const isAtk = mode === 'attack';
    const authoritative = Boolean(opts.authoritative);
    const accent = isAtk ? '#FF5722' : '#22C55E';

    this.overlay.classList.remove('hidden');
    this.ringWrap.classList.remove('hidden');

    if (cutinMeta && this.cutinBackdrop) {
      const ib = document.getElementById('impactBanner');
      if (ib) ib.classList.add('hidden');
      const hud = document.getElementById('arenaHud');
      if (hud) hud.classList.add('hud-dimmed');

      this.cutinLeftImg.src = cutinMeta.leftBlade.portraitUrl;
      this.cutinLeftRole.textContent = cutinMeta.leftRole || 'ATTACKER';
      this.cutinLeftName.textContent = cutinMeta.leftBlade.bladerName;
      this.cutinLeftSpirit.textContent = cutinMeta.leftBlade.spirit;

      this.cutinRightImg.src = cutinMeta.rightBlade.portraitUrl;
      this.cutinRightRole.textContent = cutinMeta.rightRole || 'DEFENDER';
      this.cutinRightName.textContent = cutinMeta.rightBlade.bladerName;
      this.cutinRightSpirit.textContent = cutinMeta.rightBlade.spirit;

      this.cutinBackdrop.classList.remove('hidden');
      this.rpmBadge.classList.remove('hidden');
      this.rpmBadge.textContent = isAtk ? 'PERFECT = -1000 RPM' : 'PARRY = BLOCK -1000 RPM';
    }

    this.kicker.textContent = isAtk ? 'STRIKE CLASH' : 'INCOMING STRIKE — PARRY!';
    this.kicker.className = `qte-kicker ${isAtk ? 'accent-text' : 'ok-text'}`;
    this.title.textContent = isAtk ? 'HIT 3 TIMING BEATS' : 'PARRY 3 TIMING BEATS';
    this.targetRing.style.borderColor = accent;
    this.shrinkingRing.style.borderColor = isAtk ? '#FACC15' : '#38BDF8';
    this.centerPrompt.textContent = isAtk ? 'STRIKE' : 'PARRY';
    this.footerTip.textContent = 'Press SPACE or TAP when the outer ring aligns with the target';
    this.meterFill.style.background = accent;
    this.meterFill.style.width = '0%';

    let beat = 0;
    let totalScore = 0;
    let beatStart = performance.now();
    let currentScale = 2.05;
    let done = false;
    this._qteBeatAccent = accent;
    this._qteBeatStart = () => { beatStart = performance.now(); };

    this._renderDots(QTE_TOTAL_BEATS, 0, accent);

    const finish = () => {
      if (done) return;
      done = true;
      if (authoritative) return;
      const ratio = totalScore / QTE_TOTAL_BEATS;
      const mult = Number((1.05 + ratio * 1.15).toFixed(2));
      setTimeout(() => {
        if (this.active === mode) this.hideAll();
        onComplete?.(mult, Math.round(ratio * 100));
      }, 420);
    };

    const advanceLocal = (score, label, cls) => {
      totalScore += score;
      beat++;
      this._renderDots(QTE_TOTAL_BEATS, beat, accent);
      this.meterFill.style.width = `${Math.round((totalScore / QTE_TOTAL_BEATS) * 100)}%`;
      this._showStamp(this.stamp, label, cls);
      beatStart = performance.now();
      if (beat >= QTE_TOTAL_BEATS) finish();
    };

    const trigger = () => {
      if (done || beat >= QTE_TOTAL_BEATS) return;
      if (authoritative) {
        opts.onTap?.();
        return;
      }
      const g = gradeQteScale(currentScale);
      if (g.score >= 1.0) {
        if (isAtk) this.sound.playComboHit(beat + 2);
        else this.sound.playParry(true);
      } else if (g.score >= 0.6) {
        this.sound.playComboHit(beat + 1);
      } else {
        this.sound.playParry(false);
      }
      advanceLocal(g.score, g.label, g.cls);
    };

    if (isAtk) this._attackAction = trigger;
    else this._defenseAction = trigger;

    const tick = (now) => {
      if (this.active !== mode || done || beat >= QTE_TOTAL_BEATS) return;
      const elapsed = now - beatStart;
      if (elapsed >= QTE_BEAT_MS && !authoritative) {
        this.sound.playParry(false);
        advanceLocal(0.15, 'TOO LATE', 'stamp-miss');
        if (done) return;
      }
      currentScale = computeQteRingScale(elapsed);
      this.shrinkingRing.style.transform = `scale(${currentScale})`;
      this.centerPrompt.textContent = Math.abs(currentScale - 1.0) <= 0.19 ? 'NOW!' : isAtk ? 'STRIKE' : 'PARRY';
      this._raf = requestAnimationFrame(tick);
    };
    this._raf = requestAnimationFrame(tick);

    if (!authoritative) {
      setTimeout(() => {
        if (!done && this.active === mode) finish();
      }, durationMs);
    }
  }

  applyServerQteBeat(msg) {
    if (this.active !== msg.role) return;
    this._renderDots(msg.totalBeats || QTE_TOTAL_BEATS, msg.beat || 0, this._qteBeatAccent || '#FF5722');
    this.meterFill.style.width = `${msg.progressPct || 0}%`;
    this._showStamp(this.stamp, msg.label || 'HIT', msg.cls || 'stamp-great');
    if (msg.score >= 1.0) this.sound.playComboHit((msg.beat || 1) + 1);
    else if (msg.score >= 0.6) this.sound.playComboHit(msg.beat || 1);
    else this.sound.playParry(false);
    this._qteBeatStart?.();
  }

  startPowerSmash(onComplete, durationMs = 7500, cutinMeta = null, opts = {}) {
    this._startThreeBeatRing('attack', onComplete, durationMs, cutinMeta, opts);
  }

  startShieldParry(onComplete, durationMs = 7500, cutinMeta = null, opts = {}) {
    this._startThreeBeatRing('defense', onComplete, durationMs, cutinMeta, opts);
  }

  // ---- 3. CLASH STRUGGLE ----
  showClash(clash, localId = null) {
    const isParticipant = !localId || clash.attackerId === localId || clash.defenderId === localId;
    if (!isParticipant) {
      this.showSpectator(
        `CLASH: ${clash.attackerName || 'ATK'} vs ${clash.defenderName || 'DEF'}`,
        `${Math.max(0, clash.timer || 0).toFixed(1)}s left — battle resumes right after`
      );
      return;
    }
    if (this.active !== 'clash') {
      this.hideAll();
      this.active = 'clash';
      this.overlay.classList.remove('hidden');
      this.clashWrap.classList.remove('hidden');
    }
    const pct = Math.round((clash.balance ?? 0.5) * 100);
    this.clashFill.style.width = `${pct}%`;
    this.clashKnob.style.left = `${pct}%`;
    this.clashTimer.textContent = `${Math.max(0, clash.timer || 0).toFixed(1)}s`;
    this.clashAtkTaps.textContent = `${clash.attackerTaps || 0}`;
    this.clashDefTaps.textContent = `${clash.defenderTaps || 0}`;
  }

  triggerLaunchTap() {
    if (this.active === 'launch' && this._launchAction) this._launchAction();
  }

  triggerAttackTap() {
    if (this.active === 'attack' && this._attackAction) this._attackAction();
  }

  triggerDefenseTap() {
    if (this.active === 'defense' && this._defenseAction) this._defenseAction();
  }

  triggerParryDir() {
    this.triggerDefenseTap();
  }
}
