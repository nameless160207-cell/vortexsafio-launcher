'use strict';
/*
 * Compone y sintetiza la música del menú principal: un tema original, épico y oscuro
 * (taikos, metales graves, coro, cuerdas y campana) en re menor a 96 bpm.
 * No usa audios de terceros: cada instrumento se genera por síntesis, así que no hay
 * problemas de derechos al emitir el evento en directo.
 *
 *   resourcepack/assets/vortexsafio/sounds/music/menu.ogg   bucle estéreo de 2:00 que se repite sin cortes
 *   docs/musica-menu.mp3                                    vista previa para escucharla fuera del juego
 *
 * Estructura (48 compases): intro con lluvia, dron y campana → crescendo → tema → pausa →
 * clímax → final, que enlaza otra vez con la intro.
 * Requiere ffmpeg con libvorbis y libmp3lame.   Uso: npm run music
 * Opcional: --analysis=carpeta guarda un espectrograma y la forma de onda para revisarla.
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SR = 48000;
const ROOT = path.join(__dirname, '..');
const OUT_OGG = path.join(ROOT, 'resourcepack', 'assets', 'vortexsafio', 'sounds', 'music', 'menu.ogg');
const OUT_MP3 = path.join(ROOT, 'docs', 'musica-menu.mp3');
const analysisArg = process.argv.find((a) => a.startsWith('--analysis='));
const ANALYSIS_DIR = analysisArg ? path.resolve(analysisArg.slice('--analysis='.length)) : null;

const BPM = 96;
const BEAT = 60 / BPM; // 0,625 s
const BAR = 4 * BEAT; // 2,5 s
const BARS = 48; // 2:00
const LOOP = BARS * BAR;
const LOOP_N = Math.round(LOOP * SR);
// El final del bucle también se renderiza antes del principio: así las colas (reverb, notas
// largas) "dan la vuelta" y el punto en que el juego repite la pista no se nota.
const PRE_N = 8 * SR;
const N = PRE_N + LOOP_N;
const TARGET_LUFS = -18; // la música del menú de Minecraft ronda -23 LUFS; esta va algo más fuerte
const CEILING = Math.pow(10, -1.5 / 20);

// ---------------------------------------------------------------- utilidades

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Ruido blanco que solo depende de la posición dentro del bucle: es idéntico en cada vuelta. */
function hashNoise(n, seed) {
  let x = Math.imul(n, 0x9e3779b1) ^ Math.imul(seed, 0x85ebca77);
  x ^= x >>> 16;
  x = Math.imul(x, 0x7feb352d);
  x ^= x >>> 15;
  x = Math.imul(x, 0x846ca68b);
  x ^= x >>> 16;
  return (x >>> 0) / 2147483648 - 1;
}

const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);
const dbToGain = (db) => Math.pow(10, db / 20);

function smooth(e0, e1, x) {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Panorama de potencia constante: -1 izquierda, 0 centro, 1 derecha. */
function panGains(pan) {
  const a = ((Math.max(-1, Math.min(1, pan)) + 1) * Math.PI) / 4;
  return [Math.cos(a), Math.sin(a)];
}

/** Sube suave en "attack" s, se mantiene hasta "dur" y cae 40 dB en "release" s. */
function envAR(t, dur, attack, release) {
  const a = attack > 0 ? smooth(0, attack, t) : 1;
  return t <= dur ? a : a * Math.exp(((dur - t) * 4.6) / release);
}

// Osciladores con PolyBLEP (sin el aliasing áspero de una sierra "ingenua")
function blep(t, dt) {
  if (t < dt) {
    t /= dt;
    return t + t - t * t - 1;
  }
  if (t > 1 - dt) {
    t = (t - 1) / dt;
    return t * t + t + t + 1;
  }
  return 0;
}
const sawAt = (ph, dt) => 2 * ph - 1 - blep(ph, dt);
function squareAt(ph, dt) {
  const half = ph + 0.5 < 1 ? ph + 0.5 : ph - 0.5;
  return (ph < 0.5 ? 1 : -1) + blep(ph, dt) - blep(half, dt);
}

/** Filtro de estado variable (Simper, trapezoidal): barato de modular. Salidas lp, bp, hp. */
class SVF {
  constructor(fc = 1000, q = Math.SQRT1_2) {
    this.ic1 = 0;
    this.ic2 = 0;
    this.lp = 0;
    this.bp = 0;
    this.hp = 0;
    this.set(fc, q);
  }

  set(fc, q) {
    const g = Math.tan((Math.PI * Math.min(fc, SR * 0.45)) / SR);
    this.k = 1 / q;
    this.a1 = 1 / (1 + g * (g + this.k));
    this.a2 = g * this.a1;
    this.a3 = g * this.a2;
  }

  run(v0) {
    const v3 = v0 - this.ic2;
    const v1 = this.a1 * this.ic1 + this.a2 * v3;
    const v2 = this.ic2 + this.a2 * this.ic1 + this.a3 * v3;
    this.ic1 = 2 * v1 - this.ic1;
    this.ic2 = 2 * v2 - this.ic2;
    this.lp = v2;
    this.bp = v1;
    this.hp = v0 - this.k * v1 - v2;
    return v2;
  }
}

/** Biquad con coeficientes dados (b0, b1, b2, a1, a2), forma directa transpuesta II. */
class Biquad {
  constructor(c) {
    [this.b0, this.b1, this.b2, this.a1, this.a2] = c;
    this.z1 = 0;
    this.z2 = 0;
  }

  static highpass(freq, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * freq) / SR;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    return new Biquad([(1 + cw) / 2 / a0, -(1 + cw) / a0, (1 + cw) / 2 / a0, (-2 * cw) / a0, (1 - alpha) / a0]);
  }

  static lowpass(freq, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * freq) / SR;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    return new Biquad([(1 - cw) / 2 / a0, (1 - cw) / a0, (1 - cw) / 2 / a0, (-2 * cw) / a0, (1 - alpha) / a0]);
  }

  /** Estantería de agudos (RBJ, pendiente S = 1). */
  static highshelf(freq, gainDb) {
    const A = Math.pow(10, gainDb / 40);
    const w = (2 * Math.PI * freq) / SR;
    const cw = Math.cos(w);
    const alpha = (Math.sin(w) / 2) * Math.SQRT2;
    const sq = 2 * Math.sqrt(A) * alpha;
    const a0 = A + 1 - (A - 1) * cw + sq;
    return new Biquad([
      (A * (A + 1 + (A - 1) * cw + sq)) / a0,
      (-2 * A * (A - 1 + (A + 1) * cw)) / a0,
      (A * (A + 1 + (A - 1) * cw - sq)) / a0,
      (2 * (A - 1 - (A + 1) * cw)) / a0,
      (A + 1 - (A - 1) * cw - sq) / a0,
    ]);
  }

  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

class Allpass {
  constructor(len, g) {
    this.buf = new Float32Array(len);
    this.p = 0;
    this.g = g;
  }

  run(x) {
    const d = this.buf[this.p];
    const y = d - this.g * x;
    this.buf[this.p] = x + this.g * y;
    this.p = this.p + 1 === this.buf.length ? 0 : this.p + 1;
    return y;
  }
}

// ---------------------------------------------------------------- instrumentos

/** Colchón de cuerdas/sintetizador: sierras desafinadas con un filtro que se abre despacio. */
function padChord(midis, dur, { cutoff, attack = 0.8, release = 1.8, voices = 4, detune = 0.12 }, seed) {
  const len = Math.round((dur + release) * SR);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rand = rng(seed);
  for (const m of midis) {
    for (let v = 0; v < voices; v++) {
      const spread = v / (voices - 1) - 0.5;
      const base = mtof(m + spread * 2 * detune) / SR;
      const [gl, gr] = panGains(spread * 1.3);
      const driftStep = ((0.1 + rand() * 0.25) * 2 * Math.PI * 64) / SR;
      let drift = rand() * 2 * Math.PI;
      let ph = rand();
      let dt = base;
      for (let i = 0; i < len; i++) {
        if ((i & 63) === 0) {
          drift += driftStep;
          dt = base * (1 + 0.0015 * Math.sin(drift));
        }
        ph += dt;
        if (ph >= 1) ph -= 1;
        const s = sawAt(ph, dt);
        L[i] += s * gl;
        R[i] += s * gr;
      }
    }
  }
  const norm = 1 / Math.sqrt(midis.length * voices);
  const fl = new SVF(cutoff, 0.7);
  const fr = new SVF(cutoff, 0.7);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    if ((i & 31) === 0) {
      const open = 0.55 + 0.45 * smooth(0, attack * 1.6, t);
      const c = cutoff * open * (t > dur ? 0.6 + 0.4 * Math.exp((dur - t) / 0.8) : 1);
      fl.set(c, 0.7);
      fr.set(c, 0.7);
    }
    const e = envAR(t, dur, attack, release) * norm;
    L[i] = fl.run(L[i]) * e;
    R[i] = fr.run(R[i]) * e;
  }
  return { L, R };
}

