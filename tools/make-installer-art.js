'use strict';
/*
 * Genera las imágenes del instalador (NSIS) con la estética del launcher:
 *   build/installerSidebar.bmp  164 x 314  lateral de las páginas de bienvenida y final
 *   build/installerHeader.bmp   150 x  57  imagen de la cabecera del resto de páginas
 *   build/installer.nsh         colores y textos de las páginas (a partir de launcher.config.json)
 * electron-builder los usa solos por estar en build/. La versión que aparece en el lateral es la de
 * package.json: después de "npm run release" conviene volver a generarlas.
 * Uso:  npm run installer-art
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
app.on('window-all-closed', () => {});

const ROOT = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

async function render(query, width, height) {
  const win = new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    frame: false,
    backgroundColor: '#0a0a0b',
    webPreferences: { offscreen: true, webSecurity: false, backgroundThrottling: false },
  });
  let frame = null;
  win.webContents.on('paint', (_event, _dirty, image) => {
    frame = image;
  });
  await win.loadFile(path.join(__dirname, 'installer-art.html'), { query });
  await win.webContents.executeJavaScript('window.__ready');
  for (let i = 0; i < 6; i++) {
    win.webContents.invalidate();
    await wait(120);
  }
  if (!frame) throw new Error('No se recibió ningún fotograma');
  const size = frame.getSize();
  if (size.width !== width || size.height !== height) {
    throw new Error(`Tamaño inesperado ${size.width}x${size.height} (esperado ${width}x${height})`);
  }
  const bgra = frame.toBitmap();
  win.destroy();
  return { bgra, width, height };
}

/** BMP de 24 bits sin compresión (lo que espera NSIS). */
function toBmp({ bgra, width, height }) {
  const rowSize = Math.ceil((width * 3) / 4) * 4;
  const dataSize = rowSize * height;
  const buf = Buffer.alloc(54 + dataSize);
  buf.write('BM', 0, 'ascii');
  buf.writeUInt32LE(54 + dataSize, 2);
  buf.writeUInt32LE(54, 10);
  buf.writeUInt32LE(40, 14);
  buf.writeInt32LE(width, 18);
  buf.writeInt32LE(height, 22); // positivo: filas de abajo arriba
  buf.writeUInt16LE(1, 26);
  buf.writeUInt16LE(24, 28);
  buf.writeUInt32LE(dataSize, 34);
  buf.writeInt32LE(2835, 38);
  buf.writeInt32LE(2835, 42);
  for (let y = 0; y < height; y++) {
    const src = (height - 1 - y) * width * 4;
    const dst = 54 + y * rowSize;
    for (let x = 0; x < width; x++) {
      buf[dst + x * 3] = bgra[src + x * 4];
      buf[dst + x * 3 + 1] = bgra[src + x * 4 + 1];
      buf[dst + x * 3 + 2] = bgra[src + x * 4 + 2];
    }
  }
  return buf;
}

// --- Textos del instalador (build/installer.nsh) ---------------------------------------------

