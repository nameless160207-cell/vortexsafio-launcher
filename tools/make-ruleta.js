'use strict';
/*
 * La ruleta del evento y el MOMENTO REVIIL. Genera:
 *   server/vortexsafio-ruleta.zip   datapack para el SERVIDOR (vanilla, Paper, Spigot, Fabric...):
 *                                   cópialo en <servidor>/world/datapacks/ y reinicia el servidor
 *   resourcepack/...                el centro de la ruleta (el emblema del evento)
 *
 * La ruleta solo tiene colores, como en DEDsafio (sin nombres en las casillas). Salen de "ruleta.colores" en
 * launcher.config.json: cada color con su nombre, su tono, cuántas casillas ocupa (todas las casillas tienen la
 * misma probabilidad) y sus eventos. Al pararse en un color, sale uno de sus eventos (según su peso): su nombre
 * aparece debajo de la ruleta y en el chat con el texto, y sus comandos (opcionales) se ejecutan.
 * El evento con "reviil": true empieza el MOMENTO REVIIL: un contador arriba de la pantalla (de minutosMin a
 * minutosMax) durante el que la ruleta gira cada giroMinutosMin–giroMinutosMax minutos y cada giro añade un
 * bufo de dificultad al azar. Al acabar, los bufos se quitan (salvo con "bufosPermanentes": true).
 *
 * Cómo se ve: el mod del launcher dibuja la ruleta girando al recibir el mensaje "vortexsafio.ruleta.girar"
 * (argumentos: casilla ganadora, modo y las casillas como componentes vacíos con su color; el nombre del evento
 * va en "insertion") y la pantalla del MOMENTO REVIIL con "vortexsafio.reviil.inicio". Quien no tenga el mod
 * ve el texto de reserva en el chat y la barra de jefe.
 *
 * Para el staff:
 *   /function vortexsafio:ruleta/girar           gira la ruleta ya
 *   /function vortexsafio:ruleta/reviil          empieza un MOMENTO REVIIL
 *   /function vortexsafio:ruleta/reviil_fin      lo termina antes de tiempo
 *   /function vortexsafio:ruleta/pausar          sin giros automáticos (/function vortexsafio:ruleta/reanudar)
 *   /function vortexsafio:ruleta/bufos/estado    bufos activos
 *   /function vortexsafio:ruleta/bufos/quitar_todos
 * Uso: npm run ruleta
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const ROOT = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const ruleta = cfg.ruleta || {};
const DATA_FORMAT = 121; // Minecraft 26.3 (version.json → pack_version.data_major)
const OUT_ZIP = path.join(ROOT, 'server', 'vortexsafio-ruleta.zip');
const SPIN_TICKS = 130; // lo que tarda en girar y pararse en el mod (6 s) + medio segundo

const lines = (...list) => `${list.filter((l) => l !== null && l !== undefined).join('\n')}\n`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const text = (value) => JSON.stringify(value); // componente de texto dentro de un comando
const clampInt = (v, min, max, def) => Math.max(min, Math.min(max, Math.round(Number.isFinite(Number(v)) ? Number(v) : def)));

const hex = (color, def) => (/^#[0-9a-f]{6}$/i.test(String(color)) ? String(color).toLowerCase() : def);
/** Versión más clara de un color, para que se lea en el chat (fondo oscuro). */
function readable(color) {
  const c = hex(color, '#ffffff');
  const mix = (i) => Math.round(parseInt(c.slice(i, i + 2), 16) * 0.55 + 255 * 0.45).toString(16).padStart(2, '0');
  return `#${mix(1)}${mix(3)}${mix(5)}`;
}

// --- Colores, casillas y eventos -------------------------------------------------------------------

