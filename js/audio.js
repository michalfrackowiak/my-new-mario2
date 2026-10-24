'use strict';

/* =========================================================
   MARIO-2 — Audio engine (Web Audio API)
   Every sound effect and every music track is synthesized
   at runtime with oscillators & noise — zero audio files.
   ========================================================= */

/* ---------- note name helpers ---------- */
const NOTE_BASE = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

function noteToMidi(name) {
  const m = /^([A-G])(#|b)?(-?\d)$/.exec(name);
  if (!m) return null;
  const off = m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0;
  return NOTE_BASE[m[1]] + off + (parseInt(m[3], 10) + 1) * 12;
}

function midiToHz(midi) {
  return 440 * Math.pow(2, (midi - 69) / 12);
}

function noteHz(name) {
  const m = noteToMidi(name);
  return m == null ? 440 : midiToHz(m);
}

/* ---------- song data (token strings, "-" = rest) ---------- */
const SONGS = {
  overworld: {
    bpm: 146,
    lead: 'C5 E5 G5 E5  C6 - G5 E5   ' +
          'A5 - G5 E5  G5 - - -      ' +
          'F5 A5 C6 A5  F5 A5 C6 -   ' +
          'D5 G5 B5 G5  D6 - - -     ' +
          'C5 E5 G5 E5  C6 - G5 E5   ' +
          'A5 C6 E6 C6  A5 C6 E6 -   ' +
          'F5 - E5 -    D5 - B4 -    ' +
          'C5 - - -     - - - -      ',
    bass: 'C2 - G2 -  C2 - G2 -  ' +
          'A2 - E2 -  A2 - E2 -  ' +
          'F2 - C2 -  F2 - C2 -  ' +
          'G2 - D2 -  G2 - D2 -  ' +
          'C2 - G2 -  C2 - G2 -  ' +
          'A2 - E2 -  A2 - E2 -  ' +
          'F2 - C2 -  G2 - D2 -  ' +
          'C2 - G2 -  C2 - - -   ',
    drums: 'k - H - s - H -  ' +
           'k - H - s - H B  ' +
           'k - H - s - H -  ' +
           'k - H - s - H B  ' +
           'k - H - s - H -  ' +
           'k - H - s - H B  ' +
           'k - H - s - H H  ' +
           'k - s - s B B B  '
  },
  underground: {
    bpm: 92,
    lead: 'A4 - - -  C5 - A4 -  ' +
          'B4 - - -  D5 - B4 -  ' +
          'C5 - - -  E5 - C5 -  ' +
          'B4 - A4 -  G#4 - - -   ' +
          'A4 - - -  C5 - A4 -  ' +
          'B4 - - -  D5 - B4 -  ' +
          'C5 B4 A4 -  E4 - - -  ' +
          'A4 - - -  - - - -    ',
    bass: 'A2 - A2 -  A2 - A2 -  ' +
          'B2 - B2 -  B2 - B2 -  ' +
          'C3 - C3 -  C3 - C3 -  ' +
          'E2 - E2 -  E2 - E2 -  ' +
          'A2 - A2 -  A2 - A2 -  ' +
          'B2 - B2 -  B2 - B2 -  ' +
          'C3 - C3 -  E2 - E2 -  ' +
          'A2 - A2 -  A2 - - -   ',
    drums: 'k - - - s - - -  ' +
           'k - - - s - - H  ' +
           'k - - - s - - -  ' +
           'k - - - s - - H  ' +
           'k - - - s - - -  ' +
           'k - - - s - - H  ' +
           'k - - - s - - -  ' +
           'k - - - s - - -  '
  },
  castle: {
    bpm: 128,
    lead: 'E4 - E4 -  G4 - E4 -   ' +
          'A4 - C5 -  A4 - E4 -   ' +
          'F4 - A4 -  F4 - E4 D4  ' +
          'E4 - - -   - - - -     ' +
          'G4 - G4 -  B4 - G4 -   ' +
          'C5 - E5 -  C5 - G4 -   ' +
          'F4 - E4 -  D4 - B3 -   ' +
          'E4 - - -   - - - -     ',
    bass: 'E2 - E2 -  E2 - E2 -  ' +
          'A2 - A2 -  A2 - A2 -  ' +
          'F2 - F2 -  F2 - F2 -  ' +
          'E2 - E2 -  E2 - E2 -  ' +
          'G2 - G2 -  G2 - G2 -  ' +
          'C3 - C3 -  C3 - C3 -  ' +
          'F2 - F2 -  B2 - B2 -  ' +
          'E2 - E2 -  E2 - - -   ',
    drums: 'k - H H s - H H  ' +
           'k - H H s - H B  ' +
           'k - H H s - H H  ' +
           'k B H B s B H B  ' +
           'k - H H s - H H  ' +
           'k - H H s - H B  ' +
           'k - H H s - H H  ' +
           'k B H B s B s B  '
  }
};

/* =========================================================
   Engine
   ========================================================= */
class AudioEngine {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.masterVol = 0.85;
    this.song = null;
    this._compiled = {};
    this._step = 0;
    this._nextTime = 0;
    this._paused = false;
    this._lookahead = 0.28;
    this._noiseBuf = null;
  }

  /* Must be called from a user gesture (keydown / click). */
  ensure() {
    if (!this.ctx) {
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return null;
        this.ctx = new AC();
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : this.masterVol;
        this.master.connect(this.ctx.destination);
        this.sfxG = this.ctx.createGain();
        this.sfxG.gain.value = 0.55;
        this.sfxG.connect(this.master);
        this.musG = this.ctx.createGain();
        this.musG.gain.value = 0.42;
        this.musG.connect(this.master);
        // shared noise buffer
        const len = Math.floor(this.ctx.sampleRate * 1);
        this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
        const d = this._noiseBuf.getChannelData(0);
        for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      } catch (e) { return null; }
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  get unlocked() { return !!this.ctx; }

  setMuted(m) {
    this.muted = m;
    if (this.ctx) this.master.gain.value = m ? 0 : this.masterVol;
  }

  toggleMute() {
    this.setMuted(!this.muted);
    return !this.muted;
  }

  now() { return this.ctx ? this.ctx.currentTime : 0; }

  /* ---------- generic voices ---------- */
  tone(wave, f0, f1, t0, dur, vol, dest) {
    const c = this.ctx;
    if (!c) return;
    const o = c.createOscillator();
    o.type = wave;
    const T0 = Math.max(t0, c.currentTime);
    o.frequency.setValueAtTime(Math.max(20, f0), T0);
    if (f1 && f1 !== f0) {
      o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), T0 + dur);
    }
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, T0);
    g.gain.linearRampToValueAtTime(vol, T0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, T0 + dur);
    o.connect(g);
    g.connect(dest || this.sfxG || this.master);
    o.start(T0);
    o.stop(T0 + dur + 0.05);
  }

  noise(t0, dur, vol, opts) {
    const c = this.ctx;
    if (!c) return;
    const o = opts || {};
    const s = c.createBufferSource();
    s.buffer = this._noiseBuf;
    s.loop = true;
    let node = s;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(o.lp, t0);
      if (o.lpEnd) f.frequency.exponentialRampToValueAtTime(Math.max(80, o.lpEnd), t0 + dur);
      node.connect(f);
      node = f;
    }
    if (o.hp) {
      const f = c.createBiquadFilter();
      f.type = 'highpass';
      f.frequency.value = o.hp;
      node.connect(f);
      node = f;
    }
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(g);
    g.connect(o.dest || this.sfxG || this.master);
    s.start(Math.max(t0, c.currentTime));
    s.stop(t0 + dur + 0.05);
  }

  /* One-shot melody: array of note names (null/"-" = rest). */
  sequence(names, opts) {
    if (!this.ensure()) return;
    const o = opts || {};
    const step = o.step || 0.11;
    const wave = o.wave || 'square';
    const vol = o.vol || 0.3;
    const t0 = this.now() + (o.delay || 0);
    names.forEach((n, i) => {
      if (n && n !== '-') {
        this.tone(wave, noteHz(n), null, t0 + i * step, step * (o.hold || 1.6), vol, o.dest);
      }
    });
  }

  /* ---------- sound effects ---------- */
  sfxJump()      { this.tone('square', 350, 760, this.now(), 0.16, 0.24); }
  sfxBounce()    { this.tone('square', 550, 950, this.now(), 0.13, 0.22); }
  sfxCoin()      {
    const t = this.now();
    this.tone('square', 988, null, t, 0.07, 0.28);
    this.tone('square', 1319, null, t + 0.07, 0.30, 0.26);
  }
  sfxStomp()     {
    const t = this.now();
    this.tone('square', 320, 70, t, 0.12, 0.32);
    this.noise(t, 0.1, 0.28, { lp: 900 });
  }
  sfxKick()      {
    const t = this.now();
    this.tone('square', 600, 140, t, 0.1, 0.3);
    this.noise(t, 0.08, 0.25, { lp: 2500 });
  }
  sfxBump()      { this.tone('square', 150, 85, this.now(), 0.1, 0.35); }
  sfxBrick()     {
    const t = this.now();
    this.noise(t, 0.2, 0.45, { lp: 4200, lpEnd: 300 });
    this.tone('square', 260, 110, t, 0.12, 0.25);
  }
  sfxPowerAppear() {
    const t = this.now();
    [262, 330, 392, 523].forEach((f, i) => {
      this.tone('triangle', f * 2, f * 2, t + i * 0.06, 0.09, 0.22);
    });
  }
  sfxPower()     {
    const t = this.now();
    this.tone('square', 170, 1150, t, 0.5, 0.22);
    this.tone('square', 340, 2300, t, 0.5, 0.12);
  }
  sfx1up()       {
    this.sequence(['E5', 'G5', 'C6', 'E6', 'G6'], { step: 0.1, wave: 'square', vol: 0.3 });
  }
  sfxBoing()     { this.tone('sine', 140, 880, this.now(), 0.3, 0.4); }
  sfxShell()     { this.tone('square', 200, 480, this.now(), 0.12, 0.28); }
  sfxSelect()    { this.tone('square', 700, 700, this.now(), 0.06, 0.25); }
  sfxHurry()     {
    const t = this.now();
    [880, 1100, 880, 1100].forEach((f, i) => this.tone('square', f, f, t + i * 0.13, 0.1, 0.3));
  }
  sfxDeath() {
    this.stopMusic();
    this.sequence(['C5', 'B4', 'A4', 'G4', 'E4', 'C4'], { step: 0.14, vol: 0.32 });
    this.noise(this.now() + 0.9, 0.5, 0.2, { lp: 500, lpEnd: 80 });
  }
  sfxFlagJingle() {
    this.stopMusic();
    const t = this.now();
    [523, 659, 784, 1047, 1319, 1568].forEach((f, i) => {
      this.tone('square', f, null, t + i * 0.09, 0.5, 0.16);
      this.tone('triangle', f / 2, null, t + i * 0.09, 0.5, 0.18);
    });
  }
  sfxWin() {
    this.stopMusic();
    const mel = ['C5', 'E5', 'G5', 'C6', '-', 'G5', 'C6', '-', 'E6', 'C6', 'G5', 'E6', 'C6', '-', 'C6'];
    this.sequence(mel, { step: 0.15, vol: 0.3, wave: 'square' });
    this.sequence(['C3', 'C3', 'G3', 'C3', null, 'F3', 'C4', null, 'C3', 'E3', 'G3', 'C4', 'C4', null, 'C4'],
      { step: 0.15, vol: 0.32, wave: 'triangle' });
  }
  sfxGameOver() {
    this.stopMusic();
    this.sequence(['C5', 'G4', 'E4', 'C4', '-'],
      { step: 0.3, vol: 0.3, wave: 'square' });
    this.sequence(['E4', 'E4', 'C4', 'C4', null],
      { step: 0.3, vol: 0.26, wave: 'triangle' });
  }

  /* ---------- music sequencer ---------- */
  compile(name) {
    if (this._compiled[name]) return this._compiled[name];
    const s = SONGS[name];
    if (!s) return null;
    const L = s.lead.trim().split(/\s+/);
    const B = s.bass.trim().split(/\s+/);
    const D = s.drums.trim().split(/\s+/);
    const n = Math.max(L.length, B.length, D.length);
    const steps = [];
    for (let i = 0; i < n; i++) {
      const l = L[i], b = B[i], d = D[i] || '-';
      steps.push({
        lead: l && l !== '-' && l !== '.' ? noteHz(l) : null,
        bass: b && b !== '-' && b !== '.' ? noteHz(b) : null,
        drum: (d === '.' ? '-' : d)
      });
    }
    const compiled = { steps, stepDur: 60 / s.bpm / 2 };
    this._compiled[name] = compiled;
    return compiled;
  }

  startMusic(name, opts) {
    const c = this.ensure();
    if (!c) return;
    const o = opts || {};
    const base = this.compile(name);
    if (!base) return;
    let stepDur = base.stepDur;
    if (o.hurry) stepDur *= 0.72;
    this.song = { steps: base.steps, stepDur, name };
    this._step = 0;
    this._paused = false;
    this._nextTime = c.currentTime + 0.08;
  }

  pauseMusic()  { this._paused = true; }
  resumeMusic() {
    if (this.song && this.ctx && this._paused) {
      this._paused = false;
      this._nextTime = Math.max(this._nextTime, this.ctx.currentTime + 0.05);
    }
  }
  stopMusic() {
    this.song = null;
    this._paused = false;
  }
  get musicName() { return this.song ? this.song.name : null; }

  _mus(wave, hz, t, dur, vol) {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = wave;
    o.frequency.setValueAtTime(hz, t);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g);
    g.connect(this.musG);
    o.start(t);
    o.stop(t + dur + 0.03);
  }

  _playStep(st, t, stepDur) {
    if (st.lead) this._mus('square', st.lead, t, stepDur * 1.65, 0.13);
    if (st.bass) this._mus('triangle', st.bass, t, stepDur * 0.9, 0.2);
    switch (st.drum) {
      case 'k': { // kick
        const o = this.ctx.createOscillator();
        o.type = 'sine';
        o.frequency.setValueAtTime(150, t);
        o.frequency.exponentialRampToValueAtTime(40, t + 0.11);
        const g = this.ctx.createGain();
        g.gain.setValueAtTime(0.5, t);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
        o.connect(g);
        g.connect(this.musG);
        o.start(t);
        o.stop(t + 0.16);
        break;
      }
      case 's': // snare
        this.noise(t, 0.09, 0.18, { hp: 1800, dest: this.musG });
        break;
      case 'H': // hat
        this.noise(t, 0.035, 0.08, { hp: 6000, dest: this.musG });
        break;
      case 'B': // both kick+hat
        {
          const o = this.ctx.createOscillator();
          o.type = 'sine';
          o.frequency.setValueAtTime(140, t);
          o.frequency.exponentialRampToValueAtTime(45, t + 0.09);
          const g = this.ctx.createGain();
          g.gain.setValueAtTime(0.4, t);
          g.gain.exponentialRampToValueAtTime(0.0001, t + 0.11);
          o.connect(g);
          g.connect(this.musG);
          o.start(t);
          o.stop(t + 0.14);
          this.noise(t, 0.03, 0.07, { hp: 6000, dest: this.musG });
          break;
        }
      default:
        break;
    }
  }

  /* Called once per game frame. */
  tick() {
    const s = this.song;
    if (!s || !this.ctx || this._paused || this.muted) return;
    const now = this.ctx.currentTime;
    if (this._nextTime < now - 0.5) {
      // tab was backgrounded — don't flood
      this._nextTime = now + 0.05;
    }
    while (this._nextTime < now + this._lookahead) {
      const st = s.steps[this._step % s.steps.length];
      this._playStep(st, this._nextTime, s.stepDur);
      this._step++;
      this._nextTime += s.stepDur;
    }
  }
}

/* export for classic-script usage */
window.noteHz = noteHz;
