'use strict';
/*
 * Compila el mod de cliente "vida baja" (sin Gradle): Minecraft 26.x no está ofuscado,
 * así que basta con javac contra el juego, Fabric Loader y Mixin ya instalados por el launcher.
 * Uso: npm run mod   (requiere un JDK 21+ y haber preparado el juego con Fabric una vez)
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const AdmZip = require('adm-zip');

const ROOT = path.join(__dirname, '..');
const MOD = path.join(ROOT, 'mod');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const meta = JSON.parse(fs.readFileSync(path.join(MOD, 'fabric.mod.json'), 'utf8'));
const GAME = path.join(process.env.APPDATA || os.homedir(), cfg.gameFolder);
const MC_JAR = path.join(GAME, 'versions', cfg.minecraft.version, `${cfg.minecraft.version}.jar`);
const OUT_DIR = path.join(ROOT, 'mods');
const OUT = path.join(OUT_DIR, `vortexsafio-client-${meta.version}.jar`);

function files(dir, ext, list = []) {
  if (!fs.existsSync(dir)) return list;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) files(p, ext, list);
    else if (e.name.endsWith(ext)) list.push(p);
  }
  return list;
}

if (!fs.existsSync(MC_JAR)) throw new Error(`No existe ${MC_JAR}. Prepara el juego una vez (npm run test:core).`);
const classpath = [MC_JAR, ...files(path.join(GAME, 'libraries'), '.jar')].join(path.delimiter);
const sources = files(path.join(MOD, 'src'), '.java');

const classes = fs.mkdtempSync(path.join(os.tmpdir(), 'vx-mod-'));
try {
  execFileSync('javac', ['--release', '21', '-encoding', 'UTF-8', '-Xlint:-options', '-cp', classpath, '-d', classes, ...sources], { stdio: 'inherit' });
  const zip = new AdmZip();
  zip.addLocalFile(path.join(MOD, 'fabric.mod.json'));
  for (const mixinConfig of meta.mixins || []) zip.addLocalFile(path.join(MOD, mixinConfig));
  zip.addLocalFolder(classes);
  fs.mkdirSync(OUT_DIR, { recursive: true });
  // Solo una versión del mod en el launcher (dos con el mismo id impedirían arrancar Fabric).
  for (const old of fs.readdirSync(OUT_DIR)) {
    if (/^vortexsafio-.*\.jar$/i.test(old) && path.join(OUT_DIR, old) !== OUT) fs.rmSync(path.join(OUT_DIR, old));
  }
  zip.writeZip(OUT);
  console.log(`✔ ${path.relative(ROOT, OUT)}`);
} finally {
  fs.rmSync(classes, { recursive: true, force: true });
}
