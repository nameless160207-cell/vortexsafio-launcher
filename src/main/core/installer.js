'use strict';

const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const AdmZip = require('adm-zip');
const { download, fileMatches, sha1File, readJson } = require('./http');
const { pool, rulesAllow, osName, mavenPath, parseMaven, under, officialMinecraftDir } = require('./util');
const { resolveVersion } = require('./versions');
const { planJava } = require('./java');

const RESOURCES_URL = 'https://resources.download.minecraft.net';
const LIBRARIES_URL = 'https://libraries.minecraft.net/';
const KIND_ORDER = { java: 0, client: 1, library: 2, mod: 3, asset: 4 };

function libraryArtifact(root, lib) {
  if (lib.downloads && lib.downloads.artifact) {
    const a = lib.downloads.artifact;
    const rel = a.path || mavenPath(lib.name);
    if (!a.url) return null; // librerías "locales" sin URL (raras en vanilla)
    return { rel, url: a.url, dest: under(path.join(root, 'libraries'), rel), sha1: a.sha1, size: a.size };
  }
  if (!lib.downloads && lib.name) {
    // Formato Fabric/Maven: { name, url, sha1?, size? }
    const rel = mavenPath(lib.name);
    const base = String(lib.url || LIBRARIES_URL).replace(/\/?$/, '/');
    return { rel, url: base + rel, dest: under(path.join(root, 'libraries'), rel), sha1: lib.sha1, size: lib.size };
  }
  return null;
}

function libraryNative(root, lib) {
  if (!lib.natives) return null;
  const key = lib.natives[osName()];
  if (!key) return null;
  const classifier = key.replace('${arch}', process.arch === 'ia32' ? '32' : '64');
  const a = lib.downloads && lib.downloads.classifiers && lib.downloads.classifiers[classifier];
  if (!a) return null;
  const rel = a.path || mavenPath(`${lib.name}:${classifier}`);
  return { rel, url: a.url, dest: under(path.join(root, 'libraries'), rel), sha1: a.sha1, size: a.size };
}

function sanitizeFileName(name) {
  return String(name).replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 180);
}

function planMods(root, mods) {
  return (Array.isArray(mods) ? mods : [])
    .filter((m) => m && m.url)
    .map((m) => {
      let fileName = m.fileName;
      if (!fileName) {
        try {
          fileName = decodeURIComponent(new URL(m.url).pathname.split('/').pop());
        } catch {
          fileName = `mod-${Math.random().toString(36).slice(2)}.jar`;
        }
      }
      fileName = sanitizeFileName(fileName);
      return {
        kind: 'mod',
        url: m.url,
        dest: path.join(root, 'mods', fileName),
        fileName,
        sha1: m.sha1,
        size: m.size,
        verify: m.sha1 ? 'hash' : 'size',
        local: [],
      };
    });
}

/** Borra los mods que instaló el launcher y que ya no están en la configuración. */
async function syncManagedMods(root, modTasks) {
  const dir = path.join(root, 'mods');
  const marker = path.join(dir, '.vortexsafio-mods.json');
  const current = modTasks.map((t) => t.fileName);
  let previous = [];
  try {
    previous = JSON.parse(await fsp.readFile(marker, 'utf8'));
  } catch {
    previous = [];
  }
  for (const name of previous) {
    if (!current.includes(name)) await fsp.rm(path.join(dir, sanitizeFileName(name)), { force: true }).catch(() => {});
  }
  if (current.length || previous.length) {
    await fsp.mkdir(dir, { recursive: true });
    await fsp.writeFile(marker, JSON.stringify(current, null, 2));
  }
}

/** Intenta reutilizar un archivo idéntico (mismo SHA-1) de la instalación oficial. */
async function tryReuse(src, task) {
  try {
    const stat = await fsp.stat(src);
    if (!stat.isFile()) return false;
    if (typeof task.size === 'number' && task.size > 0 && stat.size !== task.size) return false;
    if (task.sha1 && (await sha1File(src)) !== String(task.sha1).toLowerCase()) return false;
    await fsp.mkdir(path.dirname(task.dest), { recursive: true });
    await fsp.rm(task.dest, { force: true });
    try {
      await fsp.link(src, task.dest); // enlace duro: instantáneo y sin ocupar más disco
    } catch {
      await fsp.copyFile(src, task.dest);
    }
    return true;
  } catch {
    return false;
  }
}