// Formantes de un coro: [frecuencia, Q, ganancia]
const VOWELS = {
  a: [
    [800, 6, 1],
    [1150, 8, 0.55],
    [2900, 10, 0.35],
    [3900, 12, 0.16],
  ],
  o: [
    [420, 5, 1],
    [780, 7, 0.4],
    [2700, 10, 0.07],
  ],
};

/** Coro ("aah" u "ooh"): cuatro voces por nota con vibrato, filtradas con los formantes de la vocal. */
function choirChord(midis, dur, vowel, seed) {
  const attack = 0.7;
  const release = 1.5;
  const len = Math.round((dur + release) * SR);
  const src = [new Float32Array(len), new Float32Array(len)];
  const rand = rng(seed);
  let count = 0;
  for (const m of midis) {
    for (let v = 0; v < 4; v++) {
      count++;
      const base = mtof(m + (rand() - 0.5) * 0.16) / SR;
      const [gl, gr] = panGains((rand() - 0.5) * 1.4);
      const vibStep = ((4.7 + rand() * 1.0) * 2 * Math.PI * 32) / SR;
      let vib = rand() * 2 * Math.PI;
      const onset = 0.2 + rand() * 0.4;
      let ph = rand();
      let dt = base;
      for (let i = 0; i < len; i++) {
        if ((i & 31) === 0) {
          vib += vibStep;
          dt = base * (1 + 0.004 * smooth(onset, onset + 0.7, i / SR) * Math.sin(vib));
        }
        ph += dt;
        if (ph >= 1) ph -= 1;
        const s = sawAt(ph, dt);
        src[0][i] += s * gl;
        src[1][i] += s * gr;
      }
    }
  }
  const out = [new Float32Array(len), new Float32Array(len)];
  const norm = 2.2 / Math.sqrt(count);
  const breathGain = 0.02 * Math.sqrt(count);
  for (let ch = 0; ch < 2; ch++) {
    const bank = VOWELS[vowel].map(([f, q, g]) => ({ f: new SVF(f * (ch ? 1.02 : 0.98), q), g }));
    const breath = new SVF(5200, 0.8);
    const noise = rng(seed + 101 * (ch + 1));
    const x = src[ch];
    const dst = out[ch];
    for (let i = 0; i < len; i++) {
      let y = 0;
      for (let b = 0; b < bank.length; b++) {
        const flt = bank[b].f;
        flt.run(x[i]);
        y += bank[b].g * flt.k * flt.bp;
      }
      breath.run(noise() * 2 - 1);
      y += breathGain * breath.k * breath.bp;
      dst[i] = y * envAR(i / SR, dur, attack, release) * norm;
    }
  }
  return { L: out[0], R: out[1] };
}

/** Trompas: sierra + cuadrada con un filtro que "sopla" al empezar cada nota. */
function hornNote(midi, dur, vel, seed) {
  const release = 0.25;
  const len = Math.round((dur + release) * SR);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rand = rng(seed);
  const f0 = mtof(midi);
  const det = [0, 0.07, -0.07];
  const pans = [0, -0.4, 0.4];
  for (let v = 0; v < 3; v++) {
    const base = mtof(midi + det[v]) / SR;
    const [gl, gr] = panGains(pans[v]);
    const vibStep = ((4.9 + rand() * 0.5) * 2 * Math.PI * 32) / SR;
    let vib = rand() * 2 * Math.PI;
    let ph = rand();
    let dt = base;
    for (let i = 0; i < len; i++) {
      if ((i & 31) === 0) {
        vib += vibStep;
        dt = base * (1 + 0.0032 * smooth(0.3, 0.8, i / SR) * Math.sin(vib));
      }
      ph += dt;
      if (ph >= 1) ph -= 1;
      const s = sawAt(ph, dt) + 0.35 * squareAt(ph, dt);
      L[i] += s * gl;
      R[i] += s * gr;
    }
  }
  const fl = new SVF(1000, 0.9);
  const fr = new SVF(1000, 0.9);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    if ((i & 15) === 0) {
      const brass = (1 - Math.exp(-t / 0.035)) * (0.45 + 0.55 * Math.exp(-t / 0.35));
      const c = Math.min(8000, 300 + f0 * (1.8 + 6 * brass * vel));
      fl.set(c, 0.9);
      fr.set(c, 0.9);
    }
    const e = envAR(t, dur, 0.06, release) * 0.45;
    L[i] = Math.tanh(1.5 * fl.run(L[i]) * e);
    R[i] = Math.tanh(1.5 * fr.run(R[i]) * e);
  }
  return { L, R };
}

/** Violines (melodía): seis sierras desafinadas con vibrato, sin graves. */
function stringsNote(midi, dur, vel, seed) {
  const release = 0.45;
  const len = Math.round((dur + release) * SR);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rand = rng(seed);
  for (let v = 0; v < 6; v++) {
    const spread = v / 5 - 0.5;
    const base = mtof(midi + spread * 0.22) / SR;
    const [gl, gr] = panGains(spread * 1.5);
    const vibStep = ((5.2 + rand() * 0.6) * 2 * Math.PI * 32) / SR;
    let vib = rand() * 2 * Math.PI;
    const onset = 0.15 + rand() * 0.2;
    let ph = rand();
    let dt = base;
    for (let i = 0; i < len; i++) {
      if ((i & 31) === 0) {
        vib += vibStep;
        dt = base * (1 + 0.0045 * smooth(onset, onset + 0.4, i / SR) * Math.sin(vib));
      }
      ph += dt;
      if (ph >= 1) ph -= 1;
      const s = sawAt(ph, dt);
      L[i] += s * gl;
      R[i] += s * gr;
    }
  }
  const lpL = new SVF(6500, 0.6);
  const lpR = new SVF(6500, 0.6);
  const hpL = new SVF(260, 0.7);
  const hpR = new SVF(260, 0.7);
  const g = vel / Math.sqrt(6);
  for (let i = 0; i < len; i++) {
    const e = envAR(i / SR, dur, 0.13, release) * g;
    hpL.run(lpL.run(L[i]));
    hpR.run(lpR.run(R[i]));
    L[i] = hpL.hp * e;
    R[i] = hpR.hp * e;
  }
  return { L, R };
}

/** Cuerdas graves cortas (spiccato) para el ostinato. */
function spiccato(midi, vel, seed) {
  const len = Math.round(0.45 * SR);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rand = rng(seed);
  const det = [-0.07, 0.07, -0.03, 0.03];
  const pans = [-0.55, 0.55, -0.2, 0.2];
  for (let v = 0; v < 4; v++) {
    const dt = mtof(midi + det[v]) / SR;
    const [gl, gr] = panGains(pans[v]);
    let ph = rand();
    for (let i = 0; i < len; i++) {
      ph += dt;
      if (ph >= 1) ph -= 1;
      const s = sawAt(ph, dt) + 0.2 * squareAt(ph, dt);
      L[i] += s * gl;
      R[i] += s * gr;
    }
  }
  const fl = new SVF(2000, 1);
  const fr = new SVF(2000, 1);
  const bow = new SVF(2800, 0.9);
  const noise = rng(seed + 5);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    if ((i & 15) === 0) {
      const c = 450 + 3400 * vel * Math.exp(-t / 0.055);
      fl.set(c, 1);
      fr.set(c, 1);
    }
    const env = (1 - Math.exp(-t / 0.003)) * (0.22 * Math.exp(-t / 0.3) + 0.78 * Math.exp(-t / 0.08));
    bow.run(noise() * 2 - 1);
    const b = bow.k * bow.bp * 0.25 * Math.exp(-t / 0.014);
    L[i] = (fl.run(L[i]) * 0.5 + b) * env;
    R[i] = (fr.run(R[i]) * 0.5 + b) * env;
  }
  return { L, R };
}

