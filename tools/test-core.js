'use strict';
/*
 * Prueba del núcleo sin Electron:
 *   node tools/test-core.js            -> instala la versión del config y muestra los argumentos
 *   node tools/test-core.js --launch   -> además abre el juego en modo DEMO (sin cuenta)
 */
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const fs = require('fs');
const { prepare } = require('../src/main/core/installer');
const { applyBranding, readJarMeta, brandingSupported } = require('../src/main/core/branding');
const { buildLaunchArgs, startGame } = require('../src/main/core/launch');
const { brandGameWindow } = require('../src/main/core/window-branding');
const { installBundledMods, writeEffectsConfig } = require('../src/main/core/effects');
const { resolveTarget } = require('../src/main/core/target');

// --simulate=2 → el mod se comporta como si tuvieras 2 de vida (1 corazón), solo para pruebas
const simulateArg = process.argv.find((a) => a.startsWith('--simulate='));
const simulateHp = simulateArg ? Number(simulateArg.split('=')[1]) : 0;
// --world=<carpeta> → entra directamente a ese mundo de un jugador (Quick Play)
const worldArg = process.argv.find((a) => a.startsWith('--world='));
// --test=title|pause|death|totem → el mod hace la prueba, guarda capturas y cierra el juego (ver mod/.../TestShots.java)
const testArg = process.argv.find((a) => a.startsWith('--test='));
// --version=1.8.9 → prueba otra versión (vanilla, como cuando el jugador la elige en el selector)
const versionArg = process.argv.find((a) => a.startsWith('--version='));
// --quit-after=60 → cierra el juego pasados esos segundos
const quitArg = process.argv.find((a) => a.startsWith('--quit-after='));

const ROOT_DIR = path.join(__dirname, '..');
const config = JSON.parse(fs.readFileSync(path.join(ROOT_DIR, 'launcher.config.json'), 'utf8'));
// --root=<carpeta> → instala y juega en otra carpeta (pruebas aisladas)
const rootArg = process.argv.find((a) => a.startsWith('--root='));
const gameRoot = rootArg ? path.resolve(rootArg.slice('--root='.length)) : path.join(process.env.APPDATA || os.homedir(), config.gameFolder);