async function extractNatives(natives, dir) {
  await fsp.mkdir(dir, { recursive: true });
  const resolvedDir = path.resolve(dir);
  for (const { file, exclude } of natives) {
    const zip = new AdmZip(file);
    for (const entry of zip.getEntries()) {
      if (entry.isDirectory) continue;
      const name = entry.entryName;
      if (name.startsWith('META-INF/') || exclude.some((p) => name.startsWith(p))) continue;
      const out = path.resolve(dir, name);
      if (!out.startsWith(resolvedDir + path.sep)) continue; // evita rutas maliciosas
      await fsp.mkdir(path.dirname(out), { recursive: true });
      try {
        await fsp.writeFile(out, entry.getData());
      } catch (err) {
        if (err.code !== 'EBUSY' && err.code !== 'EPERM') throw err;
      }
    }
  }
}

// ---- Protección contra Log4Shell en versiones antiguas (1.7 a 1.18.0)
// Hace lo mismo que las configuraciones oficiales de Mojang (client-1.7.xml y client-1.12.xml),
// pero escribe texto normal en la consola en lugar de XML, para que el launcher pueda mostrarla.

function log4jCoreVersion(version) {
  for (const lib of version.libraries || []) {
    if (!lib || !lib.name) continue;
    const { group, artifact, version: v } = parseMaven(lib.name);
    if (group === 'org.apache.logging.log4j' && artifact === 'log4j-core') return v;
  }
  return null;
}

/** "2.0-beta9" → [2, 0, 0]; "2.8.1" → [2, 8, 1] */
function numericVersion(v) {
  const parts = String(v).split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  while (parts.length < 3) parts.push(0);
  return parts;
}

function versionBefore(v, [major, minor, patch]) {
  const [a, b, c] = numericVersion(v);
  if (a !== major) return a < major;
  if (b !== minor) return b < minor;
  return c < patch;
}