/** Bajo: senoidal con armónicos y un poco de sierra filtrada, saturado para que se oiga en altavoces pequeños. */
function bassNote(midi, dur, seed) {
  const release = 0.35;
  const len = Math.round((dur + release) * SR);
  const out = new Float32Array(len);
  const f = mtof(midi);
  const w = (2 * Math.PI * f) / SR;
  const dt = f / SR;
  const lp = new SVF(260, 0.8);
  let sp = rng(seed)();
  for (let i = 0; i < len; i++) {
    sp += dt;
    if (sp >= 1) sp -= 1;
    const x = Math.sin(w * i) + 0.45 * Math.sin(2 * w * i) + 0.12 * Math.sin(3 * w * i) + 0.35 * lp.run(sawAt(sp, dt));
    out[i] = Math.tanh(1.4 * x * envAR(i / SR, dur, 0.025, release));
  }
  return out;
}

/** Dron grave que respira (filtro que se abre y se cierra despacio) con una octava inferior. */
function droneNote(midi, dur, seed) {
  const attack = 3;
  const release = 3.5;
  const len = Math.round((dur + release) * SR);
  const out = [new Float32Array(len), new Float32Array(len)];
  const rand = rng(seed);
  const sides = [
    [-0.09, 0.05],
    [0.09, -0.05],
  ];
  const wsub = (2 * Math.PI * mtof(midi - 12)) / SR;
  for (let ch = 0; ch < 2; ch++) {
    const lp = new SVF(300, 1.3);
    const ph = sides[ch].map(() => rand());
    const dts = sides[ch].map((d) => mtof(midi + d) / SR);
    const dst = out[ch];
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      if ((i & 63) === 0) lp.set(190 + 170 * (0.5 + 0.5 * Math.sin((2 * Math.PI * t) / 9.5 + ch * 1.3)), 1.3);
      let s = 0;
      for (let k = 0; k < 2; k++) {
        ph[k] += dts[k];
        if (ph[k] >= 1) ph[k] -= 1;
        s += sawAt(ph[k], dts[k]);
      }
      dst[i] = (lp.run(s * 0.5) + 0.22 * Math.sin(wsub * i)) * envAR(t, dur, attack, release);
    }
  }
  return { L: out[0], R: out[1] };
}

/** Campana (FM): el motivo del tema en la intro y en la pausa. */
function bellNote(midi, seed) {
  const f = mtof(midi);
  const tau = 1.8 * Math.pow(440 / f, 0.35);
  const len = Math.round(Math.min(7.5, tau * 5.5) * SR);
  const out = new Float32Array(len);
  const wc = (2 * Math.PI * f) / SR;
  const wm = wc * 3.5;
  const w2 = wc * 2;
  const w3 = wc * 5.43;
  const phase = rng(seed)() * 2 * Math.PI;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const index = 1.6 * Math.exp(-t / 0.28) + 0.22;
    const a = 1 - Math.exp(-t / 0.0015);
    out[i] =
      a *
      (Math.sin(wc * i + index * Math.sin(wm * i + phase)) * Math.exp(-t / tau) +
        0.22 * Math.sin(w2 * i) * Math.exp(-t / (tau * 0.45)) +
        0.07 * Math.sin(w3 * i) * Math.exp(-t / 0.12));
  }
  return out;
}

/** Arpegio punteado (semicorcheas) para dar movimiento. */
function pluck(midi, vel, seed) {
  const len = Math.round(0.7 * SR);
  const out = new Float32Array(len);
  const dt = mtof(midi) / SR;
  const lp = new SVF(2000, 1.1);
  let ph = rng(seed)();
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += dt;
    if (ph >= 1) ph -= 1;
    if ((i & 15) === 0) lp.set(400 + 4200 * vel * Math.exp(-t / 0.04), 1.1);
    out[i] = lp.run(sawAt(ph, dt) + 0.5 * squareAt(ph, dt)) * (1 - Math.exp(-t / 0.002)) * Math.exp(-t / 0.17);
  }
  return out;
}

// ---- percusión

const TAIKO = {
  low: { f0: 150, f1: 52, pt: 0.05, dec: 0.62, skin: 230, sq: 1.2, sd: 0.09, click: 0.22, len: 1.9 },
  mid: { f0: 240, f1: 110, pt: 0.035, dec: 0.34, skin: 420, sq: 1.3, sd: 0.055, click: 0.32, len: 1.1 },
  high: { f0: 430, f1: 310, pt: 0.02, dec: 0.13, skin: 980, sq: 1.5, sd: 0.03, click: 0.5, len: 0.5 },
};

/** Taiko: parche con caída de tono, modo inarmónico del parche, golpe de ruido y el chasquido de la baqueta. */
function taiko(kind, vel, seed) {
  const P = TAIKO[kind];
  const rand = rng(seed);
  const len = Math.round(P.len * SR);
  const out = new Float32Array(len);
  const skin = new SVF(P.skin * (0.95 + rand() * 0.1), P.sq);
  const click = new SVF(2600, 0.7);
  const f0 = P.f0 * (0.97 + rand() * 0.06);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    const f = P.f1 + (f0 - P.f1) * Math.exp(-t / P.pt);
    ph += (2 * Math.PI * f) / SR;
    const body =
      (Math.sin(ph) * Math.exp(-t / P.dec) + 0.25 * Math.sin(1.59 * ph) * Math.exp(-t / (P.dec * 0.45))) *
      (1 - Math.exp(-t / 0.0007));
    const n = rand() * 2 - 1;
    skin.run(n);
    click.run(n);
    const sk = skin.k * skin.bp * Math.exp(-t / P.sd) * 0.8;
    const cl = click.hp * Math.exp(-t / 0.005) * P.click * (0.6 + 0.4 * vel);
    out[i] = Math.tanh(1.4 * (body + sk + cl));
  }
  return out;
}

/** Golpe de caja "épico" (cuerpo + bordonera + chasquido), pensado para mucha reverb. */
function snare(vel, seed) {
  const rand = rng(seed);
  const len = Math.round(1.2 * SR);
  const out = new Float32Array(len);
  const bp = new SVF(1800, 0.8);
  const hp = new SVF(5000, 0.7);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * (180 + 60 * Math.exp(-t / 0.02))) / SR;
    const n = rand() * 2 - 1;
    bp.run(n);
    hp.run(n);
    out[i] = Math.tanh(
      1.2 *
        (0.9 * bp.k * bp.bp * Math.exp(-t / 0.17) +
          0.7 * Math.sin(ph) * Math.exp(-t / 0.06) +
          0.55 * hp.hp * Math.exp(-t / 0.014) * (0.6 + 0.4 * vel)),
    );
  }
  return out;
}

function hat(seed) {
  const rand = rng(seed);
  const len = Math.round(0.15 * SR);
  const out = new Float32Array(len);
  const hp = new SVF(7500, 0.7);
  for (let i = 0; i < len; i++) {
    hp.run(rand() * 2 - 1);
    out[i] = hp.hp * Math.exp(-i / SR / 0.03);
  }
  return out;
}

/** Platillo: ruido agudo con un poco de "metal" (cuadradas inarmónicas). */
function crash(seed) {
  const len = Math.round(4.5 * SR);
  const out = [new Float32Array(len), new Float32Array(len)];
  const freqs = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => (f * 2.1) / SR);
  for (let ch = 0; ch < 2; ch++) {
    const rand = rng(seed + 31 * ch);
    const hp = new SVF(4200, 0.7);
    const bp = new SVF(9000, 0.6);
    const ph = freqs.map(() => rand());
    const dst = out[ch];
    for (let i = 0; i < len; i++) {
      const t = i / SR;
      let m = 0;
      for (let k = 0; k < ph.length; k++) {
        ph[k] += freqs[k];
        if (ph[k] >= 1) ph[k] -= 1;
        m += ph[k] < 0.5 ? 1 : -1;
      }
      hp.run((rand() * 2 - 1) * 0.8 + m * 0.12);
      bp.run(hp.hp);
      dst[i] =
        (hp.hp * 0.7 + bp.k * bp.bp * 0.5) *
        (0.65 * Math.exp(-t / 1.25) + 0.35 * Math.exp(-t / 0.18)) *
        (1 - Math.exp(-t / 0.001));
    }
  }
  return { L: out[0], R: out[1] };
}

