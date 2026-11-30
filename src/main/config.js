'use strict';

const fs = require('fs');
const path = require('path');

const APP_ROOT = path.join(__dirname, '..', '..');
// VORTEX_CONFIG permite probar otra configuración sin tocar la principal.
const CONFIG_FILE = process.env.VORTEX_CONFIG || path.join(APP_ROOT, 'launcher.config.json');

const DEFAULTS = {
  event: { name: 'VortexSafio', edition: '1', tagline: '', subtitle: 'Evento de Minecraft', links: {} },
  minecraft: { version: '26.3', loader: 'vanilla', loaderVersion: 'latest' },
  server: { name: '', address: '', port: 25565, autoConnect: true },
  branding: {
    versionType: 'VortexSafio 1',
    windowTitle: 'VortexSafio 1',
    windowIcon: true,
    resourcePackFolder: 'VortexSafio',
    packDescription: 'VortexSafio 1',
    defaultLanguage: 'es_es',
    menuMusic: true,
    menuMusicVolume: 1,
  },
  gameFolder: '.vortexsafio',
  // Dirección donde se publican las versiones nuevas del launcher (latest.yml + instaladores). No es remota.
  updates: { url: '' },
  memory: { defaultMb: 4096, minMb: 2048 },
  auth: { clientId: '00000000402b5328' },
  news: [],
  mods: [],
  remoteConfigUrl: '',
};

// Lo que una configuración remota puede cambiar (nunca la carpeta del juego ni el login).
const REMOTE_KEYS = ['event', 'minecraft', 'server', 'branding', 'news', 'mods', 'memory', 'effects'];

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function deepMerge(base, extra) {
  if (!isObject(base) || !isObject(extra)) return extra === undefined ? base : extra;
  const out = { ...base };
  for (const [key, value] of Object.entries(extra)) {
    out[key] = isObject(value) && isObject(base[key]) ? deepMerge(base[key], value) : value;
  }
  return out;
}

let current = null;

function load() {
  let raw = {};
  try {
    raw = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf8'));
  } catch (err) {
    console.error('[config] No se pudo leer launcher.config.json:', err.message);
  }
  current = deepMerge(DEFAULTS, raw);
  return current;
}

function get() {
  return current || load();
}

function applyRemote(remote) {
  if (!isObject(remote)) return get();
  const filtered = Object.fromEntries(Object.entries(remote).filter(([key]) => REMOTE_KEYS.includes(key)));
  current = deepMerge(get(), filtered);
  return current;
}

module.exports = { APP_ROOT, get, load, applyRemote, deepMerge };