function log4jConfig(nolookups) {
  const msg = nolookups ? '%msg{nolookups}' : '%msg';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!-- Generado por el launcher: protección contra Log4Shell equivalente a la oficial de Mojang. -->
<Configuration status="WARN">
    <Appenders>
        <Console name="SysOut" target="SYSTEM_OUT">
            <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: ${msg}%n" />
        </Console>
        <RollingRandomAccessFile name="File" fileName="logs/latest.log" filePattern="logs/%d{yyyy-MM-dd}-%i.log.gz">
            <PatternLayout pattern="[%d{HH:mm:ss}] [%t/%level]: ${msg}%n" />
            <Policies>
                <TimeBasedTriggeringPolicy />
                <OnStartupTriggeringPolicy />
            </Policies>
        </RollingRandomAccessFile>
    </Appenders>
    <Loggers>
        <Root level="info">
            <filters>
                <MarkerFilter marker="NETWORK_PACKETS" onMatch="DENY" onMismatch="NEUTRAL" />
                <RegexFilter regex="(?s).*\\$\\{[^}]*\\}.*" onMatch="DENY" onMismatch="NEUTRAL"/>
            </filters>
            <AppenderRef ref="SysOut"/>
            <AppenderRef ref="File"/>
        </Root>
    </Loggers>
</Configuration>
`;
}

/** Si la versión trae un log4j vulnerable (< 2.17), escribe la configuración segura y devuelve el argumento de Java. */
async function prepareLog4jPatch(root, version) {
  const v = log4jCoreVersion(version);
  if (!v || !versionBefore(v, [2, 17, 0])) return null;
  // {nolookups} existe desde log4j 2.7; para 2.0-beta9 (1.7–1.11) basta el filtro, como en client-1.7.xml.
  const nolookups = !versionBefore(v, [2, 7, 0]);
  const file = path.join(root, 'assets', 'log_configs', `vortexsafio-log4j2-${nolookups ? 'nolookups' : 'filter'}.xml`);
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(file, log4jConfig(nolookups));
  return `-Dlog4j.configurationFile=${file}`;
}

function downloadLabel(remainingCore) {
  return remainingCore > 0 ? 'Descargando Minecraft y Java…' : 'Descargando recursos del juego…';
}

/**
 * Deja todo listo para jugar: versión, librerías, recursos, Java y mods.
 * Devuelve lo necesario para construir la línea de comandos.
 */
async function prepare(root, options) {
  const {
    version: versionId,
    loader = 'vanilla',
    loaderVersion = 'latest',
    mods = [],
    repair = false,
    reuseOfficial = true,
    signal,
    onProgress = () => {},
    log = () => {},
  } = options;

  await fsp.mkdir(root, { recursive: true });
  onProgress({ stage: 'resolve', label: `Buscando Minecraft ${versionId}…` });
  const version = await resolveVersion(root, { version: versionId, loader, loaderVersion, signal });

  const official = officialMinecraftDir();
  const useOfficial = reuseOfficial && path.resolve(official) !== path.resolve(root) && fs.existsSync(official);
  const tasks = [];

  // Cliente
  const jarId = version.jar || version.id;
  const clientJar = path.join(root, 'versions', jarId, `${jarId}.jar`);
  const client = version.downloads && version.downloads.client;
  if (client) {
    tasks.push({
      kind: 'client',
      url: client.url,
      dest: clientJar,
      sha1: client.sha1,
      size: client.size,
      verify: 'hash',
      local: useOfficial ? [path.join(official, 'versions', jarId, `${jarId}.jar`)] : [],
    });
  } else if (!fs.existsSync(clientJar)) {
    throw new Error(`La versión ${jarId} no tiene cliente descargable.`);
  }

  // Librerías
  const classpath = [];
  const natives = [];
  for (const lib of version.libraries || []) {
    if (!rulesAllow(lib.rules)) continue;
    const artifact = libraryArtifact(root, lib);
    if (artifact) {
      tasks.push({
        kind: 'library',
        ...artifact,
        verify: 'hash',
        local: useOfficial ? [under(path.join(official, 'libraries'), artifact.rel)] : [],
      });
      classpath.push(artifact.dest);
    }
    const native = libraryNative(root, lib);
    if (native) {
      tasks.push({
        kind: 'library',
        ...native,
        verify: 'hash',
        local: useOfficial ? [under(path.join(official, 'libraries'), native.rel)] : [],
      });
      natives.push({ file: native.dest, exclude: (lib.extract && lib.extract.exclude) || [] });
    }
  }
  classpath.push(clientJar);

  // Recursos (sonidos, idiomas, texturas extra...)
  onProgress({ stage: 'resolve', label: 'Comprobando recursos del juego…' });
  const assetIndex = version.assetIndex;
  if (!assetIndex) throw new Error('La versión no tiene índice de recursos.');
  const indexFile = path.join(root, 'assets', 'indexes', `${assetIndex.id}.json`);
  if (!(await fileMatches(indexFile, { sha1: assetIndex.sha1 }))) {
    const officialIndex = path.join(official, 'assets', 'indexes', `${assetIndex.id}.json`);
    const reused = useOfficial && (await tryReuse(officialIndex, { dest: indexFile, sha1: assetIndex.sha1, size: assetIndex.size }));
    if (!reused) await download(assetIndex.url, indexFile, { sha1: assetIndex.sha1, signal });
  }
  const index = await readJson(indexFile);
  const seen = new Set();
  for (const obj of Object.values(index.objects || {})) {
    if (!obj || !obj.hash || seen.has(obj.hash)) continue;
    seen.add(obj.hash);
    const prefix = obj.hash.slice(0, 2);
    tasks.push({
      kind: 'asset',
      url: `${RESOURCES_URL}/${prefix}/${obj.hash}`,
      dest: path.join(root, 'assets', 'objects', prefix, obj.hash),
      sha1: obj.hash,
      size: obj.size,
      verify: 'size',
      local: useOfficial ? [path.join(official, 'assets', 'objects', prefix, obj.hash)] : [],
    });
  }

  // Java
  onProgress({ stage: 'resolve', label: 'Comprobando Java…' });
  const java = await planJava(root, version, { signal, officialDir: useOfficial ? official : null });
  tasks.push(...java.tasks);

  // Mods del evento (mods: null → otra versión: no se tocan)
  const modTasks = mods === null ? [] : planMods(root, mods);
  tasks.push(...modTasks);

  // 1) ¿Qué falta?
  let missing = [];
  let checked = 0;
  onProgress({ stage: 'verify', label: 'Verificando archivos…', done: 0, total: tasks.length, unit: 'files' });
  await pool(
    tasks,
    32,
    async (task) => {
      const ok = await fileMatches(task.dest, { size: task.size, sha1: task.sha1, checkHash: repair || task.verify === 'hash' });
      if (!ok) missing.push(task);
      checked++;
      if (checked % 250 === 0) {
        onProgress({ stage: 'verify', label: 'Verificando archivos…', done: checked, total: tasks.length, unit: 'files' });
      }
    },
    signal,
  );
  log(`Archivos comprobados: ${tasks.length}. Faltan: ${missing.length}.`);

  // 2) Reutilizar lo que ya tengas en el Minecraft oficial
  const reusable = missing.filter((t) => t.local && t.local.length);
  if (reusable.length) {
    const still = missing.filter((t) => !t.local || !t.local.length);
    let copied = 0;
    let done = 0;
    onProgress({ stage: 'copy', label: 'Reutilizando archivos de tu Minecraft…', done: 0, total: reusable.length, unit: 'files' });
    await pool(
      reusable,
      12,
      async (task) => {
        let ok = false;
        for (const candidate of task.local) {
          if (await tryReuse(candidate, task)) {
            ok = true;
            break;
          }
        }
        if (ok) copied++;
        else still.push(task);
        done++;
        if (done % 100 === 0) {
          onProgress({ stage: 'copy', label: 'Reutilizando archivos de tu Minecraft…', done, total: reusable.length, unit: 'files' });
        }
      },
      signal,
    );
    if (copied) log(`Reutilizados ${copied} archivos de ${official}`);
    missing = still;
  }

  // 3) Descargar el resto
  if (missing.length) {
    missing.sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);
    const totalBytes = missing.reduce((sum, t) => sum + (t.size || 0), 0);
    let remainingCore = missing.filter((t) => t.kind !== 'asset').length;
    let doneBytes = 0;
    let doneFiles = 0;
    let lastEmit = 0;
    const startedAt = Date.now();
    const emit = (force) => {
      const now = Date.now();
      if (!force && now - lastEmit < 120) return;
      lastEmit = now;
      const seconds = (now - startedAt) / 1000;
      onProgress({
        stage: 'download',
        label: downloadLabel(remainingCore),
        done: Math.max(0, doneBytes),
        total: totalBytes,
        unit: 'bytes',
        files: doneFiles,
        totalFiles: missing.length,
        speed: seconds > 0.7 ? doneBytes / seconds : 0,
      });
    };
    log(`Descargando ${missing.length} archivos (${(totalBytes / 1048576).toFixed(1)} MB)`);
    emit(true);
    await pool(
      missing,
      24,
      async (task) => {
        await download(task.url, task.dest, {
          sha1: task.sha1,
          size: task.size,
          signal,
          onBytes: (n) => {
            doneBytes += n;
            emit(false);
          },
        });
        doneFiles++;
        if (task.kind !== 'asset') remainingCore--;
        emit(false);
      },
      signal,
    );
    emit(true);
  }

  // 4) Nativos (solo versiones antiguas los necesitan extraídos)
  const nativesDir = path.join(root, 'natives', version.id);
  if (natives.length) {
    onProgress({ stage: 'extract', label: 'Preparando el juego…' });
    await extractNatives(natives, nativesDir);
  } else {
    await fsp.mkdir(nativesDir, { recursive: true });
  }

  if (mods !== null) await syncManagedMods(root, modTasks);
  const loggingArg = await prepareLog4jPatch(root, version);
  if (loggingArg) log(`Protección Log4Shell activada (log4j ${log4jCoreVersion(version)}).`);

  if (!fs.existsSync(java.exe)) throw new Error('No se encontró Java tras la instalación. Prueba "Reparar archivos".');

  return {
    loggingArg,
    version,
    clientJar,
    classpath: [...new Set(classpath)],
    nativesDir,
    javaExe: java.exe,
    javaVersion: java.version,
    assetsRoot: path.join(root, 'assets'),
    assetIndexId: assetIndex.id,
  };
}

module.exports = { prepare, prepareLog4jPatch, log4jCoreVersion };
