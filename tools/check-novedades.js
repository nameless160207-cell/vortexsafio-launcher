'use strict';
/**
 * Comprueba que novedades.json tenga lo que trae una versión (lo que los jugadores verán en «Últimas novedades»
 * al actualizarse). npm run release lo ejecuta con --siguiente antes de subir el número de versión.
 *
 *   node tools/check-novedades.js              → la versión de package.json
 *   node tools/check-novedades.js --siguiente  → la que saldrá con npm run release (sube el último número)
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.join(__dirname, '..');

function novedadesDe(version) {
  const list = JSON.parse(fs.readFileSync(path.join(ROOT, 'novedades.json'), 'utf8'));
  return list.find((e) => e && e.version === version) || null;
}

function main() {
  let { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
  if (process.argv.includes('--siguiente')) {
    const p = version.split('.').map(Number);
    p[2] += 1;
    version = p.join('.');
  }
  const entry = novedadesDe(version);
  if (!entry || !entry.title || !Array.isArray(entry.items) || !entry.items.length) {
    console.error(`\n✖ Falta en novedades.json lo que trae la versión ${version}.\n` +
      `  Añade al principio algo como:\n` +
      `  { "version": "${version}", "date": "AAAA-MM-DD", "title": "…", "items": ["…"] }\n` +
      `  Es lo que verán los jugadores en «Últimas novedades» al actualizarse.\n`);
    process.exit(1);
  }
  console.log(`✔ novedades.json: ${version} · ${entry.title} (${entry.items.length} punto${entry.items.length === 1 ? '' : 's'})`);
}

if (require.main === module) main();
module.exports = { novedadesDe };