/** Escapa un texto para meterlo entre comillas en un script de NSIS. */
const nsis = (s) => String(s).replace(/\$/g, '$$$$').replace(/"/g, '$\\"').replace(/\r?\n/g, '$\\r$\\n');

function installerScript() {
  const event = `${cfg.event.name || 'VortexSafio'} ${cfg.event.edition || ''}`.trim();
  const discord = cfg.event.links && /^https:\/\//i.test(cfg.event.links.discord || '') ? cfg.event.links.discord : '';
  const welcome =
    `Este asistente instalará VortexSafio Launcher, el launcher oficial de ${event}.\n\n` +
    'Inicia sesión con tu cuenta de Microsoft y entra al evento con un solo clic: el launcher descarga Minecraft y Java por su cuenta y se mantiene actualizado solo.\n\n' +
    'Pulsa Siguiente para continuar.';
  const finish =
    'VortexSafio Launcher ya está instalado. Tienes un acceso directo en el escritorio y en el menú Inicio.\n\n' +
    '¡Nos vemos en el vórtice!';
  const uninstall =
    'Se quitará VortexSafio Launcher de este equipo.\n\n' +
    'Los mundos, capturas y ajustes del juego no se borran: siguen en la carpeta .vortexsafio por si vuelves.\n\n' +
    'Pulsa Siguiente para continuar.';
  return `; Personalización del instalador de VortexSafio Launcher.
; GENERADO por "npm run installer-art" a partir de launcher.config.json: no lo edites a mano,
; cambia tools/make-installer-art.js. Las imágenes son build/installerSidebar.bmp y build/installerHeader.bmp.
; electron-builder lo incluye solo por estar en build/.

; Fondo negro y texto claro en la cabecera y en las páginas de bienvenida y final, como el launcher.
!define MUI_BGCOLOR "0A0A0B"
!define MUI_TEXTCOLOR "F5F5F5"
; Sin esto, el texto de la casilla "Abrir VortexSafio Launcher" se quedaría negro sobre el fondo oscuro.
!define MUI_FORCECLASSICCONTROLS

; Texto de abajo a la izquierda en todas las páginas
!macro customHeader
  BrandingText "\${PRODUCT_NAME} \${VERSION} · Instalador oficial"
!macroend

; --- Bienvenida ---------------------------------------------------------------------------
!macro customWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Bienvenido a VortexSafio Launcher"
  !define MUI_WELCOMEPAGE_TEXT "${nsis(welcome)}"
  !insertmacro MUI_PAGE_WELCOME
!macroend

; --- Final (la de electron-builder, con textos propios${discord ? ' y el enlace al Discord' : ''}) ---------------
!macro customFinishPage
  Function StartApp
    \${if} \${isUpdated}
      StrCpy $1 "--updated"
    \${else}
      StrCpy $1 ""
    \${endif}
    \${StdUtils.ExecShellAsUser} $0 "$launchLink" "open" "$1"
  FunctionEnd

  !define MUI_FINISHPAGE_TITLE "Todo listo"
  !define MUI_FINISHPAGE_TEXT "${nsis(finish)}"
  !define MUI_FINISHPAGE_RUN
  !define MUI_FINISHPAGE_RUN_TEXT "Abrir VortexSafio Launcher"
  !define MUI_FINISHPAGE_RUN_FUNCTION "StartApp"
${discord ? `  !define MUI_FINISHPAGE_LINK "Únete al Discord del evento"
  !define MUI_FINISHPAGE_LINK_LOCATION "${nsis(discord)}"
  !define MUI_FINISHPAGE_LINK_COLOR "F5B833"
` : ''}  !insertmacro MUI_PAGE_FINISH
!macroend

; --- Desinstalador ------------------------------------------------------------------------
!macro customUnWelcomePage
  !define MUI_WELCOMEPAGE_TITLE "Desinstalar VortexSafio Launcher"
  !define MUI_WELCOMEPAGE_TEXT "${nsis(uninstall)}"
  !insertmacro MUI_UNPAGE_WELCOME
!macroend
`;
}

app.whenReady().then(async () => {
  try {
    const name = cfg.event.name || 'VortexSafio';
    const number = cfg.event.edition || '';
    const sub = cfg.event.subtitle || 'Evento de Minecraft';
    const { version } = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
    fs.writeFileSync(path.join(ROOT, 'build', 'installer.nsh'), installerScript());
    console.log('✔ build/installer.nsh');
    const out = [
      ['installerSidebar.bmp', await render({ what: 'sidebar', name, number, sub, version }, 164, 314)],
      ['installerHeader.bmp', await render({ what: 'header', name, number }, 150, 57)],
    ];
    for (const [file, image] of out) {
      const target = path.join(ROOT, 'build', file);
      fs.writeFileSync(target, toBmp(image));
      if (process.env.VORTEX_ART_PREVIEW) {
        // Vista previa en PNG para revisarla sin abrir el instalador.
        const { nativeImage } = require('electron');
        const png = nativeImage.createFromBitmap(image.bgra, { width: image.width, height: image.height }).toPNG();
        fs.writeFileSync(path.join(process.env.VORTEX_ART_PREVIEW, file.replace('.bmp', '.png')), png);
      }
      console.log(`✔ build/${file}`);
    }
  } catch (err) {
    console.error(err);
    process.exitCode = 1;
  }
  app.quit();
});
