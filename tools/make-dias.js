'use strict';
/*
 * Los días del evento: la dificultad sube cada día real que el servidor está abierto (como un permadeath, pero más
 * duro). Genera server/vortexsafio-dias.zip, datapack para el SERVIDOR (vanilla, Paper, Spigot, Fabric...):
 * cópialo en <servidor>/world/datapacks/ y reinicia el servidor.
 *
 * - Un día = "horasPorDia" horas (24) con el servidor abierto. El reloj solo corre mientras el servidor está
 *   encendido (un datapack no puede leer la fecha real); si va con lag, el día dura algo más.
 * - Cada día trae un cambio nuevo y los anteriores se quedan (CAMBIOS, abajo). Del día 31 en adelante, cada día
 *   los monstruos tienen un "escalaPorcentajePorDia" % más de vida y de daño.
 * - Al empezar un día, todos ven "DÍA N" en pantalla y el cambio en el chat. Cualquier jugador puede ver el día y
 *   los cambios con /trigger dia.
 * Configuración: "dias" en launcher.config.json. Uso: npm run dias
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { MONSTRUOS, CUERPO_A_CUERPO, ARQUEROS, ARANAS, entityTag } = require('./lib/mobs');

const ROOT = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const conf = cfg.dias || {};
const DATA_FORMAT = 121; // Minecraft 26.3
const OUT_ZIP = path.join(ROOT, 'server', 'vortexsafio-dias.zip');

const lines = (...list) => `${list.flat().filter((l) => l !== null && l !== undefined).join('\n')}\n`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const text = (value) => JSON.stringify(value);
const num = (v, min, max, def) => Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Number(v) : def));

const SEGUNDOS_DIA = Math.max(60, Math.round(num(conf.horasPorDia, 0.02, 240, 24) * 3600));
const TORMENTA_MIN = Math.round(num(conf.minutosTormentaPorDia, 0, 120, 10));
const FALLO = Math.round(num(conf.falloTotemPorcentaje, 0, 100, 13));
const ESCALA = Math.round(num(conf.escalaPorcentajePorDia, 0, 100, 5));
const confVacio = conf.armaduraVacio || {};
const VACIO_PIEZA = num(confVacio.probabilidadPiezaPorcentaje, 0, 100, 15); // % de que un jefe suelte su pieza
const VACIO_CORAZONES = Math.round(num(confVacio.corazones, 1, 20, 4)); // corazones del conjunto completo
const VACIO_BONO = `+${VACIO_CORAZONES} corazones, Resistencia II y no te pueden empujar`;

const S = 'vs_dias'; // marcador del datapack
const ifDay = (d) => `execute if score #dia ${S} matches ${d}..`;
const unlessDay = (d) => `execute unless score #dia ${S} matches ${d}..`;
const forAll = (cmd) => `execute as @a at @s run ${cmd}`;
const randomTo = (max) => `execute store result score #r ${S} run random value 1..${max}`;
const maxHealth = (id, amount) => ({
  poner: [`attribute @s minecraft:max_health modifier add vortexsafio:dia_${id} ${amount} add_multiplied_base`, 'data modify entity @s Health set value 1024.0f'],
  sacar: [`attribute @s minecraft:max_health modifier remove vortexsafio:dia_${id}`],
});
const modifier = (attr, id, amount, op = 'add_multiplied_base') => ({
  poner: [`attribute @s minecraft:${attr} modifier add vortexsafio:dia_${id} ${amount} ${op}`],
  sacar: [`attribute @s minecraft:${attr} modifier remove vortexsafio:dia_${id}`],
});
const both = (...parts) => ({ poner: parts.flatMap((p) => p.poner), sacar: parts.flatMap((p) => p.sacar) });

// Noches de sangre: probabilidad de que una noche lo sea (sube cada día) y cada cuánto sale una horda
const sangre = conf.nochesDeSangre || {};
const SANGRE_BASE = Math.round(num(sangre.porcentajeInicial, 0, 100, 20));
const SANGRE_SUBE = Math.round(num(sangre.subePorDia, 0, 100, 2));
const SANGRE_MAX = Math.round(num(sangre.maximo, 0, 100, 60));
const HORDA_SEG = Math.round(num(sangre.hordaCadaSegundos, 10, 600, 30));

// --- Jefes con nombre -------------------------------------------------------------------------------
// Desde su día, uno de cada "uno_de" mobs de su tipo sale convertido en jefe. Sueltan su botín normal y, a veces,
// un Corazón de Vortex (+1 corazón de vida máxima para siempre, hasta 2) o un tótem; los de la Armadura del Vacío, su pieza.
const JEFES = {
  bruto: {
    base: 'zombie', uno_de: 10, vida: 50, nombre: { text: 'Bruto', color: 'red', bold: true },
    anuncio: 'EL BRUTO', texto: 'Uno de cada 10 zombis es un BRUTO: más grande, 50 de vida, espada y Fuerza. Puede soltar un Corazón de Vortex.',
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_bruto 0.3 add_multiplied_base',
      'attribute @s minecraft:knockback_resistance base set 0.6',
      'effect give @s minecraft:strength infinite 0 true',
      'item replace entity @s weapon.mainhand with minecraft:iron_sword',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
    ],
    corazon: 0.08, totem: 0.03,
  },
  francotirador: {
    base: 'skeleton', uno_de: 8, vida: 30, nombre: { text: 'Francotirador', color: 'gold', bold: true },
    anuncio: 'EL FRANCOTIRADOR', texto: 'Uno de cada 8 esqueletos es un FRANCOTIRADOR: arco con Poder V y Empuje II, y os ve desde 64 bloques. Puede soltar un Corazón de Vortex.',
    extra: [
      'item replace entity @s weapon.mainhand with minecraft:bow[minecraft:enchantments={"minecraft:power":5,"minecraft:punch":2}]',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
      'attribute @s minecraft:follow_range base set 64',
    ],
    corazon: 0.08, totem: 0.03,
  },
  reina: {
    base: 'spider', uno_de: 15, vida: 80, nombre: { text: 'Reina Araña', color: 'dark_purple', bold: true },
    anuncio: 'LA REINA ARAÑA', texto: 'Una de cada 15 arañas es una REINA ARAÑA: enorme, 80 de vida, y cada 10 s pone arañas de cueva si tiene a alguien cerca. Suelta un Corazón de Vortex 1 de cada 4 veces.',
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_reina 0.8 add_multiplied_base',
      'attribute @s minecraft:movement_speed modifier add vortexsafio:jefe_reina 0.2 add_multiplied_base',
    ],
    corazon: 0.25, totem: 0.05,
  },
  nigromante: {
    base: 'witch', uno_de: 3, vida: 60, nombre: { text: 'Nigromante', color: 'dark_green', bold: true },
    anuncio: 'LA NIGROMANTE', texto: 'Una de cada 3 brujas es una NIGROMANTE: 60 de vida, y cada 15 s levanta dos zombis si tiene a alguien cerca. Suelta un Corazón de Vortex 1 de cada 4 veces.',
    extra: ['effect give @s minecraft:resistance infinite 0 true'],
    corazon: 0.25, totem: 0.05,
  },
  titan: {
    base: 'zombie', uno_de: 40, vida: 150, nombre: { text: 'EL TITÁN', color: 'dark_red', bold: true }, visible: true,
    anuncio: 'EL TITÁN', texto: 'Uno de cada 40 zombis es EL TITÁN: gigante, 150 de vida, Fuerza II y no se le puede empujar. Suelta siempre un Corazón de Vortex, diamantes y, a veces, un tótem.',
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_titan 1.2 add_multiplied_base',
      'attribute @s minecraft:knockback_resistance base set 1',
      'attribute @s minecraft:attack_knockback modifier add vortexsafio:jefe_titan 1 add_value',
      'attribute @s minecraft:movement_speed modifier add vortexsafio:jefe_titan -0.1 add_multiplied_base',
      'effect give @s minecraft:strength infinite 1 true',
      'item replace entity @s weapon.mainhand with minecraft:netherite_axe',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
    ],
    corazon: 1, totem: 0.5, diamantes: [2, 4],
  },
  // Desde CORAZONES ROTOS II: cada uno puede soltar una pieza de la Armadura del Vacío (VACIO_PIEZA %, solo si lo mata un jugador)
  centinela: {
    base: 'stray', uno_de: 8, vida: 60, nombre: { text: 'Centinela de Escarcha', color: 'aqua', bold: true }, conDia: 'corazones2',
    anuncio: 'CENTINELA DE ESCARCHA', texto: `Uno de cada 8 esqueletos de las nieves: arco con Poder IV. Puede soltar el Yelmo del Vacío (${VACIO_PIEZA} %, solo si lo mata un jugador).`,
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_centinela 0.2 add_multiplied_base',
      'item replace entity @s weapon.mainhand with minecraft:bow[minecraft:enchantments={"minecraft:power":4}]',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
      'effect give @s minecraft:resistance infinite 0 true',
    ],
    corazon: 0, pieza: 'casco',
  },
  caballero: {
    base: 'wither_skeleton', uno_de: 10, vida: 80, nombre: { text: 'Caballero Infernal', color: 'gold', bold: true }, conDia: 'corazones2',
    anuncio: 'CABALLERO INFERNAL', texto: `Uno de cada 10 esqueletos wither: espada de netherita y Fuerza II. Puede soltar el Peto del Vacío (${VACIO_PIEZA} %, solo si lo mata un jugador).`,
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_caballero 0.15 add_multiplied_base',
      'item replace entity @s weapon.mainhand with minecraft:netherite_sword',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
      'effect give @s minecraft:strength infinite 1 true',
    ],
    corazon: 0, pieza: 'peto',
  },
  rey_ahogado: {
    base: 'drowned', uno_de: 25, vida: 70, nombre: { text: 'Rey Ahogado', color: 'dark_aqua', bold: true }, conDia: 'corazones2',
    anuncio: 'REY AHOGADO', texto: `Uno de cada 25 ahogados: grande, con tridente y rapidísimo en el agua. Puede soltar las Grebas del Vacío (${VACIO_PIEZA} %, solo si lo mata un jugador).`,
    extra: [
      'attribute @s minecraft:scale modifier add vortexsafio:jefe_rey_ahogado 0.4 add_multiplied_base',
      'item replace entity @s weapon.mainhand with minecraft:trident',
      'data modify entity @s drop_chances.mainhand set value 0.0f',
      'effect give @s minecraft:dolphins_grace infinite 0 true',
      'effect give @s minecraft:strength infinite 0 true',
    ],
    corazon: 0, pieza: 'grebas',
  },
  vigia: {
    base: 'enderman', uno_de: 30, vida: 100, nombre: { text: 'Vigía del Vacío', color: 'light_purple', bold: true }, conDia: 'corazones2',
    anuncio: 'VIGÍA DEL VACÍO', texto: `Uno de cada 30 endermans: 100 de vida, más rápido y con Fuerza. Puede soltar las Botas del Vacío (${VACIO_PIEZA} %, solo si lo mata un jugador).`,
    extra: [
      'attribute @s minecraft:movement_speed modifier add vortexsafio:jefe_vigia 0.2 add_multiplied_base',
      'effect give @s minecraft:strength infinite 0 true',
    ],
    corazon: 0, pieza: 'botas',
  },
};

// --- Armadura del Vacío: la sueltan los jefes de CORAZONES ROTOS II ------------------------------------
// Irrompible y con los valores de la netherita. Las piezas por separado no dan vida: con las 4 puestas,
// VACIO_CORAZONES corazones, Resistencia II y sin empuje (desde el día 25; ver "vacio/contar"). El mod del launcher anima el nombre (custom_model_data "vortexsafio:vacio").
const VACIO = {
  casco: { item: 'netherite_helmet', nombre: 'Yelmo del Vacío', slot: 'head', armadura: 3 },
  peto: { item: 'netherite_chestplate', nombre: 'Peto del Vacío', slot: 'chest', armadura: 8 },
  grebas: { item: 'netherite_leggings', nombre: 'Grebas del Vacío', slot: 'legs', armadura: 6 },
  botas: { item: 'netherite_boots', nombre: 'Botas del Vacío', slot: 'feet', armadura: 3 },
};
function vacioEntry(id) {
  const p = VACIO[id];
  const mod = (attr, amount) => ({ type: `minecraft:${attr}`, id: `vortexsafio:vacio_${id}_${attr}`, amount, operation: 'add_value', slot: p.slot });
  return {
    type: 'minecraft:item',
    name: `minecraft:${p.item}`,
    modifier: [{
      type: 'minecraft:set_components',
      components: {
        'minecraft:custom_data': { vortexsafio: { vacio: id } },
        'minecraft:custom_model_data': { strings: ['vortexsafio:vacio'] },
        'minecraft:item_name': { text: p.nombre, color: 'dark_purple' },
        'minecraft:lore': [
          { text: 'Armadura del Vacío · irrompible', color: 'light_purple', italic: false },
          { text: `Con las 4 piezas puestas: +${VACIO_CORAZONES} corazones,`, color: 'gray', italic: false },
          { text: 'Resistencia II y no te pueden empujar.', color: 'gray', italic: false },
        ],
        'minecraft:rarity': 'epic',
        'minecraft:unbreakable': {},
        // El yelmo no lleva asset_id: así el juego pone en la cabeza su modelo 3D (con las antenas)
        'minecraft:equippable': id === 'casco'
          ? { slot: p.slot, equip_sound: 'minecraft:item.armor.equip_netherite' }
          : { slot: p.slot, asset_id: 'vortexsafio:vacio', equip_sound: 'minecraft:item.armor.equip_netherite' },
        'minecraft:attribute_modifiers': [
          mod('armor', p.armadura), mod('armor_toughness', 3), mod('knockback_resistance', 0.1),
        ],
      },
    }],
  };
}

// --- Un cambio por día; se van sumando --------------------------------------------------------------
// objetivo: a quién se le pone (los mobs nuevos reciben el cambio en el segundo siguiente); jugadores: se les
// vuelve a poner cada segundo (al morir y reaparecer el jugador es una entidad nueva sin modificadores).
// cadaSegundo: algo que pasa cada segundo mientras está activo; inactivo: lo que se hace mientras no lo está.
// regla: reglas del juego al activarse y al desactivarse (si el staff vuelve a un día anterior).
const CAMBIOS_POOL = [
  {
    id: 'tormenta', nombre: 'TORMENTA DE MUERTE',
    texto: TORMENTA_MIN > 0
      ? `Dificultad difícil siempre. Cada muerte trae una tormenta eléctrica: ${TORMENTA_MIN} min por cada día que llevamos, y se van sumando.`
      : 'Dificultad difícil siempre.',
  },
  {
    id: 'aranas', nombre: 'ARAÑAS MUTANTES', texto: 'Las arañas salen con un poder al azar: Velocidad II, Fuerza, Invisibilidad, Regeneración o Resistencia.',
    objetivo: '@e[type=#vortexsafio:aranas]',
    poner: [
      randomTo(5),
      `execute if score #r ${S} matches 1 run effect give @s minecraft:speed infinite 1 true`,
      `execute if score #r ${S} matches 2 run effect give @s minecraft:strength infinite 0 true`,
      `execute if score #r ${S} matches 3 run effect give @s minecraft:invisibility infinite 0 true`,
      `execute if score #r ${S} matches 4 run effect give @s minecraft:regeneration infinite 0 true`,
      `execute if score #r ${S} matches 5 run effect give @s minecraft:resistance infinite 0 true`,
    ],
    sacar: ['minecraft:speed', 'minecraft:strength', 'minecraft:invisibility', 'minecraft:regeneration', 'minecraft:resistance'].map((e) => `effect clear @s ${e}`),
  },
  {
    id: 'flechas', nombre: 'FLECHAS MALDITAS', texto: 'Los esqueletos disparan flechas de Veneno, Lentitud o Debilidad.',
    objetivo: '@e[type=#vortexsafio:arqueros]',
    poner: [
      randomTo(3),
      'execute unless items entity @s weapon.offhand * run data modify entity @s drop_chances.offhand set value 0.0f',
      ...['poison', 'slowness', 'weakness'].map((p, i) => `execute if score #r ${S} matches ${i + 1} unless items entity @s weapon.offhand * run item replace entity @s weapon.offhand with minecraft:tipped_arrow[minecraft:potion_contents={potion:"minecraft:${p}"}]`),
    ],
    sacar: ['execute if items entity @s weapon.offhand minecraft:tipped_arrow run item replace entity @s weapon.offhand with minecraft:air'],
  },
  {
    id: 'phantoms', nombre: 'PHANTOMS GIGANTES', texto: 'Los phantoms son enormes: más grandes, con más vida y pegando más fuerte.',
    objetivo: '@e[type=minecraft:phantom]',
    poner: ['execute store result entity @s size int 1 run random value 3..6', ...maxHealth('phantoms', 0.5).poner],
    sacar: ['data merge entity @s {size:0}', ...maxHealth('phantoms', 0.5).sacar],
  },
  {
    id: 'noches', nombre: 'NOCHES ETERNAS', texto: 'Dormir ya no hace pasar la noche: hay que aguantarla entera.',
    regla: { on: ['gamerule minecraft:players_sleeping_percentage 101'], off: ['gamerule minecraft:players_sleeping_percentage 100'] },
  },
  {
    id: 'electricos', nombre: 'CREEPERS ELÉCTRICOS', texto: 'Uno de cada cuatro creepers sale cargado.',
    objetivo: '@e[type=minecraft:creeper]',
    poner: [randomTo(4), `execute if score #r ${S} matches 1 run data merge entity @s {powered:1b}`],
    sacar: [],
  },
  {
    id: 'piedra', nombre: 'PIEDRA VIVA', texto: 'Al picar piedra o pizarra profunda, a veces sale un pez plateado (5 %).',
    cadaSegundo: [
      'execute as @a[scores={vs_d_piedra=1..}] at @s run function vortexsafio:dias/cambios/piedra/picar',
      'execute as @a[scores={vs_d_pizarra=1..}] at @s run function vortexsafio:dias/cambios/piedra/picar',
    ],
    inactivo: ['scoreboard players reset @a vs_d_piedra', 'scoreboard players reset @a vs_d_pizarra'],
    archivos: {
      picar: [
        `scoreboard players operation #n ${S} = @s vs_d_piedra`,
        `scoreboard players operation #n ${S} += @s vs_d_pizarra`,
        'scoreboard players reset @s vs_d_piedra',
        'scoreboard players reset @s vs_d_pizarra',
        `execute if score #n ${S} matches 21.. run scoreboard players set #n ${S} 20`,
        'function vortexsafio:dias/cambios/piedra/tirada',
      ],
      tirada: [
        `execute if score #n ${S} matches ..0 run return 0`,
        `scoreboard players remove #n ${S} 1`,
        randomTo(100),
        `execute if score #r ${S} matches ..5 run summon minecraft:silverfish ~ ~ ~`,
        'function vortexsafio:dias/cambios/piedra/tirada',
      ],
    },
  },
  {
    id: 'acorazados', nombre: 'ZOMBIS ACORAZADOS', texto: 'Los zombis salen con casco y peto de hierro (que no sueltan).',
    objetivo: '@e[type=#vortexsafio:acorazados,tag=!vs_dia_caido]',
    poner: [
      'execute unless items entity @s armor.head * run data modify entity @s drop_chances.head set value 0.0f',
      'execute unless items entity @s armor.head * run item replace entity @s armor.head with minecraft:iron_helmet',
      'execute unless items entity @s armor.chest * run data modify entity @s drop_chances.chest set value 0.0f',
      'execute unless items entity @s armor.chest * run item replace entity @s armor.chest with minecraft:iron_chestplate',
    ],
    sacar: [],
  },
  {
    id: 'ahogados', nombre: 'AHOGADOS ARMADOS', texto: 'Todos los ahogados llevan tridente (y lo lanzan).',
    objetivo: '@e[type=minecraft:drowned]',
    poner: [
      'execute unless items entity @s weapon.mainhand minecraft:trident run data modify entity @s drop_chances.mainhand set value 0.0f',
      'execute unless items entity @s weapon.mainhand minecraft:trident run item replace entity @s weapon.mainhand with minecraft:trident',
    ],
    sacar: [],
  },
  {
    id: 'corazones', nombre: 'CORAZONES ROTOS', hito: true, texto: 'Todos perdéis 2 corazones de vida máxima. Se recuperan con los Corazones de Vortex que sueltan los jefes (cada uno, +1 corazón).',
    objetivo: '@a', jugadores: true, ...modifier('max_health', 'corazones', -4, 'add_value'),
  },
  {
    id: 'endermans', nombre: 'ENDERMANS FURIOSOS', texto: 'Los endermans pegan un 50 % más y son un 25 % más rápidos.',
    objetivo: '@e[type=minecraft:enderman]',
    ...both(modifier('attack_damage', 'endermans', 0.5), modifier('movement_speed', 'endermans', 0.25)),
  },
  {
    id: 'veloces', nombre: 'MONSTRUOS VELOCES', texto: 'Todos los monstruos son un 15 % más rápidos.',
    objetivo: '@e[type=#vortexsafio:monstruos]', ...modifier('movement_speed', 'veloces', 0.15),
  },
  {
    id: 'suerte', nombre: 'MALA SUERTE', texto: `Los tótems fallan: un ${FALLO} % de las veces no os salvan.`,
  },
  {
    id: 'ghasts', nombre: 'GHASTS INFERNALES', texto: 'Los ghasts tienen el doble de vida y sus bolas de fuego explotan el triple.',
    objetivo: '@e[type=minecraft:ghast]',
    poner: ['data merge entity @s {ExplosionPower:3b}', ...maxHealth('ghasts', 1).poner],
    sacar: ['data merge entity @s {ExplosionPower:1b}', ...maxHealth('ghasts', 1).sacar],
  },
  {
    id: 'blindados', nombre: 'MONSTRUOS BLINDADOS', texto: 'Todos los monstruos tienen 4 puntos de armadura más.',
    objetivo: '@e[type=#vortexsafio:monstruos]', ...modifier('armor', 'blindados', 4, 'add_value'),
  },
  {
    id: 'nether', nombre: 'EL NETHER ARDE', texto: 'Blazes, esqueletos wither, cubos de magma, brutos piglin y hoglins tienen Fuerza y Resistencia. Y el calor del Nether os da Hambre.',
    cadaSegundo: ['execute as @a[gamemode=!creative,gamemode=!spectator] at @s if dimension minecraft:the_nether run effect give @s minecraft:hunger 3 0 true'],
    objetivo: '@e[type=#vortexsafio:nether]',
    poner: ['effect give @s minecraft:strength infinite 0 true', 'effect give @s minecraft:resistance infinite 0 true'],
    sacar: ['effect clear @s minecraft:strength', 'effect clear @s minecraft:resistance'],
  },
  {
    id: 'caidos', nombre: 'LOS CAÍDOS SE LEVANTAN', texto: 'Quien muere se levanta como un zombi con su cabeza y su nombre: fuerte, rápido y con el doble de vida. Si lo matáis, suelta la cabeza, que dice cuándo, de qué y a manos de quién murió.',
    archivos: {
      levantar: [
        '# Quien acaba de morir. Se usa el sitio de su muerte: con "reaparecer al instante" ya puede estar en otro lado',
        'execute store result storage vortexsafio:dias muerte.x int 1 run data get entity @s LastDeathLocation.pos[0]',
        'execute store result storage vortexsafio:dias muerte.y int 1 run data get entity @s LastDeathLocation.pos[1]',
        'execute store result storage vortexsafio:dias muerte.z int 1 run data get entity @s LastDeathLocation.pos[2]',
        'data modify storage vortexsafio:dias muerte.dim set from entity @s LastDeathLocation.dimension',
        'function vortexsafio:dias/cambios/caidos/levantar_en with storage vortexsafio:dias muerte',
      ],
      levantar_en: ['$execute in $(dim) positioned $(x).5 $(y) $(z).5 run function vortexsafio:dias/cambios/caidos/levantar_aqui'],
      levantar_aqui: [
        'summon minecraft:zombie ~ ~ ~ {Tags:["vs_dia_caido","vs_dia_caido_nuevo"],PersistenceRequired:1b,CanPickUpLoot:0b,CustomNameVisible:1b,drop_chances:{head:1.0f}}',
        '# La cabeza lleva escrito cuándo, de qué y a manos de quién murió (ver dias/muerte/datos)',
        'function vortexsafio:dias/muerte/datos',
        `execute if score #hay_asesino ${S} matches 1 run loot replace entity @n[type=minecraft:zombie,tag=vs_dia_caido_nuevo] armor.head loot vortexsafio:dias/cabeza_asesino`,
        `execute unless score #hay_asesino ${S} matches 1 run loot replace entity @n[type=minecraft:zombie,tag=vs_dia_caido_nuevo] armor.head loot vortexsafio:dias/cabeza`,
        'tag @e[tag=vs_d_asesino] remove vs_d_asesino',
        'tag @s remove vs_d_tiene_asesino',
        'data modify entity @n[type=minecraft:zombie,tag=vs_dia_caido_nuevo] CustomName set from entity @n[type=minecraft:zombie,tag=vs_dia_caido_nuevo] equipment.head.components."minecraft:profile".name',
        'execute as @n[type=minecraft:zombie,tag=vs_dia_caido_nuevo] run function vortexsafio:dias/cambios/caidos/fuerte',
      ],
      fuerte: [
        'attribute @s minecraft:max_health base set 40',
        'data modify entity @s Health set value 40.0f',
        'attribute @s minecraft:movement_speed modifier add vortexsafio:dia_caidos 0.2 add_multiplied_base',
        'effect give @s minecraft:strength infinite 0 true',
        '# Que no se muera al momento si su dueño cayó en lava o en fuego',
        'effect give @s minecraft:fire_resistance infinite 0 true',
        'tag @s remove vs_dia_caido_nuevo',
      ],
    },
  },
  {
    id: 'mordiscos', nombre: 'MORDISCOS', texto: 'Los golpes de zombi os dan Hambre y los de araña, Veneno.',
    cadaSegundo: ['execute as @a[scores={vs_d_herido=1..}] run function vortexsafio:dias/cambios/mordiscos/herido'],
    inactivo: ['scoreboard players reset @a vs_d_herido'],
    archivos: {
      herido: [
        'scoreboard players reset @s vs_d_herido',
        `scoreboard players set #z ${S} 0`,
        `execute store success score #z ${S} on attacker if entity @s[type=#vortexsafio:zombis]`,
        `execute if score #z ${S} matches 1 run effect give @s minecraft:hunger 10 1`,
        `scoreboard players set #z ${S} 0`,
        `execute store success score #z ${S} on attacker if entity @s[type=#vortexsafio:aranas]`,
        `execute if score #z ${S} matches 1 run effect give @s minecraft:poison 4 0`,
      ],
    },
  },
  {
    id: 'slimes', nombre: 'SLIMES COLOSALES', texto: 'Los slimes y cubos de magma son un 50 % más grandes y tienen el doble de vida.',
    objetivo: '@e[type=#vortexsafio:cubos]',
    ...both(modifier('scale', 'slimes', 0.5), maxHealth('slimes', 1)),
  },
  {
    id: 'horda', nombre: 'LA HORDA', hito: true, texto: 'Todos los monstruos tienen un 50 % más de vida.',
    objetivo: '@e[type=#vortexsafio:monstruos]', ...maxHealth('horda', 0.5),
  },
  {
    id: 'mecha', nombre: 'SIN AVISO', texto: 'Los creepers explotan antes: su mecha dura un tercio menos.',
    // Cada segundo, porque el bufo MECHA CORTA del MOMENTO REVIIL deja la mecha normal al quitarse
    cadaSegundo: ['execute as @e[type=minecraft:creeper,tag=!vs_reviil_mecha] run data merge entity @s {Fuse:20s}'],
  },
  {
    id: 'huesos', nombre: 'HUESOS DE CRISTAL', texto: 'El daño de caída es un 50 % mayor.',
    objetivo: '@a', jugadores: true, ...modifier('fall_damage_multiplier', 'huesos', 0.5),
  },
  {
    id: 'refuerzos', nombre: 'LLAMADA DE LOS MUERTOS', texto: 'Los zombis llaman a otros zombis cuando les pegáis.',
    objetivo: '@e[type=#vortexsafio:zombis]', ...modifier('spawn_reinforcements', 'refuerzos', 0.25, 'add_value'),
  },
  {
    id: 'oscuridad', nombre: 'MIEDO A LA OSCURIDAD', texto: 'A oscuras (luz 3 o menos) os entra Debilidad y Lentitud. Llevad antorchas.',
    cadaSegundo: ['execute as @a[gamemode=!creative,gamemode=!spectator] at @s if predicate vortexsafio:dias/a_oscuras run function vortexsafio:dias/cambios/oscuridad/miedo'],
    archivos: {
      miedo: ['effect give @s minecraft:weakness 3 0 true', 'effect give @s minecraft:slowness 3 0 true'],
    },
  },
  {
    id: 'corazones2', nombre: 'CORAZONES ROTOS II', hito: true, texto: `Perdéis otros 2 corazones de vida máxima (os quedan 6). Desde hoy, cuatro jefes nuevos (Centinela de Escarcha, Caballero Infernal, Rey Ahogado y Vigía del Vacío) pueden soltar las piezas de la Armadura del Vacío si los mata un jugador: irrompible, y con las 4 puestas ${VACIO_BONO}.`,
    objetivo: '@a', jugadores: true, ...modifier('max_health', 'corazones2', -4, 'add_value'),
  },
  {
    id: 'explosiones', nombre: 'EXPLOSIONES MAYORES', texto: 'Las explosiones de los creepers son un tercio más grandes.',
    objetivo: '@e[type=minecraft:creeper]',
    poner: ['data merge entity @s {ExplosionRadius:4b}'],
    sacar: ['data merge entity @s {ExplosionRadius:3b}'],
  },
  {
    id: 'cazadores', nombre: 'CAZADORES', texto: 'Los monstruos os ven y os persiguen desde un 50 % más lejos.',
    objetivo: '@e[type=#vortexsafio:monstruos]', ...modifier('follow_range', 'cazadores', 0.5),
  },
  {
    id: 'endermitas', nombre: 'PERLAS INFESTADAS', texto: 'Cada perla de ender que lanzáis trae dos endermitas.',
    cadaSegundo: [
      'execute as @a[scores={vs_d_perla=1..}] run scoreboard players set @s vs_d_perla_t 2',
      'scoreboard players reset @a[scores={vs_d_perla=1..}] vs_d_perla',
      'execute as @a[scores={vs_d_perla_t=1..}] run scoreboard players remove @s vs_d_perla_t 1',
      'execute as @a[scores={vs_d_perla_t=0}] at @s run function vortexsafio:dias/cambios/endermitas/salir',
    ],
    inactivo: ['scoreboard players reset @a vs_d_perla'],
    archivos: {
      salir: ['scoreboard players reset @s vs_d_perla_t', 'summon minecraft:endermite ~ ~ ~', 'summon minecraft:endermite ~ ~ ~'],
    },
  },
  {
    // Medio corazón de vida cada 2 s, como Regeneración I. No es el efecto porque a los no muertos (zombis,
    // esqueletos, phantoms...) la Regeneración no les hace nada.
    id: 'regeneracion', nombre: 'CARNE QUE SE CIERRA', texto: 'Los monstruos se curan solos: medio corazón cada 2 segundos.',
    cadaSegundo: [
      `scoreboard players add #cura ${S} 1`,
      `execute if score #cura ${S} matches 2.. as @e[type=#vortexsafio:monstruos] run function vortexsafio:dias/cambios/regeneracion/curar`,
      `execute if score #cura ${S} matches 2.. run scoreboard players set #cura ${S} 0`,
    ],
    archivos: {
      curar: [
        `execute store result score #h ${S} run data get entity @s Health 10`,
        `scoreboard players add #h ${S} 10`,
        '# Si pasa de la vida máxima, el juego la deja en la máxima',
        `execute store result entity @s Health float 0.1 run scoreboard players get #h ${S}`,
      ],
    },
  },
  {
    id: 'sin_regeneracion', nombre: 'SIN REGENERACIÓN', hito: true, texto: 'La vida ya no se recupera sola al tener la barra de comida llena. Solo curan pociones, manzanas de oro y similares.',
    regla: { on: ['gamerule minecraft:natural_health_regeneration false'], off: ['gamerule minecraft:natural_health_regeneration true'] },
  },

  // --- Eventos -------------------------------------------------------------------------------------
  {
    id: 'sangre', nombre: 'NOCHES DE SANGRE',
    texto: `Algunas noches son NOCHES DE SANGRE: hasta el amanecer salen hordas de monstruos cada ${HORDA_SEG} s alrededor de quien esté en el mundo normal. Al principio, ${SANGRE_BASE} % de las noches; un ${SANGRE_SUBE} % más cada día (hasta el ${SANGRE_MAX} %).`,
  },
  {
    id: 'rayos', nombre: 'TORMENTA ASESINA', texto: 'Durante la tormenta de muerte caen rayos cerca de quien esté al aire libre.',
    cadaSegundo: [
      `execute if score #hay_tormenta ${S} matches 1 run scoreboard players add #t_rayo ${S} 1`,
      `execute if score #t_rayo ${S} matches 6.. as @a[gamemode=!creative,gamemode=!spectator] at @s if dimension minecraft:overworld if predicate vortexsafio:dias/cielo run function vortexsafio:dias/cambios/rayos/rayo`,
      `execute if score #t_rayo ${S} matches 6.. run scoreboard players set #t_rayo ${S} 0`,
    ],
    archivos: {
      rayo: [
        randomTo(6),
        ...[[3, 2], [-3, 2], [2, -3], [-2, -3], [4, 0], [0, -4]].map(([dx, dz], i) => `execute if score #r ${S} matches ${i + 1} run summon minecraft:lightning_bolt ~${dx} ~ ~${dz}`),
        `scoreboard players add #rayos ${S} 1`,
      ],
    },
  },
  {
    id: 'sin_tregua', nombre: 'SIN TREGUA', texto: 'Todas las noches son NOCHES DE SANGRE.',
  },
  // --- Nether y End ---------------------------------------------------------------------------------
  {
    id: 'end', nombre: 'EL END DESPIERTA', texto: 'El dragón tiene el triple de vida, y mientras vive aparecen endermitas y phantoms alrededor de quien esté en el End.',
    cadaSegundo: [
      'execute as @e[type=minecraft:ender_dragon,tag=!vs_dia_dragon] run function vortexsafio:dias/cambios/end/dragon',
      `scoreboard players add #t_end ${S} 1`,
      `execute if score #t_end ${S} matches 20.. as @a[gamemode=!creative,gamemode=!spectator] at @s if dimension minecraft:the_end if entity @e[type=minecraft:ender_dragon,distance=..300] run function vortexsafio:dias/cambios/end/oleada`,
      `execute if score #t_end ${S} matches 20.. run scoreboard players set #t_end ${S} 0`,
    ],
    archivos: {
      dragon: [
        'attribute @s minecraft:max_health base set 600',
        'data modify entity @s Health set value 600.0f',
        'tag @s add vs_dia_dragon',
      ],
      oleada: ['summon minecraft:endermite ~2 ~ ~2', 'summon minecraft:endermite ~-2 ~ ~-2', 'summon minecraft:phantom ~ ~8 ~'],
    },
  },
  {
    id: 'juicio', nombre: 'JUICIO FINAL', hito: true, texto: 'Los monstruos hacen el doble de daño.',
    objetivo: '@e[type=#vortexsafio:monstruos]', ...modifier('attack_damage', 'juicio', 1),
  },
  // --- Jefes con nombre (ver JEFES): una parte de los mobs normales sale convertida en jefe ------------
  ...Object.entries(JEFES).map(([id, j]) => ({
    id, nombre: j.anuncio, texto: j.texto, conDia: j.conDia,
    objetivo: `@e[type=minecraft:${j.base},tag=!vs_dia_jefe,tag=!vs_dia_caido]`,
    poner: [randomTo(j.uno_de), `execute if score #r ${S} matches 1 run function vortexsafio:dias/jefes/${id}/convertir`],
    sacar: [],
  })),
];
// Orden de los días: se alternan mobs, eventos y golpes fuertes (★ en el 10, 20, 25, 30 y 40)
const ORDEN = [
  'tormenta', 'aranas', 'flechas', 'phantoms', 'noches', 'electricos', 'sangre', 'acorazados', 'piedra', 'corazones',
  'bruto', 'ahogados', 'suerte', 'endermans', 'francotirador', 'nether', 'caidos', 'mordiscos', 'ghasts', 'horda',
  'reina', 'veloces', 'blindados', 'slimes', 'corazones2', 'end', 'mecha', 'oscuridad', 'huesos', 'sin_regeneracion',
  'refuerzos', 'nigromante', 'explosiones', 'cazadores', 'regeneracion', 'endermitas', 'rayos', 'titan', 'sin_tregua', 'juicio',
];
const POOL = Object.fromEntries(CAMBIOS_POOL.map((c) => [c.id, c]));
const sobran = CAMBIOS_POOL.filter((c) => !ORDEN.includes(c.id) && !c.conDia).map((c) => c.id);
if (sobran.length) throw new Error(`Cambios sin día en ORDEN: ${sobran.join(', ')}`);
const CAMBIOS = ORDEN.map((id, i) => {
  if (!POOL[id]) throw new Error(`ORDEN tiene un cambio que no existe: ${id}`);
  return { ...POOL[id], dia: i + 1, tag: `vs_dia_${id}` };
});
const ULTIMO = CAMBIOS.length;
// Los que van con el cambio de otro día (conDia): empiezan ese día y no tienen anuncio propio
for (const c of CAMBIOS_POOL.filter((x) => x.conDia)) {
  const padre = CAMBIOS.find((x) => x.id === c.conDia);
  if (!padre) throw new Error(`${c.id}: conDia "${c.conDia}" no existe`);
  CAMBIOS.push({ ...c, dia: padre.dia, tag: `vs_dia_${c.id}`, oculto: true });
}
const diaDe = (id) => CAMBIOS.find((c) => c.id === id).dia;
const ESCALA_TEXTO = `Cada día, los monstruos tienen un ${ESCALA} % más de vida y de daño.`;

// --- Datapack --------------------------------------------------------------------------------------

const dir = (c) => `data/vortexsafio/function/dias/cambios/${c.id}`;
const fn = (c, name) => `vortexsafio:dias/cambios/${c.id}/${name}`;
const withTag = (selector, extra) => (selector.includes('[') ? selector.replace(/\]$/, `,${extra}]`) : `${selector}[${extra}]`);
const score = (name, color = 'white') => ({ score: { name, objective: S }, color });

// --- Cabeza de los caídos: cuándo, de qué y a manos de quién murió --------------------------------------
// Causa: cada daño que recibe un jugador deja apuntado su tipo (logro entity_hurt_player con etiquetas de tipos de
// daño propias); al morir vale el último. Hora: la de Minecraft (un datapack no puede leer el reloj real).
const CAUSAS = [
  ['golpes', 'A golpes', ['mob_attack', 'mob_attack_no_aggro', 'player_attack', 'sting', 'mace_smash', 'spear', 'thorns']],
  ['proyectil', 'Flechas o proyectiles', ['arrow', 'trident', 'mob_projectile', 'spit', 'thrown', 'wind_charge', 'fireworks']],
  ['explosion', 'Explosión', ['explosion', 'player_explosion', 'fireball', 'unattributed_fireball', 'bad_respawn_point']],
  ['fuego', 'Quemado', ['in_fire', 'on_fire', 'campfire', 'hot_floor', 'sulfur_cube_hot']],
  ['lava', 'Lava', ['lava']],
  ['caida', 'Caída', ['fall', 'ender_pearl', 'stalagmite', 'fly_into_wall']],
  ['aplastado', 'Aplastado', ['falling_block', 'falling_anvil', 'falling_stalactite']],
  ['ahogado', 'Ahogado', ['drown', 'dry_out']],
  ['vacio', 'Caída al vacío', ['out_of_world', 'outside_border']],
  ['hambre', 'Hambre', ['starve']],
  ['magia', 'Veneno o magia', ['magic', 'indirect_magic', 'dragon_breath', 'sonic_boom']],
  ['wither', 'Wither', ['wither', 'wither_skull']],
  ['rayo', 'Rayo', ['lightning_bolt']],
  ['asfixia', 'Asfixia', ['in_wall', 'cramming']],
  ['congelado', 'Congelado', ['freeze']],
  ['pinchos', 'Pinchos', ['cactus', 'sweet_berry_bush']],
  ['maldicion', 'Maldición', ['generic']],
  ['kill', '/kill', ['generic_kill']],
].map(([id, texto, tipos], i) => ({ id, texto, tipos, n: i + 1 }));
const gris = (t) => ({ text: t, color: 'gray', italic: false });
const blanco = (c) => ({ ...c, color: 'white', italic: false });
function cabezaLoot(conAsesino) {
  const lore = [
    ['', gris('☠ Murió el día '), blanco(score('#dia')), gris(', a las '), blanco(score('#muerte_h')), gris(':'),
      blanco({ nbt: 'muerte.cero', storage: 'vortexsafio:dias', interpret: true }), blanco(score('#muerte_m')), gris(' (hora de Minecraft)')],
    ['', gris('Causa: '), blanco({ nbt: 'muerte.causa', storage: 'vortexsafio:dias', interpret: true })],
  ];
  if (conAsesino) lore.push(['', gris('Asesino: '), blanco({ selector: '@e[tag=vs_d_asesino,limit=1]' })]);
  return {
    type: 'minecraft:command',
    pools: [{
      rolls: 1,
      entries: [{
        type: 'minecraft:item',
        name: 'minecraft:player_head',
        modifier: [
          { type: 'minecraft:fill_player_head', entity: 'this' },
          { type: 'minecraft:set_lore', entity: 'this', mode: 'replace_all', lore },
        ],
      }],
    }],
  };
}
/** Hora de Minecraft (tick 0 = las 6:00) en #muerte_h y #muerte_m, con predicados de hora (26.3 no tiene "time query daytime"). */
function horaLines() {
  const check = (period, min, max) => `execute if predicate {type:"minecraft:time_check",clock:"minecraft:overworld",period:${period},value:{min:${min},max:${max}}}`;
  const out = [];
  for (let k = 0; k < 24; k++) out.push(`${check(24000, k * 1000, k * 1000 + 999)} run scoreboard players set #muerte_h ${S} ${(k + 6) % 24}`);
  for (let m = 0; m < 60; m++) out.push(`${check(1000, Math.ceil((m * 1000) / 60), Math.ceil(((m + 1) * 1000) / 60) - 1)} run scoreboard players set #muerte_m ${S} ${m}`);
  return out;
}

