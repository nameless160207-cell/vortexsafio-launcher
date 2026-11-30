'use strict';
/*
 * Sonidos de la animación de muerte (originales, por síntesis):
 *   death/sting.ogg   golpe + campana fúnebre + trueno + acorde amenazante; luego dos últimos
 *                     latidos y el pitido plano de un monitor cardíaco
 *   death/vortex.ogg  remolino que "se traga" al jugador al final de la animación
 * y una vista previa de los dos juntos en docs/preview-muerte.mp3.
 * Requiere ffmpeg con libvorbis y libmp3lame.   Uso: npm run death-sound
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const M = require('./make-music');

const { SR } = M;
const ROOT = path.join(__dirname, '..');
const OUT_DIR = path.join(ROOT, 'resourcepack', 'assets', 'vortexsafio', 'sounds', 'death');
const PREVIEW = path.join(ROOT, 'docs', 'preview-muerte.mp3');

function stereo(seconds) {
  const n = Math.round(seconds * SR);
  return { L: new Float32Array(n), R: new Float32Array(n) };
}

/** Suma una señal (mono o estéreo) en "dst" a partir de "t" segundos. */
function add(dst, sig, t, gain = 1, pan = 0) {
  const p = Math.round(t * SR);
  const stereoSig = !(sig instanceof Float32Array);
  const len = stereoSig ? sig.L.length : sig.length;
  const [gl, gr] = stereoSig ? [gain, gain] : M.panGains(pan).map((g) => g * gain * Math.SQRT2);
  for (let i = 0; i < len && p + i < dst.L.length; i++) {
    dst.L[p + i] += (stereoSig ? sig.L[i] : sig[i]) * gl;
    dst.R[p + i] += (stereoSig ? sig.R[i] : sig[i]) * gr;
  }
}

