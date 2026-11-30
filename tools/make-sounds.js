'use strict';
/*
 * Sintetiza los sonidos del efecto de vida baja (sin usar audios de terceros):
 *   heartbeat1..3.ogg  latido "pum-bum" seco (variantes para que no suene repetitivo)
 *   breathing.ogg      respiración agitada en bucle (hiperventilación)
 * y una vista previa en docs/preview-vida-baja.wav.
 * Requiere ffmpeg con libvorbis.   Uso: npm run sounds
 *
 * Puedes sustituir los .ogg por grabaciones reales con el mismo nombre (mono, Ogg Vorbis).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const SR = 48000;
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'resourcepack', 'assets', 'vortexsafio', 'sounds', 'lowhealth');
const PREVIEW = path.join(ROOT, 'docs', 'preview-vida-baja.wav');

// Generador pseudoaleatorio con semilla: el resultado es idéntico en cada ejecución.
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

/** Filtro biquad (recetas RBJ), forma directa transpuesta II. */
class Biquad {
  constructor(type, freq, q) {
    this.z1 = 0;
    this.z2 = 0;
    this.set(type, freq, q);
  }

  set(type, freq, q = Math.SQRT1_2) {
    const w = (2 * Math.PI * freq) / SR;
    const cw = Math.cos(w);
    const alpha = Math.sin(w) / (2 * q);
    const a0 = 1 + alpha;
    let b0;
    let b1;
    let b2;
    if (type === 'lowpass') {
      b0 = (1 - cw) / 2;
      b1 = 1 - cw;
      b2 = (1 - cw) / 2;
    } else if (type === 'highpass') {
      b0 = (1 + cw) / 2;
      b1 = -(1 + cw);
      b2 = (1 + cw) / 2;
    } else {
      // pasabanda con ganancia 0 dB en el pico
      b0 = alpha;
      b1 = 0;
      b2 = -alpha;
    }
    this.b0 = b0 / a0;
    this.b1 = b1 / a0;
    this.b2 = b2 / a0;
    this.a1 = (-2 * cw) / a0;
    this.a2 = (1 - alpha) / a0;
    return this;
  }

  run(x) {
    const y = this.b0 * x + this.z1;
    this.z1 = this.b1 * x - this.a1 * y + this.z2;
    this.z2 = this.b2 * x - this.a2 * y;
    return y;
  }
}

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

function normalize(buf, peak) {
  let max = 0;
  for (const v of buf) max = Math.max(max, Math.abs(v));
  if (max > 0) for (let i = 0; i < buf.length; i++) buf[i] *= peak / max;
  return buf;
}

function fade(buf, inSec, outSec) {
  const fi = Math.round(inSec * SR);
  const fo = Math.round(outSec * SR);
  for (let i = 0; i < fi && i < buf.length; i++) buf[i] *= i / fi;
  for (let i = 0; i < fo && i < buf.length; i++) buf[buf.length - 1 - i] *= i / fo;
}

// ---------------------------------------------------------------- latido

/**
 * Un latido = dos golpes graves: "pum" (S1, más largo y grave) y "bum" (S2, más corto).
 * El tono cae rápido (como un golpe en el pecho) y se añaden armónicos para que
 * también se oiga en altavoces pequeños, que apenas reproducen 50 Hz.
 */