const files = {
  'pack.mcmeta': json({
    pack: {
      description: [{ text: 'VortexSafio · ', color: 'gold' }, { text: 'la dificultad sube cada día', color: 'red' }],
      min_format: [DATA_FORMAT, 0],
      max_format: DATA_FORMAT,
    },
  }),
  'data/minecraft/tags/function/load.json': json({ values: ['vortexsafio:dias/load'] }),
  'data/minecraft/tags/function/tick.json': json({ values: ['vortexsafio:dias/tick'] }),
  'data/vortexsafio/tags/entity_type/monstruos.json': entityTag(MONSTRUOS),
  'data/vortexsafio/tags/entity_type/cuerpo_a_cuerpo.json': entityTag(CUERPO_A_CUERPO),
  'data/vortexsafio/tags/entity_type/arqueros.json': entityTag(ARQUEROS),
  'data/vortexsafio/tags/entity_type/aranas.json': entityTag(ARANAS),
  'data/vortexsafio/tags/entity_type/acorazados.json': entityTag(['zombie', 'husk', 'zombie_villager']),
  'data/vortexsafio/tags/entity_type/zombis.json': entityTag(['zombie', 'husk', 'drowned', 'zombie_villager', 'zombified_piglin']),
  'data/vortexsafio/tags/entity_type/nether.json': entityTag(['blaze', 'wither_skeleton', 'magma_cube', 'piglin_brute', 'hoglin']),
  'data/vortexsafio/tags/entity_type/cubos.json': entityTag(['slime', 'magma_cube']),
  'data/vortexsafio/predicate/dias/a_oscuras.json': json({ type: 'minecraft:location_check', predicate: { light: { light: { max: 3 } } } }),
  'data/vortexsafio/loot_table/dias/cabeza.json': json(cabezaLoot(false)),
  'data/vortexsafio/loot_table/dias/cabeza_asesino.json': json(cabezaLoot(true)),
  // Al colocar la cabeza, el bloque guarda la descripción (lore) entre sus componentes, pero el botín del juego solo
  // copia la cara, el nombre y el sonido: así, al romperla, vuelve con la hora, la causa y el asesino de la muerte.
  'data/minecraft/loot_table/blocks/player_head.json': json({
    type: 'minecraft:block',
    pools: [{
      rolls: 1,
      entries: [{
        type: 'minecraft:item',
        name: 'minecraft:player_head',
        modifier: {
          type: 'minecraft:copy_components',
          source: 'block_entity',
          include: ['minecraft:profile', 'minecraft:note_block_sound', 'minecraft:custom_name', 'minecraft:lore', 'minecraft:custom_data', 'minecraft:rarity'],
        },
      }],
    }],
    random_sequence: 'minecraft:blocks/player_head',
  }),
  // Tótem que falla (día "suerte"): el logro salta en mitad de la salvación, así que se mata un tick después
  'data/vortexsafio/advancement/dias/totem.json': json({
    criteria: { usado: { trigger: 'minecraft:used_totem' } },
    rewards: { function: 'vortexsafio:dias/cambios/suerte/totem' },
  }),

  'data/vortexsafio/function/dias/load.mcfunction': lines(
    `scoreboard objectives add ${S} dummy`,
    'scoreboard objectives add vs_d_muerte deathCount',
    'scoreboard objectives add vs_d_piedra minecraft.mined:minecraft.stone',
    'scoreboard objectives add vs_d_pizarra minecraft.mined:minecraft.deepslate',
    'scoreboard objectives add vs_d_perla minecraft.used:minecraft.ender_pearl',
    'scoreboard objectives add vs_d_perla_t dummy',
    'scoreboard objectives add vs_d_herido minecraft.custom:minecraft.damage_taken',
    'scoreboard objectives add dia trigger {"text":"Día"}',
    'scoreboard objectives add vs_d_corazon dummy',
    'scoreboard objectives add vs_d_causa dummy',
    'scoreboard objectives add vs_d_vacio dummy',
    'scoreboard objectives add vs_w_id dummy',
    'scoreboard objectives add vs_w_t dummy',
    `# Primera vez: día 1. Luego el día y el reloj se guardan en el mundo`,
    `execute unless score #dia ${S} matches 1.. run scoreboard players set #dia ${S} 1`,
    `execute unless score #seg ${S} matches 0.. run scoreboard players set #seg ${S} 0`,
    `execute unless score #pausa ${S} matches 0.. run scoreboard players set #pausa ${S} 0`,
    `execute unless score #tormenta ${S} matches 0.. run scoreboard players set #tormenta ${S} 0`,
    `execute unless score #hay_tormenta ${S} matches 0.. run scoreboard players set #hay_tormenta ${S} 0`,
    `execute unless score #sangre ${S} matches 0.. run scoreboard players set #sangre ${S} 0`,
    `execute unless score #noche_antes ${S} matches 0.. run scoreboard players set #noche_antes ${S} 0`,
    `scoreboard players set #duracion ${S} ${SEGUNDOS_DIA}`,
    `scoreboard players set #tormenta_dia ${S} ${TORMENTA_MIN * 60}`,
    `scoreboard players set #c60 ${S} 60`,
    `scoreboard players set #c3600 ${S} 3600`,
    `scoreboard players set #escala ${S} ${ESCALA}`,
    `scoreboard players set #fallo ${S} ${FALLO}`,
    'function vortexsafio:dias/reglas',
    'function vortexsafio:dias/escala/calcular',
  ),
  'data/vortexsafio/function/dias/tick.mcfunction': lines(
    '# Muertes (cada tick, para que el caído se levante donde murió)',
    'execute as @a[scores={vs_d_muerte=1..}] at @s run function vortexsafio:dias/muerte',
    '# Alma del Warden: al morir, revive el chillador muerto más cercano y sale de él otro Warden',
    'function vortexsafio:dias/alma/tick',
    `scoreboard players add #sub ${S} 1`,
    `execute if score #sub ${S} matches 20.. run function vortexsafio:dias/segundo`,
  ),
  'data/vortexsafio/function/dias/segundo.mcfunction': lines(
    `scoreboard players set #sub ${S} 0`,
    '# El reloj de los días: corre mientras el servidor está abierto',
    `execute if score #pausa ${S} matches 0 run scoreboard players add #seg ${S} 1`,
    `execute if score #seg ${S} >= #duracion ${S} run function vortexsafio:dias/nuevo_dia`,
    'function vortexsafio:dias/mantener',
    '# Noches de sangre, habilidades de los jefes y Corazones de Vortex (también tras reaparecer)',
    'function vortexsafio:dias/sangre/revisar',
    'function vortexsafio:dias/jefes/habilidades',
    'execute as @a[scores={vs_d_corazon=1..}] run function vortexsafio:dias/corazon/revisar',
    'function vortexsafio:dias/vacio/revisar',
    '# Tormenta de muerte',
    `execute if score #tormenta ${S} matches 1.. run scoreboard players remove #tormenta ${S} 1`,
    `execute if score #tormenta ${S} matches ..0 if score #hay_tormenta ${S} matches 1 run function vortexsafio:dias/tormenta_fin`,
    '# /trigger dia: cualquier jugador ve el día y los cambios',
    'scoreboard players enable @a dia',
    'execute as @a[scores={dia=1..}] run function vortexsafio:dias/ver',
  ),
  'data/vortexsafio/function/dias/nuevo_dia.mcfunction': lines(
    `scoreboard players set #seg ${S} 0`,
    `scoreboard players add #dia ${S} 1`,
    'function vortexsafio:dias/cambio_de_dia',
  ),
  'data/vortexsafio/function/dias/cambio_de_dia.mcfunction': lines(
    '# Al cambiar de día (también cuando lo cambia el staff): reglas, aumento del día 31 en adelante y anuncio',
    'function vortexsafio:dias/reglas',
    'function vortexsafio:dias/escala/calcular',
    'execute as @e[tag=vs_dia_escala] run function vortexsafio:dias/escala/sacar',
    ...CAMBIOS.filter((c) => !c.oculto).map((c) => `execute if score #dia ${S} matches ${c.dia} run function vortexsafio:dias/anuncio/${c.dia}`),
    `${ifDay(ULTIMO + 1)} run function vortexsafio:dias/anuncio/escala`,
  ),
  'data/vortexsafio/function/dias/reglas.mcfunction': lines(
    'difficulty hard',
    ...CAMBIOS.filter((c) => c.regla).flatMap((c) => [
      ...c.regla.on.map((cmd) => `${ifDay(c.dia)} run ${cmd}`),
      ...c.regla.off.map((cmd) => `${unlessDay(c.dia)} if score #regla_${c.id} ${S} matches 1 run ${cmd}`),
      `execute store success score #regla_${c.id} ${S} if score #dia ${S} matches ${c.dia}..`,
    ]),
  ),
  'data/vortexsafio/function/dias/mantener.mcfunction': lines(
    '# Cada segundo: los cambios activos a los mobs nuevos y otra vez a los jugadores; los de días que ya no tocan, fuera',
    ...CAMBIOS.flatMap((c) => {
      const out = [];
      if (c.objetivo && c.jugadores) {
        out.push(`${ifDay(c.dia)} as @a run function ${fn(c, 'poner')}`);
        out.push(`${unlessDay(c.dia)} as @a[tag=${c.tag}] run function ${fn(c, 'sacar')}`);
      } else if (c.objetivo) {
        out.push(`${ifDay(c.dia)} as ${withTag(c.objetivo, `tag=!${c.tag}`)} run function ${fn(c, 'poner')}`);
        out.push(`${unlessDay(c.dia)} as @e[tag=${c.tag}] run function ${fn(c, 'sacar')}`);
      }
      if (c.cadaSegundo) out.push(`${ifDay(c.dia)} run function ${fn(c, 'cada_segundo')}`);
      if (c.inactivo) out.push(`${unlessDay(c.dia)} run function ${fn(c, 'inactivo')}`);
      return out;
    }),
    `${ifDay(ULTIMO + 1)} as @e[type=#vortexsafio:monstruos,tag=!vs_dia_escala] run function vortexsafio:dias/escala/poner with storage vortexsafio:dias escala`,
  ),

  // Muertes: tormenta y caídos
  'data/vortexsafio/function/dias/muerte.mcfunction': lines(
    '# Quien acaba de morir, donde ha muerto',
    'scoreboard players reset @s vs_d_muerte',
    TORMENTA_MIN > 0 ? [
      `scoreboard players operation #mas ${S} = #dia ${S}`,
      `scoreboard players operation #mas ${S} *= #tormenta_dia ${S}`,
      `scoreboard players operation #tormenta ${S} += #mas ${S}`,
      `scoreboard players set #hay_tormenta ${S} 1`,
      `scoreboard players operation #mas_min ${S} = #mas ${S}`,
      `scoreboard players operation #mas_min ${S} /= #c60 ${S}`,
      `scoreboard players operation #total_min ${S} = #tormenta ${S}`,
      `scoreboard players operation #total_min ${S} /= #c60 ${S}`,
      `execute store result storage vortexsafio:dias tormenta.s int 1 run scoreboard players get #tormenta ${S}`,
      'function vortexsafio:dias/tormenta with storage vortexsafio:dias tormenta',
      `tellraw @a ${text(['', { text: '⚡ ', color: 'dark_purple' }, { selector: '@s', color: 'red' }, { text: ' ha muerto: ', color: 'gray' }, { text: 'TORMENTA DE MUERTE', color: 'dark_purple', bold: true }, { text: ' +', color: 'gray' }, score('#mas_min'), { text: ' min (quedan ', color: 'gray' }, score('#total_min'), { text: ' min).', color: 'gray' }])}`,
      forAll('playsound minecraft:entity.lightning_bolt.thunder weather @s ~ ~ ~ 1 0.6'),
    ] : null,
    `${ifDay(CAMBIOS.find((c) => c.id === 'caidos').dia)} run function vortexsafio:dias/cambios/caidos/levantar`,
    '# El asesino ya no hace falta (también si aún no se levantan los caídos)',
    'tag @e[tag=vs_d_asesino] remove vs_d_asesino',
    'tag @s remove vs_d_tiene_asesino',
  ),
  'data/vortexsafio/function/dias/tormenta.mcfunction': lines('$weather thunder $(s)s'),
  'data/vortexsafio/function/dias/tormenta_fin.mcfunction': lines(
    `scoreboard players set #hay_tormenta ${S} 0`,
    `scoreboard players set #tormenta ${S} 0`,
    'weather clear',
    `tellraw @a ${text({ text: '⚡ La tormenta de muerte ha terminado.', color: 'dark_purple' })}`,
  ),

  // Del día 31 en adelante: +ESCALA % de vida y daño por cada día
  'data/vortexsafio/function/dias/escala/calcular.mcfunction': lines(
    `scoreboard players operation #extra ${S} = #dia ${S}`,
    `scoreboard players remove #extra ${S} ${ULTIMO}`,
    `execute if score #extra ${S} matches ..0 run scoreboard players set #extra ${S} 0`,
    `execute store result storage vortexsafio:dias escala.x double ${ESCALA / 100} run scoreboard players get #extra ${S}`,
    `scoreboard players operation #extra_pct ${S} = #extra ${S}`,
    `scoreboard players operation #extra_pct ${S} *= #escala ${S}`,
  ),
  'data/vortexsafio/function/dias/escala/poner.mcfunction': lines(
    'attribute @s minecraft:max_health modifier remove vortexsafio:dia_escala',
    'attribute @s minecraft:attack_damage modifier remove vortexsafio:dia_escala',
    '$attribute @s minecraft:max_health modifier add vortexsafio:dia_escala $(x) add_multiplied_base',
    '$attribute @s minecraft:attack_damage modifier add vortexsafio:dia_escala $(x) add_multiplied_base',
    'data modify entity @s Health set value 1024.0f',
    'tag @s add vs_dia_escala',
  ),
  'data/vortexsafio/function/dias/escala/sacar.mcfunction': lines(
    'attribute @s minecraft:max_health modifier remove vortexsafio:dia_escala',
    'attribute @s minecraft:attack_damage modifier remove vortexsafio:dia_escala',
    'tag @s remove vs_dia_escala',
  ),

  // Para el staff
  'data/vortexsafio/function/dias/siguiente.mcfunction': lines(
    '# STAFF: Pasa al día siguiente ahora mismo (con su anuncio). El reloj del nuevo día empieza de cero.',
    'function vortexsafio:dias/nuevo_dia',
  ),
  'data/vortexsafio/function/dias/anterior.mcfunction': lines(
    '# STAFF: Vuelve al día anterior y quita el cambio del día en el que estabais.',
    `execute if score #dia ${S} matches ..1 run return run tellraw @s {"text":"Ya estáis en el día 1.","color":"gray"}`,
    `scoreboard players remove #dia ${S} 1`,
    `scoreboard players set #seg ${S} 0`,
    'function vortexsafio:dias/cambio_de_dia',
  ),
  'data/vortexsafio/function/dias/poner.mcfunction': lines(
    '# STAFF[{dia:10}]: Pone el día que digas (aquí, el 10) con todos sus cambios. El reloj empieza de cero.',
    `$scoreboard players set #dia ${S} $(dia)`,
    `execute if score #dia ${S} matches ..0 run scoreboard players set #dia ${S} 1`,
    `scoreboard players set #seg ${S} 0`,
    'function vortexsafio:dias/cambio_de_dia',
  ),
  'data/vortexsafio/function/dias/pausar.mcfunction': lines(
    '# STAFF: Para el reloj de los días (los cambios siguen). Útil si el servidor va a estar abierto sin evento.',
    `scoreboard players set #pausa ${S} 1`,
    'tellraw @s {"text":"El reloj de los días está parado (/function vortexsafio:dias/reanudar para seguir).","color":"gray"}',
  ),
  'data/vortexsafio/function/dias/reanudar.mcfunction': lines(
    '# STAFF: El reloj de los días vuelve a correr desde donde se paró.',
    `scoreboard players set #pausa ${S} 0`,
    'tellraw @s {"text":"El reloj de los días vuelve a correr.","color":"gray"}',
  ),
  'data/vortexsafio/function/dias/tormenta_quitar.mcfunction': lines(
    '# STAFF: Quita la tormenta de muerte que haya ahora.',
    `scoreboard players set #tormenta ${S} 0`,
    'function vortexsafio:dias/tormenta_fin',
  ),
  'data/vortexsafio/function/dias/ver.mcfunction': lines(
    '# STAFF: Muestra el día, lo que falta para el siguiente y todos los cambios activos (los jugadores: /trigger dia).',
    'scoreboard players set @s dia 0',
    `scoreboard players operation #falta ${S} = #duracion ${S}`,
    `scoreboard players operation #falta ${S} -= #seg ${S}`,
    `scoreboard players operation #h ${S} = #falta ${S}`,
    `scoreboard players operation #h ${S} /= #c3600 ${S}`,
    `scoreboard players operation #m ${S} = #falta ${S}`,
    `scoreboard players operation #m ${S} %= #c3600 ${S}`,
    `scoreboard players operation #m ${S} /= #c60 ${S}`,
    `tellraw @s ${text(['', { text: '☀ DÍA ', color: 'gold', bold: true }, { ...score('#dia', 'gold'), bold: true }, { text: ' · el siguiente empieza dentro de ', color: 'gray' }, score('#h'), { text: ' h ', color: 'white' }, score('#m'), { text: ' min', color: 'white' }])}`,
    `execute if score #pausa ${S} matches 1 run tellraw @s ${text({ text: '(el reloj de los días está parado)', color: 'gray', italic: true })}`,
    `execute if score #tormenta ${S} matches 1.. run tellraw @s ${text(['', { text: '⚡ Tormenta de muerte: quedan ', color: 'dark_purple' }, score('#total_min'), { text: ' min', color: 'dark_purple' }])}`,
    `execute if score #sangre ${S} matches 1 run tellraw @s ${text({ text: '☾ Esta noche es NOCHE DE SANGRE.', color: 'dark_red', bold: true })}`,
    `tellraw @s ${text({ text: 'Cambios activos:', color: 'red' })}`,
    ...CAMBIOS.filter((c) => !c.oculto).map((c) => `${ifDay(c.dia)} run tellraw @s ${text(['', { text: ` ${c.dia} · `, color: 'dark_gray' }, { text: c.nombre, color: c.hito ? 'dark_red' : 'red', bold: !!c.hito }, { text: ` » ${c.texto}`, color: 'gray' }])}`),
    `${ifDay(ULTIMO + 1)} run tellraw @s ${text(['', { text: ` ${ULTIMO + 1}+ · `, color: 'dark_gray' }, { text: 'CADA DÍA PEOR', color: 'dark_red', bold: true }, { text: ' » Los monstruos tienen ', color: 'gray' }, score('#extra_pct'), { text: ' % más de vida y de daño.', color: 'gray' }])}`,
  ),

  // /function #vortexsafio:info → qué datapacks del evento hay cargados
  'data/vortexsafio/tags/function/info.json': json({ values: ['vortexsafio:info/dias'] }),
  'data/vortexsafio/function/info/dias.mcfunction': lines(
    `tellraw @s ${text(['', { text: '✔ ', color: 'green' }, { text: 'VortexSafio · días de dificultad', color: 'gold' }, { text: ` (generado el ${new Date().toISOString().slice(0, 10)}; un día = ${SEGUNDOS_DIA / 3600} h)`, color: 'gray' }])}`,
  ),

  // Tótem que falla
  [`${dir({ id: 'suerte' })}/totem.mcfunction`]: lines(
    'advancement revoke @s only vortexsafio:dias/totem',
    `${unlessDay(CAMBIOS.find((c) => c.id === 'suerte').dia)} run return 0`,
    randomTo(100),
    `execute if score #r ${S} <= #fallo ${S} run function vortexsafio:dias/cambios/suerte/falla`,
  ),
  [`${dir({ id: 'suerte' })}/falla.mcfunction`]: lines(
    'tag @s add vs_dia_totem_falla',
    'tag @s add vs_d_causa_totem',
    'schedule function vortexsafio:dias/cambios/suerte/matar 1t append',
    `tellraw @a ${text(['', { text: '☠ ¡El tótem de ', color: 'dark_red' }, { selector: '@s', color: 'red' }, { text: ' ha fallado!', color: 'dark_red' }])}`,
  ),
  [`${dir({ id: 'suerte' })}/matar.mcfunction`]: lines(
    '# /kill atraviesa los tótems: ni otro tótem en la otra mano lo salva',
    'kill @a[tag=vs_dia_totem_falla]',
    'tag @a remove vs_dia_totem_falla',
  ),
};

