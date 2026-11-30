'use strict';
/*
 * Tótems especiales de VortexSafio. Genera:
 *   server/vortexsafio-totems.zip   datapack para el SERVIDOR (vanilla, Paper, Spigot, Fabric...):
 *                                   cópialo en <servidor>/world/datapacks/ y REINICIA el servidor
 *                                   (/reload no basta: los encantamientos solo se cargan al arrancar)
 *   resourcepack/...                la textura y el modelo de cada tótem (el launcher pone el pack solo)
 *
 * Todos funcionan como un tótem de la inmortalidad (te salvan al morir, con sus mismos efectos) y además:
 *   creeper   explotas como un creeper: daña a los de alrededor, no a ti, y no rompe nada
 *   enderman  te teletransporta lejos (hasta 32 bloques, como un enderman)
 *   blaze     prende fuego a todo lo que tengas cerca
 *   phantom   te lanza al aire y bajas planeando (caída lenta)
 *   wither    quien te estaba matando recibe Wither y le sale una rosa del Wither a los pies.
 *             Lo suelta el Wither al morir con un 0,5 % de probabilidad.
 *
 * Para dar un tótem (administrador):
 *   /execute as NombreJugador run function vortexsafio:totems/dar/creeper
 *   /loot give NombreJugador loot vortexsafio:totems/creeper
 * Uso: npm run totems
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { texturePng } = require('./lib/pixel-art'); // paleta del tótem de la inmortalidad

const ROOT = path.join(__dirname, '..');
const DATA_FORMAT = 121; // Minecraft 26.3 (version.json → pack_version.data_major)
const OUT_ZIP = path.join(ROOT, 'server', 'vortexsafio-totems.zip');
const PACK = path.join(ROOT, 'resourcepack', 'assets');

// Lo que hace el tótem normal al saltar (DeathProtection.TOTEM_OF_UNDYING en 26.3)
const VANILLA_DEATH_EFFECTS = [
  { type: 'minecraft:clear_all_effects' },
  {
    type: 'minecraft:apply_effects',
    effects: [
      { id: 'minecraft:regeneration', amplifier: 1, duration: 900 },
      { id: 'minecraft:absorption', amplifier: 1, duration: 100 },
      { id: 'minecraft:fire_resistance', amplifier: 0, duration: 800 },
    ],
  },
];

const TOTEMS = {
  creeper: {
    name: 'Tótem Creeper',
    color: 'green',
    lore: ['Te salva de la muerte y explotas como un creeper.', 'Daña a los demás, no a ti, y no rompe bloques.'],
    texture: [
      '....oooooooo....',
      '...oWPPPPPPLO...',
      '...OLggPLggMO...',
      '...OLgGLMgGDO...',
      '...OLMLOOMMDO...',
      '...OMLOOOOMDO...',
      '...OMMOOOODDO...',
      '...OMDODDODDO...',
      '....OOOOOOOO....',
      '.....OPLLMO.....',
      '.....OLLMDO.....',
      '.....OLMMDO.....',
      '....oOMMDDOo....',
      '...oLMOOOOMDo...',
      '...OMDO..OMDO...',
      '...OOOO..OOOO...',
    ],
  },
  enderman: {
    name: 'Tótem Enderman',
    color: 'light_purple',
    lore: ['Te salva de la muerte y te teletransporta', 'lejos, como un enderman (hasta 32 bloques).'],
    // Solo efectos del propio tótem: no necesita nada del datapack para funcionar
    deathEffects: [
      ...VANILLA_DEATH_EFFECTS,
      { type: 'minecraft:teleport_randomly', diameter: 64 },
      { type: 'minecraft:play_sound', sound: 'minecraft:entity.enderman.teleport' },
    ],
    texture: [
      '....oooooooo....',
      '....OWPPPPLO....',
      '....OLLPLLMO....',
      '....OqQLMqQO....',
      '....OLMMMMDO....',
      '.....OOOOOO.....',
      '..oooOPLLMOooo..',
      '..OLOOLLMMOODO..',
      '..OLO.OLMDO.ODO.',
      '..OLO.OLMDO.ODO.',
      '..OMO.OOOOO.ODO.',
      '..OMO.OLOMO.ODO.',
      '..OOO.OLOMO.OOO.',
      '......OLOMO.....',
      '......OMODO.....',
      '......OOOOO.....',
    ],
  },
  blaze: {
    name: 'Tótem Blaze',
    color: 'gold',
    lore: ['Te salva de la muerte y prende fuego', 'a todo lo que tengas cerca (6 bloques).'],
    texture: [
      'ooo..........ooo',
      'OLO.oooooooo.ODO',
      'OLO.OWPPPPLO.ODO',
      'OLO.OLLPLLMO.ODO',
      'OMO.OkfLMkfO.ODO',
      'OOO.OLMMMMDO.OOO',
      '....OMLMMMDO....',
      '.ooo.OOOOOO.ooo.',
      '.OLO........ODO.',
      '.OLO.ooo.oo.ODO.',
      '.OMO.OLO.OD.ODO.',
      '.OOO.OLO.OD.OOO.',
      '.....OLO.OD.....',
      '.....OMO.OD.....',
      '.....OOO.OO.....',
      '................',
    ],
  },
  phantom: {
    name: 'Tótem Phantom',
    color: 'aqua',
    lore: ['Te salva de la muerte y te lanza al aire;', 'después bajas planeando, sin daño de caída.'],
    deathEffects: [
      VANILLA_DEATH_EFFECTS[0],
      {
        type: 'minecraft:apply_effects',
        effects: [
          ...VANILLA_DEATH_EFFECTS[1].effects,
          { id: 'minecraft:levitation', amplifier: 9, duration: 30 }, // unos 10 bloques hacia arriba
          { id: 'minecraft:slow_falling', amplifier: 0, duration: 260 },
        ],
      },
      { type: 'minecraft:play_sound', sound: 'minecraft:entity.phantom.swoop' },
    ],
    texture: [
      '................',
      '......oooo......',
      '.....OWPPLO.....',
      '.....OggGGO.....',
      '..o..OLMMDO..o..',
      '.oLo.OLMMDO.oDo.',
      'oLLLooLMMDooDDDo',
      'OPLLLLLMMDDDDDMO',
      '.OOMMMLMMDMMMOO.',
      '...OOOOLMDOOOO..',
      '......OLMO......',
      '......OLDO......',
      '.......OO.......',
      '......OLDO......',
      '......OOOO......',
      '................',
    ],
  },
  wither: {
    name: 'Tótem Wither',
    color: 'gray',
    lore: ['Te salva de la muerte. Quien te estaba matando', 'se marchita y le sale una rosa del Wither a los pies.'],
    witherDropChance: 0.005,
    texture: [
      '................',
      '.....oooooo.....',
      '....oWPPPPLo....',
      'oooo.OLPLMO.oooo',
      'OWPLOOskLskOOLMD',
      'OkkLOMkkMkkOMkkO',
      'OLMDOOMOOMDOODDO',
      'OOOO.OMMMDO.OOOO',
      '.oooooOOOOooooo.',
      '.OLLLMMLMMMMDDO.',
      '.OOOOOLMDOOOOOO.',
      '.....OLLMDO.....',
      '.....OOOOOO.....',
      '.....OLMMDO.....',
      '......OOOO......',
      '.......OO.......',
    ],
  },
};

// Lo que una explosión o el fuego de un tótem no debe romper ni quemar (se vuelve invulnerable unos ticks)
const PROTECTED = [
  'minecraft:item', 'minecraft:experience_orb', 'minecraft:armor_stand', 'minecraft:item_frame', 'minecraft:glow_item_frame',
  'minecraft:painting', 'minecraft:leash_knot', 'minecraft:end_crystal', '#minecraft:boat',
  'minecraft:oak_chest_boat', 'minecraft:spruce_chest_boat', 'minecraft:birch_chest_boat', 'minecraft:jungle_chest_boat',
  'minecraft:acacia_chest_boat', 'minecraft:cherry_chest_boat', 'minecraft:dark_oak_chest_boat', 'minecraft:pale_oak_chest_boat',
  'minecraft:mangrove_chest_boat', 'minecraft:poplar_chest_boat', 'minecraft:bamboo_chest_raft',
  'minecraft:minecart', 'minecraft:chest_minecart', 'minecraft:furnace_minecart', 'minecraft:hopper_minecart',
  'minecraft:tnt_minecart', 'minecraft:spawner_minecart', 'minecraft:command_block_minecart',
];

const json = (value) => `${JSON.stringify(value, null, 2)}\n`;
const lines = (...list) => `${list.join('\n')}\n`;

/** Componentes del objeto de cada tótem (JSON de las tablas de botín). */
function totemComponents(id, totem) {
  const components = {
    'minecraft:custom_data': { vortexsafio: { totem: id } },
    'minecraft:custom_model_data': { strings: [`vortexsafio:${id}`] },
    'minecraft:item_name': { text: totem.name, color: totem.color },
    'minecraft:lore': totem.lore.map((text) => ({ text, color: 'gray', italic: false })),
  };
  if (totem.deathEffects) components['minecraft:death_protection'] = { death_effects: totem.deathEffects };
  return components;
}

