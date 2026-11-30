'use strict';

/**
 * Actualizaciones automáticas del launcher (electron-updater).
 *
 *  - Versión instalada: al abrir busca una versión nueva en updates.url (latest.yml). Si la hay, la
 *    descarga en segundo plano y, cuando el launcher está en reposo (sin preparar ni jugar), se reinicia
 *    solo para instalarla en silencio (tarda unos segundos). Si se está jugando, espera a que se cierre
 *    Minecraft; y si se cierra el launcher antes, se instala al cerrarlo.
 *  - Versión portátil: no puede actualizarse sola; avisa de la versión nueva con un enlace de descarga.
 *  - Vuelve a comprobar cada 30 minutos.
 */
const fs = require('fs');
const path = require('path');
const { app } = require('electron');
const { autoUpdater } = require('electron-updater');

const CHECK_EVERY_MS = 30 * 60 * 1000;

function createUpdater({ url, log, send, isBusy, testMode = false }) {
  const base = String(url || '').trim();
  const portable = Boolean(process.env.PORTABLE_EXECUTABLE_FILE);
  let state = null;
  let downloadedVersion = null;
  let installing = false;
  let started = false;

  function emit(next) {
    state = next;
    send('update:state', state);
  }

  function portableUrl(version) {
    return `${base.replace(/\/+$/, '')}/VortexSafio-Launcher-${version}-portable.exe`;
  }

  function check() {
    if (downloadedVersion || installing) return;
    autoUpdater
      .checkForUpdates()
      .then((result) => {
        // Los fallos de la descarga ya llegan por el evento 'error'; esto evita el aviso de promesa sin capturar.
        if (result && result.downloadPromise) result.downloadPromise.catch(() => {});
      })
      .catch((err) => log(`[actualización] no se pudo comprobar: ${err.message}`));
  }

  function installWhenIdle() {
    if (!downloadedVersion || installing) return;
    if (isBusy()) {
      emit({ state: 'waiting', version: downloadedVersion });
      return;
    }
    installing = true;
    emit({ state: 'restarting', version: downloadedVersion });
    log(`Instalando la versión ${downloadedVersion}: el launcher se reinicia.`);
    setTimeout(() => {
      // Si en estos segundos ha pulsado JUGAR o ha abierto el inicio de sesión, se espera a que acabe.
      if (isBusy()) {
        installing = false;
        emit({ state: 'waiting', version: downloadedVersion });
        return;
      }
      if (testMode) {
        log('[prueba] aquí se instalaría la actualización (en la prueba no se instala).');
        app.quit();
        return;
      }
      // Instalación silenciosa y vuelve a abrir el launcher ya actualizado.
      autoUpdater.quitAndInstall(true, true);
    }, 2500);
  }

  function start() {
    if (started) return;
    started = true;
    if (!base) {
      log('Actualizaciones automáticas: sin configurar (updates.url está vacío).');
      return;
    }
    if (!/^https?:\/\//i.test(base)) {
      log(`Actualizaciones automáticas: "${base}" no es una dirección http(s); se ignora.`);
      return;
    }
    if (!app.isPackaged && !testMode) {
      log('Actualizaciones automáticas: desactivadas al ejecutar desde el código.');
      return;
    }
    autoUpdater.logger = {
      info: (m) => log(`[actualización] ${m}`),
      warn: (m) => log(`[actualización] ${m}`),
      error: (m) => log(`[actualización] ${m}`),
      debug: () => {},
    };
    if (testMode) {
      // Ejecutando desde el código no hay app-update.yml: se crea uno de prueba con su propia carpeta de descargas.
      const yml = path.join(app.getPath('userData'), 'dev-app-update.yml');
      fs.mkdirSync(path.dirname(yml), { recursive: true });
      fs.writeFileSync(yml, `provider: generic\nurl: ${base}\nupdaterCacheDirName: vortexsafio-launcher-updater-prueba\n`);
      autoUpdater.updateConfigPath = yml;
      autoUpdater.forceDevUpdateConfig = true;
    }
    autoUpdater.autoDownload = !portable;
    // En la prueba no se instala nunca, tampoco al cerrar el launcher.
    autoUpdater.autoInstallOnAppQuit = !portable && !testMode;
    autoUpdater.allowDowngrade = false;
    autoUpdater.setFeedURL({ provider: 'generic', url: base });

    autoUpdater.on('update-available', (info) => {
      log(`Actualización disponible: ${app.getVersion()} → ${info.version}${portable ? ' (versión portátil: se avisa)' : ''}`);
      if (portable) emit({ state: 'portable', version: info.version, url: portableUrl(info.version) });
      else emit({ state: 'downloading', version: info.version, percent: 0 });
    });
    autoUpdater.on('update-not-available', () => log(`El launcher está al día (${app.getVersion()}).`));
    autoUpdater.on('download-progress', (p) => {
      if (state && state.state === 'downloading') emit({ ...state, percent: Math.floor(p.percent || 0) });
    });
    autoUpdater.on('update-downloaded', (info) => {
      downloadedVersion = info.version;
      log(`Actualización ${info.version} descargada y verificada.`);
      installWhenIdle();
    });
    autoUpdater.on('error', (err) => {
      log(`[actualización] error: ${err && err.message}`);
      if (state && state.state === 'downloading') emit(null); // se reintentará en la próxima comprobación
    });

    log(`Actualizaciones automáticas: ${base}${portable ? ' (portátil: solo aviso)' : ''}`);
    check();
    setInterval(check, CHECK_EVERY_MS).unref();
  }

  return {
    start,
    /** Llamar cuando el launcher vuelve a estar en reposo (se cierra el juego, termina o falla una preparación). */
    onIdle: () => installWhenIdle(),
    getState: () => state,
  };
}

module.exports = { createUpdater };