// --- Noches de sangre ---------------------------------------------------------------------------------
const sangreDia = diaDe('sangre');
const sinTreguaDia = diaDe('sin_tregua');
const HORDA = ['zombie', 'zombie', 'skeleton', 'spider', 'creeper'];
Object.assign(files, {
  'data/vortexsafio/predicate/dias/noche.json': json({ type: 'minecraft:time_check', clock: 'minecraft:overworld', period: 24000, value: { min: 13000, max: 22999 } }),
  'data/vortexsafio/predicate/dias/cielo.json': json({ type: 'minecraft:location_check', predicate: { can_see_sky: true } }),
  'data/vortexsafio/function/dias/sangre/revisar.mcfunction': lines(
    '# Cada segundo: ¿acaba de anochecer o de amanecer?',
    `scoreboard players set #es_noche ${S} 0`,
    `execute if predicate vortexsafio:dias/noche run scoreboard players set #es_noche ${S} 1`,
    `execute if score #es_noche ${S} matches 1 if score #noche_antes ${S} matches 0 if score #sangre ${S} matches 0 run function vortexsafio:dias/sangre/anochecer`,
    `execute if score #es_noche ${S} matches 0 if score #noche_antes ${S} matches 1 if score #sangre ${S} matches 1 run function vortexsafio:dias/sangre/fin`,
    `scoreboard players operation #noche_antes ${S} = #es_noche ${S}`,
    `execute if score #sangre ${S} matches 1 run scoreboard players add #t_horda ${S} 1`,
    `execute if score #sangre ${S} matches 1 if score #t_horda ${S} matches ${HORDA_SEG}.. run function vortexsafio:dias/sangre/horda`,
  ),
  'data/vortexsafio/function/dias/sangre/anochecer.mcfunction': lines(
    `${unlessDay(sangreDia)} run return 0`,
    '# Probabilidad: SANGRE_BASE % el primer día, SANGRE_SUBE % más cada día, como mucho SANGRE_MAX % (o todas desde SIN TREGUA)',
    `scoreboard players operation #prob ${S} = #dia ${S}`,
    `scoreboard players remove #prob ${S} ${sangreDia}`,
    `scoreboard players set #c ${S} ${SANGRE_SUBE}`,
    `scoreboard players operation #prob ${S} *= #c ${S}`,
    `scoreboard players add #prob ${S} ${SANGRE_BASE}`,
    `execute if score #prob ${S} matches ${SANGRE_MAX + 1}.. run scoreboard players set #prob ${S} ${SANGRE_MAX}`,
    `${ifDay(sinTreguaDia)} run scoreboard players set #prob ${S} 100`,
    randomTo(100),
    `execute if score #r ${S} <= #prob ${S} run function vortexsafio:dias/sangre/empezar`,
  ),
  'data/vortexsafio/function/dias/sangre/empezar.mcfunction': lines(
    `scoreboard players set #sangre ${S} 1`,
    `scoreboard players set #t_horda ${S} 0`,
    'title @a times 10 80 30',
    `title @a subtitle ${text({ text: 'Sobrevivid hasta el amanecer', color: 'red' })}`,
    `title @a title ${text({ text: '☾ NOCHE DE SANGRE ☾', color: 'dark_red', bold: true })}`,
    `tellraw @a ${text(['', { text: '☾ NOCHE DE SANGRE ☾', color: 'dark_red', bold: true }, { text: ` Hasta el amanecer salen hordas de monstruos cada ${HORDA_SEG} s.`, color: 'red' }])}`,
    forAll('playsound minecraft:event.raid.horn master @s ~ ~ ~ 1 0.7'),
    'function vortexsafio:dias/sangre/horda',
  ),
  'data/vortexsafio/function/dias/sangre/fin.mcfunction': lines(
    `scoreboard players set #sangre ${S} 0`,
    `tellraw @a ${text({ text: '☀ Ha amanecido: la noche de sangre ha terminado.', color: 'gold' })}`,
    forAll('playsound minecraft:block.bell.resonate master @s ~ ~ ~ 1 1'),
  ),
  'data/vortexsafio/function/dias/sangre/horda.mcfunction': lines(
    `scoreboard players set #t_horda ${S} 0`,
    'execute as @a[gamemode=!creative,gamemode=!spectator] at @s if dimension minecraft:overworld run function vortexsafio:dias/sangre/horda_jugador',
  ),
  'data/vortexsafio/function/dias/sangre/horda_jugador.mcfunction': lines(
    '# Como mucho 12 monstruos de horda a su alrededor',
    `execute store result score #n ${S} if entity @e[tag=vs_d_horda,distance=..40]`,
    `execute if score #n ${S} matches 12.. run return 0`,
    'function vortexsafio:dias/sangre/mob',
    'function vortexsafio:dias/sangre/mob',
    'function vortexsafio:dias/sangre/mob',
    '# En la superficie, a entre 3 y 14 bloques',
    'spreadplayers ~ ~ 3 14 false @e[tag=vs_d_horda_nueva]',
    'tag @e[tag=vs_d_horda_nueva] remove vs_d_horda_nueva',
  ),
  'data/vortexsafio/function/dias/sangre/mob.mcfunction': lines(
    randomTo(HORDA.length),
    ...HORDA.map((m, i) => `execute if score #r ${S} matches ${i + 1} run summon minecraft:${m} ~ ~ ~ {Tags:["vs_d_horda","vs_d_horda_nueva"]}`),
  ),
  'data/vortexsafio/function/dias/noche_de_sangre.mcfunction': lines(
    '# STAFF: Se hace de noche y empieza una NOCHE DE SANGRE ahora mismo (dura hasta el amanecer).',
    'time set minecraft:night',
    `scoreboard players set #noche_antes ${S} 1`,
    'function vortexsafio:dias/sangre/empezar',
  ),
  'data/vortexsafio/function/dias/noche_de_sangre_fin.mcfunction': lines(
    '# STAFF: Termina la NOCHE DE SANGRE (los monstruos que ya han salido se quedan).',
    `execute if score #sangre ${S} matches 1 run function vortexsafio:dias/sangre/fin`,
  ),
});

