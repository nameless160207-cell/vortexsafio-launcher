'use strict';
/*
 * Genera las imágenes del evento a partir de launcher.config.json:
 *   - Texturas del menú principal de Minecraft (logo + subtítulo) para el resource pack
 *   - pack.png, iconos del launcher (.png y .ico)
 * Uso:  npm run assets
 */
const { app, BrowserWindow } = require('electron');
const fs = require('fs');
const path = require('path');

app.commandLine.appendSwitch('force-device-scale-factor', '1');
// Sin esto Electron se cerraría al destruir la primera ventana de captura.
app.on('window-all-closed', () => {});

const ROOT = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const PACK = path.join(ROOT, 'resourcepack');
const TITLE_DIR = path.join(PACK, 'assets', 'minecraft', 'textures', 'gui', 'title');
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function openWindow(width, height) {
  return new BrowserWindow({
    width,
    height,
    useContentSize: true,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    webPreferences: { offscreen: true, webSecurity: false, backgroundThrottling: false },
  });
}

async function snapshot(query, width, height) {
  const win = openWindow(width, height);
  let frame = null;
  win.webContents.on('paint', (_event, _dirty, image) => {
    frame = image;
  });
  await win.loadFile(path.join(__dirname, 'render.html'), { query });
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
  const png = frame.toPNG();
  win.destroy();
  return png;
}

async function icons(sizes) {
  const win = openWindow(64, 64);
  await win.loadFile(path.join(__dirname, 'render.html'), { query: { what: 'none' } });
  await win.webContents.executeJavaScript('window.__ready');
  const result = await win.webContents.executeJavaScript(`window.makeIcons(${JSON.stringify(sizes)})`);
  win.destroy();
  const out = {};
  for (const [size, url] of Object.entries(result.images)) out[size] = Buffer.from(url.split(',')[1], 'base64');
  return { images: out };
}

/** ICO con entradas PNG (Windows Vista+). */
function buildIco(entries) {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0);
  header.writeUInt16LE(1, 2);
  header.writeUInt16LE(entries.length, 4);
  const dir = Buffer.alloc(16 * entries.length);
  let offset = 6 + dir.length;
  entries.forEach(({ size, png }, i) => {
    const o = i * 16;
    dir.writeUInt8(size >= 256 ? 0 : size, o);
    dir.writeUInt8(size >= 256 ? 0 : size, o + 1);
    dir.writeUInt8(0, o + 2);
    dir.writeUInt8(0, o + 3);
    dir.writeUInt16LE(1, o + 4);
    dir.writeUInt16LE(32, o + 6);
    dir.writeUInt32LE(png.length, o + 8);
    dir.writeUInt32LE(offset, o + 12);
    offset += png.length;
  });
  return Buffer.concat([header, dir, ...entries.map((e) => e.png)]);
}

function write(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, data);
  console.log('  ✔', path.relative(ROOT, file));
}

app.whenReady().then(async () => {
  try {
    console.log(`Generando arte para "${cfg.event.name} ${cfg.event.edition}"…`);
    const title = await snapshot({ what: 'title', word: cfg.event.name, number: cfg.event.edition }, 1024, 256);
    write(path.join(TITLE_DIR, 'minecraft.png'), title);
    write(path.join(TITLE_DIR, 'minceraft.png'), title);
    const edition = await snapshot({ what: 'edition', text: cfg.event.subtitle || 'Evento de Minecraft' }, 512, 64);
    write(path.join(TITLE_DIR, 'edition.png'), edition);
    for (const name of ['minecraft', 'minceraft', 'edition']) {
      write(path.join(TITLE_DIR, `${name}.png.mcmeta`), `${JSON.stringify({ texture: { blur: true } }, null, 2)}\n`);
    }
    // Logo compacto para el menú principal y el de pausa (lo dibuja el mod del cliente)
    const MENU_DIR = path.join(PACK, 'assets', 'vortexsafio', 'textures', 'gui', 'menu');
    const stacked = await snapshot(
      { what: 'stacked', word: cfg.event.name, number: cfg.event.edition, subtitle: cfg.event.subtitle || 'Evento de Minecraft' },
      640,
      440,
    );
    write(path.join(MENU_DIR, 'logo.png'), stacked);
    write(path.join(MENU_DIR, 'logo.png.mcmeta'), `${JSON.stringify({ texture: { blur: true, clamp: true } }, null, 2)}\n`);
    // Rueda sola para la animación de muerte (gira detrás de la cara del jugador)
    const DEATH_DIR = path.join(PACK, 'assets', 'vortexsafio', 'textures', 'gui', 'death');
    write(path.join(DEATH_DIR, 'vortex.png'), await snapshot({ what: 'wheel' }, 512, 512));
    write(path.join(DEATH_DIR, 'vortex.png.mcmeta'), `${JSON.stringify({ texture: { blur: true, clamp: true } }, null, 2)}\n`);

    const set = await icons([16, 24, 32, 48, 64, 128, 256, 512]);
    write(path.join(PACK, 'pack.png'), set.images[256]);
    write(path.join(ROOT, 'src', 'renderer', 'img', 'icon.png'), set.images[512]);
    // Versión simple (sin aspas) para los tamaños pequeños del launcher: barra de título y selector
    write(path.join(ROOT, 'src', 'renderer', 'img', 'icon-small.png'), (await icons([32])).images[32]);
    write(path.join(ROOT, 'build', 'icon.png'), set.images[512]);
    write(
      path.join(ROOT, 'build', 'icon.ico'),
      buildIco([16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: set.images[size] }))),
    );
    console.log('Listo.');
  } catch (err) {
    console.error('ERROR:', err && err.stack ? err.stack : err);
    process.exitCode = 1;
  }
  app.quit();
});
