'use strict';

/*
 * Inicio de sesión con cuenta de Microsoft para Minecraft: Java Edition.
 * Flujo: OAuth de Microsoft -> Xbox Live -> XSTS -> Minecraft Services -> perfil.
 * La contraseña se escribe solo en la página oficial de Microsoft; el launcher
 * nunca la ve. Se guarda únicamente el refresh token, cifrado con DPAPI.
 */

const { BrowserWindow, shell } = require('electron');

const LIVE_CLIENT_ID = '00000000402b5328';

const LIVE = {
  authorize: 'https://login.live.com/oauth20_authorize.srf',
  token: 'https://login.live.com/oauth20_token.srf',
  redirect: 'https://login.live.com/oauth20_desktop.srf',
  scope: 'service::user.auth.xboxlive.com::MBI_SSL',
  rpsPrefix: '',
};

// Para una app propia registrada en Azure (y aprobada por Mojang).
const AZURE = {
  authorize: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/authorize',
  token: 'https://login.microsoftonline.com/consumers/oauth2/v2.0/token',
  redirect: 'https://login.microsoftonline.com/common/oauth2/nativeclient',
  scope: 'XboxLive.signin offline_access',
  rpsPrefix: 'd=',
};

const XERR = {
  2148916227: 'Esta cuenta de Xbox está bloqueada.',
  2148916229: 'La cuenta necesita permiso de un adulto para jugar online (Microsoft Family).',
  2148916233: 'Esta cuenta de Microsoft no tiene perfil de Xbox. Entra una vez en minecraft.net o xbox.com para crearlo y vuelve a intentarlo.',
  2148916235: 'Xbox Live no está disponible en tu país.',
  2148916236: 'La cuenta necesita verificación de edad (Corea del Sur).',
  2148916237: 'La cuenta necesita verificación de edad (Corea del Sur).',
  2148916238: 'Es una cuenta de menor: un adulto debe añadirla a una familia de Microsoft.',
};

class AuthError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

function endpoints(clientId) {
  return clientId === LIVE_CLIENT_ID ? LIVE : AZURE;
}

async function request(url, { method = 'POST', json, form, headers = {}, timeout = 20000 } = {}) {
  const opts = { method, headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeout) };
  if (json) {
    opts.headers['Content-Type'] = 'application/json';
    opts.body = JSON.stringify(json);
  } else if (form) {
    opts.headers['Content-Type'] = 'application/x-www-form-urlencoded';
    opts.body = new URLSearchParams(form).toString();
  }
  let res;
  try {
    res = await fetch(url, opts);
  } catch {
    throw new AuthError('network', 'No hay conexión con los servidores de Microsoft. Revisa tu internet.');
  }
  const text = await res.text();
  let body = null;
  try {
    body = text ? JSON.parse(text) : null;
  } catch {
    body = null;
  }
  return { status: res.status, ok: res.ok, body };
}