for (const c of CAUSAS) {
  files[`data/vortexsafio/tags/damage_type/causa/${c.id}.json`] = json({ values: c.tipos.map((t) => ({ id: `minecraft:${t}`, required: false })) });
  files[`data/vortexsafio/advancement/dias/causa/${c.id}.json`] = json({
    criteria: { dano: { trigger: 'minecraft:entity_hurt_player', conditions: { damage: { type: { tags: [{ id: `#vortexsafio:causa/${c.id}`, expected: true }] } } } } },
    rewards: { function: `vortexsafio:dias/muerte/causa/${c.id}` },
  });
  files[`data/vortexsafio/function/dias/muerte/causa/${c.id}.mcfunction`] = lines(
    `advancement revoke @s only vortexsafio:dias/causa/${c.id}`,
    `scoreboard players set @s vs_d_causa ${c.n}`,
  );
}
Object.assign(files, {
  'data/vortexsafio/function/dias/muerte/datos.mcfunction': lines(
    '# Quien acaba de morir: hora, causa y asesino, para escribirlos en su cabeza',
    'function vortexsafio:dias/muerte/hora',
    'data modify storage vortexsafio:dias muerte.cero set value ""',
    `execute if score #muerte_m ${S} matches ..9 run data modify storage vortexsafio:dias muerte.cero set value "0"`,
    'data modify storage vortexsafio:dias muerte.causa set value "Desconocida"',
    ...CAUSAS.map((c) => `execute if score @s vs_d_causa matches ${c.n} run data modify storage vortexsafio:dias muerte.causa set value "${c.texto}"`),
    'execute if entity @s[tag=vs_d_causa_totem] run data modify storage vortexsafio:dias muerte.causa set value "Su tótem falló"',
    'tag @s remove vs_d_causa_totem',
    'scoreboard players set @s vs_d_causa 0',
    '# Asesino: lo marcó dias/muerte/asesino en el mismo momento de la muerte',
    `scoreboard players set #hay_asesino ${S} 0`,
    `execute if entity @s[tag=vs_d_tiene_asesino] if entity @e[tag=vs_d_asesino] run scoreboard players set #hay_asesino ${S} 1`,
  ),
  'data/vortexsafio/function/dias/muerte/hora.mcfunction': lines(...horaLines()),
  // Lo mata un mob o un jugador: se marca al asesino en ese mismo instante (aún sin reaparecer)
  'data/vortexsafio/advancement/dias/asesinado.json': json({
    criteria: { muerto: { trigger: 'minecraft:entity_killed_player' } },
    rewards: { function: 'vortexsafio:dias/muerte/asesino' },
  }),
  'data/vortexsafio/function/dias/muerte/asesino.mcfunction': lines(
    'advancement revoke @s only vortexsafio:dias/asesinado',
    'tag @e[tag=vs_d_asesino] remove vs_d_asesino',
    'execute on attacker run tag @s add vs_d_asesino',
    'tag @s add vs_d_tiene_asesino',
  ),
});

