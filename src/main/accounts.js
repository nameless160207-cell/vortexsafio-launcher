'use strict';

const crypto = require('crypto');
const store = require('./store');
const microsoft = require('./auth/microsoft');

const FILE = 'accounts.json';

function load() {
  const data = store.readJson(FILE, null);
  return data && typeof data === 'object' && data.accounts ? data : { active: null, accounts: {} };
}

function save(data) {
  store.writeJson(FILE, data);
}

function active() {
  const data = load();
  return data.active ? data.accounts[data.active] || null : null;
}

function publicInfo(acc) {
  return acc
    ? {
        uuid: acc.uuid,
        name: acc.name,
        skinUrl: acc.skinUrl || null,
        type: acc.type || 'msa',
      }
    : null;
}

/** Genera el UUID v3 estándar de jugador offline de Minecraft (OfflinePlayer:<nombre>). */
function offlineUuid(name) {
  const hash = crypto.createHash('md5').update('OfflinePlayer:' + name, 'utf8').digest();
  hash[6] = (hash[6] & 0x0f) | 0x30;
  hash[8] = (hash[8] & 0x3f) | 0x80;
  return hash.toString('hex');
}

function persist(result) {
  const data = load();
  data.accounts[result.uuid] = {
    uuid: result.uuid,
    name: result.name,
    xuid: result.xuid,
    skinUrl: result.skinUrl,
    type: 'msa',
    refreshToken: store.encrypt(result.msRefreshToken),
    mcToken: store.encrypt(result.mcToken),
    mcExpiresAt: result.mcExpiresAt,
    updatedAt: Date.now(),
  };
  data.active = result.uuid;
  save(data);
}

function getPublic() {
  return publicInfo(active());
}

function list() {
  const data = load();
  return Object.values(data.accounts).map(publicInfo);
}

function select(uuid) {
  const data = load();
  if (data.accounts[uuid]) {
    data.active = uuid;
    save(data);
    return publicInfo(data.accounts[uuid]);
  }
  return null;
}

async function login(parent, clientId) {
  const result = await microsoft.login(parent, clientId);
  persist(result);
  return publicInfo(result);
}

function loginOffline(username) {
  const name = String(username || '').trim();
  if (!name) {
    const err = new Error('Introduce un nombre de usuario.');
    err.code = 'INVALID_NAME';
    throw err;
  }
  if (!/^[a-zA-Z0-9_]{3,16}$/.test(name)) {
    const err = new Error('El nombre de usuario debe tener entre 3 y 16 caracteres y solo puede contener letras, números y guiones bajos (_).');
    err.code = 'INVALID_NAME';
    throw err;
  }
  const uuid = offlineUuid(name);
  const data = load();
  const acc = {
    uuid,
    name,
    type: 'offline',
    skinUrl: `https://minotar.net/skin/${encodeURIComponent(name)}`,
    updatedAt: Date.now(),
  };
  data.accounts[uuid] = acc;
  data.active = uuid;
  save(data);
  return publicInfo(acc);
}

function logout(uuid) {
  const data = load();
  const target = uuid || data.active;
  if (target && data.accounts[target]) {
    delete data.accounts[target];
  }
  if (data.active === target) {
    const remaining = Object.keys(data.accounts);
    data.active = remaining.length ? remaining[0] : null;
  }
  save(data);
  return getPublic();
}

/**
 * Devuelve una sesión válida para lanzar el juego, renovando el token si hace falta.
 * Para cuentas offline (no premium), devuelve una sesión local sin conexión a Microsoft.
 * Si no hay internet pero queda un token guardado de Microsoft, se usa igualmente.
 */
async function session(clientId) {
  const acc = active();
  if (!acc) {
    const err = new Error('Inicia sesión o añade un usuario para jugar.');
    err.code = 'NO_ACCOUNT';
    throw err;
  }
  if (acc.type === 'offline') {
    return {
      uuid: acc.uuid,
      name: acc.name,
      xuid: '0',
      accessToken: '0',
      type: 'mojang',
    };
  }
  const cached = store.decrypt(acc.mcToken);
  if (cached && acc.mcExpiresAt - Date.now() > 15 * 60 * 1000) {
    return { uuid: acc.uuid, name: acc.name, xuid: acc.xuid, accessToken: cached, type: 'msa' };
  }
  const refreshToken = store.decrypt(acc.refreshToken);
  try {
    if (!refreshToken) throw Object.assign(new Error('Vuelve a iniciar sesión.'), { code: 'relogin' });
    const result = await microsoft.refresh(clientId, refreshToken);
    persist(result);
    return { uuid: result.uuid, name: result.name, xuid: result.xuid, accessToken: result.mcToken, type: 'msa' };
  } catch (err) {
    if (err.code === 'network' && cached) {
      return { uuid: acc.uuid, name: acc.name, xuid: acc.xuid, accessToken: cached, type: 'msa', offline: true };
    }
    if (err.code === 'relogin' || err.code === 'no_game') {
      logout(acc.uuid);
      err.code = 'RELOGIN';
    }
    throw err;
  }
}

module.exports = { getPublic, list, select, login, loginOffline, logout, session };
