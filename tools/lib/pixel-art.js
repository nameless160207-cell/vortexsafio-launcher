'use strict';
/*
 * Texturas pequeñas (objetos de 16 x 16) dibujadas como cuadrículas de letras: cada letra es un color de la
 * paleta y "." es transparente. Las usan make-totems.js y make-datapack.js.
 */
const zlib = require('zlib');

// Tonos del tótem de la inmortalidad: todos los objetos del evento comparten familia
const TOTEM_PALETTE = {
  O: '#85400f', // contorno
  o: '#a05b23', // contorno que mira hacia arriba
  W: '#fdfbee', // brillo
  P: '#f8eea5',
  L: '#eadb84',
  M: '#d1a75d',
  D: '#c58742', // sombra
  g: '#41e67f', // verdes (ojos del creeper y del phantom, brillo de resurrección)
  G: '#00bb46',
  q: '#e584ff', // morados (enderman)
  Q: '#a512d6',
  f: '#ff9a2e', // fuego (blaze)
  k: '#3b1a05', // cuencas oscuras
  s: '#f2f2f2', // blanco
};

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});

function crc32(buffer) {
  let c = 0xffffffff;
  for (const byte of buffer) c = CRC_TABLE[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function chunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([length, body, crc]);
}

/** PNG RGBA a partir de una cuadrícula cuadrada de letras de la paleta ("." = transparente). */
function texturePng(grid, palette = TOTEM_PALETTE) {
  const size = grid.length;
  if (grid.some((row) => row.length !== size)) throw new Error('La textura tiene que ser cuadrada');
  const raw = Buffer.alloc((size * 4 + 1) * size);
  grid.forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === '.') return;
      const hex = palette[ch];
      if (!hex) throw new Error(`Color desconocido "${ch}"`);
      const i = y * (size * 4 + 1) + 1 + x * 4;
      raw[i] = parseInt(hex.slice(1, 3), 16);
      raw[i + 1] = parseInt(hex.slice(3, 5), 16);
      raw[i + 2] = parseInt(hex.slice(5, 7), 16);
      raw[i + 3] = 255;
    });
  });
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header[8] = 8; // bits por canal
  header[9] = 6; // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', zlib.deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = { TOTEM_PALETTE, texturePng };