// 26.x: las funciones de botín van en "modifier" y se identifican con "type" (antes "functions"/"function")
const totemEntry = (id, totem) => ({
  type: 'minecraft:item',
  name: 'minecraft:totem_of_undying',
  modifier: [{ type: 'minecraft:set_components', components: totemComponents(id, totem) }],
});

const totemTrigger = (id) => ({
  criteria: {
    usado: {
      trigger: 'minecraft:used_totem',
      conditions: { item: { items: 'minecraft:totem_of_undying', predicates: { 'minecraft:custom_data': { vortexsafio: { totem: id } } } } },
    },
  },
  rewards: { function: `vortexsafio:totems/${id}/activar` },
});

const DETONATOR_MATCH = 'minecraft:stick[minecraft:custom_data~{vortexsafio:{detonador:true}}]';
const detonatorItem = (id) =>
  'minecraft:stick[' +
  'minecraft:custom_data={vortexsafio:{detonador:true}},' +
  `minecraft:enchantments={"vortexsafio:detonador_${id}":1,"minecraft:vanishing_curse":1},` +
  'minecraft:enchantment_glint_override=false,' +
  'minecraft:item_model="minecraft:air",' +
  'minecraft:tooltip_display={hide_tooltip:true}]';

// --- Datapack -------------------------------------------------------------------------------------