/** Platillo al revés: crece hasta el compás donde entra la siguiente sección. */
function reverseCymbal(dur, seed) {
  const len = Math.round(dur * SR);
  const out = [new Float32Array(len), new Float32Array(len)];
  for (let ch = 0; ch < 2; ch++) {
    const rand = rng(seed + 17 * ch);
    const hp = new SVF(3500, 0.7);
    const lp = new SVF(3000, 0.7);
    for (let i = 0; i < len; i++) {
      const u = i / len;
      if ((i & 31) === 0) lp.set(2500 + 11000 * Math.pow(u, 1.5), 0.7);
      hp.run(rand() * 2 - 1);
      lp.run(hp.hp);
      out[ch][i] = lp.lp * Math.pow(u, 2.6) * Math.min(1, (len - i) / (0.002 * SR));
    }
  }
  return { L: out[0], R: out[1] };
}

/** Subida de tensión: ruido con un filtro que sube y un tono que asciende. */
function riser(dur, seed) {
  const len = Math.round(dur * SR);
  const out = [new Float32Array(len), new Float32Array(len)];
  for (let ch = 0; ch < 2; ch++) {
    const rand = rng(seed + 13 * ch);
    const bp = new SVF(250, 2.5);
    let ph = 0;
    for (let i = 0; i < len; i++) {
      const u = i / len;
      if ((i & 31) === 0) bp.set(250 * Math.pow(24, u), 2.5);
      bp.run(rand() * 2 - 1);
      ph += (2 * Math.PI * 160 * Math.pow(4, u)) / SR;
      const fadeOut = Math.min(1, (len - i) / (0.02 * SR));
      out[ch][i] = (bp.k * bp.bp * Math.pow(u, 1.8) + 0.3 * Math.sin(ph) * u * u) * fadeOut;
    }
  }
  return { L: out[0], R: out[1] };
}

/** Impacto grave ("boom") al empezar cada sección. */
function impact(seed) {
  const rand = rng(seed);
  const len = Math.round(4 * SR);
  const out = new Float32Array(len);
  const lp = new SVF(170, 0.7);
  const hp = new SVF(900, 0.7);
  let ph = 0;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    ph += (2 * Math.PI * (30 + 55 * Math.exp(-t / 0.22))) / SR;
    const n = rand() * 2 - 1;
    lp.run(n);
    hp.run(n);
    const x = Math.sin(ph) * Math.exp(-t / 1.2) + 1.6 * lp.lp * Math.exp(-t / 0.3) + 0.35 * hp.hp * Math.exp(-t / 0.004);
    out[i] = Math.tanh(1.8 * x * (1 - Math.exp(-t / 0.0006)));
  }
  return out;
}

/** "Braam": acorde grave de metales distorsionados con un filtro que se abre de golpe. */
function braam(midis, seed) {
  const len = Math.round(5.5 * SR);
  const L = new Float32Array(len);
  const R = new Float32Array(len);
  const rand = rng(seed);
  const det = [-0.2, -0.07, 0.07, 0.2];
  const pans = [-0.75, -0.25, 0.25, 0.75];
  for (const m of midis) {
    for (let v = 0; v < 4; v++) {
      const dt = mtof(m + det[v]) / SR;
      const [gl, gr] = panGains(pans[v]);
      let ph = rand();
      for (let i = 0; i < len; i++) {
        ph += dt;
        if (ph >= 1) ph -= 1;
        const s = sawAt(ph, dt);
        L[i] += s * gl;
        R[i] += s * gr;
      }
    }
  }
  const dsub = mtof(midis[0] - 12) / SR;
  let sp = rand();
  for (let i = 0; i < len; i++) {
    sp += dsub;
    if (sp >= 1) sp -= 1;
    const s = 0.35 * squareAt(sp, dsub);
    L[i] += s;
    R[i] += s;
  }
  const fl = new SVF(200, 1.1);
  const fr = new SVF(200, 1.1);
  const norm = 1 / Math.sqrt(midis.length * 4);
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    if ((i & 15) === 0) {
      const c = 110 + 2300 * (1 - Math.exp(-t / 0.08)) * (0.2 + 0.8 * Math.exp(-t / 0.8));
      fl.set(c, 1.1);
      fr.set(c, 1.1);
    }
    const env = (1 - Math.exp(-t / 0.01)) * Math.exp(-t / 1.6);
    L[i] = Math.tanh(2.2 * fl.run(L[i]) * norm) * env;
    R[i] = Math.tanh(2.2 * fr.run(R[i]) * norm) * env;
  }
  return { L, R };
}

/** Gota de lluvia: chasquido corto de ruido filtrado. */
function droplet(seed) {
  const rand = rng(seed);
  const len = Math.round((0.01 + rand() * 0.02) * SR);
  const out = new Float32Array(len);
  const bp = new SVF(2500 + rand() * 5000, 3);
  const tau = 0.002 + rand() * 0.006;
  for (let i = 0; i < len; i++) {
    const t = i / SR;
    bp.run(rand() * 2 - 1);
    out[i] = bp.k * bp.bp * Math.exp(-t / tau) * (1 - Math.exp(-t / 0.0004));
  }
  return out;
}

// ---------------------------------------------------------------- composición

// Acordes en re menor: colchón, coro, bajo, nota base del ostinato y arpegio.
const CH = {
  Dm: { pad: [50, 53, 57, 62], choir: [57, 62, 65, 69], bass: 38, root: 50, arp: [62, 65, 69, 74] },
  Bb: { pad: [50, 53, 58, 62], choir: [58, 62, 65, 70], bass: 34, root: 46, arp: [62, 65, 70, 74] },
  F: { pad: [48, 53, 57, 60], choir: [57, 60, 65, 69], bass: 29, root: 41, arp: [60, 65, 69, 72] },
  C: { pad: [48, 52, 55, 60], choir: [55, 60, 64, 67], bass: 36, root: 48, arp: [60, 64, 67, 72] },
  Gm: { pad: [50, 55, 58, 62], choir: [55, 58, 62, 67], bass: 31, root: 43, arp: [62, 67, 70, 74] },
  A: { pad: [49, 52, 57, 61], choir: [57, 61, 64, 69], bass: 33, root: 45, arp: [61, 64, 69, 73] },
};
const PROG = ['Dm', 'Bb', 'F', 'C', 'Dm', 'Bb', 'Gm', 'A'];
const INTRO = ['Dm', 'Dm', 'Bb', 'A'];
const BRAAM_DM = [38, 45, 50, 53];

// Tema principal (8 compases): [pulso, duración en pulsos, nota MIDI]
const THEME = [
  [[0, 1, 69], [1, 1.5, 74], [2.5, 0.5, 76], [3, 1, 77]], // Dm  la-re-mi-fa
  [[0, 2, 77], [2, 1, 74], [3, 1, 70]], // Bb
  [[0, 3, 72], [3, 1, 69]], // F
  [[0, 2, 67], [2, 1, 72], [3, 1, 76]], // C
  [[0, 1.5, 77], [1.5, 0.5, 76], [2, 1, 74], [3, 1, 81]], // Dm
  [[0, 2, 82], [2, 1, 81], [3, 1, 77]], // Bb
  [[0, 2, 79], [2, 1, 82], [3, 0.5, 81], [3.5, 0.5, 79]], // Gm
  [[0, 1, 81], [1, 1, 76], [2, 2, 73]], // A
];
// Final alternativo de los dos últimos compases (la segunda vez y en el clímax): se queda arriba.
const THEME_END = [
  [[0, 2, 82], [2, 1, 81], [3, 1, 79]],
  [[0, 4, 81]],
];