function heartbeat({ seed, gap, pitch, second, length = 0.55 }) {
  const rand = rng(seed);
  const n = Math.round(length * SR);
  const out = new Float32Array(n);
  const thump = (t0, fHigh, fLow, decay, amp, tapAmp) => {
    const start = Math.round(t0 * SR);
    const tapFilter = new Biquad('lowpass', 650, 0.8);
    let phase = rand() * 0.6;
    for (let i = start; i < n; i++) {
      const t = (i - start) / SR;
      if (t > decay * 9) break;
      const f = (fLow + (fHigh - fLow) * Math.exp(-t / 0.028)) * pitch;
      phase += (2 * Math.PI * f) / SR;
      const env = (1 - Math.exp(-t / 0.003)) * Math.exp(-t / decay);
      const tone =
        Math.sin(phase) +
        0.5 * Math.sin(2 * phase + 0.4) * Math.exp(-t / (decay * 0.55)) +
        0.2 * Math.sin(3 * phase + 1.1) * Math.exp(-t / (decay * 0.35));
      const tap = tapFilter.run(rand() * 2 - 1) * Math.exp(-t / 0.007) * tapAmp;
      out[i] += amp * env * tone + tap;
    }
  };
  thump(0.008, 110, 44, 0.05, 1.0, 1.4); // pum
  thump(0.008 + gap, 128, 56, 0.037, second, 1.0); // bum
  const drive = 1.6;
  for (let i = 0; i < n; i++) out[i] = Math.tanh(out[i] * drive) / Math.tanh(drive);
  const hp = new Biquad('highpass', 28, 0.7);
  for (let i = 0; i < n; i++) out[i] = hp.run(out[i]);
  fade(out, 0.001, 0.08);
  return normalize(out, 0.95);
}

// ---------------------------------------------------------------- respiración

// Resonancias de la boca al respirar (como una vocal susurrada): [frecuencia, ancho de banda, ganancia]
const WHISPER = {
  in: [
    [380, 180, 0.5],
    [1750, 260, 1.0],
    [2650, 380, 0.75],
    [4300, 1500, 0.5],
  ],
  out: [
    [690, 150, 1.0],
    [1180, 210, 0.85],
    [2480, 330, 0.42],
    [3500, 1100, 0.16],
  ],
};

function renderBreath(out, e, rand) {
  const start = Math.round(e.t * SR);
  const len = Math.round(e.dur * SR);
  const tail = Math.round(0.03 * SR);
  const bank = WHISPER[e.kind].map(([f, bw, g]) => {
    const freq = f * e.shift;
    return { freq, q: freq / bw, g, filter: new Biquad('bandpass', freq, freq / bw) };
  });
  const voiceBank = WHISPER.out.slice(0, 3).map(([f, bw, g]) => {
    const freq = f * e.shift;
    return { g, filter: new Biquad('bandpass', freq, freq / bw) };
  });
  const turbulence = new Biquad('lowpass', 18, 0.7);
  const rumble = new Biquad('lowpass', 240, 0.7);
  const f0 = 118 + rand() * 30;
  let glottal = 0;

  for (let i = 0; i < len + tail && start + i < out.length; i++) {
    const u = i / len;
    let env;
    if (e.kind === 'in') env = smooth(0, 0.3, u) * (0.7 + 0.3 * Math.min(1, u)) * (1 - smooth(0.78, 1, u));
    else env = smooth(0, 0.07, u) * Math.pow(Math.max(0, 1 - u), 1.25);

    if (i % 96 === 0) {
      // Al inspirar las resonancias suben un poco; al espirar bajan.
      const glide = e.kind === 'in' ? 1 + 0.06 * Math.min(1, u) : 1 - 0.07 * Math.min(1, u);
      for (const b of bank) b.filter.set('bandpass', b.freq * glide, b.q);
    }

    const flutter = 1 + 8 * turbulence.run(rand() * 2 - 1);
    const noise = (rand() * 2 - 1) * flutter;
    let y = 0;
    for (const b of bank) y += b.g * b.filter.run(noise);
    y += (e.kind === 'out' ? 0.35 : 0.15) * rumble.run(noise);

    if (e.kind === 'out' && e.voice > 0 && u < 0.45) {
      // Un poco de voz al principio de la espiración ("jah"), como al jadear.
      glottal += (f0 * (1 - 0.15 * u)) / SR;
      if (glottal >= 1) glottal -= 1;
      const pulse = glottal < 0.35 ? Math.sin((Math.PI * glottal) / 0.35) ** 2 : 0;
      let v = 0;
      for (const b of voiceBank) v += b.g * b.filter.run(pulse - 0.2);
      y += e.voice * 12 * v * (1 - u / 0.45);
    }
    out[start + i] += y * env * e.amp;
  }
}