// --- Armadura del Vacío: bono SOLO con las 4 piezas puestas, y solo desde CORAZONES ROTOS II -------------
// Bono: +VACIO_CORAZONES corazones de vida máxima, Resistencia II y no te pueden empujar (ni golpes ni explosiones).
// Las piezas por separado solo protegen. Cada segundo se cuentan las piezas puestas: con las 4 (y desde ese día) el
// jugador recibe el bono; si se quita alguna, lo pierde al momento. Avisa en la barra de acción al cambiar.
{
  const desde = diaDe('corazones2');
  const vida = VACIO_CORAZONES * 2;
  const pieza = (slot, id) => `armor.${slot} minecraft:${VACIO[id].item}[minecraft:custom_data~{vortexsafio:{vacio:"${id}"}}]`;
  const aviso = (t, color = 'dark_purple') => `title @s actionbar ${text({ text: t, color })}`;
  const ATRIBUTOS = [['max_health', vida], ['knockback_resistance', 1], ['explosion_knockback_resistance', 1]];
  Object.assign(files, {
    'data/vortexsafio/function/dias/vacio/revisar.mcfunction': lines(
      '# Restos de la versión anterior (bloqueo antes del día 25): fuera',
      'execute as @a[tag=vs_d_vacio_bloqueo] run attribute @s minecraft:max_health modifier remove vortexsafio:vacio_bloqueo',
      'tag @a remove vs_d_vacio_bloqueo',
      'execute as @a run function vortexsafio:dias/vacio/contar',
    ),
    'data/vortexsafio/function/dias/vacio/contar.mcfunction': lines(
      `scoreboard players set #n ${S} 0`,
      ...[['head', 'casco'], ['chest', 'peto'], ['legs', 'grebas'], ['feet', 'botas']].map(([slot, id]) => `execute if items entity @s ${pieza(slot, id)} run scoreboard players add #n ${S} 1`),
      '# 4 = conjunto completo y ya es el día; 5 = completo pero aún no es el día',
      `execute if score #n ${S} matches 4 ${unlessDay(desde).replace('execute ', '')} run scoreboard players set #n ${S} 5`,
      '# Sin cambios desde el último segundo: nada que hacer (salvo volver a poner el bono tras reaparecer o beber leche)',
      `execute if score @s vs_d_vacio = #n ${S} if score #n ${S} matches 4 run function vortexsafio:dias/vacio/revisar_bono`,
      `execute if score @s vs_d_vacio = #n ${S} run return 0`,
      `execute unless score @s vs_d_vacio matches 0.. if score #n ${S} matches 0 run return 0`,
      '# Tenía el conjunto completo y ya no: se le quita el bono',
      'execute if score @s vs_d_vacio matches 4 run function vortexsafio:dias/vacio/quitar',
      `scoreboard players operation @s vs_d_vacio = #n ${S}`,
      `execute if score #n ${S} matches 4 run return run function vortexsafio:dias/vacio/completa`,
      `execute if score #n ${S} matches 5 run return run ${aviso(`☠ Armadura del Vacío completa, pero despertará el DÍA ${desde}: hasta entonces no da su poder.`)}`,
      `execute if score #n ${S} matches 1..3 run title @s actionbar ${text(['', { text: 'Armadura del Vacío: ', color: 'dark_purple' }, { score: { name: '#n', objective: S }, color: 'light_purple' }, { text: `/4 piezas (con las 4: +${VACIO_CORAZONES} corazones y Resistencia II)`, color: 'dark_purple' }])}`,
    ),
    'data/vortexsafio/function/dias/vacio/completa.mcfunction': lines(
      'function vortexsafio:dias/vacio/bono',
      aviso(`✦ ¡Armadura del Vacío completa! ${VACIO_BONO}.`, 'light_purple'),
      'playsound minecraft:item.armor.equip_netherite player @s ~ ~ ~ 1 0.7',
      'particle minecraft:reverse_portal ~ ~1 ~ 0.4 0.8 0.4 0.05 40',
    ),
    'data/vortexsafio/function/dias/vacio/bono.mcfunction': lines(
      ...ATRIBUTOS.flatMap(([attr, n]) => [
        `attribute @s minecraft:${attr} modifier remove vortexsafio:vacio_conjunto`,
        `attribute @s minecraft:${attr} modifier add vortexsafio:vacio_conjunto ${n} add_value`,
      ]),
      'effect give @s minecraft:resistance infinite 1 true',
    ),
    'data/vortexsafio/function/dias/vacio/quitar.mcfunction': lines(
      ...ATRIBUTOS.map(([attr]) => `attribute @s minecraft:${attr} modifier remove vortexsafio:vacio_conjunto`),
      'effect clear @s minecraft:resistance',
    ),
    'data/vortexsafio/function/dias/vacio/revisar_bono.mcfunction': lines(
      '# Al reaparecer el jugador es una entidad nueva, y la leche quita la Resistencia: si falta algo, se vuelve a poner.',
      '# También pone al día a quien tenía el bono de una versión anterior (con otra vida).',
      `execute store result score #tiene ${S} run attribute @s minecraft:max_health modifier value get vortexsafio:vacio_conjunto`,
      `execute unless score #tiene ${S} matches ${vida} run return run function vortexsafio:dias/vacio/bono`,
      '# Si ya la tiene igual, el juego no hace nada',
      'effect give @s minecraft:resistance infinite 1 true',
    ),
  });
}