const files = {
  'pack.mcmeta': json({
    pack: {
      description: [{ text: 'VortexSafio · ', color: 'gold' }, { text: 'tótems especiales', color: 'green' }],
      min_format: [DATA_FORMAT, 0],
      max_format: DATA_FORMAT,
    },
  }),
  'data/vortexsafio/tags/entity_type/totem_no_rompe.json': json({ values: PROTECTED.map((id) => ({ id, required: false })) }),
  // /function #vortexsafio:info → qué datapacks del evento hay cargados (cada uno añade su línea)
  'data/vortexsafio/tags/function/info.json': json({ values: ['vortexsafio:info/totems'] }),
  'data/vortexsafio/function/info/totems.mcfunction': lines(
    `tellraw @s ${JSON.stringify(['', { text: '✔ ', color: 'green' }, { text: 'VortexSafio · tótems especiales', color: 'gold' }, { text: ` (generado el ${new Date().toISOString().slice(0, 10)})`, color: 'gray' }])}`,
  ),
  'data/vortexsafio/function/totems/proteger.mcfunction': lines(
    '# Invulnerable mientras dura la explosión (lo deshace totems/limpiar)',
    'data merge entity @s {Invulnerable:1b}',
    'tag @s add vs_totem_protegido',
  ),
  'data/vortexsafio/function/totems/limpiar.mcfunction': lines(
    '# Unos ticks después de cada tótem creeper: ningún detonador se queda en un inventario y lo protegido vuelve a la normalidad',
    `clear @a ${DETONATOR_MATCH}`,
    'execute as @e[tag=vs_totem_protegido] run data merge entity @s {Invulnerable:0b}',
    'tag @e[tag=vs_totem_protegido] remove vs_totem_protegido',
  ),
};

for (const [id, totem] of Object.entries(TOTEMS)) {
  files[`data/vortexsafio/loot_table/totems/${id}.json`] = json({
    type: 'minecraft:command',
    pools: [{ rolls: 1, entries: [totemEntry(id, totem)] }],
  });
  files[`data/vortexsafio/function/totems/dar/${id}.mcfunction`] = lines(
    `# STAFF: Te da un ${totem.name}. ${totem.lore.join(' ')}`,
    `# Da un ${totem.name} a quien ejecuta la función:`,
    `#   /execute as NombreJugador run function vortexsafio:totems/dar/${id}`,
    `loot give @s loot vortexsafio:totems/${id}`,
  );
}

