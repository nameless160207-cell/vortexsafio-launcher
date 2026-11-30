'use strict';

const os = require('os');
const path = require('path');

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function cancelledError() {
  const err = new Error('Operación cancelada');
  err.code = 'CANCELLED';
  return err;
}

/** Nombre de sistema operativo tal y como lo usan los JSON de versiones de Mojang. */
function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

/**
 * Evalúa las "rules" de librerías y argumentos de Mojang.
 * Sin reglas = permitido. Con reglas, gana la última regla que aplique.
 */
function rulesAllow(rules, features = {}) {
  if (!Array.isArray(rules) || rules.length === 0) return true;
  let allowed = false;
  for (const rule of rules) {
    let applies = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== osName()) applies = false;
      if (rule.os.arch) {
        const arch = process.arch === 'ia32' ? 'x86' : process.arch;
        if (rule.os.arch !== arch) applies = false;
      }
      if (rule.os.version) {
        try {
          if (!new RegExp(rule.os.version).test(os.release())) applies = false;
        } catch {
          applies = false;
        }
      }
    }
    if (rule.features) {
      for (const [key, value] of Object.entries(rule.features)) {
        if (Boolean(features[key]) !== Boolean(value)) applies = false;
      }
    }
    if (applies) allowed = rule.action === 'allow';
  }
  return allowed;
}

/** "grupo:artefacto:versión[:clasificador][@ext]" -> partes */
function parseMaven(coord) {
  const [main, ext = 'jar'] = String(coord).split('@');
  const [group, artifact, version, classifier] = main.split(':');
  return { group, artifact, version, classifier, ext };
}

/** Ruta relativa (con "/") de una coordenada Maven. */
function mavenPath(coord) {
  const { group, artifact, version, classifier, ext } = parseMaven(coord);
  const file = `${artifact}-${version}${classifier ? `-${classifier}` : ''}.${ext}`;
  return [...group.split('.'), artifact, version, file].join('/');
}

/** Convierte una ruta con "/" en una ruta del sistema bajo `base`. */
function under(base, rel) {
  return path.join(base, ...String(rel).split('/').filter(Boolean));
}

/**
 * Ejecuta `worker` sobre `items` con un máximo de `limit` tareas a la vez.
 * Se detiene en el primer error (o al cancelar) y lo relanza.
 */
async function pool(items, limit, worker, signal) {
  let next = 0;
  let failure = null;
  const run = async () => {
    while (failure === null && next < items.length) {
      if (signal && signal.aborted) {
        failure = cancelledError();
        break;
      }
      const item = items[next++];
      try {
        await worker(item);
      } catch (err) {
        if (failure === null) failure = err;
      }
    }
  };
  const workers = Math.max(1, Math.min(limit, items.length));
  await Promise.all(Array.from({ length: workers }, run));
  if (failure) throw failure;
}

/** Separa argumentos respetando comillas: -Dfoo="a b" -Xss2M */
function splitArgs(str) {
  const out = [];
  const re = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let m;
  while ((m = re.exec(String(str || '')))) out.push(m[1] ?? m[2] ?? m[3]);
  return out;
}

/** Carpeta .minecraft del launcher oficial (para reutilizar archivos ya descargados). */
function officialMinecraftDir() {
  if (process.platform === 'win32') {
    return path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '.minecraft');
  }
  if (process.platform === 'darwin') {
    return path.join(os.homedir(), 'Library', 'Application Support', 'minecraft');
  }
  return path.join(os.homedir(), '.minecraft');
}

module.exports = {
  sleep,
  cancelledError,
  osName,
  rulesAllow,
  parseMaven,
  mavenPath,
  under,
  pool,
  splitArgs,
  officialMinecraftDir,
};
