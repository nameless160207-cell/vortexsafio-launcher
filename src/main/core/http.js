'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { sleep, cancelledError } = require('./util');

const USER_AGENT = 'VortexSafioLauncher/1.0';

class HttpError extends Error {
  constructor(status, url) {
    super(`HTTP ${status} (${url})`);
    this.status = status;
    this.url = url;
  }
}

function isPermanent(err) {
  return err instanceof HttpError && err.status >= 400 && err.status < 500 && err.status !== 408 && err.status !== 429;
}

async function fetchJson(url, { retries = 3, timeout = 20000, signal, headers } = {}) {
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal && signal.aborted) throw cancelledError();
    try {
      const signals = [AbortSignal.timeout(timeout)];
      if (signal) signals.push(signal);
      const res = await fetch(url, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json', ...headers },
        signal: AbortSignal.any(signals),
      });
      if (!res.ok) throw new HttpError(res.status, url);
      return await res.json();
    } catch (err) {
      if (signal && signal.aborted) throw cancelledError();
      lastError = err;
      if (isPermanent(err)) break;
      if (attempt < retries) await sleep(500 * 2 ** attempt);
    }
  }
  throw lastError;
}

function sha1File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha1');
    fs.createReadStream(file)
      .on('error', reject)
      .on('data', (chunk) => hash.update(chunk))
      .on('end', () => resolve(hash.digest('hex')));
  });
}

/** ¿El archivo existe y coincide en tamaño (y opcionalmente en SHA-1)? */
async function fileMatches(file, { size, sha1, checkHash = true } = {}) {
  let stat;
  try {
    stat = await fsp.stat(file);
  } catch {
    return false;
  }
  if (!stat.isFile()) return false;
  if (typeof size === 'number' && size > 0 && stat.size !== size) return false;
  if (checkHash && sha1) {
    try {
      return (await sha1File(file)) === String(sha1).toLowerCase();
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Descarga `url` en `dest` de forma segura: escribe en un .part, comprueba
 * tamaño y SHA-1 y solo entonces lo renombra. Reintenta con espera creciente.
 */
async function download(url, dest, { sha1, size, onBytes, signal, retries = 4, idleTimeout = 30000 } = {}) {
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  let lastError;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal && signal.aborted) throw cancelledError();
    const tmp = `${dest}.${crypto.randomBytes(4).toString('hex')}.part`;
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    let idle = null;
    const armIdle = () => {
      clearTimeout(idle);
      idle = setTimeout(() => ctrl.abort(), idleTimeout);
    };
    let received = 0;
    try {
      armIdle();
      const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: ctrl.signal });
      if (!res.ok || !res.body) throw new HttpError(res.status, url);
      const hash = crypto.createHash('sha1');
      const meter = new Transform({
        transform(chunk, _enc, callback) {
          armIdle();
          hash.update(chunk);
          received += chunk.length;
          if (onBytes) onBytes(chunk.length);
          callback(null, chunk);
        },
      });
      await pipeline(Readable.fromWeb(res.body), meter, fs.createWriteStream(tmp));
      clearTimeout(idle);
      if (typeof size === 'number' && size > 0 && received !== size) {
        throw new Error(`tamaño inesperado (${received} de ${size} bytes)`);
      }
      if (sha1 && hash.digest('hex') !== String(sha1).toLowerCase()) {
        throw new Error('el archivo llegó dañado (SHA-1 no coincide)');
      }
      await fsp.rename(tmp, dest);
      return received;
    } catch (err) {
      clearTimeout(idle);
      if (onBytes && received) onBytes(-received);
      await fsp.rm(tmp, { force: true }).catch(() => {});
      if (signal && signal.aborted) throw cancelledError();
      lastError = err;
      if (isPermanent(err)) break;
      if (attempt < retries) await sleep(600 * 2 ** attempt);
    } finally {
      if (signal) signal.removeEventListener('abort', onAbort);
    }
  }
  const err = new Error(`No se pudo descargar ${path.basename(dest)}: ${lastError ? lastError.message : 'error desconocido'}`);
  err.cause = lastError;
  throw err;
}

async function readJson(file) {
  return JSON.parse(await fsp.readFile(file, 'utf8'));
}

async function writeJson(file, data) {
  await fsp.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${crypto.randomBytes(3).toString('hex')}.tmp`;
  await fsp.writeFile(tmp, JSON.stringify(data, null, 2));
  await fsp.rename(tmp, file);
}

module.exports = { USER_AGENT, HttpError, fetchJson, download, fileMatches, sha1File, readJson, writeJson };