// Tótem creeper: explosión de creeper con el jugador como origen
files['data/vortexsafio/advancement/totems/creeper.json'] = json(totemTrigger('creeper'));
files['data/vortexsafio/function/totems/creeper/activar.mcfunction'] = lines(
  '# Acaba de saltar un tótem creeper (la mano que lo sostenía ha quedado vacía).',
  'advancement revoke @s only vortexsafio:totems/creeper',
  '# Que la explosión no destruya objetos del suelo, soportes, marcos, barcas, vagonetas ni cristales del End',
  'execute as @e[type=#vortexsafio:totem_no_rompe,distance=..10,nbt=!{Invulnerable:1b}] run function vortexsafio:totems/proteger',
  '# El detonador se pone en el tick siguiente: si se tocara ahora el inventario, la animación del tótem',
  '# saldría con la textura normal (el juego busca el tótem en la mano del jugador al mostrarla).',
  'tag @s add vs_totem_creeper',
  'schedule function vortexsafio:totems/creeper/armar 1t replace',
  'schedule function vortexsafio:totems/limpiar 4t replace',
);
files['data/vortexsafio/function/totems/creeper/armar.mcfunction'] = lines(
  'execute as @a[tag=vs_totem_creeper] run function vortexsafio:totems/creeper/poner_detonador',
  'tag @a remove vs_totem_creeper',
);
files['data/vortexsafio/function/totems/creeper/poner_detonador.mcfunction'] = lines(
  '# El detonador va a la mano libre y explota en el siguiente tick del jugador (el juego no daña al origen de una explosión)',
  `execute unless items entity @s weapon.mainhand * run item replace entity @s weapon.mainhand with ${detonatorItem('creeper')}`,
  `execute unless items entity @s weapon.mainhand ${DETONATOR_MATCH} unless items entity @s weapon.offhand * run item replace entity @s weapon.offhand with ${detonatorItem('creeper')}`,
);
files['data/vortexsafio/function/totems/creeper/detonado.mcfunction'] = lines(
  '# Lo ejecuta el encantamiento del detonador justo después de la explosión',
  `clear @s ${DETONATOR_MATCH}`,
);
files['data/vortexsafio/enchantment/detonador_creeper.json'] = json({
  description: { text: 'Detonador creeper' },
  supported_items: 'minecraft:stick',
  weight: 1,
  max_level: 1,
  min_cost: { base: 0, per_level_above_first: 0 },
  max_cost: { base: 0, per_level_above_first: 0 },
  anvil_cost: 0,
  slots: ['hand'],
  effects: {
    'minecraft:tick': [
      {
        effect: {
          type: 'minecraft:all_of',
          effects: [
            {
              // La explosión de un creeper normal: radio 3, mismo daño y empuje, pero sin romper bloques
              type: 'minecraft:explode',
              attribute_to_user: true, // el jugador es el origen: no le afecta y las muertes se le atribuyen
              damage_type: 'minecraft:player_explosion',
              radius: 3,
              block_interaction: 'none',
              small_particle: { type: 'minecraft:explosion_emitter' }, // sin romper bloques el juego usa la "pequeña"
              large_particle: { type: 'minecraft:explosion_emitter' },
              sound: 'minecraft:entity.generic.explode',
            },
            { type: 'minecraft:run_function', function: 'vortexsafio:totems/creeper/detonado' },
          ],
        },
      },
    ],
  },
});

// Tótem blaze: un tick de fuego a los pies de cada ser vivo cercano (así arden igual jugadores y mobs),
// que se quita dos ticks después para que no se propague
files['data/vortexsafio/advancement/totems/blaze.json'] = json(totemTrigger('blaze'));
files['data/vortexsafio/function/totems/blaze/activar.mcfunction'] = lines(
  'advancement revoke @s only vortexsafio:totems/blaze',
  'tag @s add vs_totem_usuario',
  'particle minecraft:flame ~ ~1 ~ 2.5 0.6 2.5 0.08 260 force',
  'particle minecraft:lava ~ ~1 ~ 2 0.4 2 0 30 force',
  'playsound minecraft:entity.blaze.shoot player @a ~ ~ ~ 1.5 0.8',
  'playsound minecraft:item.firecharge.use player @a ~ ~ ~ 1.2 0.7',
  '# Solo seres vivos (tienen Health), sin quien lo lleva ni lo protegido (soportes de armadura...)',
  'execute as @e[distance=..6,tag=!vs_totem_usuario,type=!#vortexsafio:totem_no_rompe] if data entity @s Health at @s run function vortexsafio:totems/blaze/quemar',
  'tag @s remove vs_totem_usuario',
  'schedule function vortexsafio:totems/blaze/apagar 2t replace',
);
files['data/vortexsafio/function/totems/blaze/quemar.mcfunction'] = lines(
  '# Fuego en el hueco donde está (los pies o, si no hay sitio, a media altura); nunca se sustituye un bloque',
  'execute if block ~ ~ ~ #minecraft:air run return run function vortexsafio:totems/blaze/fuego',
  'execute positioned ~ ~1 ~ if block ~ ~ ~ #minecraft:air run function vortexsafio:totems/blaze/fuego',
);
files['data/vortexsafio/function/totems/blaze/fuego.mcfunction'] = lines(
  'summon minecraft:marker ~ ~ ~ {Tags:["vs_totem_fuego"]}',
  'setblock ~ ~ ~ minecraft:fire',
);
files['data/vortexsafio/function/totems/blaze/apagar.mcfunction'] = lines(
  'execute at @e[type=minecraft:marker,tag=vs_totem_fuego] if block ~ ~ ~ #minecraft:fire run setblock ~ ~ ~ minecraft:air',
  'kill @e[type=minecraft:marker,tag=vs_totem_fuego]',
);

