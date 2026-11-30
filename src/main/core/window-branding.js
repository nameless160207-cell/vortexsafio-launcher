'use strict';

/*
 * Pone el título ("VortexSafio 1") y el icono del evento en la ventana de Minecraft.
 * El título no se puede cambiar con un resource pack: lo fija el juego, y además lo
 * vuelve a poner al entrar o salir de un mundo. Por eso, mientras el juego está
 * abierto, se comprueba cada poco y se corrige si hace falta (API de Windows vía koffi).
 */

const WM_SETTEXT = 0x000c;
const WM_GETICON = 0x007f;
const WM_SETICON = 0x0080;
const ICON_SMALL = 0;
const ICON_BIG = 1;
const SMTO_ABORTIFHUNG = 0x0002;
const IMAGE_ICON = 1;
const LR_LOADFROMFILE = 0x0010;
const SM_CXICON = 11;
const SM_CXSMICON = 49;
const POLL_MS = 600;

let win32 = null; // null = sin cargar · false = no disponible
let loadError = null;

function loadWin32() {
  if (win32 !== null) return win32;
  win32 = false;
  if (process.platform !== 'win32') {
    loadError = new Error('solo disponible en Windows');
    return win32;
  }
  try {
    const koffi = require('koffi');
    const user32 = koffi.load('user32.dll');
    koffi.pointer('HWND', koffi.opaque());
    win32 = {
      koffi,
      FindWindowExW: user32.func('HWND __stdcall FindWindowExW(HWND parent, HWND after, str16 cls, str16 title)'),
      GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(HWND hwnd, _Out_ uint32_t *pid)'),
      IsWindow: user32.func('bool __stdcall IsWindow(HWND hwnd)'),
      IsWindowVisible: user32.func('bool __stdcall IsWindowVisible(HWND hwnd)'),
      GetWindowTextW: user32.func('int __stdcall GetWindowTextW(HWND hwnd, void *buf, int max)'),
      GetClassNameW: user32.func('int __stdcall GetClassNameW(HWND hwnd, void *buf, int max)'),
      SendText: user32.func(
        'intptr_t __stdcall SendMessageTimeoutW(HWND hwnd, uint32_t msg, uintptr_t wp, str16 lp, uint32_t flags, uint32_t timeout, void *result)',
      ),
      SendIcon: user32.func(
        'intptr_t __stdcall SendMessageTimeoutW(HWND hwnd, uint32_t msg, uintptr_t wp, void *lp, uint32_t flags, uint32_t timeout, void *result)',
      ),
      QueryIcon: user32.func(
        'intptr_t __stdcall SendMessageTimeoutW(HWND hwnd, uint32_t msg, uintptr_t wp, intptr_t lp, uint32_t flags, uint32_t timeout, _Out_ uintptr_t *result)',
      ),
      LoadImageW: user32.func('void * __stdcall LoadImageW(void *inst, str16 name, uint32_t type, int cx, int cy, uint32_t flags)'),
      DestroyIcon: user32.func('bool __stdcall DestroyIcon(void *icon)'),
      GetSystemMetrics: user32.func('int __stdcall GetSystemMetrics(int index)'),
    };
  } catch (err) {
    loadError = err;
    win32 = false;
  }
  return win32;
}

function callAsync(fn, ...args) {
  return new Promise((resolve, reject) => {
    fn.async(...args, (err, result) => (err ? reject(err) : resolve(result)));
  });
}

function readString(fn, hwnd) {
  const buf = Buffer.alloc(1024);
  const len = fn(hwnd, buf, 512);
  return len > 0 ? buf.toString('utf16le', 0, len * 2) : '';
}

function windowPid(w, hwnd) {
  const out = [0];
  w.GetWindowThreadProcessId(hwnd, out);
  return out[0];
}

