'use strict';

const { app, BrowserWindow, ipcMain, shell } = require('electron');
const fs = require('fs');
const path = require('path');
const config = require('./config');
const store = require('./store');
const settings = require('./settings');
const accounts = require('./accounts');
const { prepare } = require('./core/installer');
const { applyBranding, readJarMeta, brandingSupported } = require('./core/branding');
const { listVersions } = require('./core/versions');
const { resolveTarget } = require('./core/target');
const { buildLaunchArgs, startGame } = require('./core/launch');
const { pingServer } = require('./core/serverping');
const { fetchJson } = require('./core/http');
const { brandGameWindow, windowBrandingAvailable, getLoadError } = require('./core/window-branding');
const effects = require('./core/effects');
const { createUpdater } = require('./updater');
const novedades = require('./novedades');

app.setAppUserModelId('com.vortexsafio.launcher');
// Perfil aparte para pruebas (no toca la cuenta ni los ajustes reales).
if (process.env.VORTEX_USER_DATA && !app.isPackaged) app.setPath('userData', process.env.VORTEX_USER_DATA);

let win = null;
let game = null; // { child, startedAt }
let installAbort = null;
let loggingIn = false; // ventana de Microsoft abierta: no se reinicia para actualizar en medio
let remoteReady = Promise.resolve();
let logStream = null;
let versionCache = null; // { at, data: { latest, versions } }
let updater = null;

// ---------------------------------------------------------------------------
// Utilidades
// ---------------------------------------------------------------------------