function sectionOf(bar) {
  if (bar < 4) return 'intro';
  if (bar < 12) return 'build';
  if (bar < 28) return 'theme';
  if (bar < 36) return 'break';
  if (bar < 44) return 'climax';
  return 'outro';
}
const chordAt = (bar) => (bar < 4 ? INTRO[bar] : bar >= 44 ? INTRO[bar - 44] : PROG[(bar - 4) % 8]);
const at = (bar, beat = 0) => bar * BAR + beat * BEAT;

// Lluvia: intensidad por compás (más presente en la intro, la pausa y el final).
const RAIN = [[0, 1], [4, 1], [8, 0.5], [12, 0.3], [28, 0.3], [29.5, 0.8], [35, 0.8], [36, 0.25], [44, 0.25], [45.5, 1], [48, 1]];
function rainLevel(sec) {
  const b = sec / BAR;
  for (let k = 1; k < RAIN.length; k++) {
    if (b <= RAIN[k][0]) {
      const [b0, v0] = RAIN[k - 1];
      const [b1, v1] = RAIN[k];
      return v0 + ((v1 - v0) * (b - b0)) / (b1 - b0);
    }
  }
  return RAIN[RAIN.length - 1][1];
}

const events = {};
const ducks = [];
const human = rng(20261117);
let seedCounter = 1;
const jitter = (ms) => ((human() - 0.5) * 2 * ms) / 1000;
const vary = (v, amount = 0.05) => v * (1 + (human() - 0.5) * 2 * amount);

function add(stem, t, make, gain = 1, pan = 0) {
  (events[stem] = events[stem] || []).push({ t, make, gain, pan, seed: seedCounter++ * 7919 });
}

/** Los golpes graves "empujan" al colchón (compresión lateral): da el bombeo típico del género. */
function duck(t, depth) {
  ducks.push([t, depth]);
}

function phrase(stem, bar, notes, synth, { shift = 0, gain = 1, panAlt = 0 } = {}) {
  notes.forEach(([beat, dur, midi], k) => {
    const m = midi + shift;
    const v = vary(gain);
    add(stem, at(bar, beat) + jitter(5), (s) => synth(m, dur * BEAT, v, s), v, panAlt ? (k % 2 ? panAlt : -panAlt) : 0);
  });
}

function melody(stem, firstBar, synth, { shift = 0, gain = 1, variant = false }) {
  for (let k = 0; k < 8; k++) phrase(stem, firstBar + k, variant && k >= 6 ? THEME_END[k - 6] : THEME[k], synth, { shift, gain });
}

const GROOVE = {
  low: [[0, 1], [6, 0.82], [10, 0.9]],
  mid: [[4, 0.72], [12, 0.8], [14, 0.45]],
  snare: [[8, 0.95]],
  high: [[2, 0.35], [3, 0.45], [7, 0.38], [11, 0.45], [13, 0.32], [15, 0.5]],
};

function hit(kind, bar, step, vel, pan = 0) {
  const t = at(bar, step / 4) + jitter(3);
  const v = vary(vel);
  if (kind === 'hat') add('hats', t, (s) => hat(s), v, pan);
  else if (kind === 'snare') add('drums', t, (s) => snare(v, s), v, pan);
  else add('drums', t, (s) => taiko(kind, v, s), v, pan);
  if (kind === 'low') duck(t, 0.3 * v);
  if (kind === 'snare') duck(t, 0.1 * v);
}

function groove(bar, { climax = false, until = 16 } = {}) {
  for (const [st, v] of GROOVE.low) if (st < until) hit('low', bar, st, v);
  for (const [st, v] of GROOVE.mid) if (st < until) hit('mid', bar, st, v, st === 12 ? -0.25 : 0.25);
  for (const [st, v] of GROOVE.snare) if (st < until) hit('snare', bar, st, v);
  for (const [st, v] of GROOVE.high) if (st < until) hit('high', bar, st, v, st % 2 ? 0.4 : -0.4);
  if (climax) {
    if (until > 12) hit('snare', bar, 12, 0.42);
    if (until > 14) hit('low', bar, 14, 0.6);
  }
  for (let k = 0; k < (climax ? 16 : 8); k++) {
    const st = climax ? k : k * 2;
    if (st < until) hit('hat', bar, st, climax ? (k % 2 ? 0.28 : 0.42) : k % 2 ? 0.42 : 0.3, 0.3);
  }
}

/** Redoble que crece hasta el siguiente compás. */
function fill(bar, from, kinds, v0, v1) {
  for (let st = from; st < 16; st++) {
    const k = (st - from) / Math.max(1, 15 - from);
    hit(kinds[st % kinds.length], bar, st, v0 + (v1 - v0) * k, st % 2 ? 0.3 : -0.3);
  }
}