(async () => {
  const t0 = Date.now();
  let last = '';
  const target = resolveTarget(config, versionArg ? versionArg.slice('--version='.length) : 'event');
  console.log(`Versión: ${target.version} (${target.event ? `evento, ${target.loader}` : 'vanilla'})`);
  const prepared = await prepare(gameRoot, {
    version: target.version,
    loader: target.loader,
    loaderVersion: target.loaderVersion,
    mods: target.mods,
    onProgress: (p) => {
      const pct = p.total ? ` ${Math.floor((p.done / p.total) * 100)}%` : '';
      const line = `[${p.stage}] ${p.label}${pct}`;
      if (line !== last) {
        last = line;
        process.stdout.write(`${line}\n`);
      }
    },
    log: (l) => console.log('  ·', l),
  });
  console.log(`Preparado en ${((Date.now() - t0) / 1000).toFixed(1)} s · Java: ${prepared.javaExe} (${prepared.javaVersion})`);

  const packSource = path.join(ROOT_DIR, 'resourcepack');
  const jarMeta = await readJarMeta(prepared.clientJar);
  if (!brandingSupported(jarMeta)) console.log('Resource pack: no se aplica (versión anterior a 1.20)');
  else if (fs.existsSync(packSource)) {
    const b = await applyBranding(gameRoot, {
      clientJar: prepared.clientJar,
      packSource,
      folderName: config.branding.resourcePackFolder,
      description: config.branding.packDescription,
      language: config.branding.defaultLanguage,
    });
    console.log('Resource pack:', JSON.stringify(b.mcmeta), '· jar meta:', JSON.stringify(b.meta));
  }
  if (rootArg) {
    // Carpeta de pruebas: que el juego no se pause si su ventana no tiene el foco.
    const opts = path.join(gameRoot, 'options.txt');
    const text = fs.existsSync(opts) ? fs.readFileSync(opts, 'utf8') : '';
    if (!/^pauseOnLostFocus:/m.test(text)) fs.appendFileSync(opts, `${text && !text.endsWith('\n') ? '\n' : ''}pauseOnLostFocus:false\n`);
  }
  const testPacks = { '--test=totem': ['vortexsafio-totems.zip'], '--test=ruleta': ['vortexsafio-vidas.zip', 'vortexsafio-ruleta.zip'], '--test=dias': ['vortexsafio-totems.zip', 'vortexsafio-dias.zip'], '--test=cabeza': ['vortexsafio-dias.zip'], '--test=vacio': ['vortexsafio-dias.zip'], '--test=warden': ['vortexsafio-dias.zip'] }[testArg];
  if (testPacks) {
    // Los datapacks tienen que estar desde que se crea el mundo (los encantamientos no se cargan con /reload)
    const world = path.join(gameRoot, 'saves', 'Demo_World');
    fs.rmSync(world, { recursive: true, force: true });
    fs.mkdirSync(path.join(world, 'datapacks'), { recursive: true });
    for (const zip of testPacks) fs.copyFileSync(path.join(ROOT_DIR, 'server', zip), path.join(world, 'datapacks', zip));
    console.log('Mundo de prueba con', testPacks.join(' y '), '→', world);
  }
  if (target.event) {
    const bundled = installBundledMods(gameRoot, config, path.join(ROOT_DIR, 'mods'), (l) => console.log('  ·', l));
    writeEffectsConfig(gameRoot, config);
    console.log('Mods incluidos:', bundled.join(', ') || 'ninguno');
  }
  if (prepared.loggingArg) console.log('Log4j:', prepared.loggingArg);

  const account = { name: 'VortexDemo', uuid: crypto.randomUUID().replace(/-/g, ''), accessToken: '0', xuid: '0', type: 'msa' };
  const args = buildLaunchArgs(prepared, {
    root: gameRoot,
    account,
    memoryMb: 3072,
    javaArgs: [
      simulateHp > 0 ? `-Dvortexsafio.lowhealth.simulate=${simulateHp} -Dmixin.debug.export=true` : '',
      testArg ? `-Dvortexsafio.test=${testArg.slice('--test='.length)}` : '',
      // la prueba de muerte instala el datapack de vidas del servidor (npm run datapack) en el mundo de prueba
      testArg === '--test=death' ? `"-Dvortexsafio.test.datapack=${path.join(ROOT_DIR, 'server', 'vortexsafio-vidas.zip')}"` : '',
    ].join(' '),
    versionType: config.branding.versionType,
    singleplayerWorld: worldArg ? worldArg.slice('--world='.length) : null,
    launcherName: 'VortexSafio',
    launcherVersion: '1.0.0',
    demo: true,
  });
  console.log('\nComando:', prepared.javaExe, args.map((a) => (a.length > 160 ? `${a.slice(0, 160)}…` : a)).join(' '));

  if (process.argv.includes('--launch')) {
    console.log('\nLanzando en modo demo…');
    let windowBranding = null;
    const child = startGame(prepared.javaExe, args, {
      cwd: gameRoot,
      onLog: (line) => console.log('[MC]', line),
      onExit: (code, signal, err) => {
        if (windowBranding) windowBranding.stop();
        console.log('Juego cerrado. Código:', code, signal || '', err ? err.message : '');
      },
    });
    windowBranding = brandGameWindow(child.pid, {
      title: config.branding.windowTitle,
      iconPath: config.branding.windowIcon ? path.join(ROOT_DIR, 'build', 'icon.ico') : null,
      log: (l) => console.log('  ·', l),
    });
    if (quitArg) {
      setTimeout(() => {
        console.log('Tiempo de prueba agotado: cerrando el juego.');
        child.kill();
      }, Number(quitArg.slice('--quit-after='.length)) * 1000);
    }
  }
})().catch((err) => {
  console.error('ERROR:', err.stack || err);
  process.exit(1);
});