function gameRoot() {
  const folder = String(config.get().gameFolder || '.vortexsafio').replace(/[\\/:*?"<>|]/g, '_');
  return path.join(app.getPath('appData'), folder);
}

function resourcePackSource() {
  return app.isPackaged ? path.join(process.resourcesPath, 'resourcepack') : path.join(config.APP_ROOT, 'resourcepack');
}

/** Icono .ico real en disco (la API de Windows no puede leer dentro del .asar). */
function windowIconPath() {
  return app.isPackaged ? path.join(process.resourcesPath, 'icon.ico') : path.join(config.APP_ROOT, 'build', 'icon.ico');
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

function log(line) {
  const text = `[${new Date().toISOString()}] ${line}\n`;
  try {
    if (!logStream) {
      const dir = path.join(app.getPath('userData'), 'logs');
      fs.mkdirSync(dir, { recursive: true });
      logStream = fs.createWriteStream(path.join(dir, 'launcher.log'), { flags: 'w' });
    }
    logStream.write(text);
  } catch {
    // sin log en disco
  }
}

function friendlyError(err) {
  const code = err && (err.code || (err.cause && err.cause.code));
  const msg = String((err && err.message) || err);
  if (code === 'ENOSPC') return 'No queda espacio suficiente en el disco para instalar el juego.';
  if (code === 'EPERM' || code === 'EACCES' || code === 'EBUSY') {
    return 'Windows no deja escribir en la carpeta del juego. Cierra Minecraft si está abierto y revisa el antivirus.';
  }
  if (/fetch failed|ENOTFOUND|ECONNRESET|ETIMEDOUT|EAI_AGAIN|network/i.test(msg + code)) {
    return 'No hay conexión con los servidores de Minecraft. Revisa tu internet e inténtalo de nuevo.';
  }
  return msg;
}

async function loadRemoteConfig() {
  const url = config.get().remoteConfigUrl;
  if (!url) return;
  try {
    const remote = await fetchJson(url, { retries: 1, timeout: 8000 });
    store.writeJson('remote-config-cache.json', remote);
    config.applyRemote(remote);
    log('Configuración remota cargada.');
  } catch (err) {
    const cached = store.readJson('remote-config-cache.json', null);
    if (cached) config.applyRemote(cached);
    log(`No se pudo cargar la configuración remota: ${err.message}`);
  }
}

function publicConfig() {
  const cfg = config.get();
  return {
    event: cfg.event,
    minecraft: cfg.minecraft,
    server: { name: cfg.server.name, address: cfg.server.address, port: cfg.server.port, autoConnect: cfg.server.autoConnect },
    news: Array.isArray(cfg.news) ? cfg.news : [],
    memory: cfg.memory,
    modsCount: Array.isArray(cfg.mods) ? cfg.mods.length : 0,
  };
}

// ---------------------------------------------------------------------------
// Ventana
// ---------------------------------------------------------------------------

function createWindow() {
  win = new BrowserWindow({
    width: 1200,
    height: 720,
    minWidth: 1000,
    minHeight: 640,
    frame: false,
    show: false,
    backgroundColor: '#0a0a0b',
    title: 'VortexSafio Launcher',
    icon: path.join(__dirname, '..', 'renderer', 'img', 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      devTools: !app.isPackaged,
    },
  });
  win.removeMenu();
  win.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));
  win.once('ready-to-show', () => win.show());
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https:\/\//i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event) => event.preventDefault());
  win.on('closed', () => {
    win = null;
    if (installAbort) installAbort.abort();
  });
  if (process.env.VORTEX_CAPTURE && !app.isPackaged) scheduleCapture();
}

/** Solo desarrollo: guarda una captura de la ventana (VORTEX_CAPTURE=ruta.png). */
function scheduleCapture() {
  const delay = Number(process.env.VORTEX_CAPTURE_DELAY || 3500);
  win.webContents.once('did-finish-load', () => {
    if (process.env.VORTEX_CAPTURE_PROGRESS) {
      setTimeout(() => {
        send('game:state', { state: 'install', label: 'Descargando recursos del juego…' });
        send('game:progress', {
          stage: 'download',
          label: 'Descargando recursos del juego…',
          done: 289 * 1048576,
          total: 642 * 1048576,
          unit: 'bytes',
          speed: 14.6 * 1048576,
        });
      }, delay - 900);
    }
    if (process.env.VORTEX_CAPTURE_JS) {
      const at = Number(process.env.VORTEX_CAPTURE_JS_AT || delay - 700);
      setTimeout(() => win.webContents.executeJavaScript(process.env.VORTEX_CAPTURE_JS).catch(() => {}), at);
    }
    setTimeout(async () => {
      try {
        const image = await win.webContents.capturePage();
        fs.writeFileSync(process.env.VORTEX_CAPTURE, image.toPNG());
      } catch (err) {
        console.error('capture failed', err);
      }
      if (process.env.VORTEX_CAPTURE_QUIT) app.quit();
    }, delay);
  });
}

// ---------------------------------------------------------------------------
// Juego
// ---------------------------------------------------------------------------

function onGameWindowVisible() {
  if (!win || win.isDestroyed()) return;
  const mode = settings.get().afterLaunch;
  if (mode === 'hide') win.hide();
  else if (mode === 'minimize') win.minimize();
}

function runGame(javaExe, args, root, account) {
  const startedAt = Date.now();
  const tail = [];
  let visible = false;
  const secrets = [account.accessToken].filter((s) => s && s.length > 8);
  const censor = (line) => secrets.reduce((acc, s) => acc.split(s).join('********'), line);

  log(`Lanzando: ${censor([javaExe, ...args].join(' '))}`);
  let windowBranding = null;
  const child = startGame(javaExe, args, {
    cwd: root,
    onLog: (raw) => {
      const line = censor(raw);
      tail.push(line);
      if (tail.length > 80) tail.shift();
      log(`[MC] ${line}`);
      send('game:log', line);
      if (!visible && /Backend library|LWJGL version|Reloading ResourceManager/i.test(line)) {
        visible = true;
        send('game:state', { state: 'running', label: '¡A jugar!' });
        onGameWindowVisible();
      }
    },
    onExit: (code, signal, error) => {
      game = null;
      if (windowBranding) windowBranding.stop();
      if (updater) updater.onIdle(); // si llegó una actualización mientras se jugaba, se instala ahora
      const seconds = Math.round((Date.now() - startedAt) / 1000);
      log(`El juego terminó (código ${code}${signal ? `, señal ${signal}` : ''}) tras ${seconds} s.`);
      if (win && !win.isDestroyed()) {
        if (!win.isVisible()) win.show();
        if (win.isMinimized()) win.restore();
        win.focus();
      }
      const crashed = Boolean(error) || (code !== 0 && code !== null);
      send('game:exit', {
        code,
        crashed,
        error: error ? friendlyError(error) : null,
        seconds,
        tail: crashed ? tail.slice(-40) : [],
      });
      send('game:state', { state: 'idle' });
    },
  });
  game = { child, startedAt };
  const brand = config.get().branding;
  windowBranding = brandGameWindow(child.pid, {
    title: brand.windowTitle,
    iconPath: brand.windowIcon ? windowIconPath() : null,
    log,
  });
  setTimeout(() => {
    if (!visible && game && game.child === child) {
      visible = true;
      send('game:state', { state: 'running', label: '¡A jugar!' });
      onGameWindowVisible();
    }
  }, 30000);
}

async function launch() {
  if (game) return { ok: false, error: 'Minecraft ya está abierto.' };
  if (installAbort) return { ok: false, error: 'El juego ya se está preparando.' };
  await remoteReady;
  const cfg = config.get();
  const opts = settings.get();
  const root = gameRoot();
  installAbort = new AbortController();
  const { signal } = installAbort;
  try {
    send('game:state', { state: 'auth', label: 'Comprobando tu cuenta…' });
    const account = await accounts.session(cfg.auth.clientId);
    if (account.offline) log('Sin conexión: se usa el token guardado.');

    const target = resolveTarget(cfg, opts.gameVersion);
    log(`Versión: ${target.event ? `la del evento (${target.version}, ${target.loader})` : `${target.version} (vanilla)`}`);
    const prepared = await prepare(root, {
      version: target.version,
      loader: target.loader,
      loaderVersion: target.loaderVersion,
      mods: target.mods,
      repair: opts.repairNext,
      signal,
      onProgress: (p) => send('game:progress', p),
      log,
    });
    if (opts.repairNext) settings.set({ repairNext: false });

    send('game:state', { state: 'branding', label: `Aplicando el estilo ${cfg.event.name}…` });
    try {
      const meta = await readJarMeta(prepared.clientJar);
      if (brandingSupported(meta)) {
        const branding = await applyBranding(root, {
          clientJar: prepared.clientJar,
          packSource: resourcePackSource(),
          folderName: cfg.branding.resourcePackFolder,
          description: cfg.branding.packDescription,
          language: cfg.branding.defaultLanguage,
        });
        log(`Resource pack instalado: ${JSON.stringify(branding.mcmeta.pack)}`);
      } else {
        log(`Minecraft ${target.version} es anterior a 1.20: se abre sin el logo del evento.`);
      }
    } catch (err) {
      log(`Aviso: no se pudo aplicar el resource pack: ${err.stack || err.message}`);
    }

    if (target.event) {
      try {
        installBundledMods(root, cfg);
      } catch (err) {
        log(`Aviso: no se pudieron instalar los mods incluidos: ${err.message}`);
      }
    }

    if (signal.aborted) throw Object.assign(new Error('Operación cancelada'), { code: 'CANCELLED' });
    send('game:state', { state: 'launching', label: 'Abriendo Minecraft…' });
    // Solo la versión del evento entra directa al servidor (con otra versión no podría conectar).
    const server = target.event && cfg.server.autoConnect && cfg.server.address ? cfg.server : null;
    const args = buildLaunchArgs(prepared, {
      root,
      account,
      memoryMb: opts.memoryMb,
      javaArgs: opts.javaArgs,
      width: opts.width,
      height: opts.height,
      fullscreen: opts.fullscreen,
      server,
      versionType: cfg.branding.versionType,
      launcherName: 'VortexSafio',
      launcherVersion: app.getVersion(),
      clientId: store.readJson('client-id.json', null) || createClientId(),
    });
    runGame(prepared.javaExe, args, root, account);
    return { ok: true };
  } catch (err) {
    send('game:state', { state: 'idle' });
    if (err.code === 'CANCELLED') return { ok: false, cancelled: true };
    log(`[ERROR] ${err.stack || err.message}`);
    return { ok: false, error: friendlyError(err), code: err.code || null };
  } finally {
    installAbort = null;
    if (!game && updater) updater.onIdle();
  }
}

/** Mods incluidos en el launcher + configuración del efecto de vida baja. */
function installBundledMods(root, cfg) {
  const source = app.isPackaged ? path.join(process.resourcesPath, 'mods') : path.join(config.APP_ROOT, 'mods');
  effects.installBundledMods(root, cfg, source, log);
  effects.writeEffectsConfig(root, cfg);
}

function createClientId() {
  const id = require('crypto').randomBytes(24).toString('base64');
  store.writeJson('client-id.json', id);
  return id;
}

// ---------------------------------------------------------------------------
// IPC
// ---------------------------------------------------------------------------

function registerIpc() {
  ipcMain.handle('app:info', async () => {
    await remoteReady;
    return {
      config: publicConfig(),
      settings: settings.get(),
      account: accounts.getPublic(),
      appVersion: app.getVersion(),
      novedades: novedades.forThisLaunch(),
      totalMemoryMb: settings.totalMemoryMb(),
      maxMemoryMb: settings.maxMemoryMb(),
      running: Boolean(game),
    };
  });

  ipcMain.handle('auth:login', async () => {
    loggingIn = true;
    try {
      const account = await accounts.login(win, config.get().auth.clientId);
      log(`Sesión iniciada como ${account.name}`);
      return { ok: true, account };
    } catch (err) {
      log(`Login fallido: ${err.code || ''} ${err.message}`);
      return { ok: false, error: err.message, code: err.code || null };
    } finally {
      loggingIn = false;
      if (updater) updater.onIdle();
    }
  });

  ipcMain.handle('auth:loginOffline', (_event, username) => {
    try {
      const account = accounts.loginOffline(username);
      log(`Sesión no premium iniciada como ${account.name}`);
      return { ok: true, account };
    } catch (err) {
      log(`Login no premium fallido: ${err.message}`);
      return { ok: false, error: err.message, code: err.code || null };
    }
  });

  ipcMain.handle('auth:list', () => ({ ok: true, accounts: accounts.list(), active: accounts.getPublic() }));

  ipcMain.handle('auth:select', (_event, uuid) => {
    const account = accounts.select(uuid);
    return { ok: Boolean(account), account };
  });

  ipcMain.handle('auth:logout', (_event, uuid) => {
    const active = accounts.logout(uuid);
    return { ok: true, active };
  });

  ipcMain.handle('settings:save', (_event, patch) => ({ ok: true, settings: settings.set(patch) }));

  ipcMain.handle('update:state', () => (updater ? updater.getState() : null));

  ipcMain.handle('versions:list', async () => {
    await remoteReady;
    try {
      // La lista de Mojang cambia poco: se reutiliza durante 10 minutos.
      if (!versionCache || Date.now() - versionCache.at > 600000) {
        versionCache = { at: Date.now(), data: await listVersions(gameRoot()) };
      } else {
        // Las marcas de "instalada" sí pueden cambiar tras jugar una versión nueva.
        const root = gameRoot();
        for (const v of versionCache.data.versions) v.installed = fs.existsSync(path.join(root, 'versions', v.id, `${v.id}.jar`));
      }
      return { ok: true, ...versionCache.data };
    } catch (err) {
      log(`No se pudo obtener la lista de versiones: ${err.message}`);
      return { ok: false, error: friendlyError(err) };
    }
  });

  ipcMain.handle('game:launch', () => launch());

  ipcMain.handle('game:cancel', () => {
    if (installAbort) installAbort.abort();
    return { ok: true };
  });

  ipcMain.handle('server:status', async () => {
    await remoteReady;
    const srv = config.get().server;
    if (!srv.address) return { configured: false };
    try {
      return { configured: true, ...(await pingServer(srv.address, Number(srv.port) || 25565)) };
    } catch (err) {
      return { configured: true, online: false, error: err.message };
    }
  });

  ipcMain.handle('shell:open', async (_event, what) => {
    const root = gameRoot();
    const target = {
      game: root,
      logs: path.join(root, 'logs'),
      screenshots: path.join(root, 'screenshots'),
      launcherLogs: path.join(app.getPath('userData'), 'logs'),
    }[what];
    if (!target) return { ok: false };
    fs.mkdirSync(target, { recursive: true });
    const error = await shell.openPath(target);
    return { ok: !error, error };
  });

  ipcMain.handle('shell:url', (_event, url) => {
    if (typeof url === 'string' && /^https:\/\//i.test(url)) shell.openExternal(url);
    return { ok: true };
  });

  ipcMain.on('win:minimize', () => win && win.minimize());
  ipcMain.on('win:close', () => win && win.close());
}

// ---------------------------------------------------------------------------
// Arranque
// ---------------------------------------------------------------------------

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (!win.isVisible()) win.show();
    if (win.isMinimized()) win.restore();
    win.focus();
  });
  app.whenReady().then(() => {
    log(`VortexSafio Launcher ${app.getVersion()} · Electron ${process.versions.electron}`);
    const branding = windowBrandingAvailable();
    log(`Personalización de la ventana del juego: ${branding ? 'disponible' : `no disponible (${getLoadError() && getLoadError().message})`}`);
    remoteReady = loadRemoteConfig();
    registerIpc();
    createWindow();
    // Solo desarrollo: VORTEX_UPDATE_TEST=1 y VORTEX_UPDATE_URL=http://... prueban las actualizaciones sin instalar nada.
    const testUpdates = !app.isPackaged && Boolean(process.env.VORTEX_UPDATE_TEST);
    updater = createUpdater({
      url: testUpdates && process.env.VORTEX_UPDATE_URL ? process.env.VORTEX_UPDATE_URL : (config.get().updates || {}).url,
      log,
      send,
      isBusy: () => Boolean(game) || Boolean(installAbort) || loggingIn,
      testMode: testUpdates,
    });
    updater.start();
  });
  app.on('window-all-closed', () => app.quit());
}