function arrange() {
  // ---- colchón (los acordes iguales seguidos se unen)
  for (let bar = 0; bar < BARS; ) {
    const sec = sectionOf(bar);
    const name = chordAt(bar);
    let span = 1;
    while (bar + span < BARS && chordAt(bar + span) === name && sectionOf(bar + span) === sec) span++;
    const k = Math.max(0, Math.min(1, (bar - 4) / 7));
    const o = {
      intro: { cutoff: 650, attack: 1.6, gain: 0.55 },
      build: { cutoff: 750 + 1000 * k, attack: 0.9, gain: 0.6 + 0.25 * k },
      theme: { cutoff: 2100, attack: 0.5, gain: 0.8 },
      break: { cutoff: 900, attack: 1.2, gain: 0.7 },
      climax: { cutoff: 2700, attack: 0.4, gain: 0.95 },
      outro: { cutoff: 650, attack: 1.6, gain: 0.55 },
    }[sec];
    const dur = span * BAR + 0.08;
    const notes = CH[name].pad;
    add('pads', at(bar), (s) => padChord(notes, dur, { cutoff: o.cutoff, attack: o.attack }, s), o.gain);
    bar += span;
  }

  // ---- dron: el del final atraviesa el corte del bucle y sigue sonando en la intro
  add('drone', at(44), (s) => droneNote(38, 8 * BAR, s), 1);
  add('drone', at(28), (s) => droneNote(38, 8 * BAR - 1, s), 0.9);

  // ---- lluvia (además del fondo continuo que se genera en renderStem)
  const drops = rng(77);
  for (let k = 0; k < 4200; k++) {
    const t = drops() * LOOP;
    add('rain', t, (s) => droplet(s), (0.4 + drops() * 0.6) * rainLevel(t), drops() * 1.6 - 0.8);
  }

  // ---- bajo
  for (let bar = 8; bar < 44; bar++) {
    const sec = sectionOf(bar);
    if (sec === 'break') continue;
    const note = CH[chordAt(bar)].bass;
    add('bass', at(bar), (s) => bassNote(note, BAR - 0.06, s), sec === 'build' ? 0.55 : 1);
  }
  add('bass', at(44), (s) => bassNote(38, 2 * BAR, s), 1);

  // ---- ostinato de cuerdas graves (corcheas; semicorcheas en el clímax)
  const OST = [0, 0, 7, 0, 12, 0, 7, 0];
  const PEDAL = [0, 0, 0, 12, 0, 0, 12, 0];
  const ACC = [1, 0.62, 0.72, 0.95, 0.66, 0.72, 0.92, 0.66];
  const ostinato = (bar, { pedal = false, sixteenths = false, level }) => {
    const root = pedal ? 50 : CH[chordAt(bar)].root;
    const pattern = pedal ? PEDAL : OST;
    for (let p = 0; p < 8; p++) {
      const m = root + pattern[p];
      for (const [off, mul] of sixteenths ? [[0, 1], [0.25, 0.7]] : [[0, 1]]) {
        const v = vary(level * ACC[p] * mul);
        add('ost', at(bar, p * 0.5 + off) + jitter(4), (s) => spiccato(m, v, s), v);
      }
    }
  };
  for (let bar = 4; bar < 12; bar++) ostinato(bar, { pedal: bar < 8, level: 0.45 + 0.045 * (bar - 4) });
  for (let bar = 12; bar < 28; bar++) ostinato(bar, { level: 0.85 });
  for (let bar = 32; bar < 36; bar++) ostinato(bar, { pedal: true, level: 0.4 + 0.1 * (bar - 32) });
  for (let bar = 36; bar < 44; bar++) ostinato(bar, { sixteenths: true, level: 0.9 });

  // ---- coro
  for (const [from, to, vowel, gain] of [
    [8, 12, 'o', 0.55],
    [12, 28, 'a', 0.8],
    [28, 36, 'o', 0.75],
    [36, 44, 'a', 1],
  ]) {
    for (let bar = from; bar < to; bar++) {
      const notes = CH[chordAt(bar)].choir;
      add('choir', at(bar), (s) => choirChord(notes, BAR + 0.1, vowel, s), gain);
    }
  }
  add('choir', at(44), (s) => choirChord(CH.Dm.choir, 2 * BAR, 'o', s), 0.7);

  // ---- arpegio
  const ARP = [0, 1, 2, 3, 2, 1, 2, 3];
  for (const [from, to, v0, v1] of [
    [8, 12, 0.35, 0.6],
    [36, 44, 0.65, 0.65],
  ]) {
    for (let bar = from; bar < to; bar++) {
      const tones = CH[chordAt(bar)].arp;
      const level = v0 + ((v1 - v0) * (bar - from)) / Math.max(1, to - from - 1);
      for (let st = 0; st < 16; st++) {
        const m = tones[ARP[st % 8]] + (st >= 8 ? 12 : 0);
        const v = level * (st % 4 === 0 ? 1 : 0.75);
        add('arp', at(bar, st / 4) + jitter(2), (s) => pluck(m, v, s), v, st % 2 ? 0.35 : -0.35);
      }
    }
  }

  // ---- campana: anticipa el tema en la intro, lo canta en la pausa y despide en el final
  const bell = (m, d, v, s) => bellNote(m, s);
  phrase('bell', 1, THEME[0], bell, { gain: 0.85, panAlt: 0.25 });
  phrase('bell', 2, THEME[1], bell, { gain: 0.8, panAlt: 0.25 });
  phrase('bell', 3, [[0, 4, 69]], bell, { gain: 0.8 });
  for (let k = 0; k < 4; k++) phrase('bell', 28 + k, THEME[k], bell, { gain: 0.9, panAlt: 0.25 });
  phrase('bell', 45, [[0, 1, 77], [1, 1, 76], [2, 2, 74]], bell, { gain: 0.8, panAlt: 0.25 });
  phrase('bell', 46, [[0, 1, 74], [1, 1, 72], [2, 2, 70]], bell, { gain: 0.75, panAlt: 0.25 });
  phrase('bell', 47, [[0, 2, 69], [2, 2, 73]], bell, { gain: 0.7, panAlt: 0.25 });

  // ---- melodía: trompas (y violines una octava arriba la segunda vez y en el clímax)
  const horn = (m, d, v, s) => hornNote(m, d + 0.06, v, s);
  const violins = (m, d, v, s) => stringsNote(m, d + 0.06, v, s);
  melody('horns', 12, horn, { shift: -12, gain: 0.85 });
  melody('horns', 20, horn, { shift: -12, gain: 0.95, variant: true });
  melody('strings', 20, violins, { gain: 0.85, variant: true });
  for (let k = 4; k < 8; k++) phrase('strings', 28 + k, THEME[k], violins, { gain: 0.5 });
  melody('horns', 36, horn, { shift: -12, gain: 1, variant: true });
  melody('strings', 36, violins, { gain: 1, variant: true });
  phrase('horns', 44, [[0, 6, 62]], horn, { gain: 1 });
  phrase('strings', 44, [[0, 6, 74]], violins, { gain: 0.9 });

  // ---- golpes: braams, impactos, platillos, subidas
  for (const [bar, gain] of [[12, 0.9], [16, 0.7], [20, 0.9], [24, 0.7], [36, 1], [40, 0.8], [44, 1]]) {
    add('braam', at(bar), (s) => braam(BRAAM_DM, s), gain);
    duck(at(bar), 0.3 * gain);
  }
  for (const [bar, gain] of [[4, 0.45], [12, 1], [20, 0.8], [28, 0.7], [36, 1], [44, 1]]) {
    add('impact', at(bar), (s) => impact(s), gain);
    duck(at(bar), 0.5 * gain);
  }
  for (const [bar, gain] of [[12, 1], [20, 0.75], [36, 1], [40, 0.75], [44, 1]]) add('fx', at(bar), (s) => crash(s), gain);
  for (const [bar, gain] of [[4, 0.4], [12, 0.8], [20, 0.8], [36, 0.8], [44, 0.8]]) {
    add('fx', at(bar) - 2 * BEAT, (s) => reverseCymbal(2 * BEAT, s), gain);
  }
  for (const bar of [12, 36]) add('fx', at(bar) - 2 * BAR, (s) => riser(2 * BAR, s), 0.9);

  // ---- tambores
  for (let bar = 4; bar < 8; bar++) hit('low', bar, 0, 0.5 + (bar - 4) * 0.07);
  for (let bar = 8; bar < 12; bar++) {
    hit('low', bar, 0, 0.78);
    if (bar < 11) {
      hit('low', bar, 10, 0.6);
      hit('mid', bar, 8, 0.55, 0.25);
    }
    for (let st = 0; st < (bar < 11 ? 16 : 8); st += 2) hit('high', bar, st, 0.22 + 0.04 * (bar - 8) + (st % 4 === 2 ? 0.06 : 0), st % 4 ? 0.4 : -0.4);
  }
  fill(11, 8, ['mid', 'mid', 'low'], 0.35, 1);
  for (let bar = 12; bar < 28; bar++) groove(bar, { until: bar === 19 ? 12 : bar === 27 ? 8 : 16 });
  fill(19, 12, ['high'], 0.5, 0.85);
  fill(27, 8, ['low', 'mid'], 0.5, 1);
  hit('low', 28, 0, 0.95);
  hit('low', 32, 0, 0.5);
  hit('low', 33, 0, 0.6);
  hit('low', 34, 0, 0.7);
  hit('low', 34, 8, 0.6);
  fill(35, 0, ['mid', 'high'], 0.3, 1);
  for (let st = 12; st < 16; st++) hit('snare', 35, st, 0.45 + 0.12 * (st - 12));
  for (let bar = 36; bar < 44; bar++) groove(bar, { climax: true, until: bar === 39 ? 12 : bar === 43 ? 8 : 16 });
  fill(39, 12, ['high'], 0.55, 0.9);
  fill(43, 8, ['low', 'mid'], 0.6, 1);
  hit('snare', 43, 15, 0.9);
  hit('low', 44, 0, 1);
  hit('snare', 44, 0, 0.8);
}

// ---------------------------------------------------------------- mezcla

// Cada grupo se ajusta a una sonoridad objetivo (LUFS) y se envía a la reverb / al eco.
const STEMS = [
  { name: 'drums', bus: 'dry', rev: 0.32, dly: 0, lufs: -16 },
  { name: 'hats', bus: 'dry', rev: 0.12, dly: 0, lufs: -27 },
  { name: 'braam', bus: 'dry', rev: 0.45, dly: 0, lufs: -18.5 },
  { name: 'impact', bus: 'dry', rev: 0.3, dly: 0, lufs: -21 },
  { name: 'fx', bus: 'dry', rev: 0.35, dly: 0, lufs: -25 },
  { name: 'horns', bus: 'dry', rev: 0.4, dly: 0.04, lufs: -17.5 },
  { name: 'strings', bus: 'dry', rev: 0.45, dly: 0.08, lufs: -19.5 },
  { name: 'ost', bus: 'duck', rev: 0.28, dly: 0, lufs: -21 },
  { name: 'pads', bus: 'duck', rev: 0.35, dly: 0, lufs: -23 },
  { name: 'choir', bus: 'duck', rev: 0.5, dly: 0, lufs: -23.5 },
  { name: 'bass', bus: 'duck', rev: 0.04, dly: 0, lufs: -21 },
  { name: 'arp', bus: 'duck', rev: 0.25, dly: 0.35, lufs: -27 },
  { name: 'bell', bus: 'dry', rev: 0.45, dly: 0.3, lufs: -22 },
  { name: 'drone', bus: 'dry', rev: 0.15, dly: 0, lufs: -27 },
  { name: 'rain', bus: 'dry', rev: 0.08, dly: 0, lufs: -31 },
];

