'use strict';
/*
 * Genera las texturas con transparencia que dibuja el mod del cliente:
 *   textures/misc/lowhealth_vignette.png  viñeta roja de vida baja
 *   textures/gui/menu/vignette.png        viñeta oscura de los menús
 *   textures/gui/menu/shade.png           sombra lateral del menú principal (izquierda → derecha)
 * Uso: npm run effects
 */
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const ROOT = path.join(__dirname, '..');
const ASSETS = path.join(ROOT, 'resourcepack', 'assets', 'vortexsafio', 'textures');

function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(zlib.crc32(body));
  return Buffer.concat([len, body, crc]);
}

/** Escribe un PNG RGBA; pixel(x, y) devuelve [r, g, b, a] con a entre 0 y 1. */
function writePng(file, width, height, pixel) {
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    const row = y * (width * 4 + 1);
    raw[row] = 0;
    for (let x = 0; x < width; x++) {
      const [r, g, b, a] = pixel(x, y);
      const o = row + 1 + x * 4;
      raw[o] = Math.round(r);
      raw[o + 1] = Math.round(g);
      raw[o + 2] = Math.round(b);
      raw[o + 3] = Math.round(Math.min(1, Math.max(0, a)) * 255);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, png);
  console.log(`  ✔ ${path.relative(ROOT, file)} (${width}x${height})`);
}

const smooth = (e0, e1, x) => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};
const radius = (x, y, size) => Math.hypot(((x + 0.5) / size) * 2 - 1, ((y + 0.5) / size) * 2 - 1);

// Viñeta roja de vida baja: casi transparente en el centro, roja en los bordes.
writePng(path.join(ASSETS, 'misc', 'lowhealth_vignette.png'), 256, 256, (x, y) => {
  const r = radius(x, y, 256);
  const deep = smooth(0.5, 1.3, r);
  return [190 - 70 * deep, 8 - 6 * deep, 16 - 10 * deep, 0.06 + 0.72 * Math.pow(smooth(0.3, 1.25, r), 1.4)];
});

// Viñeta oscura de los menús (un toque morado como el launcher).
writePng(path.join(ASSETS, 'gui', 'menu', 'vignette.png'), 256, 256, (x, y) => {
  const r = radius(x, y, 256);
  return [10, 4, 22, 0.88 * Math.pow(smooth(0.45, 1.42, r), 1.25)];
});

// Sombra lateral: negra a la izquierda (donde va el menú) y transparente hacia la derecha.
writePng(path.join(ASSETS, 'gui', 'menu', 'shade.png'), 256, 16, (x) => {
  const u = (x + 0.5) / 256;
  return [6, 2, 14, 0.82 * (1 - smooth(0, 1, u))];
});
