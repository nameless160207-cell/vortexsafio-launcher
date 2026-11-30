'use strict';

/**
 * Qué se lanza al pulsar JUGAR:
 *  - "event" (por defecto): la versión del evento con su loader (Fabric), los mods y la conexión directa al servidor.
 *  - cualquier otra versión de Minecraft que elija el jugador: vanilla, sin los mods del evento.
 */
function resolveTarget(cfg, choice) {
  const mc = cfg.minecraft || {};
  if (!choice || choice === 'event') {
    return {
      event: true,
      version: mc.version,
      loader: mc.loader || 'vanilla',
      loaderVersion: mc.loaderVersion || 'latest',
      mods: Array.isArray(cfg.mods) ? cfg.mods : [],
    };
  }
  // mods: null → no se tocan los mods del evento instalados (siguen ahí para cuando vuelva a la versión del evento).
  return { event: false, version: choice, loader: 'vanilla', loaderVersion: null, mods: null };
}

/** Nombre de versión válido (también evita rutas como "..", porque se usa en nombres de carpeta). */
function isValidVersionId(id) {
  return typeof id === 'string' && /^[A-Za-z0-9][A-Za-z0-9._\- ]{0,63}$/.test(id) && !id.includes('..');
}

module.exports = { resolveTarget, isValidVersionId };
