'use strict';

const fs = require('fs');
const path = require('path');
const { fetchJson, readJson, writeJson } = require('./http');
const { under } = require('./util');

// Índice oficial de runtimes de Java que usa el launcher de Mojang.
const JAVA_RUNTIME_INDEX =
  'https://piston-meta.mojang.com/v1/products/java-runtime/2ec0cc96c44e5a76b9c8b7c39df7210883d12871/all.json';

function runtimePlatform() {
  if (process.platform === 'win32') {
    if (process.arch === 'arm64') return 'windows-arm64';
    if (process.arch === 'ia32') return 'windows-x86';
    return 'windows-x64';
  }
  if (process.platform === 'darwin') return process.arch === 'arm64' ? 'mac-os-arm64' : 'mac-os';
  return process.arch === 'ia32' ? 'linux-i386' : 'linux';
}

/**
 * Prepara la lista de archivos del Java que pide la versión (javaVersion.component).
 * Si existe la misma runtime en el .minecraft oficial, se reutiliza (verificando SHA-1).
 */
async function planJava(root, version, { signal, officialDir } = {}) {
  const component = (version.javaVersion && version.javaVersion.component) || 'jre-legacy';
  const platform = runtimePlatform();
  const base = path.join(root, 'runtime', component);
  const manifestCache = path.join(root, 'runtime', `${component}.manifest.json`);
  const exe = process.platform === 'win32' ? path.join(base, 'bin', 'javaw.exe') : path.join(base, 'bin', 'java');

  let manifest;
  try {
    const index = await fetchJson(JAVA_RUNTIME_INDEX, { signal });
    const entry = index[platform] && index[platform][component] && index[platform][component][0];
    if (!entry) throw new Error(`Mojang no ofrece Java "${component}" para ${platform}.`);
    manifest = await fetchJson(entry.manifest.url, { signal });
    manifest.__version = entry.version && entry.version.name;
    await writeJson(manifestCache, manifest).catch(() => {});
  } catch (err) {
    if (err.code === 'CANCELLED') throw err;
    if (!fs.existsSync(manifestCache)) {
      throw new Error(`No se pudo descargar Java para Minecraft (${err.message}).`);
    }
    manifest = await readJson(manifestCache);
  }

  const officialBase = officialDir ? path.join(officialDir, 'runtime', component, platform, component) : null;
  const tasks = [];
  for (const [rel, info] of Object.entries(manifest.files || {})) {
    if (info.type !== 'file') continue;
    const raw = info.downloads && info.downloads.raw;
    if (!raw) continue;
    tasks.push({
      kind: 'java',
      url: raw.url,
      dest: under(base, rel),
      sha1: raw.sha1,
      size: raw.size,
      verify: 'size',
      local: officialBase ? [under(officialBase, rel)] : [],
    });
  }
  return { component, exe, tasks, version: manifest.__version || null, majorVersion: version.javaVersion && version.javaVersion.majorVersion };
}

module.exports = { planJava, runtimePlatform };
