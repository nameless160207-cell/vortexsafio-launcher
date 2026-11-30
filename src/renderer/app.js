(() => {
  'use strict';

  const api = window.vortex;
  const $ = (id) => document.getElementById(id);
  const SVG_NS = 'http://www.w3.org/2000/svg';
  const BUSY_PHASES = ['auth', 'install', 'branding', 'launching', 'login'];
  const LAST_VANILLA_KEY = 'vortexsafio.lastVanilla';

  const state = {
    info: null,
    cfg: null,
    account: null,
    settings: null,
    phase: 'idle',
    statusLabel: '',
    logLines: [],
    lastServer: null,
    serverStatus: null,
  };
  // Lista de versiones de Minecraft (se pide al abrir el selector)
  const versions = { list: null, loading: false, error: null };

  // ------------------------------------------------------------------ utilidades

  function h(tag, attrs, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value == null || value === false) continue;
      if (key === 'class') el.className = value;
      else if (key === 'style') {
        for (const [prop, v] of Object.entries(value)) el.style.setProperty(prop, v);
      } else if (key.startsWith('on')) el.addEventListener(key.slice(2), value);
      else el.setAttribute(key, value === true ? '' : value);
    }
    for (const child of children.flat()) {
      if (child == null || child === false) continue;
      el.append(child.nodeType ? child : document.createTextNode(String(child)));
    }
    return el;
  }

  function icon(markup) {
    const svg = document.createElementNS(SVG_NS, 'svg');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.innerHTML = markup; // solo iconos estáticos del propio launcher
    return svg;
  }

  function msLogo() {
    return h('span', { class: 'ms-logo', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i'));
  }

  function fmtBytes(n) {
    const mb = (n || 0) / 1048576;
    if (mb >= 1024) return `${(mb / 1024).toFixed(2).replace('.', ',')} GB`;
    return `${mb < 10 ? mb.toFixed(1).replace('.', ',') : Math.round(mb)} MB`;
  }

  function fmtGb(mb) {
    const gb = mb / 1024;
    return `${Number.isInteger(gb) ? gb : gb.toFixed(2).replace(/0$/, '').replace('.', ',')} GB`;
  }

  function fmtDate(value) {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });
  }

  function isHttps(url) {
    return typeof url === 'string' && /^https:\/\//i.test(url);
  }

  // Última versión vanilla elegida: solo una comodidad de esta ventana (si se pierde, no pasa nada).
  function readLastVanilla() {
    try {
      return localStorage.getItem(LAST_VANILLA_KEY) || null;
    } catch {
      return null;
    }
  }

  function writeLastVanilla(id) {
    try {
      localStorage.setItem(LAST_VANILLA_KEY, id);
    } catch {
      // sin almacenamiento: la tarjeta volverá a mostrar "Otra versión"
    }
  }

  // ------------------------------------------------------------------ pintado

  function eventName() {
    const { name, edition } = state.cfg.event;
    return `${name || 'VortexSafio'} ${edition || ''}`.trim();
  }

  function renderBrand() {
    const name = state.cfg.event.name || 'VortexSafio';
    $('brand-name').textContent = name;
    document.title = `${name} Launcher`;
    const links = $('links');
    links.textContent = '';
    const defs = [
      ['discord', 'Discord', '<path d="M7 17c-2 0-4-1-4-1V8c0-1 2-3 5-3l.6 1.4M17 17c2 0 4-1 4-1V8c0-1-2-3-5-3l-.6 1.4M8 6.6A13 13 0 0 1 12 6c1.4 0 2.8.2 4 .6M7.5 16.2c1.4.6 2.9.8 4.5.8s3.1-.2 4.5-.8"/><circle cx="9" cy="12" r="1.2"/><circle cx="15" cy="12" r="1.2"/>'],
      ['twitch', 'Twitch', '<path d="M4 3h16v11l-4 4h-4l-3 3v-3H5l-1-1z"/><path d="M11 7v4M15 7v4"/>'],
      ['youtube', 'YouTube', '<rect x="2.5" y="5.5" width="19" height="13" rx="4"/><path d="M10.5 9.5v5l4.5-2.5z"/>'],
      ['web', 'Web', '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.7 3.5 5.7 3.5 9s-1 6.3-3.5 9c-2.5-2.7-3.5-5.7-3.5-9s1-6.3 3.5-9z"/>'],
    ];
    for (const [key, label, svg] of defs) {
      const url = state.cfg.event.links && state.cfg.event.links[key];
      if (!isHttps(url)) continue;
      links.append(h('button', { class: 'social', title: label, 'aria-label': label, onclick: () => api.openUrl(url) }, icon(svg)));
    }
  }

  /** Portada de la tarjeta del evento: el logo oficial (el mismo que se ve en el menú del juego). */
  function renderEventArt() {
    const { name, edition } = state.cfg.event;
    const box = $('event-art');
    box.textContent = '';
    try {
      box.append(window.VortexLogo.buildStackedLogo({ word: name, number: edition, width: 640, height: 440, id: 'card' }));
    } catch {
      box.append(h('img', { src: 'img/icon.png', alt: '' }));
    }
  }

  /** Tarjetas de instancias (evento / otra versión) y resumen de la barra inferior. */
  function renderInstances() {
    const mc = state.cfg.minecraft;
    const fabric = mc.loader === 'fabric';
    const eventSelected = isEventChoice();
    const mods = state.cfg.modsCount ? ` · ${state.cfg.modsCount} mods` : '';

    const ev = $('inst-event');
    $('event-title').textContent = eventName();
    $('event-meta').textContent = `Minecraft ${mc.version} · ${fabric ? 'Fabric' : 'Vanilla'}${mods}`;
    ev.classList.toggle('selected', eventSelected);
    ev.setAttribute('aria-pressed', String(eventSelected));
    ev.title = `Minecraft ${mc.version}${fabric ? ' con Fabric' : ''}: menús, música y efectos del evento${state.cfg.server.address ? ', y entrada directa al servidor' : ''}`;

    const card = $('btn-version');
    const vanillaId = eventSelected ? readLastVanilla() : state.settings.gameVersion;
    const v = vanillaId ? describeVersion(vanillaId) : null;
    card.classList.toggle('selected', !eventSelected);
    card.classList.toggle('empty', !vanillaId);
    card.dataset.len = vanillaId && vanillaId.length > 7 ? 'long' : '';
    $('version-name').textContent = vanillaId || '+';
    $('version-tag').textContent = v && v.type === 'snapshot' ? 'Snapshot' : 'Vanilla';
    $('vanilla-title').textContent = eventSelected ? 'Otra versión' : `Minecraft ${vanillaId}`;
    $('vanilla-meta').textContent = eventSelected ? 'Cualquier versión desde la 1.7.10' : 'Sin los extras del evento · Cambiar';
    card.title = eventSelected
      ? 'Jugar otra versión de Minecraft, sin los extras del evento'
      : `Minecraft ${vanillaId} (vanilla). Pulsa para cambiar de versión.`;

    const sel = selectedVersion();
    $('selection-name').textContent = sel.event ? eventName() : `Minecraft ${sel.id}`;
  }

  function renderNews() {
    const list = $('news-list');
    list.textContent = '';
    const news = Array.isArray(state.cfg.news) ? state.cfg.news : [];
    // Primero, lo que trae la versión del launcher (si se acaba de actualizar, con la etiqueta «Nuevo en el launcher»)
    const updates = (state.info && state.info.novedades && state.info.novedades.entries) || [];
    for (const u of updates) {
      list.append(
        h(
          'article',
          { class: u.nueva ? 'news-card news-update is-new' : 'news-card news-update' },
          h(
            'div',
            { class: 'news-meta' },
            h('span', { class: 'news-tag' }, u.nueva ? 'Nuevo en el launcher' : 'Launcher'),
            h('span', { class: 'news-date' }, `v${u.version}${u.date ? ` · ${fmtDate(u.date)}` : ''}`),
          ),
          h('h3', { class: 'news-title' }, u.title || `Launcher ${u.version}`),
          u.items.length ? h('ul', { class: 'news-list' }, ...u.items.map((i) => h('li', null, i))) : null,
        ),
      );
    }
    if (!news.length && !updates.length) {
      list.append(h('p', { class: 'news-empty' }, 'No hay novedades por ahora.'));
      return;
    }
    for (const item of news) {
      const color = /^#[0-9a-f]{3,8}$/i.test(item.color || '') ? item.color : null;
      list.append(
        h(
          'article',
          { class: 'news-card', style: color ? { '--tag': color } : null },
          isHttps(item.image) ? h('img', { class: 'news-image', src: item.image, alt: '', loading: 'lazy' }) : null,
          h('div', { class: 'news-meta' }, item.tag ? h('span', { class: 'news-tag' }, tagText(item.tag)) : null, h('span', { class: 'news-date' }, fmtDate(item.date))),
          h('h3', { class: 'news-title' }, item.title || ''),
          item.body ? h('p', { class: 'news-body' }, item.body) : null,
          isHttps(item.url) ? h('button', { class: 'link-btn', onclick: () => api.openUrl(item.url) }, 'Ver más') : null,
        ),
      );
    }
  }

  // «EVENTO» → «Evento»: las etiquetas en mayúsculas gritan demasiado
  function tagText(tag) {
    const t = String(tag).trim().toLowerCase();
    return t.charAt(0).toUpperCase() + t.slice(1);
  }

  function serverAddress() {
    const srv = state.cfg.server;
    if (!srv.address) return '';
    return srv.port && Number(srv.port) !== 25565 ? `${srv.address}:${srv.port}` : srv.address;
  }

  function renderServer(status) {
    const srv = state.cfg.server;
    const box = $('server-status');
    const dot = $('server-dot');
    const detail = $('server-detail');
    state.serverStatus = status;
    $('server-title').textContent = srv.name || 'Servidor del evento';
    if (!srv.address) {
      dot.className = 'dot wait';
      detail.textContent = 'la IP se anunciará pronto';
      box.disabled = true;
      box.title = '';
      return;
    }
    const address = serverAddress();
    const online = Boolean(status && status.online);
    dot.className = `dot ${status == null ? 'wait' : online ? 'on' : 'off'}`;
    if (status == null) detail.textContent = `${address} · comprobando…`;
    else if (online) detail.textContent = `${status.players}/${status.maxPlayers} jugadores · ${status.latency} ms`;
    else detail.textContent = `${address} · sin conexión`;
    box.disabled = false;
    box.title = `${address}${online && status.motd ? `\n${status.motd}` : ''}\nPulsa para copiar la IP`;
  }

  async function refreshServer() {
    if (!state.cfg.server.address || document.hidden) return;
    try {
      const status = await api.serverStatus();
      if (!status.configured) return;
      const key = JSON.stringify([status.online, status.players, status.maxPlayers, Math.round((status.latency || 0) / 10), status.motd, status.version]);
      if (key !== state.lastServer) {
        state.lastServer = key;
        renderServer(status);
      }
    } catch {
      // se reintenta en el siguiente ciclo
    }
  }

  function loadSkin(avatar, url) {
    if (!isHttps(url)) return;
    const img = new Image();
    img.onload = () => {
      const rows = img.naturalHeight <= 32 ? 4 : 8;
      const face = h('div', { class: 'face' });
      const hat = h('div', { class: 'hat' });
      for (const [el, col] of [[face, 1], [hat, 5]]) {
        el.style.backgroundImage = `url("${url}")`;
        el.style.backgroundSize = `800% ${rows * 100}%`;
        el.style.backgroundPosition = `${(col / 7) * 100}% ${(1 / (rows - 1)) * 100}%`;
      }
      avatar.textContent = '';
      avatar.append(face, hat);
    };
    img.src = url;
  }

  function renderAccount() {
    const box = $('account');
    box.textContent = '';
    const acc = state.account;
    if (!acc) {
      box.title = 'Pulsa para iniciar sesión con Microsoft o entrar como No Premium';
      box.append(
        h('div', { class: 'avatar empty', 'aria-hidden': 'true' }, icon('<circle cx="12" cy="9" r="3.6"/><path d="M5.5 19.5c1.3-3.2 3.8-4.8 6.5-4.8s5.2 1.6 6.5 4.8"/>')),
        h('div', { class: 'account-text' }, h('div', { class: 'account-name muted' }, 'Sin sesión iniciada'), h('div', { class: 'account-sub' }, 'Elegir usuario')),
      );
    } else {
      const isOffline = acc.type === 'offline';
      box.title = `${acc.name} (${isOffline ? 'No Premium' : 'Microsoft'}) · Pulsa para cambiar de cuenta`;
      const avatar = h('div', { class: 'avatar', title: acc.name }, acc.name.slice(0, 1).toUpperCase());
      loadSkin(avatar, acc.skinUrl);
      const sub = isOffline
        ? h('div', { class: 'account-sub' }, h('span', { class: 'badge-offline' }, 'No Premium'))
        : h('div', { class: 'account-sub' }, msLogo(), 'Cuenta de Microsoft');
      box.append(
        avatar,
        h('div', { class: 'account-text' }, h('div', { class: 'account-name' }, acc.name), sub),
      );
    }
    const btnManage = $('btn-manage-account');
    if (btnManage) btnManage.classList.toggle('hidden', !acc);
    $('btn-logout').classList.toggle('hidden', !acc);
    updatePlay();
  }

  function updatePlay() {
    const btn = $('play');
    const label = $('play-label');
    const sub = $('play-sub');
    btn.classList.remove('login', 'busy', 'running');
    btn.disabled = false;
    // La instancia solo se cambia con el launcher en reposo.
    const idle = state.phase === 'idle';
    $('btn-version').disabled = !idle;
    $('inst-event').disabled = !idle;
    if (!idle) {
      closeVersionPicker();
      closeAccountPicker();
    }
    if (state.phase === 'running') {
      btn.classList.add('running');
      btn.disabled = true;
      label.textContent = 'JUGANDO';
      sub.textContent = 'Minecraft está abierto';
      return;
    }
    if (state.phase === 'login') {
      btn.classList.add('busy');
      btn.disabled = true;
      label.textContent = 'CONECTANDO';
      sub.textContent = 'Completa el inicio de sesión de Microsoft';
      return;
    }
    if (BUSY_PHASES.includes(state.phase)) {
      btn.classList.add('busy');
      btn.disabled = true;
      label.textContent = 'PREPARANDO';
      sub.textContent = state.statusLabel || 'Un momento…';
      return;
    }
    if (!state.account) {
      btn.classList.add('login');
      label.textContent = 'INICIAR SESIÓN';
      sub.textContent = 'Elige cuenta de Microsoft o usuario No Premium';
      return;
    }
    label.textContent = 'JUGAR';
    const srv = state.cfg.server;
    const v = selectedVersion();
    if (!v.event) sub.textContent = `Minecraft ${v.id} · ${v.loader} · sin los extras del evento`;
    else sub.textContent = srv.address && srv.autoConnect ? `Entrar a ${srv.name || srv.address}` : `Minecraft ${v.id} · ${v.loader}`;
  }

  // ------------------------------------------------------------------ versión del juego

  const isEventChoice = () => !state.settings || !state.settings.gameVersion || state.settings.gameVersion === 'event';

  function describeVersion(id) {
    const known = versions.list && versions.list.find((v) => v.id === id);
    const type = known ? known.type : /^\d+\.\d+(\.\d+)?$/.test(id) ? 'release' : 'snapshot';
    return { id, type };
  }

  /** La versión que se abrirá al pulsar JUGAR. */
  function selectedVersion() {
    const mc = state.cfg.minecraft;
    if (isEventChoice()) return { id: mc.version, event: true, type: 'release', loader: mc.loader === 'fabric' ? 'Fabric' : 'Vanilla' };
    const { id, type } = describeVersion(state.settings.gameVersion);
    return { id, event: false, type, loader: type === 'snapshot' ? 'Snapshot' : 'Vanilla' };
  }

  function versionItem({ id, name, meta, badge, withIcon, selected, hint }) {
    const check = icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
    check.classList.add('vi-check');
    return h(
      'button',
      {
        class: `version-item${id === 'event' ? ' event' : ''}`,
        role: 'option',
        'aria-selected': selected ? 'true' : 'false',
        'data-id': id,
        title: hint || null,
        onclick: () => chooseVersion(id),
      },
      withIcon ? h('img', { class: 'vi-icon', src: 'img/icon-small.png', alt: '' }) : null,
      h(
        'span',
        { class: 'vi-text' },
        h('span', { class: 'vi-name' }, name, badge ? h('span', { class: `vi-badge ${badge[1]}` }, badge[0]) : null),
        h('span', { class: 'vi-meta' }, meta),
      ),
      check,
    );
  }

  function renderVersionList() {
    const list = $('version-list');
    list.textContent = '';
    const query = $('version-search').value.trim().toLowerCase();
    const mc = state.cfg.minecraft;
    const eventMatches = !query || `${eventName()} ${mc.version} evento`.toLowerCase().includes(query);
    if (eventMatches) {
      list.append(h('div', { class: 'version-group' }, 'Evento'));
      list.append(
        versionItem({
          id: 'event',
          name: eventName(),
          meta: `Minecraft ${mc.version} · con todos los extras`,
          hint: `Minecraft ${mc.version}${mc.loader === 'fabric' ? ' con Fabric' : ''}: menús, música y efectos del evento${state.cfg.server.address ? ', y entrada directa al servidor' : ''}`,
          badge: ['Recomendada', 'event'],
          withIcon: true,
          selected: isEventChoice(),
        }),
      );
    }
    if (!versions.list) {
      list.append(h('p', { class: 'version-empty' }, versions.loading ? 'Cargando versiones de Minecraft…' : versions.error || ''));
      return;
    }
    const current = isEventChoice() ? null : state.settings.gameVersion;
    const items = versions.list.filter(
      (v) => (state.settings.showSnapshots || v.type === 'release' || v.id === current) && (!query || v.id.toLowerCase().includes(query)),
    );
    if (items.length) {
      list.append(h('div', { class: 'version-group' }, 'Minecraft · sin los extras del evento'));
      for (const v of items) {
        const date = fmtDate(v.releaseTime);
        list.append(
          versionItem({
            id: v.id,
            name: v.id,
            meta: `${v.type === 'snapshot' ? 'Snapshot' : 'Release'}${date ? ` · ${date}` : ''}`,
            badge: v.installed ? ['Instalada', 'installed'] : null,
            selected: v.id === current,
          }),
        );
      }
    } else if (query) {
      list.append(h('p', { class: 'version-empty' }, `No hay ninguna versión que contenga «${query}».`));
    }
  }

  async function loadVersions() {
    versions.loading = true;
    if (!versions.list) renderVersionList();
    const res = await api.versions();
    versions.loading = false;
    if (res && res.ok) {
      versions.list = res.versions;
      versions.error = null;
    } else if (!versions.list) {
      versions.error = (res && res.error) || 'No se pudo cargar la lista de versiones.';
    }
    renderInstances();
    if (isPickerOpen()) {
      renderVersionList();
      scrollToSelectedVersion();
    }
  }

  function scrollToSelectedVersion() {
    const selected = $('version-list').querySelector('[aria-selected="true"]');
    if (selected) selected.scrollIntoView({ block: 'nearest' });
  }

  const isPickerOpen = () => $('version-pop').classList.contains('open');

  function openVersionPicker() {
    if (state.phase !== 'idle') return;
    const pop = $('version-pop');
    pop.classList.add('open');
    pop.setAttribute('aria-hidden', 'false');
    $('btn-version').setAttribute('aria-expanded', 'true');
    $('version-search').value = '';
    $('version-snapshots').checked = state.settings.showSnapshots;
    renderVersionList();
    scrollToSelectedVersion();
    setTimeout(() => $('version-search').focus(), 30);
    loadVersions(); // siempre: actualiza las marcas de "Instalada"
  }

  function closeVersionPicker() {
    const pop = $('version-pop');
    if (!pop || !pop.classList.contains('open')) return;
    pop.classList.remove('open');
    pop.setAttribute('aria-hidden', 'true');
    $('btn-version').setAttribute('aria-expanded', 'false');
  }

  function chooseVersion(id) {
    closeVersionPicker();
    if (id !== 'event') writeLastVanilla(id);
    if (id === (state.settings.gameVersion || 'event')) return;
    saveSettings({ gameVersion: id });
    renderInstances();
    renderDrawerFoot();
    updatePlay();
    if (id === 'event') {
      toast(`${eventName()}: Minecraft ${state.cfg.minecraft.version} con todos los extras del evento.`, 'ok');
    } else {
      toast(`Minecraft ${id} se abrirá sin los menús, la música ni los efectos del evento${state.cfg.server.address ? ', y sin entrar al servidor' : ''}.`);
    }
  }

  function moveVersionFocus(step) {
    const items = [...$('version-list').querySelectorAll('.version-item')];
    if (!items.length) return;
    const i = items.indexOf(document.activeElement);
    const next = items[Math.max(0, Math.min(items.length - 1, i + step))];
    if (i === 0 && step < 0) $('version-search').focus();
    else next.focus();
  }

  function setPhase(phase, label) {
    state.phase = phase;
    if (label !== undefined) state.statusLabel = label;
    updatePlay();
  }

  // ------------------------------------------------------------------ progreso

  function showProgress(p) {
    const card = $('progress');
    const bar = card.querySelector('.bar');
    card.classList.add('show');
    $('selection').classList.add('hidden');
    $('progress-label').textContent = p.label || 'Preparando…';
    if (p.total) {
      const pct = Math.max(0, Math.min(100, (p.done / p.total) * 100));
      bar.classList.remove('indeterminate');
      $('bar-fill').style.width = `${pct}%`;
      $('progress-pct').textContent = `${Math.floor(pct)} %`;
      $('progress-detail').textContent =
        p.unit === 'bytes'
          ? `${fmtBytes(p.done)} de ${fmtBytes(p.total)}${p.speed ? ` · ${fmtBytes(p.speed)}/s` : ''}`
          : `${Number(p.done).toLocaleString('es-ES')} de ${Number(p.total).toLocaleString('es-ES')} archivos`;
    } else {
      bar.classList.add('indeterminate');
      $('progress-pct').textContent = '';
      $('progress-detail').textContent = '';
    }
    $('btn-cancel').classList.toggle('hidden', state.phase === 'launching');
  }

  function hideProgress() {
    $('progress').classList.remove('show');
    $('selection').classList.remove('hidden');
  }

  // ------------------------------------------------------------------ acciones

  // ------------------------------------------------------------------ selector de cuentas

  const isAccountPickerOpen = () => $('account-pop').classList.contains('open');

  function openAccountPicker() {
    if (state.phase !== 'idle') return;
    closeVersionPicker();
    const pop = $('account-pop');
    pop.classList.add('open');
    pop.setAttribute('aria-hidden', 'false');
    $('account').setAttribute('aria-expanded', 'true');
    loadAccounts();
    $('offline-name').value = '';
    const initialTab = state.account && state.account.type === 'msa' ? 'microsoft' : 'offline';
    selectAccountTab(initialTab);
  }

  function closeAccountPicker() {
    const pop = $('account-pop');
    if (!pop || !pop.classList.contains('open')) return;
    pop.classList.remove('open');
    pop.setAttribute('aria-hidden', 'true');
    $('account').setAttribute('aria-expanded', 'false');
  }

  function selectAccountTab(tab) {
    for (const t of document.querySelectorAll('[data-acc-tab]')) {
      t.classList.toggle('active', t.dataset.accTab === tab);
    }
    for (const b of document.querySelectorAll('[data-acc-body]')) {
      b.classList.toggle('hidden', b.dataset.accBody !== tab);
    }
    if (tab === 'offline') {
      setTimeout(() => $('offline-name').focus(), 30);
    }
  }

  async function loadAccounts() {
    const res = await api.listAccounts();
    if (!res || !res.ok) return;
    renderAccountList(res.accounts || [], res.active);
  }

  function renderAccountList(list, activeAcc) {
    const wrap = $('acc-saved-wrap');
    const container = $('account-list');
    container.textContent = '';
    if (!list || !list.length) {
      wrap.classList.add('hidden');
      $('acc-new-title').textContent = 'Iniciar sesión o jugar como No Premium';
      return;
    }
    wrap.classList.remove('hidden');
    $('acc-new-title').textContent = 'Añadir o usar otra cuenta';
    const activeUuid = (activeAcc && activeAcc.uuid) || (state.account && state.account.uuid);

    for (const acc of list) {
      const isOffline = acc.type === 'offline';
      const isCurrent = acc.uuid === activeUuid;
      const avatar = h('div', { class: 'avatar', title: acc.name }, acc.name.slice(0, 1).toUpperCase());
      loadSkin(avatar, acc.skinUrl);

      const tag = isOffline
        ? h('span', { class: 'badge-offline' }, 'No Premium')
        : h('span', { class: 'account-item-tag' }, msLogo(), 'Microsoft');

      const check = icon('<path d="M5 12.5l4.5 4.5L19 7.5"/>');
      check.classList.add('vi-check');

      const delBtn = h(
        'button',
        {
          class: 'account-del-btn',
          title: `Eliminar ${acc.name}`,
          'aria-label': `Eliminar ${acc.name}`,
          onclick: (e) => {
            e.stopPropagation();
            removeSavedAccount(acc);
          },
        },
        icon('<path d="M18 6L6 18M6 6l12 12"/>'),
      );

      const item = h(
        'div',
        {
          class: `account-item${isCurrent ? ' active' : ''}`,
          role: 'option',
          'aria-selected': String(isCurrent),
          onclick: () => chooseAccount(acc),
        },
        avatar,
        h(
          'div',
          { class: 'account-item-info' },
          h('div', { class: 'account-item-name' }, acc.name),
          tag,
        ),
        isCurrent ? check : null,
        delBtn,
      );
      container.append(item);
    }
  }

  async function chooseAccount(acc) {
    if (state.account && state.account.uuid === acc.uuid) {
      closeAccountPicker();
      return;
    }
    const res = await api.selectAccount(acc.uuid);
    if (res && res.ok && res.account) {
      state.account = res.account;
      renderAccount();
      closeAccountPicker();
      toast(`Cuenta activa: ${res.account.name} (${res.account.type === 'offline' ? 'No Premium' : 'Microsoft'})`, 'ok');
    }
  }

  async function removeSavedAccount(acc) {
    const res = await api.logout(acc.uuid);
    state.account = (res && res.active) || null;
    renderAccount();
    loadAccounts();
    toast(`Cuenta eliminada: ${acc.name}.`);
  }

  async function handleOfflineSubmit(e) {
    if (e) e.preventDefault();
    const input = $('offline-name');
    const name = input.value.trim();
    if (!name) {
      toast('Escribe un nombre de usuario.', 'warn');
      input.focus();
      return;
    }
    if (!/^[a-zA-Z0-9_]{3,16}$/.test(name)) {
      toast('El nombre debe tener entre 3 y 16 caracteres (solo letras, números y _).', 'bad');
      input.focus();
      return;
    }
    const res = await api.loginOffline(name);
    if (res && res.ok && res.account) {
      state.account = res.account;
      renderAccount();
      closeAccountPicker();
      toast(`¡Listo! Has entrado como ${res.account.name} (No Premium).`, 'ok');
    } else {
      showModal('No se pudo entrar', (res && res.error) || 'Error al guardar el usuario.');
    }
  }

  async function login() {
    if (state.phase !== 'idle') return;
    setPhase('login');
    const result = await api.login();
    setPhase('idle');
    if (result.ok) {
      state.account = result.account;
      renderAccount();
      toast(`¡Hola, ${result.account.name}! Ya puedes jugar.`, 'ok');
    } else if (result.code !== 'cancelled') {
      showModal('No se pudo iniciar sesión', result.error || 'Error desconocido.');
    }
  }

  async function play() {
    if (state.phase !== 'idle') return;
    if (!state.account) {
      openAccountPicker();
      return;
    }
    setPhase('auth', 'Comprobando tu cuenta…');
    showProgress({ label: 'Comprobando tu cuenta…' });
    const result = await api.launch();
    if (result.ok) return;
    hideProgress();
    setPhase('idle');
    if (result.cancelled) {
      toast('Preparación cancelada.', 'warn');
      return;
    }
    if (result.code === 'RELOGIN' || result.code === 'NO_ACCOUNT') {
      state.account = null;
      renderAccount();
    }
    showModal('No se pudo iniciar el juego', result.error || 'Error desconocido.');
  }

  async function logout() {
    const res = await api.logout();
    state.account = (res && res.active) || null;
    renderAccount();
    closeDrawer();
    toast(state.account ? `Sesión cerrada. Ahora estás como ${state.account.name}.` : 'Sesión cerrada.');
  }

  async function copyServerAddress() {
    const address = serverAddress();
    if (!address) return;
    try {
      await navigator.clipboard.writeText(address);
      toast(`IP copiada: ${address}`, 'ok');
    } catch {
      toast('No se pudo copiar la IP.', 'warn');
    }
  }

  // ------------------------------------------------------------------ ajustes

  let saveTimer = null;
  function saveSettings(patch) {
    Object.assign(state.settings, patch);
    clearTimeout(saveTimer);
    saveTimer = setTimeout(async () => {
      const res = await api.saveSettings(state.settings);
      if (res && res.settings) state.settings = res.settings;
    }, 250);
  }

  function updateRamLabel() {
    const ram = $('ram');
    const value = Number(ram.value);
    $('ram-value').textContent = fmtGb(value);
    const span = Number(ram.max) - Number(ram.min) || 1;
    ram.style.setProperty('--fill', `${((value - Number(ram.min)) / span) * 100}%`);
  }

  function renderSettings() {
    const s = state.settings;
    const info = state.info;
    const ram = $('ram');
    ram.min = String(Math.min(state.cfg.memory.minMb || 2048, info.maxMemoryMb));
    ram.max = String(info.maxMemoryMb);
    ram.value = String(s.memoryMb);
    updateRamLabel();
    const total = info.totalMemoryMb;
    const rec = total >= 15000 ? '4–6 GB' : total >= 7500 ? '3–4 GB' : '2–3 GB';
    $('ram-hint').textContent = `Tu PC tiene ${fmtGb(Math.round(total / 1024) * 1024)} de RAM. Recomendado para el evento: ${rec}.`;
    $('fullscreen').checked = s.fullscreen;
    $('width').value = s.width;
    $('height').value = s.height;
    $('res-row').classList.toggle('disabled', s.fullscreen);
    for (const b of document.querySelectorAll('#after-launch button')) b.classList.toggle('active', b.dataset.value === s.afterLaunch);
    $('java-args').value = s.javaArgs || '';
    renderDrawerFoot();
  }

  function renderDrawerFoot() {
    const v = selectedVersion();
    const fabric = v.event && state.cfg.minecraft.loader === 'fabric';
    $('drawer-foot').textContent = `${state.cfg.event.name} Launcher v${state.info.appVersion} · Minecraft ${v.id}${fabric ? ' (Fabric)' : ''}`;
  }

  function openDrawer(tab = 'settings') {
    selectTab(tab);
    $('drawer').classList.add('open');
    $('drawer').setAttribute('aria-hidden', 'false');
  }

  function closeDrawer() {
    $('drawer').classList.remove('open');
    $('drawer').setAttribute('aria-hidden', 'true');
  }

  function selectTab(tab) {
    for (const t of document.querySelectorAll('.tab')) t.classList.toggle('active', t.dataset.tab === tab);
    for (const b of document.querySelectorAll('.tab-body')) b.classList.toggle('hidden', b.dataset.body !== tab);
    if (tab === 'console') flushConsole(true);
  }

  // ------------------------------------------------------------------ consola

  let consoleDirty = false;
  function appendLog(line) {
    state.logLines.push(line);
    if (state.logLines.length > 3000) state.logLines.splice(0, state.logLines.length - 2500);
    if (!consoleDirty) {
      consoleDirty = true;
      requestAnimationFrame(() => flushConsole(false));
    }
  }

  function flushConsole(force) {
    consoleDirty = false;
    const el = $('console');
    if (!force && el.closest('.tab-body').classList.contains('hidden')) return;
    if (!state.logLines.length) return;
    const atBottom = el.scrollTop + el.clientHeight >= el.scrollHeight - 30;
    el.textContent = state.logLines.slice(-1500).join('\n');
    if (atBottom || force) el.scrollTop = el.scrollHeight;
  }

  // ------------------------------------------------------------------ modal y avisos

  function showModal(title, text, tail) {
    $('modal-title').textContent = title;
    $('modal-text').textContent = text;
    const log = $('modal-log');
    if (Array.isArray(tail) && tail.length) {
      log.textContent = tail.join('\n');
      log.classList.remove('hidden');
    } else {
      log.classList.add('hidden');
    }
    $('modal').classList.add('open');
    $('modal').setAttribute('aria-hidden', 'false');
    $('modal-ok').focus();
  }

  function closeModal() {
    $('modal').classList.remove('open');
    $('modal').setAttribute('aria-hidden', 'true');
  }

  function toast(text, kind = '') {
    const el = h('div', { class: `toast ${kind}` }, text);
    $('toasts').append(el);
    setTimeout(() => {
      el.style.transition = 'opacity .3s';
      el.style.opacity = '0';
      setTimeout(() => el.remove(), 320);
    }, 4200);
  }

  // ------------------------------------------------------------------ actualizaciones del launcher

  let lastUpdateKey = '';
  function renderUpdate(s) {
    const pill = $('update-pill');
    if (!s) {
      pill.classList.add('hidden');
      return;
    }
    pill.classList.remove('hidden', 'action');
    pill.disabled = true;
    pill.onclick = null;
    if (s.state === 'downloading') pill.textContent = `Actualizando a la ${s.version} · ${s.percent || 0} %`;
    else if (s.state === 'restarting') pill.textContent = 'Reiniciando para actualizar…';
    else if (s.state === 'waiting') pill.textContent = `Versión ${s.version} lista · se instalará al cerrar Minecraft`;
    else if (s.state === 'portable') {
      pill.textContent = `Nueva versión ${s.version} · Descargar`;
      pill.disabled = false;
      pill.classList.add('action');
      pill.onclick = () => api.openUrl(s.url);
    } else {
      pill.classList.add('hidden');
      return;
    }
    const key = `${s.state}:${s.version}`;
    if (key === lastUpdateKey) return;
    lastUpdateKey = key;
    if (s.state === 'downloading') toast(`Hay una versión nueva del launcher (${s.version}). Se está descargando.`);
    else if (s.state === 'restarting') toast('Actualizando el launcher: se cerrará y volverá a abrirse solo en unos segundos.', 'ok');
    else if (s.state === 'portable') toast(`Hay una versión nueva del launcher (${s.version}). Pulsa "Descargar" arriba.`);
  }

  // ------------------------------------------------------------------ eventos

  function bind() {
    $('btn-min').addEventListener('click', () => api.minimize());
    $('btn-close').addEventListener('click', () => api.close());
    $('play').addEventListener('click', play);
    $('btn-cancel').addEventListener('click', () => api.cancel());
    $('btn-folder').addEventListener('click', () => api.open('game'));
    $('btn-settings').addEventListener('click', () => openDrawer('settings'));
    $('server-status').addEventListener('click', copyServerAddress);

    $('inst-event').addEventListener('click', () => chooseVersion('event'));
    $('btn-version').addEventListener('click', openVersionPicker);
    $('picker-close').addEventListener('click', () => {
      closeVersionPicker();
      $('btn-version').focus();
    });
    $('version-search').addEventListener('input', renderVersionList);
    $('version-search').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        moveVersionFocus(1);
      } else if (e.key === 'Enter') {
        const first = $('version-list').querySelector('.version-item');
        if (first) first.click();
      }
    });
    $('version-list').addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        moveVersionFocus(e.key === 'ArrowDown' ? 1 : -1);
      }
    });
    $('version-snapshots').addEventListener('change', () => {
      saveSettings({ showSnapshots: $('version-snapshots').checked });
      renderVersionList();
    });
    // Pulsar fuera del selector (sobre el fondo oscuro) lo cierra.
    $('version-pop').addEventListener('mousedown', (e) => {
      if (!$('version-picker').contains(e.target)) closeVersionPicker();
    });
    $('account').addEventListener('click', openAccountPicker);
    $('account-close').addEventListener('click', () => {
      closeAccountPicker();
      $('account').focus();
    });
    $('account-pop').addEventListener('mousedown', (e) => {
      if (!$('account-picker').contains(e.target)) closeAccountPicker();
    });
    for (const t of document.querySelectorAll('[data-acc-tab]')) {
      t.addEventListener('click', () => selectAccountTab(t.dataset.accTab));
    }
    $('offline-form').addEventListener('submit', handleOfflineSubmit);
    $('btn-ms-login').addEventListener('click', async () => {
      closeAccountPicker();
      await login();
    });
    const btnManage = $('btn-manage-account');
    if (btnManage) {
      btnManage.addEventListener('click', () => {
        closeDrawer();
        openAccountPicker();
      });
    }

    for (const el of document.querySelectorAll('[data-close]')) el.addEventListener('click', closeDrawer);
    for (const t of document.querySelectorAll('.drawer-head .tab')) t.addEventListener('click', () => selectTab(t.dataset.tab));

    $('ram').addEventListener('input', updateRamLabel);
    $('ram').addEventListener('change', () => saveSettings({ memoryMb: Number($('ram').value) }));
    $('fullscreen').addEventListener('change', () => {
      $('res-row').classList.toggle('disabled', $('fullscreen').checked);
      saveSettings({ fullscreen: $('fullscreen').checked });
    });
    $('width').addEventListener('change', () => saveSettings({ width: Number($('width').value) }));
    $('height').addEventListener('change', () => saveSettings({ height: Number($('height').value) }));
    for (const b of document.querySelectorAll('#after-launch button')) {
      b.addEventListener('click', () => {
        for (const o of document.querySelectorAll('#after-launch button')) o.classList.toggle('active', o === b);
        saveSettings({ afterLaunch: b.dataset.value });
      });
    }
    $('java-args').addEventListener('change', () => saveSettings({ javaArgs: $('java-args').value }));
    $('btn-open-game').addEventListener('click', () => api.open('game'));
    $('btn-open-logs').addEventListener('click', () => api.open('logs'));
    $('btn-repair').addEventListener('click', () => {
      saveSettings({ repairNext: true });
      toast('Se verificarán todos los archivos la próxima vez que pulses JUGAR.', 'ok');
    });
    $('btn-logout').addEventListener('click', logout);
    $('btn-copy-log').addEventListener('click', async () => {
      try {
        await navigator.clipboard.writeText(state.logLines.join('\n'));
        toast('Consola copiada al portapapeles.', 'ok');
      } catch {
        toast('No se pudo copiar.', 'warn');
      }
    });
    $('modal-ok').addEventListener('click', closeModal);
    $('modal-console').addEventListener('click', () => {
      closeModal();
      openDrawer('console');
    });
    document.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape') return;
      if ($('modal').classList.contains('open')) closeModal();
      else if (isPickerOpen()) {
        closeVersionPicker();
        $('btn-version').focus();
      } else if (isAccountPickerOpen()) {
        closeAccountPicker();
        $('account').focus();
      } else closeDrawer();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) refreshServer();
    });

    api.on('game:state', ({ state: s, label }) => {
      if (s === 'idle') {
        hideProgress();
        setPhase('idle', '');
      } else if (s === 'running') {
        hideProgress();
        setPhase('running', label);
      } else {
        setPhase(s, label);
        showProgress({ label });
      }
    });
    api.on('game:progress', (p) => {
      if (state.phase === 'idle' || state.phase === 'running') return;
      setPhase('install', p.label);
      showProgress(p);
    });
    api.on('game:log', appendLog);
    api.on('update:state', renderUpdate);
    api.on('game:exit', (e) => {
      if (e.crashed) {
        showModal(
          'Minecraft se ha cerrado',
          e.error || `El juego terminó con un error (código ${e.code}). Revisa la consola o pulsa "Reparar archivos" en Ajustes.`,
          e.tail,
        );
      } else {
        toast('Minecraft se ha cerrado. ¡Hasta la próxima!', 'ok');
      }
    });
  }

  // ------------------------------------------------------------------ inicio

  async function boot() {
    try {
      // 900 y 800: los del logo (logo.js); 850: los títulos.
      await Promise.all([document.fonts.load('900 100px "Inter"'), document.fonts.load('800 40px "Inter"'), document.fonts.load('850 46px "Inter"'), document.fonts.load('14px "Inter"')]);
    } catch {
      // fuentes de reserva
    }
    const info = await api.info();
    state.info = info;
    state.cfg = info.config;
    state.account = info.account;
    state.settings = info.settings;
    renderBrand();
    renderEventArt();
    renderInstances();
    renderNews();
    renderServer(null);
    renderAccount();
    renderSettings();
    bind();
    if (info.running) setPhase('running', '');
    api.updateState().then(renderUpdate).catch(() => {}); // por si el aviso llegó antes de que cargase la ventana
    refreshServer();
    setInterval(refreshServer, 30000);
    requestAnimationFrame(() => document.body.classList.add('ready'));
  }

  boot().catch((err) => {
    document.body.classList.add('ready');
    console.error(err);
  });
})();