/** Abre la ventana oficial de Microsoft y devuelve el "code" de autorización. */
function interactiveLogin(parent, clientId) {
  const ep = endpoints(clientId);
  const url = new URL(ep.authorize);
  url.searchParams.set('client_id', clientId);
  url.searchParams.set('response_type', 'code');
  url.searchParams.set('scope', ep.scope);
  url.searchParams.set('redirect_uri', ep.redirect);
  url.searchParams.set('prompt', 'select_account');

  return new Promise((resolve, reject) => {
    const win = new BrowserWindow({
      width: 520,
      height: 680,
      parent: parent || undefined,
      modal: Boolean(parent),
      show: false,
      autoHideMenuBar: true,
      title: 'Iniciar sesión con Microsoft',
      backgroundColor: '#ffffff',
      webPreferences: {
        partition: `msa-login-${Date.now()}`, // sesión temporal: no guarda cookies
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
      },
    });
    win.removeMenu();
    const ua = win.webContents.getUserAgent().replace(/\s?Electron\/\S+/i, '').replace(/\s?vortexsafio-launcher\/\S+/i, '');
    win.webContents.setUserAgent(ua);

    let finished = false;
    const finish = (err, code) => {
      if (finished) return;
      finished = true;
      if (!win.isDestroyed()) win.destroy();
      if (err) reject(err);
      else resolve(code);
    };
    const check = (target) => {
      if (!target || !target.startsWith(ep.redirect)) return false;
      const u = new URL(target);
      const code = u.searchParams.get('code');
      const error = u.searchParams.get('error');
      if (code) finish(null, code);
      else if (error === 'access_denied') finish(new AuthError('cancelled', 'Has cancelado el inicio de sesión.'));
      else finish(new AuthError('oauth', `Microsoft devolvió un error: ${u.searchParams.get('error_description') || error || 'desconocido'}`));
      return true;
    };
    win.webContents.on('will-redirect', (event, target) => {
      if (check(target)) event.preventDefault();
    });
    win.webContents.on('will-navigate', (event, target) => {
      if (check(target)) event.preventDefault();
    });
    win.webContents.on('did-redirect-navigation', (_event, target) => check(target));
    win.webContents.on('did-navigate', (_event, target) => check(target));
    win.webContents.setWindowOpenHandler(({ url: link }) => {
      if (/^https:\/\//i.test(link)) shell.openExternal(link);
      return { action: 'deny' };
    });
    win.once('ready-to-show', () => win.show());
    win.on('closed', () => finish(new AuthError('cancelled', 'Has cerrado la ventana de inicio de sesión.')));
    win.loadURL(url.toString()).catch(() => {
      if (!finished) finish(new AuthError('network', 'No se pudo abrir la página de Microsoft. ¿Tienes conexión a internet?'));
    });
  });
}

async function msToken(clientId, params) {
  const ep = endpoints(clientId);
  const res = await request(ep.token, {
    form: { client_id: clientId, redirect_uri: ep.redirect, scope: ep.scope, ...params },
  });
  if (!res.ok || !res.body || !res.body.access_token) {
    const reason = res.body && (res.body.error_description || res.body.error);
    const code = res.body && res.body.error === 'invalid_grant' ? 'relogin' : 'oauth';
    throw new AuthError(code, code === 'relogin' ? 'Tu sesión ha caducado. Vuelve a iniciar sesión.' : `Microsoft rechazó el inicio de sesión (${reason || res.status}).`);
  }
  return res.body;
}

async function minecraftLogin(msAccessToken, clientId) {
  const ep = endpoints(clientId);
  const xbl = await request('https://user.auth.xboxlive.com/user/authenticate', {
    json: {
      Properties: { AuthMethod: 'RPS', SiteName: 'user.auth.xboxlive.com', RpsTicket: `${ep.rpsPrefix}${msAccessToken}` },
      RelyingParty: 'http://auth.xboxlive.com',
      TokenType: 'JWT',
    },
  });
  if (!xbl.ok || !xbl.body || !xbl.body.Token) throw new AuthError('xbox', `Xbox Live rechazó la cuenta (HTTP ${xbl.status}).`);

  const xsts = await request('https://xsts.auth.xboxlive.com/xsts/authorize', {
    json: {
      Properties: { SandboxId: 'RETAIL', UserTokens: [xbl.body.Token] },
      RelyingParty: 'rp://api.minecraftservices.com/',
      TokenType: 'JWT',
    },
  });
  if (!xsts.ok || !xsts.body || !xsts.body.Token) {
    const xerr = xsts.body && xsts.body.XErr;
    throw new AuthError('xbox', XERR[xerr] || `Xbox Live no autorizó la cuenta (${xerr || xsts.status}).`);
  }
  const uhs = xsts.body.DisplayClaims && xsts.body.DisplayClaims.xui && xsts.body.DisplayClaims.xui[0] && xsts.body.DisplayClaims.xui[0].uhs;

  const mc = await request('https://api.minecraftservices.com/authentication/login_with_xbox', {
    json: { identityToken: `XBL3.0 x=${uhs};${xsts.body.Token}` },
  });
  if (mc.status === 429) throw new AuthError('ratelimit', 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.');
  if (mc.status === 403) throw new AuthError('app', 'Mojang no ha autorizado este launcher para iniciar sesión (revisa auth.clientId).');
  if (!mc.ok || !mc.body || !mc.body.access_token) throw new AuthError('minecraft', `Minecraft rechazó el inicio de sesión (HTTP ${mc.status}).`);
  return { token: mc.body.access_token, expiresIn: mc.body.expires_in || 86400 };
}

async function fetchProfile(mcToken) {
  const res = await request('https://api.minecraftservices.com/minecraft/profile', {
    method: 'GET',
    headers: { Authorization: `Bearer ${mcToken}` },
  });
  if (res.status === 404) {
    throw new AuthError('no_game', 'Esta cuenta no tiene Minecraft: Java Edition (o todavía no ha elegido nombre de jugador en minecraft.net).');
  }
  if (!res.ok || !res.body || !res.body.id) throw new AuthError('minecraft', `No se pudo leer tu perfil de Minecraft (HTTP ${res.status}).`);
  return res.body;
}

function xuidFromToken(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return String(payload.xuid || '0');
  } catch {
    return '0';
  }
}

async function complete(clientId, ms) {
  const mc = await minecraftLogin(ms.access_token, clientId);
  const profile = await fetchProfile(mc.token);
  const skin = (profile.skins || []).find((s) => s.state === 'ACTIVE') || (profile.skins || [])[0];
  return {
    uuid: profile.id,
    name: profile.name,
    xuid: xuidFromToken(mc.token),
    skinUrl: skin ? skin.url.replace(/^http:/, 'https:') : null,
    msRefreshToken: ms.refresh_token,
    mcToken: mc.token,
    mcExpiresAt: Date.now() + mc.expiresIn * 1000,
  };
}

async function login(parent, clientId = LIVE_CLIENT_ID) {
  const code = await interactiveLogin(parent, clientId);
  const ms = await msToken(clientId, { code, grant_type: 'authorization_code' });
  return complete(clientId, ms);
}

async function refresh(clientId, refreshToken) {
  const ms = await msToken(clientId, { refresh_token: refreshToken, grant_type: 'refresh_token' });
  return complete(clientId, ms);
}

module.exports = { login, refresh, AuthError, LIVE_CLIENT_ID };