const wrap = (t) => ((t % LOOP) + LOOP) % LOOP;

/** Posiciones en el búfer de un sonido que empieza en "t" (s del bucle): la normal y, si llega al final, la que da la vuelta. */
function placements(t, len) {
  const start = Math.round(wrap(t) * SR);
  return start + len > LOOP_N - PRE_N ? [PRE_N + start, PRE_N + start - LOOP_N] : [PRE_N + start];
}

function renderRainBed(L, R) {
  const bp = [new SVF(2300, 0.45), new SVF(2300, 0.45)];
  const hp = [new SVF(700, 0.7), new SVF(700, 0.7)];
  const body = [new SVF(500, 0.6), new SVF(500, 0.6)];
  const out = [L, R];
  for (let i = 0; i < N; i++) {
    const li = (i - PRE_N + LOOP_N) % LOOP_N;
    const g = 0.6 * rainLevel(li / SR);
    for (let ch = 0; ch < 2; ch++) {
      const n = hashNoise(li, 11 + ch);
      bp[ch].run(n);
      hp[ch].run(bp[ch].k * bp[ch].bp);
      body[ch].run(n);
      out[ch][i] += (hp[ch].hp + 0.25 * body[ch].lp) * g;
    }
  }
}

function renderStem(name, L, R) {
  for (const e of events[name] || []) {
    const sig = e.make(e.seed);
    const stereo = !(sig instanceof Float32Array);
    const len = stereo ? sig.L.length : sig.length;
    const [gl, gr] = stereo ? [e.gain, e.gain] : panGains(e.pan).map((x) => x * e.gain);
    for (const p of placements(e.t, len)) {
      const from = Math.max(0, -p);
      const to = Math.min(len, N - p);
      if (stereo) {
        for (let i = from; i < to; i++) {
          L[p + i] += sig.L[i] * gl;
          R[p + i] += sig.R[i] * gr;
        }
      } else {
        for (let i = from; i < to; i++) {
          L[p + i] += sig[i] * gl;
          R[p + i] += sig[i] * gr;
        }
      }
    }
  }
  if (name === 'rain') renderRainBed(L, R);
}

/** Sonoridad integrada (ITU-R BS.1770: ponderación K y puertas de -70 LUFS y -10 LU) entre dos muestras. */
function loudness(L, R, from = PRE_N, to = N) {
  const stages = () => [
    new Biquad([1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]),
    new Biquad([1, -2, 1, -1.99004745483398, 0.99007225036621]),
  ];
  const kl = stages();
  const kr = stages();
  const sub = Math.round(0.1 * SR);
  const count = Math.floor((to - from) / sub);
  const acc = new Float64Array(count);
  for (let j = 0; j < count; j++) {
    let sum = 0;
    for (let i = from + j * sub, end = i + sub; i < end; i++) {
      const yl = kl[1].run(kl[0].run(L[i]));
      const yr = kr[1].run(kr[0].run(R[i]));
      sum += yl * yl + yr * yr;
    }
    acc[j] = sum / sub;
  }
  const blocks = [];
  for (let j = 0; j + 4 <= count; j++) blocks.push((acc[j] + acc[j + 1] + acc[j + 2] + acc[j + 3]) / 4);
  const lk = (v) => -0.691 + 10 * Math.log10(v);
  const mean = (list) => list.reduce((a, b) => a + b, 0) / list.length;
  let gated = blocks.filter((v) => v > 0 && lk(v) > -70);
  if (!gated.length) return -Infinity;
  const relative = lk(mean(gated)) - 10;
  gated = gated.filter((v) => lk(v) > relative);
  return lk(mean(gated));
}

function scale(pair, gain) {
  for (const ch of pair) for (let i = 0; i < ch.length; i++) ch[i] *= gain;
}

function mixInto(dst, src, gain) {
  for (let ch = 0; ch < 2; ch++) {
    const d = dst[ch];
    const s = src[ch];
    for (let i = 0; i < d.length; i++) d[i] += s[i] * gain;
  }
}

/** Reverb de sala grande: red de 8 líneas de retardo con matriz de Householder y amortiguación de agudos. */
function reverb(L, R, { rt60 = 3.2, preDelay = 0.024, damp = 0.32 } = {}) {
  const lens = [1447, 1693, 1949, 2213, 2477, 2741, 3011, 3299];
  const lines = lens.map((d) => new Float32Array(d));
  const pos = new Int32Array(8);
  const fb = lens.map((d) => Math.pow(10, (-3 * d) / (rt60 * SR)));
  const lp = new Float64Array(8);
  const y = new Float64Array(8);
  const inL = [Biquad.highpass(220), Biquad.lowpass(8500)];
  const inR = [Biquad.highpass(220), Biquad.lowpass(8500)];
  const pd = Math.round(preDelay * SR);
  const pdL = new Float32Array(pd);
  const pdR = new Float32Array(pd);
  let pp = 0;
  const apL = [new Allpass(229, 0.62), new Allpass(173, 0.62), new Allpass(611, 0.55), new Allpass(449, 0.55)];
  const apR = [new Allpass(241, 0.62), new Allpass(167, 0.62), new Allpass(593, 0.55), new Allpass(461, 0.55)];
  for (let i = 0; i < L.length; i++) {
    const a0 = inL[1].run(inL[0].run(L[i]));
    const b0 = inR[1].run(inR[0].run(R[i]));
    let a = pdL[pp];
    let b = pdR[pp];
    pdL[pp] = a0;
    pdR[pp] = b0;
    pp = pp + 1 === pd ? 0 : pp + 1;
    for (let k = 0; k < 4; k++) {
      a = apL[k].run(a);
      b = apR[k].run(b);
    }
    let sum = 0;
    for (let k = 0; k < 8; k++) {
      const o = lines[k][pos[k]];
      lp[k] = o + damp * (lp[k] - o);
      y[k] = lp[k];
      sum += y[k];
    }
    sum *= 0.25;
    L[i] = y[0] - y[2] + y[4] - y[6];
    R[i] = y[1] - y[3] + y[5] - y[7];
    for (let k = 0; k < 8; k++) {
      const input = (k & 1 ? b : a) * (k & 2 ? -1 : 1);
      lines[k][pos[k]] = fb[k] * (y[k] - sum) + input;
      pos[k] = pos[k] + 1 === lens[k] ? 0 : pos[k] + 1;
    }
  }
}

/** Eco de ida y vuelta (izquierda a corchea con puntillo, derecha a negra). */
function pingPong(L, R, { left = 0.75 * BEAT, right = BEAT, feedback = 0.35, tone = 3500 } = {}) {
  const nl = Math.round(left * SR);
  const nr = Math.round(right * SR);
  const bl = new Float32Array(nl);
  const br = new Float32Array(nr);
  let pl = 0;
  let pr = 0;
  const fl = new SVF(tone, 0.7);
  const fr = new SVF(tone, 0.7);
  for (let i = 0; i < L.length; i++) {
    const ol = bl[pl];
    const or = br[pr];
    const input = (L[i] + R[i]) * 0.5;
    fl.run(or);
    fr.run(ol);
    bl[pl] = input + feedback * fl.lp;
    br[pr] = feedback * fr.lp;
    pl = pl + 1 === nl ? 0 : pl + 1;
    pr = pr + 1 === nr ? 0 : pr + 1;
    L[i] = ol;
    R[i] = or;
  }
}

function duckEnvelope() {
  const env = new Float32Array(N).fill(1);
  const len = Math.round(1 * SR);
  const att = Math.round(0.006 * SR);
  const shape = new Float32Array(len);
  for (let i = 0; i < len; i++) shape[i] = i < att ? i / att : Math.exp(-(i - att) / (0.22 * SR));
  for (const [t, depth] of ducks) {
    for (const p of placements(t, len)) {
      for (let i = Math.max(0, -p); i < len && p + i < N; i++) env[p + i] *= 1 - depth * shape[i];
    }
  }
  return env;
}