/** Texto seguro dentro de comandos y macros (sin comillas ni barras). */
const clean = (s, max = 80) => String(s || '').replace(/["\\$]/g, '').trim().slice(0, max);
let eventNumber = 0;
const colores = (Array.isArray(ruleta.colores) ? ruleta.colores : []).map((c, i) => {
  const color = {
    i,
    id: `c${i + 1}`,
    nombre: clean(c.nombre || `COLOR ${i + 1}`, 24).toUpperCase(),
    color: hex(c.color, '#888888'),
    casillas: clampInt(c.casillas, 0, 16, 1),
  };
  color.eventos = (Array.isArray(c.eventos) ? c.eventos : []).map((e) => ({
    n: ++eventNumber,
    color,
    nombre: clean(e.nombre || color.nombre, 32).toUpperCase(),
    peso: clampInt(e.peso, 1, 1000, 10),
    texto: clean(e.texto, 240),
    comandos: (Array.isArray(e.comandos) ? e.comandos : []).map((cmd) => String(cmd).replace(/^\//, '').trim()).filter(Boolean),
    reviil: e.reviil === true,
  }));
  if (color.casillas > 0 && color.eventos.length === 0) throw new Error(`El color ${color.nombre} tiene casillas pero ningún evento`);
  return color;
});
const eventos = colores.flatMap((c) => c.eventos);

/** Reparte las casillas alternando colores, sin dos iguales juntas mientras se pueda. */
function arrange(list) {
  const left = list.filter((c) => c.casillas > 0).map((c) => ({ c, n: c.casillas }));
  const out = [];
  while (left.some((l) => l.n > 0)) {
    const prev = out[out.length - 1];
    const options = left.filter((l) => l.n > 0 && l.c !== prev).sort((a, b) => b.n - a.n || a.c.i - b.c.i);
    const pick = options[0] || left.find((l) => l.n > 0);
    out.push(pick.c);
    pick.n--;
  }
  // que la primera y la última (que también se tocan) no sean del mismo color
  if (out.length > 2 && out[0] === out[out.length - 1]) {
    const j = out.findIndex((c, k) => k > 0 && k < out.length - 1 && c !== out[0] && out[k - 1] !== out[0] && out[k + 1] !== out[0]);
    if (j > 0) [out[j], out[out.length - 1]] = [out[out.length - 1], out[j]];
  }
  return out;
}
const SEGMENTOS = arrange(colores);
if (SEGMENTOS.length < 2) throw new Error('La ruleta necesita al menos 2 casillas (ruleta.colores en launcher.config.json)');
if (SEGMENTOS.length > 24) throw new Error('Como mucho 24 casillas en total');

const INTERVAL_TICKS = clampInt(ruleta.intervaloMinutos, 0, 24 * 60, 30) * 1200;
const rv = ruleta.reviil || {};
const REVIIL_MIN = clampInt(rv.minutosMin, 1, 120, 5) * 60;
const REVIIL_MAX = Math.max(REVIIL_MIN, clampInt(rv.minutosMax, 1, 120, 20) * 60);
const GIRO_MIN = clampInt(rv.giroMinutosMin, 1, 60, 2) * 60;
const GIRO_MAX = Math.max(GIRO_MIN, clampInt(rv.giroMinutosMax, 1, 60, 4) * 60);
const BUFOS_PERMANENTES = rv.bufosPermanentes === true;

// --- Bufos del MOMENTO REVIIL (todo lo que da dificultad: mobs y cosas del jugador) ------------------

const BUFOS = [
  {
    id: 'zombis', nombre: 'ZOMBIS ÁGILES', texto: 'Los zombis corren un 50 % más.',
    objetivo: '@e[type=#minecraft:zombies]',
    poner: ['attribute @s minecraft:movement_speed modifier add vortexsafio:reviil_zombis 0.5 add_multiplied_base'],
    sacar: ['attribute @s minecraft:movement_speed modifier remove vortexsafio:reviil_zombis'],
  },
  {
    id: 'arcos', nombre: 'ARCOS DE PODER', texto: 'Los esqueletos llevan arcos con Poder IV y Empuje.',
    objetivo: '@e[type=#vortexsafio:arqueros]',
    poner: [
      'item replace entity @s weapon.mainhand with minecraft:bow[minecraft:enchantments={"minecraft:power":4,"minecraft:punch":1}]',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
    ],
    sacar: ['item replace entity @s weapon.mainhand with minecraft:bow'],
  },
  {
    id: 'cargados', nombre: 'CREEPERS CARGADOS', texto: 'Todos los creepers están cargados: su explosión es el doble de grande.',
    objetivo: '@e[type=minecraft:creeper]',
    poner: ['data merge entity @s {powered:1b}'],
    sacar: ['data merge entity @s {powered:0b}'],
  },
  {
    id: 'mecha', nombre: 'MECHA CORTA', texto: 'Los creepers explotan el doble de rápido.',
    objetivo: '@e[type=minecraft:creeper]',
    poner: ['data merge entity @s {Fuse:15s}'],
    sacar: ['data merge entity @s {Fuse:30s}'],
  },
  {
    id: 'aranas', nombre: 'ARAÑAS VELOCES', texto: 'Las arañas corren un 60 % más.',
    objetivo: '@e[type=#vortexsafio:aranas]',
    poner: ['attribute @s minecraft:movement_speed modifier add vortexsafio:reviil_aranas 0.6 add_multiplied_base'],
    sacar: ['attribute @s minecraft:movement_speed modifier remove vortexsafio:reviil_aranas'],
  },
  {
    id: 'golpes', nombre: 'GOLPES BRUTALES', texto: 'Los monstruos que pegan cuerpo a cuerpo hacen 3 de daño más (1,5 corazones).',
    objetivo: '@e[type=#vortexsafio:cuerpo_a_cuerpo]',
    poner: ['attribute @s minecraft:attack_damage modifier add vortexsafio:reviil_golpes 3 add_value'],
    sacar: ['attribute @s minecraft:attack_damage modifier remove vortexsafio:reviil_golpes'],
  },
  {
    id: 'vida', nombre: 'MONSTRUOS DUROS', texto: 'Los monstruos tienen un 50 % más de vida.',
    objetivo: '@e[type=#vortexsafio:monstruos]',
    poner: [
      'attribute @s minecraft:max_health modifier add vortexsafio:reviil_vida 0.5 add_multiplied_base',
      'data modify entity @s Health set value 1024.0f',
    ],
    sacar: ['attribute @s minecraft:max_health modifier remove vortexsafio:reviil_vida'],
  },
  {
    id: 'armadura', nombre: 'MONSTRUOS BLINDADOS', texto: 'Los monstruos tienen 8 puntos de armadura más.',
    objetivo: '@e[type=#vortexsafio:monstruos]',
    poner: ['attribute @s minecraft:armor modifier add vortexsafio:reviil_armadura 8 add_value'],
    sacar: ['attribute @s minecraft:armor modifier remove vortexsafio:reviil_armadura'],
  },
  {
    id: 'vista', nombre: 'OJO DE HALCÓN', texto: 'Los monstruos te ven y te persiguen desde el doble de lejos.',
    objetivo: '@e[type=#vortexsafio:monstruos]',
    poner: ['attribute @s minecraft:follow_range modifier add vortexsafio:reviil_vista 1 add_multiplied_base'],
    sacar: ['attribute @s minecraft:follow_range modifier remove vortexsafio:reviil_vista'],
  },
  // De jugador: se vuelven a poner cada segundo (al morir y reaparecer, el jugador es una entidad nueva sin ellos)
  {
    id: 'caidas', nombre: 'CAÍDAS LETALES', texto: 'El daño de caída es el doble.',
    objetivo: '@a', jugadores: true,
    poner: ['attribute @s minecraft:fall_damage_multiplier modifier add vortexsafio:reviil_caidas 1 add_multiplied_base'],
    sacar: ['attribute @s minecraft:fall_damage_multiplier modifier remove vortexsafio:reviil_caidas'],
  },
  {
    // Petición del usuario: es el más molesto, así que dura 5 minutos aunque siga el MOMENTO REVIIL
    id: 'salto', nombre: 'PIERNAS DE PLOMO', texto: 'Saltáis un 30 % menos durante 5 minutos.',
    objetivo: '@a', jugadores: true, duracion: 300,
    poner: ['attribute @s minecraft:jump_strength modifier add vortexsafio:reviil_salto -0.3 add_multiplied_base'],
    sacar: ['attribute @s minecraft:jump_strength modifier remove vortexsafio:reviil_salto'],
  },
  {
    id: 'hambre', nombre: 'HAMBRE VORAZ', texto: 'Tenéis Hambre II todo el rato.',
    objetivo: '@a', jugadores: true,
    poner: ['effect give @s minecraft:hunger infinite 1 true'],
    sacar: ['effect clear @s minecraft:hunger'],
  },
  {
    id: 'oscuridad', nombre: 'OSCURIDAD', texto: 'Veis mucho menos: Oscuridad durante 3 minutos.',
    objetivo: '@a', jugadores: true, duracion: 180,
    poner: ['effect give @s minecraft:darkness infinite 0 true'],
    sacar: ['effect clear @s minecraft:darkness'],
  },
  {
    id: 'fatiga', nombre: 'FATIGA MINERA', texto: 'Picáis más lento (Fatiga minera I).',
    objetivo: '@a', jugadores: true,
    poner: ['effect give @s minecraft:mining_fatigue infinite 0 true'],
    sacar: ['effect clear @s minecraft:mining_fatigue'],
  },
  // Del mundo: algo que ocurre cada segundo
  {
    // 2 de daño (1 corazón) por segundo: con menos, la regeneración natural lo compensa
    id: 'agua', nombre: 'AGUA ÁCIDA', texto: 'El agua quema: un corazón de daño por cada segundo dentro.',
    cadaSegundo: ['execute as @a[gamemode=!creative,gamemode=!spectator] at @s if predicate vortexsafio:en_agua run damage @s 2 minecraft:drown'],
  },
  // Trampas: tocar un bloque castiga (logro oculto "default_block_use": solo cuenta si se abre o se usa de verdad)
  // Daño mortal "normal" (no /kill): un tótem en la mano te salva, como pidió el usuario
  {
    id: 'puertas', nombre: 'PUERTAS MALDITAS', texto: 'Abrir o cerrar una puerta os mata al instante (solo os salva un tótem).',
    trampa: { bloques: '#minecraft:doors', aviso: 'ha abierto una puerta maldita', castigo: ['damage @s 1000 minecraft:generic'] },
  },
  {
    id: 'camas', nombre: 'CAMAS MALDITAS', texto: 'Usar una cama os mata al instante (solo os salva un tótem).',
    trampa: { bloques: '#minecraft:beds', aviso: 'ha intentado dormir en una cama maldita', castigo: ['damage @s 1000 minecraft:generic'] },
  },
  {
    id: 'cofres', nombre: 'COFRES TRAMPA', texto: 'Abrir un cofre o un barril os envenena.',
    trampa: {
      bloques: ['minecraft:chest', 'minecraft:trapped_chest', 'minecraft:barrel'],
      aviso: 'ha abierto un cofre trampa',
      castigo: ['effect give @s minecraft:poison 8 1', 'effect give @s minecraft:nausea 6 0'],
    },
  },
  // Más mobs
  {
    id: 'anfibios', nombre: 'MOBS ANFIBIOS', texto: 'Los monstruos van muchísimo más rápido por el agua.',
    objetivo: '@e[type=#vortexsafio:monstruos]',
    poner: [
      'attribute @s minecraft:water_movement_efficiency modifier add vortexsafio:reviil_anfibios 1 add_value',
      'effect give @s minecraft:dolphins_grace infinite 0 true',
    ],
    sacar: ['attribute @s minecraft:water_movement_efficiency modifier remove vortexsafio:reviil_anfibios', 'effect clear @s minecraft:dolphins_grace'],
  },
  {
    id: 'fantasmas', nombre: 'CREEPERS FANTASMA', texto: 'Los creepers son invisibles.',
    objetivo: '@e[type=minecraft:creeper]',
    poner: ['effect give @s minecraft:invisibility infinite 0 true'],
    sacar: ['effect clear @s minecraft:invisibility'],
  },
  {
    id: 'gigantes', nombre: 'GIGANTES', texto: 'Los monstruos son un 50 % más grandes y os alcanzan desde más lejos.',
    objetivo: '@e[type=#vortexsafio:monstruos]',
    poner: ['attribute @s minecraft:scale modifier add vortexsafio:reviil_gigantes 0.5 add_multiplied_base'],
    sacar: ['attribute @s minecraft:scale modifier remove vortexsafio:reviil_gigantes'],
  },
  {
    id: 'refuerzos', nombre: 'REFUERZOS', texto: 'Al pegar a un zombi, puede llamar a otros zombis.',
    objetivo: '@e[type=#minecraft:zombies]',
    poner: ['attribute @s minecraft:spawn_reinforcements modifier add vortexsafio:reviil_refuerzos 0.35 add_value'],
    sacar: ['attribute @s minecraft:spawn_reinforcements modifier remove vortexsafio:reviil_refuerzos'],
  },
  {
    id: 'empujones', nombre: 'EMPUJONES', texto: 'Los golpes de los monstruos os mandan volando.',
    objetivo: '@e[type=#vortexsafio:cuerpo_a_cuerpo]',
    poner: ['attribute @s minecraft:attack_knockback modifier add vortexsafio:reviil_empujones 1.5 add_value'],
    sacar: ['attribute @s minecraft:attack_knockback modifier remove vortexsafio:reviil_empujones'],
  },
  {
    id: 'sol', nombre: 'NO MUERTOS AL SOL', texto: 'Los zombis y esqueletos ya no arden de día.',
    objetivo: '@e[type=#minecraft:undead]',
    poner: ['effect give @s minecraft:fire_resistance infinite 0 true'],
    sacar: ['effect clear @s minecraft:fire_resistance'],
  },
].map((b, i) => ({ ...b, n: i + 1, tag: `vs_reviil_${b.id}` }));
const REVIIL_COLORS = ['#a3121a', '#1c1416', '#d1361f', '#2a0a0e', '#7a0c14', '#151515'];

const { MONSTRUOS, CUERPO_A_CUERPO, ARQUEROS, ARANAS, entityTag } = require('./lib/mobs');

// --- Mensajes que dibuja el mod --------------------------------------------------------------------

/**
 * "vortexsafio.ruleta.girar": [casilla ganadora (desde 0), modo, casillas...] y el nombre del evento en
 * "insertion". Las casillas van sin texto: solo color. Es una macro: $(k) = casilla, $(nombre) = evento.
 */
function spinMacro(mode, segments, fallback) {
  const message = text({
    translate: 'vortexsafio.ruleta.girar',
    fallback,
    color: mode === 'reviil' ? 'red' : 'gold',
    bold: true,
    insertion: '@NOMBRE@',
    with: ['@K@', mode, ...segments],
  });
  return `$tellraw @a ${message.replace('"@NOMBRE@"', '"$(nombre)"').replace('"@K@"', '"$(k)"')}`;
}
const NORMAL_SEGMENTS = SEGMENTOS.map((c) => ({ text: '', color: c.color }));
const REVIIL_SEGMENTS = BUFOS.map((b, i) => ({ text: '', color: REVIIL_COLORS[i % REVIIL_COLORS.length] }));
const forAll = (cmd) => `execute as @a at @s run ${cmd}`;

// --- Datapack --------------------------------------------------------------------------------------

const files = {
  'pack.mcmeta': json({
    pack: {
      description: [{ text: 'VortexSafio · ', color: 'gold' }, { text: 'ruleta y MOMENTO REVIIL', color: 'red' }],
      min_format: [DATA_FORMAT, 0],
      max_format: DATA_FORMAT,
    },
  }),
  'data/minecraft/tags/function/load.json': json({ values: ['vortexsafio:ruleta/load'] }),
  'data/minecraft/tags/function/tick.json': json({ values: ['vortexsafio:ruleta/tick'] }),
  'data/vortexsafio/tags/entity_type/monstruos.json': entityTag(MONSTRUOS),
  'data/vortexsafio/tags/entity_type/cuerpo_a_cuerpo.json': entityTag(CUERPO_A_CUERPO),
  'data/vortexsafio/tags/entity_type/arqueros.json': entityTag(ARQUEROS),
  'data/vortexsafio/tags/entity_type/aranas.json': entityTag(ARANAS),

  'data/vortexsafio/function/ruleta/load.mcfunction': lines(
    'scoreboard objectives add vs_ruleta dummy',
    `scoreboard players set #intervalo vs_ruleta ${INTERVAL_TICKS}`,
    'scoreboard players set #c10 vs_ruleta 10',
    'scoreboard players set #c60 vs_ruleta 60',
    'execute unless score #tiempo vs_ruleta matches 0.. run scoreboard players set #tiempo vs_ruleta 0',
    'execute unless score #reviil vs_ruleta matches 0.. run scoreboard players set #reviil vs_ruleta 0',
    'execute unless score #pausa vs_ruleta matches 0.. run scoreboard players set #pausa vs_ruleta 0',
    'scoreboard players set #girando vs_ruleta 0',
    ...BUFOS.map((b) => `execute unless score #bufo_${b.n} vs_ruleta matches 0.. run scoreboard players set #bufo_${b.n} vs_ruleta 0`),
  ),
  'data/vortexsafio/function/ruleta/tick.mcfunction': lines(
    '# El tiempo solo corre con jugadores conectados',
    'execute if entity @a run scoreboard players add #tiempo vs_ruleta 1',
    INTERVAL_TICKS > 0
      ? 'execute if score #reviil vs_ruleta matches 0 if score #pausa vs_ruleta matches 0 if score #girando vs_ruleta matches 0 if score #tiempo vs_ruleta >= #intervalo vs_ruleta run function vortexsafio:ruleta/girar'
      : '# (giro automático desactivado: intervaloMinutos = 0)',
    '# Cada segundo: MOMENTO REVIIL y bufos de los mobs nuevos',
    'scoreboard players add #sub vs_ruleta 1',
    'execute if score #sub vs_ruleta matches 20.. run function vortexsafio:ruleta/segundo',
  ),
  'data/vortexsafio/function/ruleta/segundo.mcfunction': lines(
    'scoreboard players set #sub vs_ruleta 0',
    'function vortexsafio:ruleta/bufos/mantener',
    'execute if score #reviil vs_ruleta matches 1 if entity @a run function vortexsafio:ruleta/reviil/segundo',
  ),

  // Giro normal
  'data/vortexsafio/function/ruleta/girar.mcfunction': lines(
    '# STAFF: Gira la ruleta ahora. Durante un MOMENTO REVIIL gira la ruleta del Reviil, que añade un bufo.',
    'execute if score #girando vs_ruleta matches 1 run return run tellraw @s {"text":"La ruleta ya está girando.","color":"gray"}',
    'scoreboard players set #tiempo vs_ruleta 0',
    'execute if score #reviil vs_ruleta matches 1 run return run function vortexsafio:ruleta/reviil/girar',
    'scoreboard players set #girando vs_ruleta 1',
    '# Casilla al azar (todas igual de probables); su color decide qué tipo de evento sale',
    `execute store result score #seg vs_ruleta run random value 0..${SEGMENTOS.length - 1}`,
    'execute store result storage vortexsafio:ruleta giro.k int 1 run scoreboard players get #seg vs_ruleta',
    ...SEGMENTOS.map((c, k) => `execute if score #seg vs_ruleta matches ${k} run function vortexsafio:ruleta/color/${c.id}`),
    'function vortexsafio:ruleta/anunciar with storage vortexsafio:ruleta giro',
    `schedule function vortexsafio:ruleta/resultado ${SPIN_TICKS}t replace`,
    forAll('playsound minecraft:block.note_block.bell master @s ~ ~ ~ 0.7 1.3'),
  ),
  'data/vortexsafio/function/ruleta/anunciar.mcfunction': lines(spinMacro('normal', NORMAL_SEGMENTS, '✦ ¡La ruleta está girando! ✦')),
  'data/vortexsafio/function/ruleta/anunciar_reviil.mcfunction': lines(spinMacro('reviil', REVIIL_SEGMENTS, '☠ La ruleta del MOMENTO REVIIL está girando... ☠')),
  'data/vortexsafio/function/ruleta/resultado.mcfunction': lines(
    'scoreboard players set #girando vs_ruleta 0',
    ...eventos.map((e) => `execute if score #resultado vs_ruleta matches ${e.n} run function vortexsafio:ruleta/evento/${e.n}`),
  ),
  'data/vortexsafio/function/ruleta/pausar.mcfunction': lines(
    '# STAFF: La ruleta deja de girar sola (a mano se puede seguir girando).',
    'scoreboard players set #pausa vs_ruleta 1',
    'tellraw @s {"text":"La ruleta ya no gira sola (/function vortexsafio:ruleta/reanudar para volver).","color":"gray"}',
  ),
  'data/vortexsafio/function/ruleta/reanudar.mcfunction': lines(
    '# STAFF: La ruleta vuelve a girar sola; la cuenta para el siguiente giro empieza de cero.',
    'scoreboard players set #pausa vs_ruleta 0',
    'scoreboard players set #tiempo vs_ruleta 0',
    'tellraw @s {"text":"La ruleta vuelve a girar sola.","color":"gray"}',
  ),
  'data/vortexsafio/function/ruleta/reviil.mcfunction': lines(
    '# STAFF: Empieza un MOMENTO REVIIL al instante, sin pasar por la ruleta.',
    'execute if score #reviil vs_ruleta matches 1 run return run tellraw @s {"text":"Ya hay un MOMENTO REVIIL en marcha.","color":"gray"}',
    'function vortexsafio:ruleta/reviil/empezar',
  ),
  'data/vortexsafio/function/ruleta/reviil_fin.mcfunction': lines(
    BUFOS_PERMANENTES
      ? '# STAFF: Termina el MOMENTO REVIIL antes de tiempo. Sus bufos se quedan (se quitan con bufos/quitar_todos).'
      : '# STAFF: Termina el MOMENTO REVIIL antes de tiempo y quita sus bufos.',
    'execute if score #reviil vs_ruleta matches 0 run return run tellraw @s {"text":"No hay ningún MOMENTO REVIIL en marcha.","color":"gray"}',
    'function vortexsafio:ruleta/reviil/terminar',
  ),
  // Gira la ruleta normal y la hace pararse en el MOMENTO REVIIL (para lanzarlo con su ruleta, y para las pruebas)
  'data/vortexsafio/function/ruleta/girar_reviil.mcfunction': (() => {
    const ev = eventos.find((e) => e.reviil);
    const seg = ev ? SEGMENTOS.indexOf(ev.color) : -1;
    const staff = '# STAFF: Gira la ruleta normal y hace que se pare en el MOMENTO REVIIL (con toda su animación).';
    if (!ev || seg < 0) return lines(staff, 'tellraw @s {"text":"La ruleta no tiene ningún evento de MOMENTO REVIIL.","color":"gray"}');
    return lines(
      staff,
      'execute if score #girando vs_ruleta matches 1 run return run tellraw @s {"text":"La ruleta ya está girando.","color":"gray"}',
      'execute if score #reviil vs_ruleta matches 1 run return run tellraw @s {"text":"Ya hay un MOMENTO REVIIL en marcha.","color":"gray"}',
      'scoreboard players set #tiempo vs_ruleta 0',
      'scoreboard players set #girando vs_ruleta 1',
      `scoreboard players set #resultado vs_ruleta ${ev.n}`,
      `data modify storage vortexsafio:ruleta giro set value {k:${seg},nombre:"${ev.nombre}"}`,
      'function vortexsafio:ruleta/anunciar with storage vortexsafio:ruleta giro',
      `schedule function vortexsafio:ruleta/resultado ${SPIN_TICKS}t replace`,
      forAll('playsound minecraft:block.note_block.bell master @s ~ ~ ~ 0.7 1.3'),
    );
  })(),
  // /function #vortexsafio:info → qué datapacks del evento hay cargados (cada uno añade su línea)
  'data/vortexsafio/tags/function/info.json': json({ values: ['vortexsafio:info/ruleta'] }),
  'data/vortexsafio/function/info/ruleta.mcfunction': lines(
    `tellraw @s ${text(['', { text: '✔ ', color: 'green' }, { text: 'VortexSafio · ruleta y MOMENTO REVIIL', color: 'gold' }, { text: ` (generado el ${new Date().toISOString().slice(0, 10)})`, color: 'gray' }])}`,
  ),
};

// Cada color elige uno de sus eventos (según su peso) y apunta su nombre para el mensaje del giro
for (const c of colores) {
  if (c.eventos.length === 0) continue;
  const total = c.eventos.reduce((s, e) => s + e.peso, 0);
  let from = 1;
  files[`data/vortexsafio/function/ruleta/color/${c.id}.mcfunction`] = lines(
    `# ${c.nombre}`,
    `execute store result score #tirada vs_ruleta run random value 1..${total}`,
    ...c.eventos.map((e) => {
      const to = from + e.peso - 1;
      const line = `execute if score #tirada vs_ruleta matches ${from}..${to} run function vortexsafio:ruleta/elegido/${e.n}`;
      from = to + 1;
      return line;
    }),
  );
}
for (const e of eventos) {
  files[`data/vortexsafio/function/ruleta/elegido/${e.n}.mcfunction`] = lines(
    `scoreboard players set #resultado vs_ruleta ${e.n}`,
    `data modify storage vortexsafio:ruleta giro.nombre set value "${e.nombre}"`,
  );
  files[`data/vortexsafio/function/ruleta/evento/${e.n}.mcfunction`] = e.reviil
    ? lines(
        `# ${e.color.nombre} · ${e.nombre}`,
        '# Un segundo para ver "MOMENTO REVIIL" en la ruleta; al empezar, el mod la quita y pone su animación',
        'schedule function vortexsafio:ruleta/reviil/empezar 20t replace',
      )
    : lines(
        `# ${e.color.nombre} · ${e.nombre}`,
        `tellraw @a ${text(['', { text: '✦ RULETA ✦ ', color: 'gold', bold: true }, { text: '■ ', color: e.color.color }, { text: e.nombre, color: readable(e.color.color), bold: true }, { text: e.texto ? ` » ${e.texto}` : '', color: 'white' }])}`,
        forAll('playsound minecraft:entity.player.levelup master @s ~ ~ ~ 0.6 1.2'),
        ...e.comandos,
      );
}

// MOMENTO REVIIL
Object.assign(files, {
  'data/vortexsafio/function/ruleta/reviil/empezar.mcfunction': lines(
    'scoreboard players set #reviil vs_ruleta 1',
    'scoreboard players set #girando vs_ruleta 0',
    `execute store result score #restante vs_ruleta run random value ${REVIIL_MIN}..${REVIIL_MAX}`,
    'scoreboard players operation #total vs_ruleta = #restante vs_ruleta',
    '# La primera ruleta del MOMENTO REVIIL, en cuanto termina su animación (unos 5 s); después, cada pocos minutos',
    'scoreboard players set #giro vs_ruleta 6',
    '# Contador arriba de la pantalla (el mod lo dibuja pequeño; sin el mod se ve como barra de jefe)',
    'bossbar remove vortexsafio:reviil',
    'bossbar add vortexsafio:reviil "MOMENTO REVIIL"',
    'bossbar set vortexsafio:reviil color red',
    'bossbar set vortexsafio:reviil style notched_10',
    'execute store result bossbar vortexsafio:reviil max run scoreboard players get #total vs_ruleta',
    'function vortexsafio:ruleta/reviil/barra',
    '# El mod muestra la pantalla del MOMENTO REVIIL con este mensaje (con los segundos que dura)',
    `tellraw @a {"translate":"vortexsafio.reviil.inicio","fallback":"☠ ¡MOMENTO REVIIL! ☠ Hasta que acabe el contador, la ruleta girará cada pocos minutos y cada giro hará el juego más difícil.","color":"red","bold":true,"with":[{"score":{"name":"#total","objective":"vs_ruleta"}}]}`,
    forAll('playsound minecraft:entity.wither.spawn hostile @s ~ ~ ~ 0.8 0.6'),
    forAll('playsound minecraft:entity.elder_guardian.curse hostile @s ~ ~ ~ 1 0.7'),
  ),
  'data/vortexsafio/function/ruleta/reviil/proximo_giro.mcfunction': lines(
    `execute store result score #giro vs_ruleta run random value ${GIRO_MIN}..${GIRO_MAX}`,
  ),
  'data/vortexsafio/function/ruleta/reviil/segundo.mcfunction': lines(
    'scoreboard players remove #restante vs_ruleta 1',
    'scoreboard players remove #giro vs_ruleta 1',
    'function vortexsafio:ruleta/reviil/barra',
    'execute if score #restante vs_ruleta matches ..0 run return run function vortexsafio:ruleta/reviil/terminar',
    'execute if score #giro vs_ruleta matches ..0 if score #girando vs_ruleta matches 0 run function vortexsafio:ruleta/girar',
  ),
  'data/vortexsafio/function/ruleta/reviil/barra.mcfunction': lines(
    'scoreboard players operation #min vs_ruleta = #restante vs_ruleta',
    'scoreboard players operation #min vs_ruleta /= #c60 vs_ruleta',
    'scoreboard players operation #seg vs_ruleta = #restante vs_ruleta',
    'scoreboard players operation #seg vs_ruleta %= #c60 vs_ruleta',
    'scoreboard players operation #s10 vs_ruleta = #seg vs_ruleta',
    'scoreboard players operation #s10 vs_ruleta /= #c10 vs_ruleta',
    'scoreboard players operation #s1 vs_ruleta = #seg vs_ruleta',
    'scoreboard players operation #s1 vs_ruleta %= #c10 vs_ruleta',
    `bossbar set vortexsafio:reviil name ${text({
      translate: 'vortexsafio.reviil.barra',
      fallback: '☠ MOMENTO REVIIL ☠  %s:%s%s',
      color: 'red',
      bold: true,
      with: ['#min', '#s10', '#s1'].map((name) => ({ score: { name, objective: 'vs_ruleta' } })),
    })}`,
    'execute store result bossbar vortexsafio:reviil value run scoreboard players get #restante vs_ruleta',
    'bossbar set vortexsafio:reviil players @a',
  ),
  'data/vortexsafio/function/ruleta/reviil/girar.mcfunction': lines(
    'function vortexsafio:ruleta/reviil/proximo_giro',
    '# Un bufo que todavía no esté activo, empezando por uno al azar',
    'scoreboard players set #resultado vs_ruleta 0',
    `execute store result score #cand vs_ruleta run random value 1..${BUFOS.length}`,
    'scoreboard players set #intentos vs_ruleta 0',
    'function vortexsafio:ruleta/bufos/buscar',
    'execute if score #resultado vs_ruleta matches 0 run return run tellraw @a {"text":"☠ MOMENTO REVIIL ☠ Ya están todos los bufos activos.","color":"red"}',
    'scoreboard players set #girando vs_ruleta 1',
    ...BUFOS.map((b) => `execute if score #resultado vs_ruleta matches ${b.n} run data modify storage vortexsafio:ruleta giro set value {k:${b.n - 1},nombre:"${b.nombre}"}`),
    'function vortexsafio:ruleta/anunciar_reviil with storage vortexsafio:ruleta giro',
    `schedule function vortexsafio:ruleta/reviil/resultado ${SPIN_TICKS}t replace`,
    forAll('playsound minecraft:block.note_block.basedrum master @s ~ ~ ~ 1 0.6'),
  ),
  'data/vortexsafio/function/ruleta/reviil/resultado.mcfunction': lines(
    'scoreboard players set #girando vs_ruleta 0',
    ...BUFOS.map((b) => `execute if score #resultado vs_ruleta matches ${b.n} run function vortexsafio:ruleta/bufos/${b.id}/activar`),
  ),
  'data/vortexsafio/function/ruleta/reviil/terminar.mcfunction': lines(
    'scoreboard players set #reviil vs_ruleta 0',
    'scoreboard players set #tiempo vs_ruleta 0',
    'bossbar remove vortexsafio:reviil',
    BUFOS_PERMANENTES ? null : 'function vortexsafio:ruleta/bufos/quitar_todos',
    `tellraw @a {"translate":"vortexsafio.reviil.fin","fallback":"☠ El MOMENTO REVIIL ha terminado. ${BUFOS_PERMANENTES ? 'Los bufos se quedan.' : 'Los bufos desaparecen.'}","color":"red"}`,
    forAll('playsound minecraft:block.beacon.deactivate master @s ~ ~ ~ 1 0.6'),
  ),
});

// Bufos
Object.assign(files, {
  'data/vortexsafio/function/ruleta/bufos/buscar.mcfunction': lines(
    `execute if score #intentos vs_ruleta matches ${BUFOS.length}.. run return 0`,
    'scoreboard players add #intentos vs_ruleta 1',
    ...BUFOS.map((b) => `execute if score #cand vs_ruleta matches ${b.n} if score #bufo_${b.n} vs_ruleta matches 0 run return run scoreboard players set #resultado vs_ruleta ${b.n}`),
    'scoreboard players add #cand vs_ruleta 1',
    `execute if score #cand vs_ruleta matches ${BUFOS.length + 1}.. run scoreboard players set #cand vs_ruleta 1`,
    'function vortexsafio:ruleta/bufos/buscar',
  ),
  // #bufo_N: 0 = inactivo, 1 = activo, 2 = ya se acabó su tiempo en este MOMENTO REVIIL (no vuelve a salir)
  'data/vortexsafio/function/ruleta/bufos/mantener.mcfunction': lines(
    '# Cada segundo. Activos: a los mobs que aparecen después y, a los jugadores, otra vez (al morir y reaparecer',
    '# el jugador es una entidad nueva sin ellos; volver a ponerlo cuando ya lo tiene no cambia nada).',
    '# Inactivos: se quitan a quien aún los tenga. Con duración: cuenta atrás y se acaban solos.',
    ...BUFOS.flatMap((b) => [
      b.objetivo && b.jugadores ? `execute if score #bufo_${b.n} vs_ruleta matches 1 as @a run function vortexsafio:ruleta/bufos/${b.id}/poner` : null,
      b.objetivo && !b.jugadores ? `execute if score #bufo_${b.n} vs_ruleta matches 1 as ${withTag(b.objetivo, `tag=!${b.tag}`)} run function vortexsafio:ruleta/bufos/${b.id}/poner` : null,
      b.objetivo ? `execute unless score #bufo_${b.n} vs_ruleta matches 1 as @e[tag=${b.tag}] run function vortexsafio:ruleta/bufos/${b.id}/sacar` : null,
      b.cadaSegundo ? `execute if score #bufo_${b.n} vs_ruleta matches 1 run function vortexsafio:ruleta/bufos/${b.id}/cada_segundo` : null,
      b.duracion ? `execute if score #bufo_${b.n} vs_ruleta matches 1 run scoreboard players remove #bufo_${b.n}_t vs_ruleta 1` : null,
      b.duracion ? `execute if score #bufo_${b.n} vs_ruleta matches 1 if score #bufo_${b.n}_t vs_ruleta matches ..0 run function vortexsafio:ruleta/bufos/${b.id}/caducar` : null,
    ]),
  ),
  'data/vortexsafio/function/ruleta/bufos/quitar_todos.mcfunction': lines(
    '# STAFF: Quita todos los bufos del MOMENTO REVIIL que estén activos.',
    ...BUFOS.map((b) => `function vortexsafio:ruleta/bufos/${b.id}/quitar`),
  ),
  'data/vortexsafio/function/ruleta/bufos/estado.mcfunction': lines(
    '# STAFF: Muestra qué bufos del MOMENTO REVIIL están activos.',
    'tellraw @s {"text":"Bufos del MOMENTO REVIIL activos:","color":"red"}',
    ...BUFOS.map((b) => `execute if score #bufo_${b.n} vs_ruleta matches 1 run tellraw @s ${text(['', { text: ' • ', color: 'dark_red' }, { text: b.nombre, color: 'red' }, { text: ` (${b.id})`, color: 'gray' }])}`),
  ),
  // Para el agua ácida: el jugador tiene agua en los pies (incluye algas y bloques anegados)
  'data/vortexsafio/predicate/en_agua.json': json({ type: 'minecraft:location_check', predicate: { fluid: { fluids: '#minecraft:water' } } }),
});
for (const b of BUFOS) {
  const dir = `data/vortexsafio/function/ruleta/bufos/${b.id}`;
  files[`${dir}/activar.mcfunction`] = lines(
    `# STAFF: ${b.nombre}: ${b.texto}`,
    `scoreboard players set #bufo_${b.n} vs_ruleta 1`,
    b.duracion ? `scoreboard players set #bufo_${b.n}_t vs_ruleta ${b.duracion}` : null,
    b.objetivo && b.jugadores ? `execute as @a run function vortexsafio:ruleta/bufos/${b.id}/poner` : null,
    b.objetivo && !b.jugadores ? `execute as ${withTag(b.objetivo, `tag=!${b.tag}`)} run function vortexsafio:ruleta/bufos/${b.id}/poner` : null,
    `tellraw @a ${text(['', { text: '☠ MOMENTO REVIIL ☠ ', color: 'dark_red', bold: true }, { text: b.nombre, color: 'red', bold: true }, { text: ` » ${b.texto}`, color: 'white' }])}`,
    forAll('playsound minecraft:entity.elder_guardian.curse hostile @s ~ ~ ~ 0.5 1.2'),
  );
  files[`${dir}/quitar.mcfunction`] = lines(
    `# STAFF: Quita el bufo ${b.nombre}.`,
    `scoreboard players set #bufo_${b.n} vs_ruleta 0`,
    b.objetivo ? `execute as @e[tag=${b.tag}] run function vortexsafio:ruleta/bufos/${b.id}/sacar` : null,
  );
  if (b.objetivo) {
    files[`${dir}/poner.mcfunction`] = lines(...b.poner, `tag @s add ${b.tag}`);
    files[`${dir}/sacar.mcfunction`] = lines(...b.sacar, `tag @s remove ${b.tag}`);
  }
  if (b.cadaSegundo) files[`${dir}/cada_segundo.mcfunction`] = lines(...b.cadaSegundo);
  if (b.duracion) {
    files[`${dir}/caducar.mcfunction`] = lines(
      `# Se acaba su tiempo (${b.duracion} s) aunque siga el MOMENTO REVIIL; no vuelve a salir hasta el siguiente`,
      `function vortexsafio:ruleta/bufos/${b.id}/quitar`,
      `scoreboard players set #bufo_${b.n} vs_ruleta 2`,
      `tellraw @a ${text(['', { text: '☠ MOMENTO REVIIL ☠ ', color: 'dark_red', bold: true }, { text: b.nombre, color: 'red', bold: true }, { text: ' se ha acabado.', color: 'gray' }])}`,
    );
  }
  if (b.trampa) {
    const blocks = b.trampa.bloques; // una etiqueta ("#minecraft:doors") o una lista de bloques
    files[`data/vortexsafio/advancement/reviil/${b.id}.json`] = json({
      criteria: {
        usado: {
          trigger: 'minecraft:default_block_use',
          conditions: { location: { type: 'minecraft:location_check', predicate: { block: { blocks } } } },
        },
      },
      rewards: { function: `vortexsafio:ruleta/bufos/${b.id}/trampa` },
    });
    files[`${dir}/trampa.mcfunction`] = lines(
      `advancement revoke @s only vortexsafio:reviil/${b.id}`,
      `execute unless score #bufo_${b.n} vs_ruleta matches 1 run return 0`,
      'execute unless entity @s[gamemode=!creative,gamemode=!spectator] run return 0',
      `tellraw @a ${text(['', { text: '☠ ', color: 'dark_red' }, { selector: '@s', color: 'red' }, { text: ` ${b.trampa.aviso}.`, color: 'gray' }])}`,
      ...b.trampa.castigo,
    );
  }
}

/** Añade una condición a un selector: "@e[type=x]" + "tag=!y" → "@e[type=x,tag=!y]"; "@a" → "@a[tag=!y]". */
function withTag(selector, extra) {
  return selector.includes('[') ? selector.replace(/\]$/, `,${extra}]`) : `${selector}[${extra}]`;
}

fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
const zip = new AdmZip();
for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content, 'utf8'));
zip.writeZip(OUT_ZIP);
// Probabilidad de cada color (por casillas) y del MOMENTO REVIIL (color × peso dentro del color)
const chance = (c) => c.casillas / SEGMENTOS.length;
const reviilChance = colores.reduce((sum, c) => {
  const total = c.eventos.reduce((s, e) => s + e.peso, 0);
  return sum + chance(c) * c.eventos.filter((e) => e.reviil).reduce((s, e) => s + e.peso, 0) / Math.max(1, total);
}, 0);
console.log(
  `✔ ${path.relative(ROOT, OUT_ZIP)} (${SEGMENTOS.length} casillas: ${colores.filter((c) => c.casillas).map((c) => `${c.nombre} ${(chance(c) * 100).toFixed(0)} %`).join(', ')}; ` +
    `${INTERVAL_TICKS ? `gira sola cada ${INTERVAL_TICKS / 1200} min` : 'sin giro automático'}; ` +
    `MOMENTO REVIIL ${(reviilChance * 100).toFixed(1)} %: ${REVIIL_MIN / 60}-${REVIIL_MAX / 60} min, giros cada ${GIRO_MIN / 60}-${GIRO_MAX / 60} min, ${BUFOS.length} bufos)`,
);
console.log(`  orden: ${SEGMENTOS.map((c) => c.nombre).join(' · ')}`);

// Centro de la ruleta: el emblema del evento
const hub = path.join(ROOT, 'src', 'renderer', 'img', 'icon.png');
const hubTarget = path.join(ROOT, 'resourcepack', 'assets', 'vortexsafio', 'textures', 'gui', 'ruleta', 'centro.png');
fs.mkdirSync(path.dirname(hubTarget), { recursive: true });
fs.copyFileSync(hub, hubTarget);
console.log('✔ resourcepack: centro de la ruleta');

// Lista de comandos del staff para tenerla a mano (lee los tres datapacks)
require('./lib/comandos').writeCommandsTxt();
console.log('✔ server/COMANDOS.txt: todos los comandos del staff');
