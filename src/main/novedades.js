'use strict';
/**
 * Novedades de cada versión del launcher (novedades.json, en la raíz del proyecto).
 *
 * Al abrir el launcher se compara su versión con la última que vio este usuario (novedades-vistas.json, en la
 * carpeta de datos): si ha cambiado es que se acaba de actualizar, y se devuelven marcadas como nuevas todas las
 * versiones que se ha saltado. Si no, solo la más reciente, para que siempre se vea qué trajo la última versión.
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const store = require('./store');

const MAX_NUEVAS = 3;

function compare(a, b) {
  const pa = String(a).split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

function readAll() {
  try {
    const list = JSON.parse(fs.readFileSync(path.join(app.getAppPath(), 'novedades.json'), 'utf8'));
    return (Array.isArray(list) ? list : [])
      .filter((e) => e && typeof e.version === 'string')
      .map((e) => ({
        version: e.version,
        date: typeof e.date === 'string' ? e.date : '',
        title: typeof e.title === 'string' ? e.title : '',
        items: Array.isArray(e.items) ? e.items.filter((i) => typeof i === 'string') : [],
      }))
      .sort((a, b) => compare(b.version, a.version));
  } catch {
    return [];
  }
}

let cached = null;

/** Las novedades que hay que enseñar ahora (se calcula una vez por arranque). */
function forThisLaunch() {
  if (cached) return cached;
  const current = app.getVersion();
  const visibles = readAll().filter((e) => compare(e.version, current) <= 0);
  const vista = store.readJson('novedades-vistas.json', null);
  const anterior = vista && typeof vista.version === 'string' ? vista.version : null;
  const actualizado = Boolean(anterior) && compare(current, anterior) > 0;
  // Las versiones anteriores a la 1.2.8 no guardaban la última vista: si ya hay datos de antes (cuenta, ajustes o
  // una partida jugada), es una actualización desde una de ellas y la novedad más reciente también sale como nueva.
  const deAntes = !anterior && ['accounts.json', 'settings.json', 'client-id.json'].some((f) => fs.existsSync(store.file(f)));
  let entries;
  if (actualizado) {
    entries = visibles.filter((e) => compare(e.version, anterior) > 0).slice(0, MAX_NUEVAS).map((e) => ({ ...e, nueva: true }));
  } else if (deAntes) {
    entries = visibles.slice(0, 1).map((e) => ({ ...e, nueva: true }));
  }
  if (!entries || !entries.length) entries = visibles.slice(0, 1);
  if (anterior !== current) {
    try {
      store.writeJson('novedades-vistas.json', { version: current });
    } catch {
      // sin carpeta de datos: la próxima vez se volverá a marcar como nueva
    }
  }
  cached = { current, desde: actualizado ? anterior : null, entries };
  return cached;
}

module.exports = { forThisLaunch, compare, readAll };
