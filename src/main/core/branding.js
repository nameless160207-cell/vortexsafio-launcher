'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');

/** Lee version.json del client.jar (formato de resource pack, data version...). Cacheado por tamaño/fecha. */
async function readJarMeta(clientJar) {
  const stat = await fsp.stat(clientJar);
  const cacheFile = clientJar.replace(/\.jar$/i, '.vortex-meta.json');
  try {
    const cached = JSON.parse(await fsp.readFile(cacheFile, 'utf8'));
    if (cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) return cached.meta;
  } catch {
    // sin caché
  }
  let meta = null;
  try {
    const zip = new AdmZip(clientJar);
    const entry = zip.getEntry('version.json');
    if (entry) {
      const json = JSON.parse(zip.readAsText(entry, 'utf8'));
      meta = { name: json.name || json.id, worldVersion: json.world_version || null, pack: json.pack_version ?? null };
    }
  } catch {
    meta = null;
  }
  await fsp.writeFile(cacheFile, JSON.stringify({ size: stat.size, mtimeMs: stat.mtimeMs, meta })).catch(() => {});
  return meta;
}

/**
 * El logo del menú del pack (minecraft.png + edition.png) usa el formato de textura de 1.20 en adelante
 * (formato de pack 15+). En versiones anteriores el logo saldría recortado, así que no se aplica.
 */
function brandingSupported(meta) {
  const pack = meta && meta.pack;
  if (typeof pack === 'number') return pack >= 15;
  if (pack && typeof pack === 'object') {
    const major = typeof pack.resource_major === 'number' ? pack.resource_major : pack.resource;
    return typeof major === 'number' && major >= 15;
  }
  return false;
}

/** pack.mcmeta exacto para la versión instalada (soporta el formato nuevo min/max_format de 1.21.9+). */
function packMcmeta(pack, description) {
  if (pack && typeof pack === 'object' && typeof pack.resource_major === 'number') {
    return {
      pack: {
        description,
        min_format: [pack.resource_major, pack.resource_minor || 0],
        max_format: pack.resource_major,
      },
    };
  }
  let format = 15;
  if (typeof pack === 'number') format = pack;
  else if (pack && typeof pack.resource === 'number') format = pack.resource;
  return { pack: { pack_format: format, description } };
}

async function copyDir(src, dest) {
  await fsp.mkdir(dest, { recursive: true });
  for (const entry of await fsp.readdir(src, { withFileTypes: true })) {
    const from = path.join(src, entry.name);
    const to = path.join(dest, entry.name);
    if (entry.isDirectory()) await copyDir(from, to);
    else if (entry.isFile()) await fsp.writeFile(to, await fsp.readFile(from));
  }
}

/** Activa el pack en options.txt (lo crea con valores cómodos si es la primera vez). */
async function ensureOptions(root, { packId, worldVersion, language }) {
  const file = path.join(root, 'options.txt');
  let text = null;
  try {
    text = await fsp.readFile(file, 'utf8');
  } catch {
    text = null;
  }
  if (text === null || !text.trim()) {
    const lines = [];
    if (worldVersion) lines.push(`version:${worldVersion}`);
    lines.push('onboardAccessibility:false', 'skipMultiplayerWarning:true', 'joinedFirstServer:true', 'tutorialStep:none');
    if (language) lines.push(`lang:${language}`);
    lines.push(`resourcePacks:${JSON.stringify(['vanilla', packId])}`, 'incompatibleResourcePacks:[]');
    await fsp.writeFile(file, `${lines.join('\n')}\n`);
    return;
  }
  const lines = text.split(/\r?\n/);
  let found = false;
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].startsWith('resourcePacks:')) {
      found = true;
      let list;
      try {
        list = JSON.parse(lines[i].slice('resourcePacks:'.length));
      } catch {
        list = null;
      }
      if (!Array.isArray(list)) list = ['vanilla'];
      if (!list.includes(packId)) list.push(packId);
      lines[i] = `resourcePacks:${JSON.stringify(list)}`;
    } else if (lines[i].startsWith('incompatibleResourcePacks:')) {
      let list;
      try {
        list = JSON.parse(lines[i].slice('incompatibleResourcePacks:'.length));
      } catch {
        list = [];
      }
      if (Array.isArray(list) && list.includes(packId)) {
        lines[i] = `incompatibleResourcePacks:${JSON.stringify(list.filter((p) => p !== packId))}`;
      }
    }
  }
  if (!found) lines.push(`resourcePacks:${JSON.stringify(['vanilla', packId])}`);
  await fsp.writeFile(file, lines.join('\n'));
}

/**
 * Instala el resource pack del evento (logo del menú principal, splashes, icono)
 * con el pack.mcmeta correcto para la versión y lo deja activado.
 */
async function applyBranding(root, { clientJar, packSource, folderName = 'VortexSafio', description = 'VortexSafio', language }) {
  const meta = await readJarMeta(clientJar);
  const dest = path.join(root, 'resourcepacks', folderName);
  await fsp.rm(dest, { recursive: true, force: true });
  await copyDir(packSource, dest);
  const mcmeta = packMcmeta(meta && meta.pack, description);
  await fsp.writeFile(path.join(dest, 'pack.mcmeta'), JSON.stringify(mcmeta, null, 2));
  await ensureOptions(root, { packId: `file/${folderName}`, worldVersion: meta && meta.worldVersion, language });
  return { meta, mcmeta, packPath: dest };
}

module.exports = { applyBranding, packMcmeta, ensureOptions, readJarMeta, brandingSupported };