/** Latido sordo ("pum-bum") lejano. */
function heartbeat(seed) {
  const rand = M.rng(seed);
  const out = new Float32Array(Math.round(0.6 * SR));
  for (const [t0, amp] of [[0, 1], [0.16, 0.75]]) {
    let ph = rand() * 0.5;
    const start = Math.round(t0 * SR);
    for (let i = start; i < out.length; i++) {
      const t = (i - start) / SR;
      ph += (2 * Math.PI * (48 + 55 * Math.exp(-t / 0.03))) / SR;
      out[i] += amp * Math.sin(ph) * Math.exp(-t / 0.06) * (1 - Math.exp(-t / 0.004));
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = Math.tanh(1.8 * out[i]);
  return out;
}

/** Pitido plano de monitor cardíaco que se apaga. */
function flatline(seconds) {
  const out = new Float32Array(Math.round(seconds * SR));
  const w = (2 * Math.PI * 990) / SR;
  for (let i = 0; i < out.length; i++) {
    const t = i / SR;
    const env = Math.min(1, t / 0.01) * Math.exp(-Math.max(0, t - 0.9) / 0.5);
    out[i] = env * (Math.sin(w * i) + 0.18 * Math.sin(3 * w * i) + 0.06 * Math.sin(5 * w * i));
  }
  return out;
}

/** Trueno: chasquido inicial y retumbo grave que se aleja. */
function thunder(seconds, seed) {
  const sig = stereo(seconds);
  for (const [ch, s] of [['L', seed], ['R', seed + 9]]) {
    const rand = M.rng(s);
    const crack = new M.SVF(2500, 0.6);
    const rumble = new M.SVF(140, 0.7);
    const mid = new M.SVF(420, 0.7);
    let brown = 0;
    const dst = sig[ch];
    for (let i = 0; i < dst.length; i++) {
      const t = i / SR;
      const n = rand() * 2 - 1;
      brown = 0.985 * brown + n * 0.12;
      crack.run(n);
      rumble.run(brown);
      mid.run(brown);
      // el retumbo "rueda": se refuerza un par de veces mientras se aleja
      const roll = 1 + 0.6 * Math.sin(2 * Math.PI * 1.3 * t + (ch === 'L' ? 0 : 1)) * Math.exp(-t / 1.2);
      dst[i] =
        crack.hp * 0.9 * Math.exp(-t / 0.05) +
        (rumble.lp * 2.4 + mid.lp * 0.6) * roll * Math.min(1, t / 0.08) * Math.exp(-t / 1.1);
    }
  }
  return sig;
}

/** Remolino: ruido que gira entre los altavoces y cae de agudo a grave, rematado por un golpe sordo. */
function vortexWhoosh() {
  const total = 1.5;
  const sig = stereo(total);
  const rand = M.rng(31);
  const bp = new M.SVF(3000, 1.6);
  let swirl = 0;
  let ph = 0;
  const suck = 1.15; // momento en que "se lo traga"
  for (let i = 0; i < sig.L.length; i++) {
    const t = i / SR;
    const u = Math.min(1, t / suck);
    if ((i & 31) === 0) bp.set(3200 * Math.pow(0.07, u), 1.6);
    bp.run(rand() * 2 - 1);
    swirl += (2 * Math.PI * (1.5 + 9 * u * u)) / SR; // gira cada vez más rápido
    ph += (2 * Math.PI * (620 * Math.pow(0.1, u))) / SR;
    const swell = t < suck ? Math.pow(u, 1.6) : Math.exp(-(t - suck) / 0.035);
    const noise = bp.k * bp.bp * swell;
    const tone = 0.25 * Math.sin(ph) * swell;
    const pan = Math.sin(swirl) * 0.85;
    const [gl, gr] = M.panGains(pan);
    sig.L[i] += (noise + tone) * gl;
    sig.R[i] += (noise + tone) * gr;
  }
  // golpe sordo al cerrarse el vórtice
  const thump = new Float32Array(Math.round(0.35 * SR));
  let tp = 0;
  for (let i = 0; i < thump.length; i++) {
    const t = i / SR;
    tp += (2 * Math.PI * (40 + 70 * Math.exp(-t / 0.04))) / SR;
    thump[i] = Math.sin(tp) * Math.exp(-t / 0.09) * (1 - Math.exp(-t / 0.002));
  }
  add(sig, thump, suck, 1.4);
  return sig;
}

/** Acorta la cola de un sonido: a partir de "from" segundos cae con constante "tau". */
function shortenTail(sig, from, tau) {
  const start = Math.round(from * SR);
  const chans = sig instanceof Float32Array ? [sig] : [sig.L, sig.R];
  for (const ch of chans) {
    for (let i = start; i < ch.length; i++) ch[i] *= Math.exp(-(i - start) / SR / tau);
  }
  return sig;
}

function sting() {
  const total = 5.2;
  const dry = stereo(total);
  const send = stereo(total);
  const both = (sig, t, gain, pan, rev) => {
    add(dry, sig, t, gain, pan);
    add(send, sig, t, gain * rev, pan);
  };
  // Golpe
  both(shortenTail(M.impact(101), 1.6, 0.45), 0, 1.0, 0, 0.35);
  both(M.snare(1, 102), 0, 0.55, 0, 0.6);
  both(M.crash(103), 0, 0.22, 0, 0.4);
  // Acorde amenazante: re y la bemol (tritono); se corta antes para dejar oír los latidos
  both(shortenTail(M.braam([38, 44, 50, 56], 104), 0.5, 0.45), 0, 0.55, 0, 0.5);
  // Campana fúnebre (quinta re-la) y el trueno de fondo
  both(shortenTail(M.bellNote(50, 105), 1.8, 0.9), 0.02, 0.42, -0.15, 0.7);
  both(shortenTail(M.bellNote(57, 106), 1.8, 0.9), 0.02, 0.25, 0.15, 0.7);
  both(shortenTail(thunder(3.6, 107), 0.8, 0.5), 0, 0.45, 0, 0.15);
  // Coro inquietante (acorde disminuido) que se desvanece
  both(M.choirChord([62, 65, 68], 1.6, 'o', 108), 0.05, 0.45, 0, 0.8);
  // Dos últimos latidos y el pitido plano
  both(heartbeat(109), 1.55, 0.75, 0, 0.25);
  both(heartbeat(110), 2.25, 0.5, 0, 0.25);
  both(flatline(2.4), 2.95, 0.07, 0, 0.55);

  M.reverb(send.L, send.R, { rt60: 2.6, preDelay: 0.018, damp: 0.35 });
  for (let i = 0; i < dry.L.length; i++) {
    dry.L[i] += send.L[i] * 0.55;
    dry.R[i] += send.R[i] * 0.55;
  }
  return dry;
}

function finish(sig, peakDb) {
  // fundido final corto y pico máximo fijo (el volumen lo ajusta el deslizador "Interfaz")
  const fade = Math.round(0.25 * SR);
  for (let i = 0; i < fade; i++) {
    const g = i / fade;
    sig.L[sig.L.length - 1 - i] *= g;
    sig.R[sig.R.length - 1 - i] *= g;
  }
  let peak = 0;
  for (let i = 0; i < sig.L.length; i++) peak = Math.max(peak, Math.abs(sig.L[i]), Math.abs(sig.R[i]));
  const gain = peak > 0 ? M.dbToGain(peakDb) / peak : 1;
  for (let i = 0; i < sig.L.length; i++) {
    sig.L[i] *= gain;
    sig.R[i] *= gain;
  }
  return sig;
}

function interleave(sig) {
  const pcm = new Float32Array(sig.L.length * 2);
  for (let i = 0; i < sig.L.length; i++) {
    pcm[2 * i] = sig.L[i];
    pcm[2 * i + 1] = sig.R[i];
  }
  return pcm;
}

function encode(sig, file, codecArgs) {
  const tmp = path.join(os.tmpdir(), `vx-death-${process.pid}-${path.basename(file)}.f32`);
  fs.writeFileSync(tmp, Buffer.from(interleave(sig).buffer));
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', tmp, ...codecArgs, file]);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
  console.log(`  ✔ ${path.relative(ROOT, file)} (${(sig.L.length / SR).toFixed(2)} s)`);
}

function main() {
  console.log('Sintetizando los sonidos de la animación de muerte…');
  const a = finish(sting(), -1);
  const b = finish(vortexWhoosh(), -2);
  encode(a, path.join(OUT_DIR, 'sting.ogg'), ['-c:a', 'libvorbis', '-q:a', '6']);
  encode(b, path.join(OUT_DIR, 'vortex.ogg'), ['-c:a', 'libvorbis', '-q:a', '6']);
  // Vista previa: como en el juego, el remolino suena al final de la animación (5,5 s)
  const preview = stereo(7.2);
  add(preview, a, 0, 1);
  add(preview, b, 5.5, 1);
  encode(preview, PREVIEW, ['-c:a', 'libmp3lame', '-b:a', '192k']);
}

main();
