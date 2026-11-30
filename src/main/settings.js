'use strict';

const os = require('os');
const store = require('./store');
const config = require('./config');
const { isValidVersionId } = require('./core/target');

const FILE = 'settings.json';
const AFTER_LAUNCH = ['hide', 'minimize', 'keep'];

function totalMemoryMb() {
  return Math.floor(os.totalmem() / 1048576);
}

function maxMemoryMb() {
  // Deja al menos 2 GB para Windows y nunca más de 16 GB.
  return Math.max(1024, Math.min(16384, Math.floor((totalMemoryMb() - 2048) / 512) * 512));
}

function defaults() {
  const cfg = config.get();
  return {
    memoryMb: Math.min(cfg.memory.defaultMb, maxMemoryMb()),
    javaArgs: '',
    fullscreen: false,
    width: 1280,
    height: 720,
    afterLaunch: 'hide',
    repairNext: false,
    gameVersion: 'event', // "event" = la versión del evento; si no, el id de otra versión de Minecraft
    showSnapshots: false,
  };
}

function sanitize(input) {
  const base = defaults();
  const out = { ...base, ...(input || {}) };
  const minMb = Math.min(config.get().memory.minMb || 1024, maxMemoryMb());
  out.memoryMb = Math.round(Number(out.memoryMb) / 256) * 256;
  if (!Number.isFinite(out.memoryMb)) out.memoryMb = base.memoryMb;
  out.memoryMb = Math.max(minMb, Math.min(maxMemoryMb(), out.memoryMb));
  out.width = Math.max(640, Math.min(7680, Math.round(Number(out.width) || base.width)));
  out.height = Math.max(480, Math.min(4320, Math.round(Number(out.height) || base.height)));
  out.fullscreen = Boolean(out.fullscreen);
  out.repairNext = Boolean(out.repairNext);
  out.afterLaunch = AFTER_LAUNCH.includes(out.afterLaunch) ? out.afterLaunch : 'hide';
  out.gameVersion = out.gameVersion === 'event' || isValidVersionId(out.gameVersion) ? out.gameVersion : 'event';
  out.showSnapshots = Boolean(out.showSnapshots);
  // Evita que alguien pise la memoria o el classpath desde aquí.
  out.javaArgs = String(out.javaArgs || '')
    .slice(0, 1000)
    .split(/\s+/)
    .filter((a) => a && !/^-Xm[xs]/i.test(a) && a !== '-cp' && a !== '-classpath')
    .join(' ');
  return out;
}

function get() {
  return sanitize(store.readJson(FILE, {}));
}

function set(patch) {
  const next = sanitize({ ...get(), ...(patch || {}) });
  store.writeJson(FILE, next);
  return next;
}

module.exports = { get, set, totalMemoryMb, maxMemoryMb };