// --- Alma del Warden ------------------------------------------------------------------------------------
// Siempre activo. Cuando un jugador mata un Warden, si hay un chillador de sculk "muerto" (de los que no
// pueden invocar: can_summon=false, como los que pone un jugador) a ALMA_RADIO bloques o menos, su alma vuela hasta el
// más cercano. El chillador revive (chilla y ya puede invocar) y de él sale, subiendo desde el suelo, otro Warden
// llamado «Warden Resucitado» (doble de vida, Fuerza II y Resistencia II; en el chat se anuncia como «¡RESURRECCIÓN DEL WARDEN!»), enfadado con el jugador más cercano.
const ALMA_RADIO = 10;
{
  const offsets = [];
  for (let dx = -ALMA_RADIO; dx <= ALMA_RADIO; dx++) {
    for (let dy = -ALMA_RADIO; dy <= ALMA_RADIO; dy++) {
      for (let dz = -ALMA_RADIO; dz <= ALMA_RADIO; dz++) {
        const d = dx * dx + dy * dy + dz * dz;
        if (d <= ALMA_RADIO * ALMA_RADIO) offsets.push([dx, dy, dz, d]);
      }
    }
  }
  // Del más cercano al más lejano: el primero que se encuentra es el más cercano
  offsets.sort((a, b) => a[3] - b[3] || Math.abs(a[1]) - Math.abs(b[1]));
  const NOMBRE = { text: 'Warden Resucitado', color: 'dark_aqua', bold: true };
  const nombreSnbt = JSON.stringify(NOMBRE).replace(/"(\w+)":/g, '$1:');
  const SUBIDA = 30; // ticks que tarda en salir del suelo (3 bloques)
  // El Warden resucitado es más duro: el doble de vida que uno normal (500) y Fuerza II y Resistencia II para siempre
  const ALMA_VIDA = 1000;
  const efectoSiempre = (id) => `{id:"minecraft:${id}",amplifier:1b,duration:-1,show_particles:0b}`;
  const ALMA_NBT = `attributes:[{id:"minecraft:max_health",base:${ALMA_VIDA}.0d}],Health:${ALMA_VIDA}.0f,active_effects:[${efectoSiempre('strength')},${efectoSiempre('resistance')}]`;
  Object.assign(files, {
    // Un Warden que muere ya no se puede seleccionar con @e, así que cada Warden lleva una "sombra" (marca invisible)
    // que lo sigue. Cuando un jugador mata un Warden (logro player_killed_entity), la sombra que se ha quedado sin su
    // Warden marca dónde murió. Las sombras sin Warden (porque se ha enterrado o se ha ido) desaparecen a los 5 ticks.
    'data/vortexsafio/function/dias/alma/tick.mcfunction': lines(
      'scoreboard players add @e[type=minecraft:marker,tag=vs_w_sombra] vs_w_t 1',
      'execute as @e[type=minecraft:warden] at @s run function vortexsafio:dias/alma/seguir',
      'kill @e[type=minecraft:marker,tag=vs_w_sombra,scores={vs_w_t=5..}]',
      'execute as @e[type=minecraft:marker,tag=vs_w_alma] at @s run function vortexsafio:dias/alma/volar',
      'execute as @e[type=minecraft:warden,tag=vs_w_resurge] at @s run function vortexsafio:dias/alma/subir',
    ),
    'data/vortexsafio/function/dias/alma/seguir.mcfunction': lines(
      `execute unless score @s vs_w_id matches 1.. run scoreboard players add #alma_id ${S} 1`,
      `execute unless score @s vs_w_id matches 1.. run scoreboard players operation @s vs_w_id = #alma_id ${S}`,
      `scoreboard players operation #id ${S} = @s vs_w_id`,
      `scoreboard players set #hay ${S} 0`,
      `execute as @e[type=minecraft:marker,tag=vs_w_sombra] if score @s vs_w_id = #id ${S} run function vortexsafio:dias/alma/sombra_aqui`,
      `execute if score #hay ${S} matches 0 run function vortexsafio:dias/alma/sombra_nueva`,
    ),
    'data/vortexsafio/function/dias/alma/sombra_aqui.mcfunction': lines(
      'tp @s ~ ~ ~',
      'scoreboard players set @s vs_w_t 0',
      `scoreboard players set #hay ${S} 1`,
    ),
    'data/vortexsafio/function/dias/alma/sombra_nueva.mcfunction': lines(
      'summon minecraft:marker ~ ~ ~ {Tags:["vs_w_sombra","vs_w_nuevo"]}',
      `scoreboard players operation @e[type=minecraft:marker,tag=vs_w_nuevo] vs_w_id = #id ${S}`,
      'scoreboard players set @e[type=minecraft:marker,tag=vs_w_nuevo] vs_w_t 0',
      'tag @e[type=minecraft:marker,tag=vs_w_nuevo] remove vs_w_nuevo',
    ),
    'data/vortexsafio/advancement/dias/warden_muerto.json': json({
      criteria: { muerto: { trigger: 'minecraft:player_killed_entity', conditions: { entity: { type: 'minecraft:entity_properties', entity: 'this', predicate: { 'minecraft:entity_type': 'minecraft:warden' } } } } },
      rewards: { function: 'vortexsafio:dias/alma/matado' },
    }),
    'data/vortexsafio/function/dias/alma/matado.mcfunction': lines(
      'advancement revoke @s only vortexsafio:dias/warden_muerto',
      'execute as @e[type=minecraft:marker,tag=vs_w_sombra] run function vortexsafio:dias/alma/comprobar',
    ),
    'data/vortexsafio/function/dias/alma/comprobar.mcfunction': lines(
      '# @s: una sombra. Si su Warden sigue vivo, no es el que ha muerto',
      `scoreboard players operation #id ${S} = @s vs_w_id`,
      `execute as @e[type=minecraft:warden] if score @s vs_w_id = #id ${S} run return 0`,
      `# Busca el chillador muerto más cercano (${ALMA_RADIO} bloques), del más cercano al más lejano`,
      'execute at @s run function vortexsafio:dias/alma/buscar',
      'kill @s',
    ),
    'data/vortexsafio/function/dias/alma/buscar.mcfunction': lines(
      offsets.map(([dx, dy, dz]) => `execute positioned ~${dx} ~${dy} ~${dz} align xyz positioned ~0.5 ~0.5 ~0.5 if block ~ ~ ~ minecraft:sculk_shrieker[can_summon=false] unless entity @e[type=minecraft:marker,tag=vs_w_chillador,distance=..0.5] run return run function vortexsafio:dias/alma/encontrado`),
    ),
    'data/vortexsafio/function/dias/alma/encontrado.mcfunction': lines(
      '# Aquí: el chillador. @s: la sombra del Warden que ha muerto (donde estaban sus pies)',
      `scoreboard players add #alma_id ${S} 1`,
      'summon minecraft:marker ~ ~ ~ {Tags:["vs_w_chillador","vs_w_nuevo"]}',
      'execute at @s positioned ~ ~1.8 ~ run summon minecraft:marker ~ ~ ~ {Tags:["vs_w_alma","vs_w_nuevo"]}',
      `execute as @e[type=minecraft:marker,tag=vs_w_nuevo] run scoreboard players operation @s vs_w_id = #alma_id ${S}`,
      'scoreboard players set @e[type=minecraft:marker,tag=vs_w_nuevo,tag=vs_w_alma] vs_w_t 0',
      'tag @e[type=minecraft:marker,tag=vs_w_nuevo] remove vs_w_nuevo',
      'execute at @s run playsound minecraft:particle.soul_escape hostile @a ~ ~1 ~ 2 0.6',
      'execute at @s run playsound minecraft:block.sculk_catalyst.bloom hostile @a ~ ~1 ~ 2 0.5',
      `execute at @s run title @a[distance=..48] actionbar ${text({ text: '☠ El alma del Warden busca un chillador muerto...', color: 'dark_aqua' })}`,
      'return 1',
    ),
    'data/vortexsafio/function/dias/alma/volar.mcfunction': lines(
      'scoreboard players add @s vs_w_t 1',
      `scoreboard players operation #id ${S} = @s vs_w_id`,
      `execute as @e[type=minecraft:marker,tag=vs_w_chillador] if score @s vs_w_id = #id ${S} run tag @s add vs_w_este`,
      'execute unless entity @e[type=minecraft:marker,tag=vs_w_este] run return run kill @s',
      'particle minecraft:sculk_soul ~ ~ ~ 0.08 0.08 0.08 0.01 2',
      'particle minecraft:soul ~ ~ ~ 0.1 0.1 0.1 0.01 1',
      'particle minecraft:sculk_charge_pop ~ ~ ~ 0.05 0.05 0.05 0 1',
      'execute if score @s vs_w_t matches 1 run playsound minecraft:entity.warden.heartbeat hostile @a ~ ~ ~ 2 0.6',
      'execute facing entity @n[type=minecraft:marker,tag=vs_w_este] feet run tp @s ^ ^ ^0.3',
      'execute at @s if entity @n[type=minecraft:marker,tag=vs_w_este,distance=..0.45] run function vortexsafio:dias/alma/llegar',
      'execute if score @s vs_w_t matches 200.. run function vortexsafio:dias/alma/llegar',
      'tag @e[type=minecraft:marker,tag=vs_w_este] remove vs_w_este',
    ),
    'data/vortexsafio/function/dias/alma/llegar.mcfunction': lines(
      'execute as @n[type=minecraft:marker,tag=vs_w_este] at @s run function vortexsafio:dias/alma/revivir',
      'kill @s',
    ),
    'data/vortexsafio/function/dias/alma/revivir.mcfunction': lines(
      '# @s: la marca del chillador. Si lo han roto mientras el alma volaba, el alma se pierde',
      'execute unless block ~ ~ ~ minecraft:sculk_shrieker run return run kill @s',
      '# El chillador revive: ya puede invocar Wardens',
      'execute if block ~ ~ ~ minecraft:sculk_shrieker[waterlogged=true] run setblock ~ ~ ~ minecraft:sculk_shrieker[can_summon=true,waterlogged=true]',
      'execute if block ~ ~ ~ minecraft:sculk_shrieker[waterlogged=false] run setblock ~ ~ ~ minecraft:sculk_shrieker[can_summon=true]',
      'particle minecraft:shriek{delay:0} ~ ~0.1 ~ 0 0 0 0 1 force',
      'particle minecraft:shriek{delay:6} ~ ~0.1 ~ 0 0 0 0 1 force',
      'particle minecraft:shriek{delay:12} ~ ~0.1 ~ 0 0 0 0 1 force',
      'particle minecraft:sculk_soul ~ ~0.3 ~ 0.4 0.3 0.4 0.03 25 force',
      'playsound minecraft:block.sculk_shrieker.shriek hostile @a ~ ~ ~ 3 0.9',
      'playsound minecraft:entity.warden.emerge hostile @a ~ ~ ~ 3 1',
      'effect give @a[distance=..32,gamemode=!spectator] minecraft:darkness 15 0',
      '# El Warden sale del chillador: aparece bajo el suelo y sube (ver alma/subir)',
      `summon minecraft:warden ~ ~-3 ~ {NoAI:1b,NoGravity:1b,Invulnerable:1b,PersistenceRequired:1b,CustomNameVisible:1b,CustomName:${nombreSnbt},${ALMA_NBT},Tags:["vs_w_resurge","vs_w_nuevo"]}`,
      'scoreboard players set @e[type=minecraft:warden,tag=vs_w_nuevo] vs_w_t 0',
      'tag @e[type=minecraft:warden,tag=vs_w_nuevo] remove vs_w_nuevo',
      `tellraw @a[distance=..64] ${text(['', { text: '☠ ', color: 'dark_aqua' }, { text: 'El alma del Warden ha entrado en un chillador... ', color: 'gray' }, { text: '¡RESURRECCIÓN DEL WARDEN!', color: 'dark_aqua', bold: true }])}`,
      'kill @s',
    ),
    'data/vortexsafio/function/dias/alma/subir.mcfunction': lines(
      'scoreboard players add @s vs_w_t 1',
      'tp @s ~ ~0.1 ~',
      'particle minecraft:block{block_state:"minecraft:sculk"} ~ ~1.5 ~ 0.7 1.2 0.7 0 12',
      'particle minecraft:sculk_soul ~ ~1.5 ~ 0.6 1 0.6 0.01 2',
      `execute if score @s vs_w_t matches ${SUBIDA}.. run function vortexsafio:dias/alma/despertar`,
    ),
    'data/vortexsafio/function/dias/alma/despertar.mcfunction': lines(
      'tag @s remove vs_w_resurge',
      'data merge entity @s {NoAI:0b,NoGravity:0b,Invulnerable:0b}',
      'playsound minecraft:entity.warden.roar hostile @a ~ ~ ~ 3 0.8',
      '# Se despierta furioso con el jugador más cercano (un golpe suyo de mentira lo enfada)',
      'damage @s 0.01 minecraft:player_attack by @p[distance=..32,gamemode=!creative,gamemode=!spectator]',
    ),
    'data/vortexsafio/function/dias/alma/probar.mcfunction': lines(
      '# STAFF: Pone delante de ti un chillador muerto y un Warden con 1 de vida, para ver la resurrección al matarlo.',
      'setblock ^ ^ ^4 minecraft:sculk_shrieker[can_summon=false]',
      'summon minecraft:warden ^ ^ ^2 {Health:1.0f,NoAI:1b,PersistenceRequired:1b}',
    ),
  });
}