/** Bucle de respiraciones rápidas, con pequeñas variaciones en cada ciclo. Empieza y acaba en silencio. */
function breathingLoop({ seed, cycles = 6 }) {
  const rand = rng(seed);
  const events = [];
  let t = 0.03;
  // Ciclos de ~1 s (unas 58 respiraciones por minuto): agitada pero no frenética.
  for (let k = 0; k < cycles; k++) {
    const inDur = 0.3 + rand() * 0.06;
    events.push({ kind: 'in', t, dur: inDur, amp: 0.5 + rand() * 0.15, shift: 0.95 + rand() * 0.1 });
    t += inDur + 0.03 + rand() * 0.03;
    const outDur = 0.4 + rand() * 0.1;
    events.push({ kind: 'out', t, dur: outDur, amp: 0.8 + rand() * 0.2, shift: 0.95 + rand() * 0.1, voice: rand() * 0.06 });
    t += outDur + 0.1 + rand() * 0.08;
  }
  const n = Math.round((t + 0.01) * SR);
  const out = new Float32Array(n);
  for (const e of events) renderBreath(out, e, rand);
  const hp = new Biquad('highpass', 90, 0.7);
  for (let i = 0; i < n; i++) out[i] = hp.run(out[i]);
  return normalize(out, 0.85);
}

// ---------------------------------------------------------------- salida

function encodeOgg(samples, file) {
  const tmp = path.join(os.tmpdir(), `vx-${process.pid}-${path.basename(file)}.f32`);
  fs.writeFileSync(tmp, Buffer.from(samples.buffer, samples.byteOffset, samples.byteLength));
  try {
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '1', '-i', tmp, '-c:a', 'libvorbis', '-q:a', '6', file]);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  console.log(`  ✔ ${path.relative(ROOT, file)} (${(samples.length / SR).toFixed(2)} s)`);
}

function writeWav(samples, file) {
  const data = Buffer.alloc(samples.length * 2);
  for (let i = 0; i < samples.length; i++) data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, samples[i])) * 32767), i * 2);
  const header = Buffer.alloc(44);
  header.write('RIFF', 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write('WAVEfmt ', 8);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(SR, 24);
  header.writeUInt32LE(SR * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36);
  header.writeUInt32LE(data.length, 40);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.concat([header, data]));
  console.log(`  ✔ ${path.relative(ROOT, file)} (vista previa)`);
}

function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true });
  console.log('Sintetizando sonidos de vida baja…');
  const beats = [
    heartbeat({ seed: 11, gap: 0.155, pitch: 1.0, second: 0.8 }),
    heartbeat({ seed: 23, gap: 0.145, pitch: 1.04, second: 0.76 }),
    heartbeat({ seed: 37, gap: 0.165, pitch: 0.97, second: 0.84 }),
  ];
  beats.forEach((b, i) => encodeOgg(b, path.join(OUT_DIR, `heartbeat${i + 1}.ogg`)));
  const breathing = breathingLoop({ seed: 7, cycles: 6 });
  encodeOgg(breathing, path.join(OUT_DIR, 'breathing.ogg'));

  // Vista previa: ~7 s de respiración con el corazón a 100 lpm, como en el juego con 1 corazón.
  const total = Math.round(7 * SR);
  const mix = new Float32Array(total);
  for (let i = 0; i < total; i++) mix[i] += 0.45 * breathing[i % breathing.length];
  const interval = Math.round((60 / 100) * SR);
  for (let start = 0, k = 0; start < total; start += interval, k++) {
    const beat = beats[k % beats.length];
    for (let i = 0; i < beat.length && start + i < total; i++) mix[start + i] += 0.8 * beat[i];
  }
  fade(mix, 0.3, 0.6);
  writeWav(normalize(mix, 0.9), PREVIEW);
}

main();
