// Music engine: Web Audio playback, tempo/beat analysis of the loaded file,
// and live frequency analysis that drives the dancers, lights and particles.

import { SONG } from './config.js';

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.buffer = null;
    this.source = null;
    this.playing = false;
    this.position = 0;           // seconds, valid while paused
    this.startedAt = 0;          // ctx time that corresponds to position 0
    this.lap = 0;                // loops completed before startedAt
    this.bpm = 120;
    this.firstBeat = 0;
    this.volume = 0.8;
    this.muted = false;
    this.features = { bass: 0, mid: 0, high: 0, pulse: 0 };
    this._bassAvg = 0;
    this._bassPrev = 0;
  }

  /** Must be called from a user gesture (browsers block audio otherwise). */
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.gain = this.ctx.createGain();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.analyser.smoothingTimeConstant = 0.55;
      // source -> analyser -> gain -> speakers: muting does not blind the analyser.
      this.analyser.connect(this.gain);
      this.gain.connect(this.ctx.destination);
      this.freq = new Uint8Array(this.analyser.frequencyBinCount);
      this._applyGain();
      // iOS: keep playing even with the ring/silent switch on.
      if (navigator.audioSession) navigator.audioSession.type = 'playback';
    }
    if (this.ctx.state !== 'running') this.ctx.resume();
    return true;
  }

  /**
   * Decodes a song and finds its beat grid.
   * @param hint  { bpm?, beatOffset? } from the song list
   */
  async loadSong(data, hint = {}) {
    // Callback form for older Safari; newer engines also return a promise that must be handled.
    const buffer = await new Promise((ok, fail) => this.ctx.decodeAudioData(data, ok, fail)?.catch(fail));
    // With a known tempo trust it closely; otherwise only lean towards dance tempos.
    const { bpm, firstBeat } = analyseBeats(buffer, hint.bpm || 112, hint.bpm ? 0.3 : 0.6);
    this._setBuffer(buffer, bpm, firstBeat + (hint.beatOffset ?? SONG.beatOffset));
  }

  _setBuffer(buffer, bpm, firstBeat) {
    this._stopSource();
    this.playing = false;
    this.position = 0;
    this.lap = 0;
    this.buffer = buffer;
    this.bpm = bpm;
    this.firstBeat = firstBeat;
  }

  get duration() { return this.buffer ? this.buffer.duration : 0; }

  /** Loops completed and position inside the track, from one clock reading. */
  _now() {
    if (!this.playing) return { laps: this.lap, time: this.position };
    const elapsed = this.ctx.currentTime - this.startedAt, length = this.buffer.duration;
    const done = Math.floor(elapsed / length);
    return { laps: this.lap + done, time: elapsed - done * length };
  }

  /** Current position in the (looping) track, in seconds. */
  get time() { return this.buffer ? this._now().time : 0; }

  /** How many times the track has looped since it was started from the top. */
  get laps() { return this.buffer ? this._now().laps : 0; }

  /**
   * Beat number of what is being HEARD right now (0 = first beat of the track).
   * It keeps counting when the track loops, so a short clip still goes through
   * the whole routine instead of repeating only its first moves.
   */
  get beat() {
    if (!this.buffer) return 0;
    const { laps, time } = this._now();
    const latency = this.playing ? (this.ctx.outputLatency || this.ctx.baseLatency || 0) : 0;
    const perLoop = Math.round(this.duration * this.bpm / 60);
    return laps * perLoop + (time - latency - this.firstBeat) * this.bpm / 60;
  }

  play() {
    if (!this.buffer || this.playing) return;
    this.unlock();
    const src = this.ctx.createBufferSource();
    src.buffer = this.buffer;
    src.loop = true;
    src.connect(this.analyser);
    src.start(0, this.position);
    this.source = src;
    this.startedAt = this.ctx.currentTime - this.position;
    this.playing = true;
  }

  pause() {
    if (!this.playing) return;
    const { laps, time } = this._now();
    this.lap = laps;
    this.position = time;
    this.playing = false;
    this._stopSource();
  }

  seek(seconds) {
    const was = this.playing;
    this.pause();
    this.position = Math.max(0, Math.min(seconds, this.duration - 0.05));
    if (was) this.play();
  }

  restart() {
    this.pause();
    this.position = 0;
    this.lap = 0;
    this.play();
  }

  /** Jump forwards (+) or backwards (-) by some seconds. */
  skip(seconds) {
    this.seek(this.time + seconds);
  }

  stop() {
    this.pause();
    this.position = 0;
    this.lap = 0;
  }

  _stopSource() {
    if (!this.source) return;
    this.source.stop();
    this.source.disconnect();
    this.source = null;
  }

  setVolume(v) { this.volume = Math.max(0, Math.min(1, v)); this._applyGain(); }
  setMuted(m) { this.muted = !!m; this._applyGain(); }
  _applyGain() {
    if (this.gain) this.gain.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.02);
  }

  /** Call once per frame. Allocation free. */
  update(dt) {
    const f = this.features;
    f.pulse *= Math.exp(-dt * 7);
    if (!this.playing) { f.bass *= 0.9; f.mid *= 0.9; f.high *= 0.9; return f; }
    this.analyser.getByteFrequencyData(this.freq);
    const hz = this.ctx.sampleRate / this.analyser.fftSize;
    f.bass = band(this.freq, 1, Math.ceil(160 / hz));
    f.mid = band(this.freq, Math.ceil(300 / hz), Math.ceil(2000 / hz));
    f.high = band(this.freq, Math.ceil(4000 / hz), Math.ceil(10000 / hz));
    const rise = f.bass - this._bassPrev;
    if (rise > 0.045 && f.bass > this._bassAvg * 1.08) f.pulse = 1;
    this._bassPrev = f.bass;
    this._bassAvg += (f.bass - this._bassAvg) * Math.min(1, dt * 2);
    return f;
  }
}

