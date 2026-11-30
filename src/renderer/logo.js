/*
 * Logo de VortexSafio en SVG: emblema del vórtice (8 aspas en espiral con los colores de la
 * rueda original, bisel dorado y V dorada en el centro) y rótulo en Inter Black dorado con relieve.
 * Lo usan el launcher (tarjeta del evento), tools/render-assets (texturas del juego e iconos)
 * y tools/installer-art (imágenes del instalador), así todo se ve igual.
 * Requiere la fuente Inter ya cargada.
 */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const FAMILY = 'Inter';
  const WEIGHT = 900;
  const INK = '#0B0A0F';
  const GOLD = '#F5B833';

  // Colores de la rueda original, en sentido horario desde las 12: [borde, centro].
  const WHEEL = [
    ['#FF5C70', '#A8102B'], // rojo
    ['#F75CD3', '#931280'], // magenta
    ['#AE6BFF', '#551AB8'], // morado
    ['#6480FF', '#1F2FB8'], // azul
    ['#45E3F2', '#0B86A6'], // cian
    ['#86E352', '#23860F'], // verde
    ['#FFE45C', '#C98F00'], // amarillo
    ['#FFA647', '#C9480A'], // naranja
  ];

  // Oro metálico (de arriba abajo) para el rótulo, el número, el bisel y la V.
  const GOLD_STOPS = [[0, '#FFF8DA'], [0.28, '#FFE38F'], [0.5, '#F7BF3E'], [0.53, '#DD9C21'], [0.84, '#B27610'], [1, '#E9B84C']];
  const GOLD_DEPTH = '#4A2F05';
  const GOLD_OUTLINE = '#130C02';

  // ------------------------------------------------------------------ utilidades

  function el(name, attrs, parent) {
    const node = document.createElementNS(NS, name);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value != null) node.setAttribute(key, String(value));
    }
    if (parent) parent.appendChild(node);
    return node;
  }

  const rid = (prefix) => `${prefix}${Math.random().toString(36).slice(2, 8)}`;
  const f2 = (n) => Number(n).toFixed(2);

  /** Punto a distancia r del centro; 0 grados = las 12, en sentido horario. */
  function polar(cx, cy, r, deg) {
    const a = ((deg - 90) * Math.PI) / 180;
    return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
  }

  function stops(gradient, list) {
    for (const [offset, color, opacity] of list) {
      el('stop', { offset, 'stop-color': color, 'stop-opacity': opacity == null ? 1 : opacity }, gradient);
    }
  }

  function linear(defs, id, x1, y1, x2, y2, list) {
    stops(el('linearGradient', { id, gradientUnits: 'userSpaceOnUse', x1: f2(x1), y1: f2(y1), x2: f2(x2), y2: f2(y2) }, defs), list);
    return `url(#${id})`;
  }

  function radial(defs, id, cx, cy, r, list) {
    stops(el('radialGradient', { id, gradientUnits: 'userSpaceOnUse', cx: f2(cx), cy: f2(cy), r: f2(r) }, defs), list);
    return `url(#${id})`;
  }

  function dropShadow(defs, id, dy, blur, opacity) {
    const filter = el('filter', { id, x: '-15%', y: '-15%', width: '130%', height: '140%' }, defs);
    el('feDropShadow', { dx: 0, dy: f2(dy), stdDeviation: f2(blur), 'flood-color': '#000', 'flood-opacity': opacity }, filter);
    return `url(#${id})`;
  }

  let measureCtx = null;
  /** Medidas reales del texto con la fuente ya cargada (el ancho incluye el espaciado entre letras). */
  function measure(text, size, spacing = 0, weight = WEIGHT) {
    if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
    measureCtx.font = `${weight} ${size}px "${FAMILY}"`;
    const m = measureCtx.measureText(text);
    return {
      width: m.width + spacing * Math.max(0, [...text].length - 1),
      ascent: m.actualBoundingBoxAscent,
      descent: m.actualBoundingBoxDescent,
    };
  }

  function text(parent, str, x, y, size, attrs, weight = WEIGHT) {
    const node = el('text', { x: f2(x), y: f2(y), 'font-family': FAMILY, 'font-weight': weight, 'font-size': f2(size), ...attrs }, parent);
    node.textContent = str;
    return node;
  }

  // ------------------------------------------------------------------ emblema

  function spiral(cx, cy, r1, a1, r2, a2, steps) {
    const pts = [];
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      pts.push(polar(cx, cy, r1 * Math.pow(r2 / r1, t), a1 + (a2 - a1) * t));
    }
    return pts;
  }

  /** 8 aspas en espiral (los 8 gajos de la rueda original), separadas por rendijas finas. */
  function drawBlades(parent, cx, cy, rOut, rEnd, o) {
    const n = 8;
    const slot = 360 / n;
    const sweep = o.sweep || 118;
    for (let i = 0; i < n; i++) {
      // Cada aspa nace en su gajo: la roja arriba, como en la rueda.
      const a0 = i * slot - slot / 2 + (o.rotate || 0);
      const a1 = a0 + slot - o.gap;
      const lead = spiral(cx, cy, rOut, a1, rEnd, a1 + sweep, 36);
      const trail = spiral(cx, cy, rOut, a0, rEnd, a0 + sweep, 36).reverse();
      const [sx, sy] = polar(cx, cy, rOut, a0);
      let d = `M ${f2(sx)} ${f2(sy)} A ${f2(rOut)} ${f2(rOut)} 0 0 1 ${f2(lead[0][0])} ${f2(lead[0][1])}`;
      for (const [x, y] of lead.slice(1)) d += ` L ${f2(x)} ${f2(y)}`;
      for (const [x, y] of trail) d += ` L ${f2(x)} ${f2(y)}`;
      el('path', { d: `${d} Z`, fill: typeof o.fill === 'function' ? o.fill(i) : o.fill }, parent);
      if (o.edge) {
        let e = `M ${f2(lead[0][0])} ${f2(lead[0][1])}`;
        for (const [x, y] of lead.slice(1, 26)) e += ` L ${f2(x)} ${f2(y)}`;
        el('path', { d: e, fill: 'none', stroke: '#FFFFFF', 'stroke-opacity': 0.32, 'stroke-width': f2(rOut * 0.012), 'stroke-linecap': 'round' }, parent);
      }
    }
  }

  /** V dorada facetada: brazo izquierdo claro y derecho más oscuro, con contorno. */
  function drawV(parent, defs, cx, cy, w, h, id) {
    const t = w * 0.29;
    const top = cy - h / 2;
    const bottom = cy + h / 2;
    const notch = top + h * (1 - (2 * t) / w);
    const pts = (list) => list.map(([x, y]) => `${f2(x)},${f2(y)}`).join(' ');
    const outline = [[cx - w / 2, top], [cx - w / 2 + t, top], [cx, notch], [cx + w / 2 - t, top], [cx + w / 2, top], [cx, bottom]];
    el('polygon', { points: pts(outline), fill: GOLD_OUTLINE, stroke: GOLD_OUTLINE, 'stroke-width': f2(w * 0.1), 'stroke-linejoin': 'round' }, parent);
    const left = linear(defs, `${id}-l`, cx, top, cx, bottom, [[0, '#FFF6D2'], [0.5, '#FFD86A'], [1, '#F2B12E']]);
    const right = linear(defs, `${id}-r`, cx, top, cx, bottom, [[0, '#F6C04A'], [0.55, '#D89418'], [1, '#93600A']]);
    el('polygon', { points: pts([[cx - w / 2, top], [cx - w / 2 + t, top], [cx, notch], [cx, bottom]]), fill: left }, parent);
    el('polygon', { points: pts([[cx + w / 2, top], [cx + w / 2 - t, top], [cx, notch], [cx, bottom]]), fill: right }, parent);
    el('line', { x1: f2(cx - w / 2 + w * 0.02), y1: f2(top + w * 0.012), x2: f2(cx - w / 2 + t - w * 0.02), y2: f2(top + w * 0.012), stroke: '#FFFFFF', 'stroke-opacity': 0.75, 'stroke-width': f2(w * 0.022), 'stroke-linecap': 'round' }, parent);
  }

  /** Anillo dorado metálico (bisel del emblema y del núcleo). */
  function goldRing(parent, defs, id, cx, cy, r, width) {
    const fill = linear(defs, id, cx, cy - r, cx, cy + r, [[0, '#FFF4C8'], [0.42, '#EDB53C'], [0.56, '#9C680C'], [1, '#F4CB6C']]);
    el('circle', { cx: f2(cx), cy: f2(cy), r: f2(r), fill: 'none', stroke: fill, 'stroke-width': f2(width) }, parent);
  }

  /**
   * Emblema del vórtice.
   *  mode 'full'   : bisel dorado, 8 aspas con los colores de la rueda y núcleo oscuro con la V dorada.
   *  mode 'simple' : para iconos pequeños: bisel dorado, anillo de 8 colores y la V dorada.
   *  mode 'vortex' : solo las aspas, blancas y sin fondo (el mod las tiñe y las hace girar).
   */
  function drawEmblem(parent, defs, cx, cy, R, o = {}) {
    const id = o.id || rid('em');
    const mode = o.mode || 'full';
    const g = el('g', {}, parent);

    if (mode === 'vortex') {
      const fill = radial(defs, `${id}-vx`, cx, cy, R, [[0.2, '#FFFFFF', 0], [0.42, '#FFFFFF', 0.85], [1, '#FFFFFF']]);
      drawBlades(g, cx, cy, R * 0.94, R * 0.12, { fill, gap: 10, sweep: 125 });
      el('circle', { cx: f2(cx), cy: f2(cy), r: f2(R * 0.975), fill: 'none', stroke: '#FFFFFF', 'stroke-width': f2(R * 0.035) }, g);
      return g;
    }

    const simple = mode === 'simple';
    const bezel = R * (simple ? 0.13 : 0.07);
    const rIn = R - bezel;
    el('circle', { cx: f2(cx), cy: f2(cy), r: f2(R), fill: GOLD_OUTLINE }, g);
    goldRing(g, defs, `${id}-bz`, cx, cy, R - bezel * 0.5, bezel * 0.62);
    el('circle', { cx: f2(cx), cy: f2(cy), r: f2(rIn), fill: INK }, g);

    if (simple) {
      // Anillo con los 8 colores y la V dorada encima (se lee bien a 16 px).
      const ringW = rIn * 0.3;
      for (let i = 0; i < 8; i++) {
        const a0 = i * 45 - 22.5;
        const [x0, y0] = polar(cx, cy, rIn - ringW / 2, a0);
        const [x1, y1] = polar(cx, cy, rIn - ringW / 2, a0 + 45);
        el('path', { d: `M ${f2(x0)} ${f2(y0)} A ${f2(rIn - ringW / 2)} ${f2(rIn - ringW / 2)} 0 0 1 ${f2(x1)} ${f2(y1)}`, fill: 'none', stroke: WHEEL[i][0], 'stroke-width': f2(ringW) }, g);
      }
      drawV(g, defs, cx, cy + rIn * 0.05, rIn * 1.0, rIn * 0.82, `${id}-v`);
      return g;
    }

    const blades = WHEEL.map(([light, dark], i) =>
      radial(defs, `${id}-b${i}`, cx, cy, rIn, [[0.22, dark], [0.62, dark], [1, light]]),
    );
    drawBlades(g, cx, cy, rIn * 0.985, rIn * 0.2, { fill: (i) => blades[i], gap: 5.5, edge: true });
    // Sombra suave hacia el centro: da profundidad al remolino
    const depth = radial(defs, `${id}-dp`, cx, cy, rIn, [[0.4, '#000000', 0.55], [0.75, '#000000', 0.12], [1, '#000000', 0]]);
    el('circle', { cx: f2(cx), cy: f2(cy), r: f2(rIn), fill: depth }, g);

    const coreR = rIn * 0.46;
    const core = radial(defs, `${id}-co`, cx, cy - coreR * 0.35, coreR * 1.25, [[0, '#24212B'], [1, INK]]);
    el('circle', { cx: f2(cx), cy: f2(cy), r: f2(coreR), fill: core, stroke: GOLD_OUTLINE, 'stroke-width': f2(R * 0.025) }, g);
    goldRing(g, defs, `${id}-cr`, cx, cy, coreR - R * 0.03, R * 0.03);
    drawV(g, defs, cx, cy + coreR * 0.05, coreR * 1.1, coreR * 0.92, `${id}-v`);
    return g;
  }

  // ------------------------------------------------------------------ rótulo

  /** Texto dorado con relieve: copias oscuras hacia abajo, contorno y relleno metálico. */
  function drawWord(parent, defs, id, str, left, base, size, spacing) {
    const cap = measure('H', size).ascent;
    const depth = size * 0.075;
    const stroke = size * 0.12;
    const common = { 'letter-spacing': f2(spacing), 'stroke-linejoin': 'round', 'paint-order': 'stroke' };
    const fill = linear(defs, id, 0, base - cap, 0, base, GOLD_STOPS);
    const g = el('g', {}, parent);
    const steps = Math.max(3, Math.round(depth / 1.1));
    for (let k = steps; k >= 1; k--) {
      text(g, str, left, base + (depth * k) / steps, size, { ...common, fill: GOLD_DEPTH, stroke: GOLD_OUTLINE, 'stroke-width': f2(stroke) });
    }
    text(g, str, left, base, size, { ...common, fill, stroke: GOLD_OUTLINE, 'stroke-width': f2(stroke) });
    return g;
  }

  /** Rótulo "VORTEXSAFIO 1" que cabe en maxWidth y maxCap. */
  function fitTitle(word, number, maxWidth, maxCap) {
    const probe = 100;
    const spacing = 0.01;
    const w = measure(word, probe, spacing * probe).width;
    const n = number ? measure(number, probe).width : 0;
    const gap = number ? 0.26 * probe : 0;
    const cap = measure('H', probe).ascent;
    const size = Math.min((probe * maxWidth) / (w + gap + n + 0.14 * probe), (probe * maxCap) / cap);
    const k = size / probe;
    return { size, spacing: spacing * size, wordW: w * k, gap: gap * k, numW: n * k, cap: cap * k, total: (w + gap + n) * k };
  }

  function drawTitle(root, defs, id, word, number, left, base, fit) {
    drawWord(root, defs, `${id}-w`, word, left, base, fit.size, fit.spacing);
    if (number) drawWord(root, defs, `${id}-n`, number, left + fit.wordW + fit.gap, base, fit.size, 0);
  }

  /** Raya dorada pequeña (adorno del subtítulo y de la placa). */
  function dash(parent, x, y, w, h, outline) {
    el('rect', { x: f2(x), y: f2(y - h / 2), width: f2(w), height: f2(h), rx: f2(h / 2), fill: GOLD, stroke: outline ? GOLD_OUTLINE : null, 'stroke-width': outline ? f2(h * 0.5) : null }, parent);
  }

  // ------------------------------------------------------------------ piezas públicas

  function svgRoot(W, H, cls, title) {
    const svg = el('svg', { xmlns: NS, viewBox: `0 0 ${W} ${H}`, width: W, height: H, class: cls, role: 'img' });
    el('title', {}, svg).textContent = title;
    return svg;
  }

  /** Logo horizontal: emblema a la izquierda y rótulo (textura del título de Minecraft). */
  function buildLogo(o = {}) {
    const word = String(o.word || 'VortexSafio').toUpperCase();
    const number = String(o.number == null ? '1' : o.number);
    const W = o.width || 1024;
    const H = o.height || 176;
    const id = o.id || rid('lg');
    const svg = svgRoot(W, H, 'vx-logo', `${word} ${number}`.trim());
    const defs = el('defs', {}, svg);
    const root = el('g', { filter: dropShadow(defs, `${id}-sh`, H * 0.02, H * 0.018, 0.6) }, svg);

    const pad = H * 0.05;
    const R = H / 2 - pad;
    const fit = fitTitle(word, number, W - 2 * R - pad * 2 - H * 0.16, H * 0.46);
    const block = 2 * R + H * 0.14 + fit.total;
    const x0 = (W - block) / 2;
    drawEmblem(root, defs, x0 + R, H / 2, R, { id: `${id}-em` });
    const base = H / 2 + fit.cap / 2 - fit.size * 0.03;
    drawTitle(root, defs, id, word, number, x0 + 2 * R + H * 0.14, base, fit);
    return svg;
  }

  /** Logo compacto: emblema arriba, rótulo cruzando su borde inferior y, si se pide, subtítulo. */
  function buildStackedLogo(o = {}) {
    const word = String(o.word || 'VortexSafio').toUpperCase();
    const number = String(o.number == null ? '1' : o.number);
    const subtitle = o.subtitle ? String(o.subtitle).toUpperCase() : '';
    const W = o.width || 640;
    const H = o.height || 440;
    const id = o.id || rid('st');
    const svg = svgRoot(W, H, 'vx-logo-stacked', `${word} ${number}`.trim());
    const defs = el('defs', {}, svg);
    const root = el('g', { filter: dropShadow(defs, `${id}-sh`, H * 0.012, H * 0.014, 0.6) }, svg);

    // Medidas del bloque (emblema, rótulo y subtítulo) para centrarlo en vertical.
    const R = H * 0.33;
    const fit = fitTitle(word, number, W * 0.95, H * 0.15);
    const subSize = H * 0.05;
    const subGap = H * 0.115;
    const depth = fit.size * 0.075;
    const baseFromTop = 2 * R + fit.cap * 0.5;
    const blockH = subtitle ? baseFromTop + depth + subGap + subSize * 0.2 : baseFromTop + depth;
    const cx = W / 2;
    const cy = (H - blockH) / 2 + R;
    if (o.glow !== false) {
      const haloR = Math.min(R * 1.3, cy - 1);
      const halo = radial(defs, `${id}-halo`, cx, cy, haloR, [[R / haloR - 0.02, GOLD, 0.22], [1, GOLD, 0]]);
      el('circle', { cx: f2(cx), cy: f2(cy), r: f2(haloR), fill: halo }, root);
    }
    drawEmblem(root, defs, cx, cy, R, { id: `${id}-em` });

    const base = cy + R + fit.cap * 0.5;
    drawTitle(root, defs, id, word, number, (W - fit.total) / 2, base, fit);

    if (subtitle) {
      const size = subSize;
      const spacing = size * 0.32;
      const m = measure(subtitle, size, spacing, 800);
      const y = base + depth + subGap;
      const lineW = H * 0.075;
      const left = (W - m.width) / 2;
      text(root, subtitle, left, y, size, { fill: '#F6EED8', stroke: INK, 'stroke-width': f2(size * 0.22), 'paint-order': 'stroke', 'letter-spacing': f2(spacing) }, 800);
      const ly = y - m.ascent / 2;
      for (const x of [left - size * 0.9 - lineW, left + m.width + size * 0.9]) dash(root, x, ly, lineW, size * 0.16, true);
    }
    return svg;
  }

  /** Placa del subtítulo bajo el logo de las versiones vanilla ("EVENTO DE MINECRAFT"). */
  function buildEdition(o = {}) {
    const label = String(o.text || 'Evento de Minecraft').toUpperCase();
    const W = o.width || 512;
    const H = o.height || 56;
    const svg = svgRoot(W, H, 'vx-edition', label);
    let size = H * 0.34;
    let spacing = size * 0.3;
    let m = measure(label, size, spacing, 800);
    const padX = H * 0.62;
    const barW = H * 0.32;
    let plateW = m.width + 2 * padX + 2 * barW;
    if (plateW > W - 4) {
      const k = (W - 4) / plateW;
      size *= k;
      spacing *= k;
      m = measure(label, size, spacing, 800);
      plateW = W - 4;
    }
    const ph = H - 6;
    const px = (W - plateW) / 2;
    const py = 3;
    el('rect', { x: f2(px), y: f2(py), width: f2(plateW), height: f2(ph), rx: f2(ph * 0.22), fill: INK, 'fill-opacity': 0.86, stroke: GOLD, 'stroke-opacity': 0.45, 'stroke-width': 1.5 }, svg);
    const tx = (W - m.width) / 2;
    const ty = py + ph / 2 + m.ascent / 2;
    text(svg, label, tx, ty, size, { fill: '#F6EED8', 'letter-spacing': f2(spacing) }, 800);
    for (const x of [px + padX * 0.55, px + plateW - padX * 0.55 - barW]) dash(svg, x, py + ph / 2, barW, size * 0.16, false);
    return svg;
  }

  /** Emblema suelto (iconos, cabecera del instalador...). */
  function buildEmblem(o = {}) {
    const S = o.size || 512;
    const svg = svgRoot(S, S, 'vx-emblem', 'VortexSafio');
    const defs = el('defs', {}, svg);
    drawEmblem(svg, defs, S / 2, S / 2, S / 2 - (o.margin == null ? S * 0.01 : o.margin), { id: o.id || rid('eb'), mode: o.mode || 'full' });
    return svg;
  }

  /** Vórtice blanco y sin fondo para la animación de muerte (el mod lo tiñe y lo hace girar). */
  function buildWheel(o = {}) {
    return buildEmblem({ size: o.size || 512, id: o.id, mode: 'vortex', margin: 2 });
  }

  global.VortexLogo = { buildLogo, buildStackedLogo, buildEdition, buildEmblem, buildWheel, GOLD, WHEEL };
})(typeof window !== 'undefined' ? window : globalThis);