// --- Corazón de Vortex ---------------------------------------------------------------------------------
const CORAZON_MAX = 2; // los 2 corazones del día 10 (los del día 25 se recuperan con la Armadura del Vacío)
const corazonEntry = () => ({
  type: 'minecraft:item',
  name: 'minecraft:golden_apple',
  modifier: [{
    type: 'minecraft:set_components',
    components: {
      'minecraft:custom_data': { vortexsafio: { corazon: true } },
      'minecraft:custom_model_data': { strings: ['vortexsafio:corazon_vortex'] },
      'minecraft:item_name': { text: 'Corazón de Vortex', color: 'light_purple' },
      'minecraft:lore': [
        { text: 'Al comerlo: +1 corazón de vida máxima', color: 'gray', italic: false },
        { text: `para siempre (como mucho ${CORAZON_MAX}).`, color: 'gray', italic: false },
      ],
      'minecraft:rarity': 'epic',
      'minecraft:enchantment_glint_override': true,
    },
  }],
});
Object.assign(files, {
  'data/vortexsafio/loot_table/dias/corazon.json': json({ type: 'minecraft:command', pools: [{ rolls: 1, entries: [corazonEntry()] }] }),
  'data/vortexsafio/advancement/dias/corazon.json': json({
    criteria: {
      comido: {
        trigger: 'minecraft:consume_item',
        conditions: { item: { items: 'minecraft:golden_apple', predicates: { 'minecraft:custom_data': { vortexsafio: { corazon: true } } } } },
      },
    },
    rewards: { function: 'vortexsafio:dias/corazon/comer' },
  }),
  'data/vortexsafio/function/dias/corazon/comer.mcfunction': lines(
    'advancement revoke @s only vortexsafio:dias/corazon',
    `execute if score @s vs_d_corazon matches ${CORAZON_MAX}.. run return run tellraw @s ${text({ text: `Ya tienes los ${CORAZON_MAX} corazones de Vortex.`, color: 'gray' })}`,
    'scoreboard players add @s vs_d_corazon 1',
    'function vortexsafio:dias/corazon/aplicar',
    `tellraw @a ${text(['', { text: '❤ ', color: 'light_purple' }, { selector: '@s', color: 'light_purple' }, { text: ' se ha comido un Corazón de Vortex: +1 corazón de vida máxima.', color: 'gray' }])}`,
    'execute at @s run playsound minecraft:entity.player.levelup player @a ~ ~ ~ 1 0.8',
    'execute at @s run particle minecraft:heart ~ ~1.2 ~ 0.4 0.4 0.4 0 12',
  ),
  'data/vortexsafio/function/dias/corazon/aplicar.mcfunction': lines(
    'execute store result storage vortexsafio:dias corazon.v int 2 run scoreboard players get @s vs_d_corazon',
    'attribute @s minecraft:max_health modifier remove vortexsafio:dia_corazon_vortex',
    'function vortexsafio:dias/corazon/poner with storage vortexsafio:dias corazon',
  ),
  'data/vortexsafio/function/dias/corazon/poner.mcfunction': lines('$attribute @s minecraft:max_health modifier add vortexsafio:dia_corazon_vortex $(v) add_value'),
  'data/vortexsafio/function/dias/corazon/revisar.mcfunction': lines(
    '# Al morir y reaparecer el jugador es una entidad nueva: si le falta, se le vuelve a poner',
    `execute store success score #tiene ${S} run attribute @s minecraft:max_health modifier value get vortexsafio:dia_corazon_vortex`,
    `execute if score #tiene ${S} matches 0 run function vortexsafio:dias/corazon/aplicar`,
  ),
  'data/vortexsafio/loot_table/dias/armadura_vacio.json': json({ type: 'minecraft:command', pools: Object.keys(VACIO).map((id) => ({ rolls: 1, entries: [vacioEntry(id)] })) }),
  'data/vortexsafio/function/dias/dar/armadura.mcfunction': lines(
    `# STAFF: Te da la Armadura del Vacío entera (irrompible; con las 4 piezas puestas, ${VACIO_BONO} desde el día 25).`,
    'loot give @s loot vortexsafio:dias/armadura_vacio',
  ),
  'data/vortexsafio/function/dias/dar/corazon.mcfunction': lines(
    `# STAFF: Te da un Corazón de Vortex (al comerlo, +1 corazón de vida máxima para siempre, como mucho ${CORAZON_MAX}).`,
    'loot give @s loot vortexsafio:dias/corazon',
  ),
});

// --- Jefes -------------------------------------------------------------------------------------------
const habilidades = [];
for (const [id, j] of Object.entries(JEFES)) {
  const pools = [{ rolls: 1, entries: [{ type: 'minecraft:loot_table', value: `minecraft:entities/${j.base}` }] }];
  if (j.corazon) pools.push({ rolls: 1, condition: { type: 'minecraft:random_chance', chance: j.corazon }, entries: [corazonEntry()] });
  // La pieza: solo si lo mata un jugador, y con probabilidad VACIO_PIEZA
  if (j.pieza) {
    pools.push({
      rolls: 1,
      condition: { type: 'minecraft:all_of', terms: [{ type: 'minecraft:killed_by_player' }, { type: 'minecraft:random_chance', chance: VACIO_PIEZA / 100 }] },
      entries: [vacioEntry(j.pieza)],
    });
  }
  if (j.totem) pools.push({ rolls: 1, condition: { type: 'minecraft:random_chance', chance: j.totem }, entries: [{ type: 'minecraft:item', name: 'minecraft:totem_of_undying' }] });
  if (j.diamantes) {
    pools.push({
      rolls: 1,
      entries: [{ type: 'minecraft:item', name: 'minecraft:diamond', modifier: [{ type: 'minecraft:set_count', count: { type: 'minecraft:uniform', min: j.diamantes[0], max: j.diamantes[1] } }] }],
    });
  }
  files[`data/vortexsafio/loot_table/dias/jefes/${id}.json`] = json({ type: 'minecraft:entity', pools });
  files[`data/vortexsafio/function/dias/jefes/${id}/convertir.mcfunction`] = lines(
    'tag @s add vs_dia_jefe',
    `tag @s add vs_jefe_${id}`,
    `data modify entity @s CustomName set value ${JSON.stringify(j.nombre).replace(/"(\w+)":/g, '$1:')}`,
    j.visible ? 'data modify entity @s CustomNameVisible set value 1b' : null,
    `attribute @s minecraft:max_health base set ${j.vida}`,
    ...j.extra,
    'data modify entity @s Health set value 1024.0f',
    `data modify entity @s DeathLootTable set value "vortexsafio:dias/jefes/${id}"`,
  );
  files[`data/vortexsafio/function/dias/jefes/${id}/invocar.mcfunction`] = lines(
    `# STAFF: Hace aparecer un jefe «${j.nombre.text}» donde estás (para eventos de la serie).`,
    `summon minecraft:${j.base} ~ ~ ~ {Tags:["vs_dia_invocado"]}`,
    `execute as @n[type=minecraft:${j.base},tag=vs_dia_invocado] run function vortexsafio:dias/jefes/${id}/convertir`,
    'tag @e[tag=vs_dia_invocado] remove vs_dia_invocado',
  );
}
// Reina: cada 10 s, arañas de cueva (como mucho 6 cerca). Nigromante: cada 15 s, dos zombis (como mucho 6 cerca).
habilidades.push(
  `scoreboard players add #t_jefes ${S} 1`,
  `execute if score #t_jefes ${S} matches 30.. run scoreboard players set #t_jefes ${S} 0`,
  `scoreboard players operation #t10 ${S} = #t_jefes ${S}`,
  `scoreboard players set #c ${S} 10`,
  `scoreboard players operation #t10 ${S} %= #c ${S}`,
  `scoreboard players operation #t15 ${S} = #t_jefes ${S}`,
  `scoreboard players set #c ${S} 15`,
  `scoreboard players operation #t15 ${S} %= #c ${S}`,
  `execute if score #t10 ${S} matches 0 as @e[tag=vs_jefe_reina] at @s if entity @a[distance=..16,gamemode=!creative,gamemode=!spectator] run function vortexsafio:dias/jefes/reina/crias`,
  `execute if score #t15 ${S} matches 0 as @e[tag=vs_jefe_nigromante] at @s if entity @a[distance=..16,gamemode=!creative,gamemode=!spectator] run function vortexsafio:dias/jefes/nigromante/levantar`,
);
Object.assign(files, {
  'data/vortexsafio/function/dias/jefes/habilidades.mcfunction': lines(...habilidades),
  'data/vortexsafio/function/dias/jefes/reina/crias.mcfunction': lines(
    `execute store result score #n ${S} if entity @e[type=minecraft:cave_spider,distance=..12]`,
    `execute if score #n ${S} matches 6.. run return 0`,
    'summon minecraft:cave_spider ~1 ~ ~',
    'summon minecraft:cave_spider ~-1 ~ ~',
    'playsound minecraft:entity.spider.ambient hostile @a ~ ~ ~ 1 0.5',
  ),
  'data/vortexsafio/function/dias/jefes/nigromante/levantar.mcfunction': lines(
    `execute store result score #n ${S} if entity @e[type=minecraft:zombie,distance=..12]`,
    `execute if score #n ${S} matches 6.. run return 0`,
    'summon minecraft:zombie ~2 ~ ~',
    'summon minecraft:zombie ~-2 ~ ~',
    'particle minecraft:soul ~ ~1 ~ 1.5 0.5 1.5 0.02 30',
    'playsound minecraft:entity.evoker.prepare_summon hostile @a ~ ~ ~ 1 0.8',
  ),
});