/** Compresor suave del máster (detector RMS, rodilla blanda). */
function compress(L, R, { threshold = -20, ratio = 1.8, attack = 0.025, release = 0.3, knee = 6 } = {}) {
  const aA = Math.exp(-1 / (attack * SR));
  const aR = Math.exp(-1 / (release * SR));
  const aD = Math.exp(-1 / (0.01 * SR));
  const slope = 1 - 1 / ratio;
  let ms = 0;
  let gDb = 0;
  for (let i = 0; i < L.length; i++) {
    ms = aD * ms + (1 - aD) * Math.max(L[i] * L[i], R[i] * R[i]);
    const over = 10 * Math.log10(ms + 1e-12) - threshold;
    let target = 0;
    if (over >= knee / 2) target = -over * slope;
    else if (over > -knee / 2) target = (-slope * (over + knee / 2) ** 2) / (2 * knee);
    gDb = target < gDb ? aA * gDb + (1 - aA) * target : aR * gDb + (1 - aR) * target;
    const g = Math.pow(10, gDb / 20);
    L[i] *= g;
    R[i] *= g;
  }
}

/** Limitador con anticipación: ningún pico pasa de "ceiling". */
function limit(L, R, ceiling, { lookahead = 0.004, release = 0.12 } = {}) {
  const n = L.length;
  const g = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = Math.max(Math.abs(L[i]), Math.abs(R[i]));
    g[i] = p > ceiling ? ceiling / p : 1;
  }
  const step = 1 / Math.round(lookahead * SR);
  for (let i = n - 2; i >= 0; i--) g[i] = Math.min(g[i], g[i + 1] + step);
  const rel = 1 - Math.exp(-1 / (release * SR));
  let cur = g[0];
  let reduced = 0;
  for (let i = 0; i < n; i++) {
    cur = Math.min(g[i], cur + (1 - cur) * rel);
    if (cur < 0.999) reduced++;
    L[i] *= cur;
    R[i] *= cur;
  }
  return reduced / n;
}

function peakDb(L, R, from = PRE_N, to = N) {
  let p = 0;
  for (let i = from; i < to; i++) p = Math.max(p, Math.abs(L[i]), Math.abs(R[i]));
  return 20 * Math.log10(p);
}

// ---------------------------------------------------------------- salida

function encode(L, R) {
  const pcm = new Float32Array(LOOP_N * 2);
  for (let i = 0; i < LOOP_N; i++) {
    pcm[2 * i] = L[PRE_N + i];
    pcm[2 * i + 1] = R[PRE_N + i];
  }
  const tmp = path.join(os.tmpdir(), `vx-music-${process.pid}.f32`);
  fs.writeFileSync(tmp, Buffer.from(pcm.buffer));
  const input = ['-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', tmp];
  try {
    fs.mkdirSync(path.dirname(OUT_OGG), { recursive: true });
    execFileSync('ffmpeg', ['-y', '-v', 'error', ...input, '-c:a', 'libvorbis', '-q:a', '5', OUT_OGG]);
    fs.mkdirSync(path.dirname(OUT_MP3), { recursive: true });
    const end = LOOP - 3.5;
    execFileSync('ffmpeg', ['-y', '-v', 'error', ...input, '-af', `afade=t=out:st=${end}:d=3.5`, '-c:a', 'libmp3lame', '-b:a', '192k', OUT_MP3]);
    if (ANALYSIS_DIR) {
      try {
        fs.mkdirSync(ANALYSIS_DIR, { recursive: true });
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', OUT_OGG, '-lavfi', 'showspectrumpic=s=1600x640:legend=1:scale=log:fscale=log:color=intensity', path.join(ANALYSIS_DIR, 'espectro.png')]);
        execFileSync('ffmpeg', ['-y', '-v', 'error', '-i', OUT_OGG, '-lavfi', 'showwavespic=s=1600x300:split_channels=1', '-frames:v', '1', path.join(ANALYSIS_DIR, 'onda.png')]);
      } catch (e) {
        console.log(`  (no se pudo generar el análisis: ${e.message.split('\n')[0]})`);
      }
    }
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  for (const f of [OUT_OGG, OUT_MP3]) console.log(`  ✔ ${path.relative(ROOT, f)} (${(fs.statSync(f).size / 1048576).toFixed(1)} MB)`);
}

function main() {
  const started = Date.now();
  console.log(`Componiendo la música del menú (${BARS} compases a ${BPM} bpm, ${LOOP.toFixed(0)} s)…`);
  arrange();
  const bus = {
    dry: [new Float32Array(N), new Float32Array(N)],
    duck: [new Float32Array(N), new Float32Array(N)],
    rev: [new Float32Array(N), new Float32Array(N)],
    dly: [new Float32Array(N), new Float32Array(N)],
  };
  const stem = [new Float32Array(N), new Float32Array(N)];
  for (const cfg of STEMS) {
    stem[0].fill(0);
    stem[1].fill(0);
    renderStem(cfg.name, stem[0], stem[1]);
    const lufs = loudness(stem[0], stem[1]);
    const gainDb = Number.isFinite(lufs) ? cfg.lufs - lufs : -Infinity;
    const gain = dbToGain(gainDb);
    console.log(`  ${cfg.name.padEnd(8)} ${(events[cfg.name] || []).length.toString().padStart(5)} sonidos  ${lufs.toFixed(1)} LUFS → ${gainDb >= 0 ? '+' : ''}${gainDb.toFixed(1)} dB`);
    mixInto(bus[cfg.bus], stem, gain);
    if (cfg.rev) mixInto(bus.rev, stem, gain * cfg.rev);
    if (cfg.dly) mixInto(bus.dly, stem, gain * cfg.dly);
  }

  const env = duckEnvelope();
  for (let ch = 0; ch < 2; ch++) for (let i = 0; i < N; i++) bus.dry[ch][i] += bus.duck[ch][i] * env[i];
  const dryLufs = loudness(bus.dry[0], bus.dry[1]);

  pingPong(bus.dly[0], bus.dly[1]);
  scale(bus.dly, dbToGain(dryLufs - 17 - loudness(bus.dly[0], bus.dly[1])));
  mixInto(bus.rev, bus.dly, 0.3);
  reverb(bus.rev[0], bus.rev[1]);
  scale(bus.rev, dbToGain(dryLufs - 9 - loudness(bus.rev[0], bus.rev[1])));

  const [L, R] = bus.dry;
  mixInto(bus.dry, bus.rev, 1);
  mixInto(bus.dry, bus.dly, 1);
  // Ecualización final: fuera el subgrave inaudible y un poco de "aire" para que no suene apagada.
  const eqL = [Biquad.highpass(30), Biquad.highshelf(4500, 3.5)];
  const eqR = [Biquad.highpass(30), Biquad.highshelf(4500, 3.5)];
  for (let i = 0; i < N; i++) {
    L[i] = eqL[1].run(eqL[0].run(L[i]));
    R[i] = eqR[1].run(eqR[0].run(R[i]));
  }
  scale(bus.dry, dbToGain(TARGET_LUFS - loudness(L, R)));
  compress(L, R);
  scale(bus.dry, dbToGain(TARGET_LUFS - loudness(L, R)));
  const limited = limit(L, R, CEILING);

  console.log(`  Máster: ${loudness(L, R).toFixed(1)} LUFS, pico ${peakDb(L, R).toFixed(1)} dBFS, limitador activo el ${(limited * 100).toFixed(1)} % del tiempo`);
  for (const [name, a, b] of [
    ['intro', 0, 4],
    ['crescendo', 4, 12],
    ['tema', 12, 28],
    ['pausa', 28, 36],
    ['clímax', 36, 44],
    ['final', 44, 48],
  ]) {
    const from = PRE_N + Math.round(a * BAR * SR);
    const to = PRE_N + Math.round(b * BAR * SR);
    console.log(`    ${name.padEnd(10)} ${loudness(L, R, from, to).toFixed(1)} LUFS`);
  }
  encode(L, R);
  console.log(`Listo en ${((Date.now() - started) / 1000).toFixed(0)} s.`);
}

if (require.main === module) main();

// Instrumentos y efectos reutilizables (los usa tools/make-death-sound.js)
module.exports = {
  SR,
  rng,
  mtof,
  dbToGain,
  panGains,
  SVF,
  Biquad,
  bellNote,
  choirChord,
  braam,
  impact,
  crash,
  snare,
  reverb,
  limit,
  loudness,
};
