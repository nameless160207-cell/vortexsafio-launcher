'use strict';

const path = require('path');
const { spawn } = require('child_process');
const { rulesAllow, splitArgs } = require('./util');

// Flags por defecto del launcher oficial (G1GC con pausas cortas).
const DEFAULT_JVM_TUNING = [
  '-XX:+UnlockExperimentalVMOptions',
  '-XX:+UseG1GC',
  '-XX:G1NewSizePercent=20',
  '-XX:G1ReservePercent=20',
  '-XX:MaxGCPauseMillis=50',
  '-XX:G1HeapRegionSize=32M',
  '-Dlog4j2.formatMsgNoLookups=true',
  '-Dstdout.encoding=UTF-8',
  '-Dstderr.encoding=UTF-8',
];

/**
 * Construye la línea de comandos de Java a partir del JSON de versión.
 * @returns {string[]} argumentos para javaw
 */
function buildLaunchArgs(prepared, opts) {
  const { version, classpath, nativesDir, assetsRoot, assetIndexId } = prepared;
  const {
    root,
    account,
    memoryMb = 4096,
    javaArgs = '',
    width = 1280,
    height = 720,
    fullscreen = false,
    server = null,
    versionType,
    launcherName = 'VortexSafio',
    launcherVersion = '1.0.0',
    clientId = '',
    demo = false,
    singleplayerWorld = null,
  } = opts;

  const sep = process.platform === 'win32' ? ';' : ':';
  const quickPlay = server && server.address ? `${server.address}:${server.port || 25565}` : null;
  const features = {
    is_demo_user: Boolean(demo),
    has_custom_resolution: !fullscreen && Boolean(width && height),
    has_quick_plays_support: false,
    is_quick_play_singleplayer: Boolean(singleplayerWorld),
    is_quick_play_multiplayer: Boolean(quickPlay) && !singleplayerWorld,
    is_quick_play_realms: false,
  };
  const vars = {
    auth_player_name: account.name,
    version_name: version.id,
    game_directory: root,
    assets_root: assetsRoot,
    game_assets: assetsRoot,
    assets_index_name: assetIndexId,
    auth_uuid: account.uuid,
    auth_access_token: account.accessToken,
    auth_session: account.accessToken,
    clientid: clientId,
    auth_xuid: account.xuid || '0',
    user_type: account.type === 'offline' ? 'mojang' : (account.type || 'msa'),
    user_properties: '{}',
    version_type: versionType || version.type || 'release',
    natives_directory: nativesDir,
    launcher_name: launcherName,
    launcher_version: launcherVersion,
    classpath: classpath.join(sep),
    classpath_separator: sep,
    library_directory: path.join(root, 'libraries'),
    resolution_width: String(width || 1280),
    resolution_height: String(height || 720),
    quickPlayMultiplayer: quickPlay || '',
    quickPlaySingleplayer: singleplayerWorld || '',
    quickPlayPath: path.join(root, 'quickPlay', 'log.json'),
  };
  const fill = (s) =>
    String(s).replace(/\$\{([^}]+)\}/g, (match, key) => (Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match));
  const collect = (list) => {
    const out = [];
    for (const arg of list || []) {
      if (typeof arg === 'string') out.push(fill(arg));
      else if (arg && rulesAllow(arg.rules, features)) {
        for (const value of [].concat(arg.value)) out.push(fill(value));
      }
    }
    return out;
  };

  let jvm;
  let game;
  if (version.arguments) {
    jvm = collect(version.arguments.jvm);
    game = collect(version.arguments.game);
  } else {
    // Formato antiguo (1.12 y anteriores)
    jvm = [`-Djava.library.path=${nativesDir}`, '-cp', vars.classpath];
    game = String(version.minecraftArguments || '')
      .split(/\s+/)
      .filter(Boolean)
      .map(fill);
    if (features.has_custom_resolution) game.push('--width', vars.resolution_width, '--height', vars.resolution_height);
  }
  if (!jvm.includes('-cp') && !jvm.includes('-classpath')) jvm.push('-cp', vars.classpath);

  // Conexión directa al servidor del evento
  const supportsQuickPlay = JSON.stringify((version.arguments && version.arguments.game) || []).includes('quickPlayMultiplayer');
  if (quickPlay && !supportsQuickPlay) game.push('--server', server.address, '--port', String(server.port || 25565));
  if (fullscreen) game.push('--fullscreen');

  const memory = [`-Xms${Math.min(1024, memoryMb)}M`, `-Xmx${memoryMb}M`];
  // La protección de log4j va la última para que ningún argumento personalizado la anule.
  const logging = prepared.loggingArg ? [prepared.loggingArg] : [];
  return [...memory, ...DEFAULT_JVM_TUNING, ...splitArgs(javaArgs), ...jvm, ...logging, version.mainClass, ...game];
}

/** Lanza el juego y reenvía su salida línea a línea. */
function startGame(javaExe, args, { cwd, onLog = () => {}, onExit = () => {} } = {}) {
  const child = spawn(javaExe, args, { cwd, windowsHide: false, env: { ...process.env } });
  let finished = false;
  const finish = (code, signal, error) => {
    if (finished) return;
    finished = true;
    onExit(code, signal, error);
  };
  const pipeLines = (stream, level) => {
    if (!stream) return;
    let buffer = '';
    stream.setEncoding('utf8');
    stream.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        onLog(buffer.slice(0, i).replace(/\r$/, ''), level);
        buffer = buffer.slice(i + 1);
      }
    });
    stream.on('end', () => {
      if (buffer) onLog(buffer, level);
      buffer = '';
    });
  };
  pipeLines(child.stdout, 'info');
  pipeLines(child.stderr, 'error');
  child.on('error', (err) => finish(-1, null, err));
  child.on('exit', (code, signal) => finish(code, signal, null));
  return child;
}

module.exports = { buildLaunchArgs, startGame };
