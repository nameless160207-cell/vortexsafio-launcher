'use strict';

const net = require('net');
const dns = require('dns').promises;

function writeVarInt(value) {
  const bytes = [];
  let v = value >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v !== 0) b |= 0x80;
    bytes.push(b);
  } while (v !== 0);
  return Buffer.from(bytes);
}

function readVarInt(buf, offset) {
  let value = 0;
  let shift = 0;
  let pos = offset;
  let byte;
  do {
    if (pos >= buf.length) return null;
    byte = buf[pos++];
    value |= (byte & 0x7f) << shift;
    shift += 7;
    if (shift > 35) throw new Error('VarInt demasiado grande');
  } while (byte & 0x80);
  return { value, size: pos - offset };
}

function mcString(s) {
  const b = Buffer.from(s, 'utf8');
  return Buffer.concat([writeVarInt(b.length), b]);
}

function packet(id, payload) {
  const body = Buffer.concat([writeVarInt(id), payload]);
  return Buffer.concat([writeVarInt(body.length), body]);
}

async function resolveTarget(host, port) {
  if (net.isIP(host) || port !== 25565) return { host, port };
  try {
    const records = await dns.resolveSrv(`_minecraft._tcp.${host}`);
    if (records.length) {
      records.sort((a, b) => a.priority - b.priority || b.weight - a.weight);
      return { host: records[0].name, port: records[0].port };
    }
  } catch {
    // sin registro SRV
  }
  return { host, port };
}

function componentText(c) {
  if (c == null) return '';
  if (typeof c === 'string') return c;
  if (Array.isArray(c)) return c.map(componentText).join('');
  let s = c.text || c.translate || '';
  if (Array.isArray(c.extra)) s += c.extra.map(componentText).join('');
  return s;
}

/** Server List Ping (protocolo moderno, 1.7+). */
async function pingServer(address, port = 25565, timeout = 5000) {
  const target = await resolveTarget(address, port);
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: target.host, port: target.port });
    let buffer = Buffer.alloc(0);
    let sentAt = 0;
    let finished = false;
    const done = (err, result) => {
      if (finished) return;
      finished = true;
      socket.destroy();
      if (err) reject(err);
      else resolve(result);
    };
    socket.setTimeout(timeout, () => done(new Error('Tiempo de espera agotado')));
    socket.on('error', done);
    socket.on('connect', () => {
      const portBuf = Buffer.alloc(2);
      portBuf.writeUInt16BE(port);
      socket.write(packet(0x00, Buffer.concat([writeVarInt(-1), mcString(address), portBuf, writeVarInt(1)])));
      socket.write(packet(0x00, Buffer.alloc(0)));
      sentAt = Date.now();
    });
    socket.on('data', (chunk) => {
      buffer = Buffer.concat([buffer, chunk]);
      try {
        const len = readVarInt(buffer, 0);
        if (!len || buffer.length < len.size + len.value) return;
        const id = readVarInt(buffer, len.size);
        const strLen = readVarInt(buffer, len.size + id.size);
        const start = len.size + id.size + strLen.size;
        const data = JSON.parse(buffer.subarray(start, start + strLen.value).toString('utf8'));
        done(null, {
          online: true,
          latency: Date.now() - sentAt,
          players: (data.players && data.players.online) || 0,
          maxPlayers: (data.players && data.players.max) || 0,
          version: (data.version && data.version.name) || '',
          motd: componentText(data.description).replace(/§./g, '').trim(),
          favicon: typeof data.favicon === 'string' && data.favicon.startsWith('data:image/png;base64,') ? data.favicon : null,
        });
      } catch (err) {
        done(err);
      }
    });
  });
}

module.exports = { pingServer };
