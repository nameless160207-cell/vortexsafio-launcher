'use strict';
/**
 * Configuración de los instaladores (npm run dist).
 *
 * La dirección desde la que los launchers instalados se actualizan sale de launcher.config.json
 * (updates.url), para cambiarla en un solo sitio. Al compilar, dist/ incluye latest.yml: es lo que
 * leen los launchers instalados para saber si hay una versión nueva.
 */
const launcherConfig = require('./launcher.config.json');

const updatesUrl = String((launcherConfig.updates && launcherConfig.updates.url) || '').trim();

module.exports = {
  appId: 'com.vortexsafio.launcher',
  productName: 'VortexSafio Launcher',
  artifactName: 'VortexSafio-Launcher-${version}.${ext}',
  directories: {
    output: 'dist',
    buildResources: 'build',
  },
  files: ['src/**/*', 'launcher.config.json', 'novedades.json', 'package.json', '!**/*.map'],
  extraResources: [
    { from: 'resourcepack', to: 'resourcepack' },
    { from: 'build/icon.ico', to: 'icon.ico' },
    { from: 'mods', to: 'mods' },
  ],
  asarUnpack: ['**/node_modules/@koromix/**'],
  npmRebuild: false,
  win: {
    target: ['nsis', 'portable'],
    icon: 'build/icon.ico',
  },
  nsis: {
    oneClick: false,
    perMachine: false, // por usuario: las actualizaciones se instalan sin pedir permisos de administrador
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: 'VortexSafio Launcher',
    installerIcon: 'build/icon.ico',
    uninstallerIcon: 'build/icon.ico',
    installerHeaderIcon: 'build/icon.ico',
    language: '3082',
    artifactName: 'VortexSafio-Launcher-Setup-${version}.${ext}',
  },
  portable: {
    artifactName: 'VortexSafio-Launcher-${version}-portable.${ext}',
  },
  // Solo sirve para generar latest.yml; el launcher usa updates.url de su configuración al ejecutarse.
  publish: [{ provider: 'generic', url: updatesUrl || 'https://actualizaciones-sin-configurar.invalid/' }],
};
