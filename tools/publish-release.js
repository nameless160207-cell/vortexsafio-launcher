'use strict';
/**
 * Publica en GitHub Releases la versión compilada en dist/ (npm run publicar).
 *
 * Antes hay que compilarla: npm run release (sube el número de versión y compila).
 * Necesita GitHub CLI con la sesión iniciada (gh auth login).
 *
 * Sube latest.yml, el instalador, su .blockmap y el portátil a una release nueva marcada como
 * "Latest": desde ese momento los launchers instalados se actualizan solos. Añade también el
 * .blockmap de la versión anterior, para que quien la tenga descargue solo lo que ha cambiado.
 *
 *   npm run publicar
 *   npm run publicar -- --notas="Arreglado el sonido de muerte"
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

function fail(message) {
  console.error(`\n✖ ${message}\n`);
  process.exit(1);
}

function findGh() {
  const candidates = ['gh', path.join(process.env.ProgramFiles || 'C:\\Program Files', 'GitHub CLI', 'gh.exe')];
  for (const candidate of candidates) {
    if (spawnSync(candidate, ['--version'], { encoding: 'utf8' }).status === 0) return candidate;
  }
  return fail('No encuentro GitHub CLI. Instálalo con "winget install --id GitHub.cli" y ejecuta "gh auth login".');
}

const GH = findGh();
const gh = (args, inherit = false) => spawnSync(GH, args, { encoding: 'utf8', stdio: inherit ? 'inherit' : 'pipe' });

// --- Qué se publica y dónde ------------------------------------------------------------------

const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const updatesUrl = String((config.updates && config.updates.url) || '').trim();
const match = updatesUrl.match(/^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/releases\/latest\/download\/?$/i);
if (!match) {
  fail(`updates.url ("${updatesUrl}") no es una dirección de GitHub Releases.\n  Tiene que ser https://github.com/USUARIO/REPOSITORIO/releases/latest/download/`);
}
const repo = `${match[1]}/${match[2]}`;
const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const tag = `v${version}`;

const files = {
  yml: path.join(DIST, 'latest.yml'),
  setup: path.join(DIST, `VortexSafio-Launcher-Setup-${version}.exe`),
  blockmap: path.join(DIST, `VortexSafio-Launcher-Setup-${version}.exe.blockmap`),
  portable: path.join(DIST, `VortexSafio-Launcher-${version}-portable.exe`),
};
for (const file of Object.values(files)) {
  if (!fs.existsSync(file)) fail(`Falta ${path.relative(ROOT, file)}. Compila primero con "npm run release".`);
}

// --- Comprobaciones para no publicar algo que no cuadra ---------------------------------------

const yml = fs.readFileSync(files.yml, 'utf8');
const ymlField = (name) => ((yml.match(new RegExp(`^${name}:\\s*(.+)$`, 'm')) || [])[1] || '').trim().replace(/^['"]|['"]$/g, '');
if (ymlField('version') !== version) {
  fail(`dist/latest.yml es de la versión ${ymlField('version') || '?'}, pero package.json dice ${version}. Vuelve a compilar.`);
}
const realSha = crypto.createHash('sha512').update(fs.readFileSync(files.setup)).digest('base64');
if (ymlField('sha512') !== realSha) fail('El instalador de dist/ no coincide con dist/latest.yml. Vuelve a compilar.');

// La dirección de actualizaciones queda grabada al compilar: si se cambió después, esta compilación buscaría en otro sitio.
const packagedYml = path.join(DIST, 'win-unpacked', 'resources', 'app-update.yml');
if (fs.existsSync(packagedYml)) {
  const builtUrl = ((fs.readFileSync(packagedYml, 'utf8').match(/^url:\s*(.+)$/m) || [])[1] || '').trim();
  if (builtUrl.replace(/\/+$/, '') !== updatesUrl.replace(/\/+$/, '')) {
    fail(`Esta compilación busca actualizaciones en "${builtUrl}", pero updates.url es "${updatesUrl}". Vuelve a compilar.`);
  }
}

if (gh(['auth', 'status', '--hostname', 'github.com']).status !== 0) {
  fail('GitHub CLI no tiene la sesión iniciada. Ejecuta "gh auth login".');
}
if (gh(['release', 'view', tag, '--repo', repo]).status === 0) {
  fail(`La versión ${version} ya está publicada en GitHub. Sube la versión con "npm run release" y vuelve a publicar.`);
}

// --- .blockmap de la versión anterior (descarga parcial para quien la tenga) -----------------

const extra = [];
const latest = gh(['release', 'view', '--repo', repo, '--json', 'tagName,assets']);
if (latest.status === 0) {
  const info = JSON.parse(latest.stdout);
  const previous = `VortexSafio-Launcher-Setup-${String(info.tagName).replace(/^v/, '')}.exe.blockmap`;
  if (info.assets.some((asset) => asset.name === previous)) {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'vortexsafio-publicar-'));
    if (gh(['release', 'download', info.tagName, '--repo', repo, '--pattern', previous, '--dir', tmp]).status === 0) {
      extra.push(path.join(tmp, previous));
    }
  }
}

// --- Publicar ---------------------------------------------------------------------------------

// Sin --notas, las notas salen de novedades.json (lo mismo que ven los jugadores en «Últimas novedades»)
const notesArg = process.argv.find((arg) => arg.startsWith('--notas='));
const novedad = require('./check-novedades').novedadesDe(version);
const notes = notesArg
  ? notesArg.slice('--notas='.length)
  : novedad
    ? [novedad.title, '', ...novedad.items.map((i) => `- ${i}`)].join('\n')
    : `Versión ${version} del VortexSafio Launcher.\n\n` +
    `Los launchers instalados se actualizan solos. Para instalarlo por primera vez, descarga VortexSafio-Launcher-Setup-${version}.exe ` +
    `(o el .exe portátil, que no necesita instalación).`;

const sizeMb = [...Object.values(files), ...extra].reduce((sum, file) => sum + fs.statSync(file).size, 0) / 1048576;
console.log(`Publicando ${tag} en https://github.com/${repo} (${Math.round(sizeMb)} MB; puede tardar unos minutos)…`);
const created = gh(
  ['release', 'create', tag, files.yml, files.setup, files.blockmap, files.portable, ...extra,
    '--repo', repo, '--title', `VortexSafio Launcher ${version}`, '--notes', notes, '--latest'],
  true,
);
for (const file of extra) fs.rmSync(path.dirname(file), { recursive: true, force: true });
if (created.status !== 0) fail('No se pudo publicar (mira el mensaje de arriba).');

console.log(`\n✔ Publicada: https://github.com/${repo}/releases/tag/${tag}`);
console.log('Los launchers instalados la descargarán al abrirse, o en menos de 30 minutos si ya están abiertos.');
