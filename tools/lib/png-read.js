'use strict';
/*
 * Lector de PNG mínimo (8 bits por canal, sin entrelazado): escala de grises, RGB, RGBA, gris con alfa y paleta.
 * Devuelve { width, height, pixels } con pixels como RGBA (Uint8Array). Lo usa make-dias.js para tomar la silueta
 * de las texturas de la netherita y pintar encima la Armadura del Vacío.
 */
const zlib = require('zlib');

function readPng(buffer) {
  if (buffer.readUInt32BE(0) !== 0x89504e47) throw new Error('No es un PNG');
  let offset = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  let palette = null, transparency = null;
  const data = [];
  while (offset < buffer.length) {
    const length = buffer.readUInt32BE(offset);
    const type = buffer.toString('ascii', offset + 4, offset + 8);
    const chunk = buffer.subarray(offset + 8, offset + 8 + length);
    if (type === 'IHDR') {
      width = chunk.readUInt32BE(0);
      height = chunk.readUInt32BE(4);
      bitDepth = chunk[8];
      colorType = chunk[9];
      interlace = chunk[12];
    } else if (type === 'PLTE') palette = chunk;
    else if (type === 'tRNS') transparency = chunk;
    else if (type === 'IDAT') data.push(chunk);
    else if (type === 'IEND') break;
    offset += 12 + length;
  }
  if (interlace !== 0) throw new Error('PNG entrelazado: no soportado');
  if (bitDepth !== 8 && !((colorType === 3 || colorType === 0) && [1, 2, 4].includes(bitDepth))) throw new Error(`PNG no soportado (profundidad ${bitDepth})`);
  const channels = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 }[colorType];
  if (!channels) throw new Error(`Tipo de color no soportado: ${colorType}`);
  const raw = zlib.inflateSync(Buffer.concat(data));
  const stride = Math.ceil((width * channels * bitDepth) / 8);
  const bpp = Math.max(1, (channels * bitDepth) >> 3); // bytes por píxel para los filtros
  const lines = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const value = raw[y * (stride + 1) + 1 + x];
      const left = x >= bpp ? lines[y * stride + x - bpp] : 0;
      const up = y > 0 ? lines[(y - 1) * stride + x] : 0;
      const upLeft = y > 0 && x >= bpp ? lines[(y - 1) * stride + x - bpp] : 0;
      let out;
      if (filter === 0) out = value;
      else if (filter === 1) out = value + left;
      else if (filter === 2) out = value + up;
      else if (filter === 3) out = value + ((left + up) >> 1);
      else {
        const p = left + up - upLeft;
        const pa = Math.abs(p - left), pb = Math.abs(p - up), pc = Math.abs(p - upLeft);
        out = value + (pa <= pb && pa <= pc ? left : pb <= pc ? up : upLeft);
      }
      lines[y * stride + x] = out & 0xff;
    }
  }
  const pixels = new Uint8Array(width * height * 4);
  const sample = (i, c) => {
    if (bitDepth === 8) return lines[i * channels + c];
    const y = Math.floor(i / width), x = i % width;
    const bit = x * bitDepth;
    return (lines[y * stride + (bit >> 3)] >> (8 - bitDepth - (bit & 7))) & ((1 << bitDepth) - 1);
  };
  for (let i = 0; i < width * height; i++) {
    const s = i * channels;
    let r, g, b, a = 255;
    if (colorType === 0) { r = g = b = Math.round((sample(i, 0) * 255) / ((1 << bitDepth) - 1)); }
    else if (colorType === 2) { r = lines[s]; g = lines[s + 1]; b = lines[s + 2]; }
    else if (colorType === 3) {
      const k = sample(i, 0);
      r = palette[k * 3]; g = palette[k * 3 + 1]; b = palette[k * 3 + 2];
      a = transparency && k < transparency.length ? transparency[k] : 255;
    } else if (colorType === 4) { r = g = b = lines[s]; a = lines[s + 1]; }
    else { r = lines[s]; g = lines[s + 1]; b = lines[s + 2]; a = lines[s + 3]; }
    pixels.set([r, g, b, a], i * 4);
  }
  return { width, height, pixels };
}

/** PNG RGBA a partir de { width, height, pixels }. */
function writePng({ width, height, pixels }) {
  const crcTable = Array.from({ length: 256 }, (_, n) => {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    return c >>> 0;
  });
  const crc = (buf) => {
    let c = 0xffffffff;
    for (const byte of buf) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const chunk = (type, body) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(body.length);
    const tb = Buffer.concat([Buffer.from(type, 'ascii'), body]);
    const c = Buffer.alloc(4); c.writeUInt32BE(crc(tb));
    return Buffer.concat([len, tb, c]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0); header.writeUInt32BE(height, 4);
  header[8] = 8; header[9] = 6;
  const raw = Buffer.alloc(height * (width * 4 + 1));
  for (let y = 0; y < height; y++) {
    raw[y * (width * 4 + 1)] = 0;
    Buffer.from(pixels.buffer, pixels.byteOffset + y * width * 4, width * 4).copy(raw, y * (width * 4 + 1) + 1);
  }
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0)),
  ]);
}

module.exports = { readPng, writePng };
