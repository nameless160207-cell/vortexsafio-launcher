'use strict';

const fs = require('fs');
const path = require('path');
const { fetchJson, download, fileMatches, readJson, writeJson } = require('./http');
const { parseMaven } = require('./util');

const MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';
const FABRIC_META = 'https://meta.fabricmc.net/v2';

async function getManifest(root, { signal } = {}) {
  const cache = path.join(root, 'versions', 'version_manifest_v2.json');
  try {
    const manifest = await fetchJson(MANIFEST_URL, { signal, retries: 2, timeout: 15000 });
    await writeJson(cache, manifest).catch(() => {});
    return manifest;
  } catch (err) {
    if (err.code === 'CANCELLED') throw err;
    if (fs.existsSync(cache)) return readJson(cache);
    throw new Error('No se pudo obtener la lista de versiones de Minecraft. Revisa tu conexión a internet.');
  }
}

async function getVanillaVersion(root, id, { signal } = {}) {
  const file = path.join(root, 'versions', id, `${id}.json`);
  let manifest = null;
  try {
    manifest = await getManifest(root, { signal });
  } catch (err) {
    if (err.code === 'CANCELLED') throw err;
    // Sin conexión: seguimos con lo que haya en disco.
  }
  const entry = manifest ? manifest.versions.find((v) => v.id === id) : null;
  if (entry) {
    if (!(await fileMatches(file, { sha1: entry.sha1 }))) {
      await download(entry.url, file, { sha1: entry.sha1, signal });
    }
  } else if (manifest && !fs.existsSync(file)) {
    throw new Error(`La versión de Minecraft "${id}" no existe. Elige otra en el selector de versión (o revisa "minecraft.version" en launcher.config.json).`);
  }
  if (!fs.existsSync(file)) {
    throw new Error(`No se pudo descargar la información de Minecraft ${id}. ¿Tienes conexión a internet?`);
  }
  return readJson(file);
}

async function getFabricVersion(root, mcVersion, loaderVersion, { signal } = {}) {
  let loader = loaderVersion && loaderVersion !== 'latest' ? loaderVersion : null;
  try {
    if (!loader) {
      const list = await fetchJson(`${FABRIC_META}/versions/loader/${encodeURIComponent(mcVersion)}`, { signal });
      if (!Array.isArray(list) || list.length === 0) {
        throw new Error(`Fabric todavía no es compatible con Minecraft ${mcVersion}.`);
      }
      loader = (list.find((l) => l.loader && l.loader.stable) || list[0]).loader.version;
    }
    const profile = await fetchJson(
      `${FABRIC_META}/versions/loader/${encodeURIComponent(mcVersion)}/${encodeURIComponent(loader)}/profile/json`,
      { signal },
    );
    await writeJson(path.join(root, 'versions', profile.id, `${profile.id}.json`), profile);
    return profile;
  } catch (err) {
    if (err.code === 'CANCELLED') throw err;
    // Sin conexión: usa el último perfil de Fabric guardado para esta versión.
    const dir = path.join(root, 'versions');
    const wanted = loader ? `fabric-loader-${loader}-${mcVersion}` : null;
    const cached = fs.existsSync(dir)
      ? fs.readdirSync(dir).filter((d) => (wanted ? d === wanted : d.startsWith('fabric-loader-') && d.endsWith(`-${mcVersion}`)))
      : [];
    const pick = cached.sort().pop();
    if (pick && fs.existsSync(path.join(dir, pick, `${pick}.json`))) return readJson(path.join(dir, pick, `${pick}.json`));
    throw err;
  }
}

function libraryKey(lib) {
  const { group, artifact, classifier } = parseMaven(lib.name);
  return `${group}:${artifact}${classifier ? `:${classifier}` : ''}`;
}

/** Combina un perfil hijo (p. ej. Fabric) con su versión base de Mojang. */
function mergeVersions(child, parent) {
  const childKeys = new Set((child.libraries || []).filter((l) => l.name).map(libraryKey));
  const libraries = [
    ...(child.libraries || []),
    ...(parent.libraries || []).filter((l) => !l.name || !childKeys.has(libraryKey(l))),
  ];
  const hasArgs = parent.arguments || child.arguments;
  return {
    ...parent,
    id: child.id,
    type: child.type || parent.type,
    mainClass: child.mainClass || parent.mainClass,
    libraries,
    arguments: hasArgs
      ? {
          game: [...((parent.arguments && parent.arguments.game) || []), ...((child.arguments && child.arguments.game) || [])],
          jvm: [...((parent.arguments && parent.arguments.jvm) || []), ...((child.arguments && child.arguments.jvm) || [])],
        }
      : undefined,
    minecraftArguments: child.minecraftArguments || parent.minecraftArguments,
    inheritsFrom: undefined,
    jar: parent.jar || parent.id,
    vanillaId: parent.id,
  };
}

// Las versiones anteriores usan recursos "legacy" que este launcher no prepara.
const OLDEST_SUPPORTED = '1.7.10';

/**
 * Versiones que el jugador puede elegir (releases y snapshots desde 1.7.10), de la más nueva a la más
 * antigua, marcando las que ya están descargadas en la carpeta del juego.
 */
async function listVersions(root, { signal } = {}) {
  const manifest = await getManifest(root, { signal });
  const oldest = manifest.versions.find((v) => v.id === OLDEST_SUPPORTED);
  const cutoff = oldest ? Date.parse(oldest.releaseTime) : 0;
  const versions = manifest.versions
    .filter((v) => (v.type === 'release' || v.type === 'snapshot') && Date.parse(v.releaseTime) >= cutoff)
    .map((v) => ({
      id: v.id,
      type: v.type,
      releaseTime: v.releaseTime,
      installed: fs.existsSync(path.join(root, 'versions', v.id, `${v.id}.jar`)),
    }));
  return { latest: manifest.latest || {}, versions };
}

/** Devuelve el JSON de versión final (vanilla o vanilla+Fabric) listo para instalar. */
async function resolveVersion(root, { version, loader = 'vanilla', loaderVersion = 'latest', signal } = {}) {
  const vanilla = await getVanillaVersion(root, version, { signal });
  vanilla.jar = vanilla.id;
  vanilla.vanillaId = vanilla.id;
  if (loader === 'fabric') {
    const fabric = await getFabricVersion(root, version, loaderVersion, { signal });
    return mergeVersions(fabric, vanilla);
  }
  if (loader && loader !== 'vanilla') {
    throw new Error(`El loader "${loader}" no está soportado. Usa "vanilla" o "fabric".`);
  }
  return vanilla;
}

module.exports = { MANIFEST_URL, getManifest, getVanillaVersion, getFabricVersion, mergeVersions, resolveVersion, listVersions };