const wrap = (x, n) => ((x % n) + n) % n;

function band(data, from, to) {
  let sum = 0;
  for (let i = from; i <= to; i++) sum += data[i];
  return sum / ((to - from + 1) * 255);
}

/* ------------------------------------------------------------------ */
/* Offline beat analysis: spectral flux -> autocorrelation -> phase.   */

export function analyseBeats(buffer, hintBpm, spread = 0.5) {
  // Mono, down-sampled to ~11 kHz, at most the first two minutes.
  const step = Math.max(1, Math.round(buffer.sampleRate / 11025));
  const rate = buffer.sampleRate / step;
  const length = Math.floor(Math.min(buffer.length, buffer.sampleRate * 120) / step);
  const mono = new Float32Array(length);
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const ch = buffer.getChannelData(c);
    for (let i = 0; i < length; i++) {
      let s = 0;
      for (let k = 0; k < step; k++) s += ch[i * step + k];
      mono[i] += s / (step * buffer.numberOfChannels);
    }
  }

  const N = 512, HOP = 128, frames = Math.max(0, Math.floor((length - N) / HOP));
  if (frames < 64) return { bpm: hintBpm, firstBeat: 0 };
  const re = new Float32Array(N), im = new Float32Array(N), prev = new Float32Array(N / 2);
  const win = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  // Two attack envelopes. The kick drum (below ~150 Hz) says WHERE the beat is;
  // claps and shakers often sit between beats, so they only help with the tempo.
  const kick = new Float32Array(frames), rest = new Float32Array(frames);
  const lowBins = Math.ceil(150 / (rate / N));
  for (let f = 0; f < frames; f++) {
    for (let i = 0; i < N; i++) { re[i] = mono[f * HOP + i] * win[i]; im[i] = 0; }
    fft(re, im);
    for (let b = 1; b < N / 2; b++) {
      const raw = Math.hypot(re[b], im[b]);
      // Low band stays linear so a strong kick outweighs a soft bass note.
      const mag = b <= lowBins ? raw : Math.log1p(20 * raw);
      const d = mag - prev[b];
      if (f && d > 0) { if (b <= lowBins) kick[f] += d; else rest[f] += d; }
      prev[b] = mag;
    }
  }
  const fps = rate / HOP;
  const low = attacks(kick, fps), high = attacks(rest, fps);
  const env = new Float32Array(frames);
  for (let i = 0; i < frames; i++) env[i] = low[i] + 0.5 * high[i];

  const sample = (a, x) => {
    const i = Math.floor(x);
    return i + 1 < frames ? a[i] + (a[i + 1] - a[i]) * (x - i) : 0;
  };
  const ac = (lag) => {
    let s = 0, n = 0;
    for (let i = 0; i + lag < frames - 1; i++, n++) s += env[i] * sample(env, i + lag);
    return n ? s / n : 0;
  };
  let best = hintBpm, bestScore = -Infinity;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const period = 60 * fps / bpm;
    const prior = Math.exp(-0.5 * (Math.log2(bpm / hintBpm) / spread) ** 2);
    const score = (ac(period) + ac(period * 2) + ac(period * 4)) * prior;
    if (score > bestScore) { bestScore = score; best = bpm; }
  }

  // Fine search of tempo and phase with a "comb" over the whole excerpt.
  const beats = new Float32Array(frames);
  for (let i = 0; i < frames; i++) beats[i] = low[i] + 0.15 * high[i];
  let phase = 0, fine = best, top = -Infinity;
  for (let bpm = best - 0.8; bpm <= best + 0.8; bpm += 0.02) {
    const period = 60 * fps / bpm;
    for (let off = 0; off < period; off++) {
      let s = 0, n = 0;
      for (let p = off; p < frames - 1; p += period) { s += sample(beats, p); n++; }
      if (s / n > top) { top = s / n; fine = bpm; phase = off; }
    }
  }
  const firstBeat = (phase * HOP + N / 2) / rate;
  return { bpm: Math.round(fine * 100) / 100, firstBeat: wrap(firstBeat, 60 / fine) };
}

/** Keeps only what rises above the local average, scaled to a mean of 1. */
function attacks(onset, fps) {
  const frames = onset.length, half = Math.round(fps * 0.25);
  const out = new Float32Array(frames);
  let acc = 0, count = 0, total = 0;
  for (let i = 0; i < Math.min(frames, half); i++) { acc += onset[i]; count++; }
  for (let i = 0; i < frames; i++) {
    if (i + half < frames) { acc += onset[i + half]; count++; }
    if (i - half - 1 >= 0) { acc -= onset[i - half - 1]; count--; }
    out[i] = Math.max(0, onset[i] - acc / count);
    total += out[i];
  }
  const mean = total / frames || 1;
  for (let i = 0; i < frames; i++) out[i] /= mean;
  return out;
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      const r = re[i]; re[i] = re[j]; re[j] = r;
      const m = im[i]; im[i] = im[j]; im[j] = m;
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = -2 * Math.PI / len, wr = Math.cos(a), wi = Math.sin(a);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const p = i + k, q = p + len / 2;
        const tr = re[q] * cr - im[q] * ci, ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr; im[q] = im[p] - ti;
        re[p] += tr; im[p] += ti;
        const nr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}
