'use strict';

const fs = require('fs');
const path = require('path');

const MARKER = '.vortexsafio-bundled.json';

/**
 * Copia al juego los mods incluidos en el launcher (carpeta mods/) y retira los que
 * instaló antes y ya no están (p. ej. una versión vieja del mod de vida baja).
 */
function installBundledMods(root, cfg, sourceDir, log = () => {}) {
  const modsDir = path.join(root, 'mods');
  const wanted =
    cfg.minecraft.loader === 'fabric' && fs.existsSync(sourceDir)
      ? fs.readdirSync(sourceDir).filter((n) => n.toLowerCase().endsWith('.jar'))
      : [];
  fs.mkdirSync(modsDir, { recursive: true });

  let previous = [];
  try {
    previous = JSON.parse(fs.readFileSync(path.join(modsDir, MARKER), 'utf8'));
  } catch {
    previous = [];
  }
  const existing = fs.readdirSync(modsDir);
  for (const name of existing) {
    const ours = previous.includes(name) || /^vortexsafio-.*\.jar$/i.test(name);
    if (ours && !wanted.includes(name)) {
      fs.rmSync(path.join(modsDir, name), { force: true });
      log(`Mod incluido retirado: ${name}`);
    }
  }

  for (const name of wanted) {
    const data = fs.readFileSync(path.join(sourceDir, name));
    const dest = path.join(modsDir, name);
    let same = false;
    try {
      same = Buffer.compare(data, fs.readFileSync(dest)) === 0;
    } catch {
      same = false;
    }
    if (!same) {
      fs.writeFileSync(dest, data);
      log(`Mod incluido instalado: ${name}`);
    }
  }
  fs.writeFileSync(path.join(modsDir, MARKER), JSON.stringify(wanted, null, 2));
  return wanted;
}

const num = (value, fallback) => (Number.isFinite(Number(value)) ? Number(value) : fallback);

/** Escribe config/vortexsafio-lowhealth.properties, que lee el mod al arrancar. */
function writeEffectsConfig(root, cfg) {
  const fx = (cfg.effects && cfg.effects.lowHealth) || {};
  const lines = [
    `enabled=${fx.enabled !== false}`,
    `threshold=${num(fx.threshold, 3)}`,
    `heartbeatMinBpm=${num(fx.heartbeatMinBpm, 90)}`,
    `heartbeatMaxBpm=${num(fx.heartbeatMaxBpm, 110)}`,
    `heartbeatVolume=${num(fx.heartbeatVolume, 1)}`,
    `breathingVolume=${num(fx.breathingVolume, 1)}`,
    `redOverlay=${num(fx.redOverlay, 1)}`,
    `hurtFlash=${num(fx.hurtFlash, 0.08)}`,
  ];
  fs.mkdirSync(path.join(root, 'config'), { recursive: true });
  fs.writeFileSync(path.join(root, 'config', 'vortexsafio-lowhealth.properties'), `${lines.join('\n')}\n`);

  // Menús del evento: "Jugar" entra directamente al servidor configurado.
  const esc = (v) => String(v == null ? '' : v).replace(/\\/g, '\\\\').replace(/[\r\n]/g, ' ');
  const srv = cfg.server || {};
  const port = Number(srv.port) || 25565;
  const address = srv.address ? (port === 25565 ? srv.address : `${srv.address}:${port}`) : '';
  const event = cfg.event || {};
  const branding = cfg.branding || {};
  const client = [
    `serverName=${esc(srv.name)}`,
    `serverAddress=${esc(address)}`,
    `versionLabel=${esc(`Minecraft ${cfg.minecraft.version} · ${event.name || 'VortexSafio'} ${event.edition || ''}`.trim())}`,
    // Música propia del menú principal (el mod la apaga al entrar a un mundo).
    `menuMusic=${branding.menuMusic !== false}`,
    `menuMusicVolume=${Math.max(0, Math.min(1, num(branding.menuMusicVolume, 1)))}`,
  ];
  fs.writeFileSync(path.join(root, 'config', 'vortexsafio.properties'), `${client.join('\n')}\n`, 'utf8');

  // Animación de muerte para todos los jugadores
  const death = (cfg.effects && cfg.effects.death) || {};
  const deathLines = [
    `enabled=${death.enabled !== false}`,
    `title=${esc(death.title || 'PERDISTE UNA VIDA')}`,
    `titleOthers=${esc(death.titleOthers || 'PERDIÓ UNA VIDA')}`,
    `titleEliminated=${esc(death.titleEliminated || 'ELIMINADO')}`,
    `lives=${Math.max(1, Math.min(100, Math.round(num(death.lives, 5))))}`,
    `livesObjective=${esc(death.livesObjective || 'vidas')}`,
    `eventName=${esc(`${event.name || 'VortexSafio'} ${event.edition || ''}`.trim())}`,
    `durationSeconds=${Math.max(3.5, Math.min(15, num(death.durationSeconds, 6.5)))}`,
    `showRemaining=${death.showRemaining !== false}`,
    `volume=${Math.max(0, Math.min(1, num(death.volume, 1)))}`,
    `chatPattern=${esc(death.chatPattern || '')}`,
  ];
  fs.writeFileSync(path.join(root, 'config', 'vortexsafio-death.properties'), `${deathLines.join('\n')}\n`, 'utf8');
}

module.exports = { installBundledMods, writeEffectsConfig };