/** Busca la ventana principal (GLFW) del proceso del juego. */
function findGameWindow(w, pid) {
  let hwnd = null;
  let fallback = null;
  for (let i = 0; i < 4000; i++) {
    hwnd = w.FindWindowExW(null, hwnd, null, null);
    if (!hwnd) break;
    if (windowPid(w, hwnd) !== pid || !w.IsWindowVisible(hwnd)) continue;
    if (readString(w.GetClassNameW, hwnd) === 'GLFW30') return hwnd;
    if (!fallback && /minecraft/i.test(readString(w.GetWindowTextW, hwnd))) fallback = hwnd;
  }
  return fallback;
}

function loadIcons(w, iconPath) {
  const bigSize = Math.max(32, w.GetSystemMetrics(SM_CXICON) * 2);
  const smallSize = Math.max(16, w.GetSystemMetrics(SM_CXSMICON));
  const big = w.LoadImageW(null, iconPath, IMAGE_ICON, bigSize, bigSize, LR_LOADFROMFILE);
  const small = w.LoadImageW(null, iconPath, IMAGE_ICON, smallSize, smallSize, LR_LOADFROMFILE);
  if (!big && !small) return null;
  return { big, small };
}

/**
 * Empieza a vigilar la ventana del proceso `pid`. Devuelve { stop() } para cuando el juego se cierre.
 */
function brandGameWindow(pid, { title, iconPath, log = () => {} } = {}) {
  const noop = { stop() {} };
  if (!pid || (!title && !iconPath)) return noop;
  const w = loadWin32();
  if (!w) {
    log(`No se puede personalizar la ventana del juego: ${loadError ? loadError.message : 'API no disponible'}`);
    return noop;
  }

  let icons = null;
  if (iconPath) {
    try {
      icons = loadIcons(w, iconPath);
      if (!icons) log(`No se pudo cargar el icono ${iconPath}`);
    } catch (err) {
      log(`No se pudo cargar el icono: ${err.message}`);
    }
  }

  let hwnd = null;
  let busy = false;
  let stopped = false;
  let announced = false;

  const iconIsOurs = (which, handle) => {
    const out = [0];
    const ok = w.QueryIcon(hwnd, WM_GETICON, which, 0, SMTO_ABORTIFHUNG, 300, out);
    return ok !== 0 && BigInt(out[0] || 0) === w.koffi.address(handle);
  };

  const tick = async () => {
    if (stopped || busy) return;
    busy = true;
    try {
      if (!hwnd || !w.IsWindow(hwnd) || windowPid(w, hwnd) !== pid) {
        hwnd = findGameWindow(w, pid);
        if (!hwnd) return;
      }
      if (title && readString(w.GetWindowTextW, hwnd) !== title) {
        await callAsync(w.SendText, hwnd, WM_SETTEXT, 0, title, SMTO_ABORTIFHUNG, 1000, null);
      }
      if (icons) {
        for (const [which, handle] of [[ICON_BIG, icons.big], [ICON_SMALL, icons.small]]) {
          if (handle && !iconIsOurs(which, handle)) {
            await callAsync(w.SendIcon, hwnd, WM_SETICON, which, handle, SMTO_ABORTIFHUNG, 1000, null);
          }
        }
      }
      if (!announced) {
        announced = true;
        log(`Ventana del juego personalizada: "${title}"`);
      }
    } catch (err) {
      log(`Aviso al personalizar la ventana: ${err.message}`);
    } finally {
      busy = false;
    }
  };

  const timer = setInterval(tick, POLL_MS);
  tick();

  return {
    stop() {
      stopped = true;
      clearInterval(timer);
      if (icons) {
        // El juego ya se ha cerrado: liberamos los iconos.
        setTimeout(() => {
          try {
            if (icons.big) w.DestroyIcon(icons.big);
            if (icons.small) w.DestroyIcon(icons.small);
          } catch {
            // nada que liberar
          }
        }, 2000);
      }
    },
  };
}

function windowBrandingAvailable() {
  return Boolean(loadWin32());
}

module.exports = { brandGameWindow, windowBrandingAvailable, getLoadError: () => loadError };