for (const c of CAMBIOS) {
  if (c.objetivo) {
    files[`${dir(c)}/poner.mcfunction`] = lines(...c.poner, `tag @s add ${c.tag}`);
    files[`${dir(c)}/sacar.mcfunction`] = lines(...c.sacar, `tag @s remove ${c.tag}`);
  }
  if (c.cadaSegundo) files[`${dir(c)}/cada_segundo.mcfunction`] = lines(...c.cadaSegundo);
  if (c.inactivo) files[`${dir(c)}/inactivo.mcfunction`] = lines(...c.inactivo);
  for (const [name, body] of Object.entries(c.archivos || {})) files[`${dir(c)}/${name}.mcfunction`] = lines(...body);
  // Anuncio del día. La primera línea la lee tools/lib/comandos.js para la lista de server/COMANDOS.txt
  if (!c.oculto) files[`data/vortexsafio/function/dias/anuncio/${c.dia}.mcfunction`] = lines(
    `# DIA ${c.dia}: ${c.hito ? '★ ' : ''}${c.nombre}: ${c.texto}`,
    'title @a times 10 90 30',
    `title @a subtitle ${text({ text: c.nombre, color: c.hito ? 'dark_red' : 'red', bold: true })}`,
    `title @a title ${text({ text: `DÍA ${c.dia}`, color: c.hito ? 'dark_red' : 'gold', bold: true })}`,
    `tellraw @a ${text(['', { text: `☀ DÍA ${c.dia}`, color: 'gold', bold: true }, { text: ' · ', color: 'dark_gray' }, { text: c.nombre, color: c.hito ? 'dark_red' : 'red', bold: true }, { text: ` » ${c.texto}`, color: 'white' }])}`,
    c.hito
      ? forAll('playsound minecraft:entity.wither.spawn master @s ~ ~ ~ 0.7 0.8')
      : [forAll('playsound minecraft:block.bell.use master @s ~ ~ ~ 1 0.6'), forAll('playsound minecraft:entity.elder_guardian.curse master @s ~ ~ ~ 0.4 0.8')],
  );
}
files['data/vortexsafio/function/dias/anuncio/escala.mcfunction'] = lines(
  `# DIA ${ULTIMO + 1}+: CADA DÍA PEOR: ${ESCALA_TEXTO}`,
  'title @a times 10 90 30',
  `title @a subtitle ${text(['', { text: 'Monstruos +', color: 'dark_red', bold: true }, { ...score('#extra_pct', 'dark_red'), bold: true }, { text: ' %', color: 'dark_red', bold: true }])}`,
  `title @a title ${text(['', { text: 'DÍA ', color: 'dark_red', bold: true }, { ...score('#dia', 'dark_red'), bold: true }])}`,
  `tellraw @a ${text(['', { text: '☀ DÍA ', color: 'gold', bold: true }, { ...score('#dia', 'gold'), bold: true }, { text: ' · ', color: 'dark_gray' }, { text: 'CADA DÍA PEOR', color: 'dark_red', bold: true }, { text: ' » Los monstruos tienen ya un ', color: 'white' }, score('#extra_pct'), { text: ' % más de vida y de daño.', color: 'white' }])}`,
  forAll('playsound minecraft:entity.wither.spawn master @s ~ ~ ~ 0.7 0.6'),
);

fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
const zip = new AdmZip();
for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content, 'utf8'));
zip.writeZip(OUT_ZIP);
console.log(`✔ ${path.relative(ROOT, OUT_ZIP)} (${ULTIMO} días con un cambio cada uno y luego +${ESCALA} % por día; un día = ${SEGUNDOS_DIA / 3600} h de servidor abierto; tormenta ${TORMENTA_MIN} min × día; tótems fallan ${FALLO} %)`);

require('./lib/comandos').writeCommandsTxt();
console.log('✔ server/COMANDOS.txt: todos los comandos del staff');

// --- Pack de recursos: textura del Corazón de Vortex (corazón hardcore amarillo) ------------------------
{
  const { texturePng } = require('./lib/pixel-art');
  const PACK = path.join(ROOT, 'resourcepack', 'assets');
  const write = (rel, content) => {
    const target = path.join(PACK, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const CORAZON_PALETTE = {
    O: '#3d2600', // contorno
    W: '#ffffff', // brillo
    L: '#fff27a',
    Y: '#ffd21f', // amarillo
    D: '#d99a00', // sombra
    k: '#3d2600', // ojos del corazón hardcore
  };
  const CORAZON_TEXTURA = [
    '................',
    '...O........O...',
    '..OOOOO..OOOOO..',
    '.OWLYYYOOYYYYDO.',
    '.OWLYYYYYYYYYDO.',
    '.OLYYkYYYYkYYDO.',
    '.OYYYYkYYkYYYDO.',
    '.OYYYYYYYYYYDDO.',
    '..OYYYYYYYYYDO..',
    '...OYYYYYYYDO...',
    '....OYYYYYDO....',
    '.....OYYYDO.....',
    '......OYDO......',
    '.......OO.......',
    '................',
    '................',
  ];
  write('minecraft/items/golden_apple.json', json({
    model: {
      type: 'minecraft:select',
      property: 'minecraft:custom_model_data',
      index: 0,
      cases: [{ when: 'vortexsafio:corazon_vortex', model: { type: 'minecraft:model', model: 'vortexsafio:item/corazon_vortex' } }],
      fallback: { type: 'minecraft:model', model: 'minecraft:item/golden_apple' },
    },
  }));
  write('vortexsafio/models/item/corazon_vortex.json', json({ parent: 'minecraft:item/generated', textures: { layer0: 'vortexsafio:item/corazon_vortex' } }));
  write('vortexsafio/textures/item/corazon_vortex.png', texturePng(CORAZON_TEXTURA, CORAZON_PALETTE));
  console.log('✔ resourcepack: textura del Corazón de Vortex');
}

// --- Pack de recursos: Armadura del Vacío (diseño del usuario) -----------------------------------------
// Las texturas están en tools/assets/armadura-vacio/, sacadas de la imagen que hizo el usuario
// (referencias/): los iconos, texel a texel; la armadura puesta, a partir de la vista de frente del personaje
// (los lados y la espalda siguen sus colores). Solo cambia la Armadura del Vacío: la netherita normal sigue igual.
{
  const os = require('os');
  const PACK = path.join(ROOT, 'resourcepack', 'assets');
  const SRC = path.join(ROOT, 'tools', 'assets', 'armadura-vacio');
  const write = (rel, content) => {
    const target = path.join(PACK, rel);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, content);
  };
  const jarPath = [
    path.join(process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming'), '.vortexsafio', 'versions', '26.3', '26.3.jar'),
    path.join(ROOT, '.testgame', 'versions', '26.3', '26.3.jar'),
  ].find((p) => fs.existsSync(p));
  if (!jarPath) throw new Error('Falta el juego 26.3 (abre el launcher una vez): hace falta para conservar los modelos de la netherita');
  const jar = new AdmZip(jarPath);

  write('vortexsafio/textures/entity/equipment/humanoid/vacio.png', fs.readFileSync(path.join(SRC, 'humanoid.png')));
  write('vortexsafio/textures/entity/equipment/humanoid_leggings/vacio.png', fs.readFileSync(path.join(SRC, 'humanoid_leggings.png')));
  write('vortexsafio/equipment/vacio.json', json({
    layers: {
      humanoid: [{ texture: 'vortexsafio:vacio' }],
      humanoid_baby: [{ texture: 'vortexsafio:vacio' }],
      humanoid_leggings: [{ texture: 'vortexsafio:vacio' }],
    },
  }));
  // Yelmo 3D para la cabeza: caja de 16 (el juego la deja en 10 píxeles, como un casco) y dos antenas de sculk
  write('vortexsafio/textures/item/vacio_casco_3d.png', fs.readFileSync(path.join(SRC, 'casco_3d.png')));
  const T3 = '#t';
  const caras = (uv) => Object.fromEntries(['north', 'south', 'east', 'west', 'up', 'down'].map((d) => [d, { uv, texture: T3 }]));
  const antena = (lado) => {
    const x = (v) => (lado < 0 ? v : 16 - v);           // lado izquierdo (x pequeña) o derecho (reflejado)
    const caja = (x0, y0, z0, x1, y1, z1, uv, luz) => ({
      from: [Math.min(x(x0), x(x1)), y0, z0], to: [Math.max(x(x0), x(x1)), y1, z1],
      rotation: { angle: lado < 0 ? 22.5 : -22.5, axis: 'z', origin: [x(2), 16, 8] },
      ...(luz ? { light_emission: 15 } : {}),
      faces: caras(uv),
    });
    return [
      caja(1, 16, 7, 3, 22, 9, [8, 4, 10, 6]),               // tallo
      caja(0, 21, 6, 4, 24, 10, [12, 4, 14, 6], true),       // punta
      caja(-1.5, 22, 7.5, 5.5, 23, 8.5, [12, 4, 14, 6], true), // cruz de la punta
      caja(1.5, 22, 4.5, 2.5, 23, 11.5, [12, 4, 14, 6], true),
      caja(1.5, 23.5, 7.5, 2.5, 26.5, 8.5, [12, 4, 14, 6], true),
    ];
  };
  write('vortexsafio/models/item/vacio_casco_3d.json', json({
    textures: { t: 'vortexsafio:item/vacio_casco_3d', particle: 'vortexsafio:item/vacio_casco_3d' },
    elements: [
      {
        from: [0, 0, 0], to: [16, 16, 16],
        faces: {
          north: { uv: [0, 0, 4, 4], texture: T3 }, south: { uv: [4, 0, 8, 4], texture: T3 },
          east: { uv: [8, 0, 12, 4], texture: T3 }, west: { uv: [12, 0, 16, 4], texture: T3 },
          up: { uv: [0, 4, 4, 8], texture: T3 }, down: { uv: [4, 4, 8, 8], texture: T3 },
        },
      },
      ...antena(-1), ...antena(1),
    ],
  }));
  const ICONOS = { casco: 'netherite_helmet', peto: 'netherite_chestplate', grebas: 'netherite_leggings', botas: 'netherite_boots' };
  for (const [id, item] of Object.entries(ICONOS)) {
    write(`vortexsafio/textures/item/vacio_${id}.png`, fs.readFileSync(path.join(SRC, `${id}.png`)));
    write(`vortexsafio/models/item/vacio_${id}.json`, json({ parent: 'minecraft:item/generated', textures: { layer0: `vortexsafio:item/vacio_${id}` } }));
    // La netherita normal sigue igual (con sus adornos): solo se añade el caso de la Armadura del Vacío
    const original = JSON.parse(jar.getEntry(`assets/minecraft/items/${item}.json`).getData().toString('utf8'));
    write(`minecraft/items/${item}.json`, json({
      ...original,
      model: {
        type: 'minecraft:select',
        property: 'minecraft:custom_model_data',
        index: 0,
        cases: [{
          when: 'vortexsafio:vacio',
          // En la cabeza, el yelmo 3D; en la mano y en el inventario, el icono del usuario
          model: id === 'casco'
            ? { type: 'minecraft:select', property: 'minecraft:display_context', cases: [{ when: 'head', model: { type: 'minecraft:model', model: 'vortexsafio:item/vacio_casco_3d' } }], fallback: { type: 'minecraft:model', model: `vortexsafio:item/vacio_${id}` } }
            : { type: 'minecraft:model', model: `vortexsafio:item/vacio_${id}` },
        }],
        fallback: original.model,
      },
    }));
  }
  console.log('✔ resourcepack: Armadura del Vacío (diseño del usuario: iconos y armadura puesta)');
}