// Tótem wither: quien te estaba matando (el último que te hizo daño) se marchita
files['data/vortexsafio/advancement/totems/wither.json'] = json(totemTrigger('wither'));
files['data/vortexsafio/function/totems/wither/activar.mcfunction'] = lines(
  'advancement revoke @s only vortexsafio:totems/wither',
  'tag @s add vs_totem_usuario',
  'playsound minecraft:entity.wither.spawn player @a ~ ~ ~ 0.6 1.6',
  'execute on attacker unless entity @s[tag=vs_totem_usuario] at @s run function vortexsafio:totems/wither/maldecir',
  'tag @s remove vs_totem_usuario',
);
files['data/vortexsafio/function/totems/wither/maldecir.mcfunction'] = lines(
  'effect give @s minecraft:wither 10 1',
  'execute if block ~ ~ ~ #minecraft:air run setblock ~ ~ ~ minecraft:wither_rose',
  'particle minecraft:smoke ~ ~1 ~ 0.4 0.8 0.4 0.02 50 force',
  'particle minecraft:soul ~ ~0.5 ~ 0.4 0.4 0.4 0.02 15 force',
  'playsound minecraft:entity.wither.shoot hostile @a ~ ~ ~ 1 0.8',
);
// El Wither no tiene botín propio en 26.3 (su estrella del Nether la da el juego aparte): esta tabla solo añade el tótem
files['data/minecraft/loot_table/entities/wither.json'] = json({
  type: 'minecraft:entity',
  pools: [
    {
      rolls: 1,
      condition: { type: 'minecraft:random_chance', chance: TOTEMS.wither.witherDropChance },
      entries: [totemEntry('wither', TOTEMS.wither)],
    },
  ],
  random_sequence: 'minecraft:entities/wither',
});

fs.mkdirSync(path.dirname(OUT_ZIP), { recursive: true });
const zip = new AdmZip();
for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content, 'utf8'));
zip.writeZip(OUT_ZIP);
console.log(`✔ ${path.relative(ROOT, OUT_ZIP)} (${Object.keys(TOTEMS).length} tótems: ${Object.keys(TOTEMS).join(', ')})`);

// --- Pack de recursos ------------------------------------------------------------------------------

const write = (rel, content) => {
  const target = path.join(PACK, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
};

// El tótem normal sigue igual; los especiales se distinguen por custom_model_data. Quien no tenga el pack
// ve un tótem normal (con su nombre), así que nunca sale una textura rota.
write('minecraft/items/totem_of_undying.json', json({
  model: {
    type: 'minecraft:select',
    property: 'minecraft:custom_model_data',
    index: 0,
    cases: Object.keys(TOTEMS).map((id) => ({
      when: `vortexsafio:${id}`,
      model: { type: 'minecraft:model', model: `vortexsafio:item/totem_${id}` },
    })),
    fallback: { type: 'minecraft:model', model: 'minecraft:item/totem_of_undying' },
  },
}));
for (const [id, totem] of Object.entries(TOTEMS)) {
  write(`vortexsafio/models/item/totem_${id}.json`, json({ parent: 'minecraft:item/generated', textures: { layer0: `vortexsafio:item/totem_${id}` } }));
  write(`vortexsafio/textures/item/totem_${id}.png`, texturePng(totem.texture));
}
console.log(`✔ resourcepack: modelos y texturas de ${Object.keys(TOTEMS).map((id) => `totem_${id}`).join(', ')}`);

// Lista de comandos del staff para tenerla a mano (lee los tres datapacks)
require('./lib/comandos').writeCommandsTxt();
console.log('✔ server/COMANDOS.txt: todos los comandos del staff');
