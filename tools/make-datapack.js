'use strict';
/*
 * Genera el datapack de vidas para el SERVIDOR del evento (funciona en vanilla, Paper, Spigot, Fabric...):
 *   server/vortexsafio-vidas.zip   → cópialo en <servidor>/world/datapacks/ y reinicia el servidor
 * y las texturas de la cuchara y el tenedor de resurrección en resourcepack/ (el launcher pone el pack solo).
 *
 * Qué hace:
 *  - Cada jugador empieza con las vidas de effects.death.lives (launcher.config.json, por defecto 5).
 *  - Cada muerte resta una vida.
 *  - Sin vidas: pasa a espectador y, unos segundos después (lo que dura la animación de muerte),
 *    se le expulsa del servidor. Si vuelve a entrar sin vidas, se le vuelve a expulsar.
 *    (effects.death.onNoLives: "kick" (por defecto) o "spectator" para dejarlo solo en espectador.)
 *  - Las vidas se ven junto a cada nombre en la lista de jugadores (Tab). El mod del launcher las lee
 *    de ahí para la animación de muerte ("TE QUEDAN 5 → 4 VIDAS").
 *  - Cuchara y tenedor de resurrección: clic derecho → menú con los eliminados → el elegido vuelve junto a
 *    quien lo revive con 1 vida (cuchara) o 2 (tenedor). Si estaba desconectado, aparece ahí al volver a entrar.
 *
 * El comando /kick necesita nivel de administrador: en server.properties hay que poner
 * function-permission-level=3 (o 4). Si no, la expulsión no se carga (el resto sigue funcionando
 * y el jugador sin vidas se queda en espectador).
 * Uso: npm run datapack
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { texturePng } = require('./lib/pixel-art');

const ROOT = path.join(__dirname, '..');
const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
const death = (cfg.effects && cfg.effects.death) || {};
const event = cfg.event || {};
const LIVES = Math.max(1, Math.min(100, Math.round(Number(death.lives) || 5)));
const OBJECTIVE = /^[A-Za-z0-9_.+-]{1,16}$/.test(death.livesObjective || '') ? death.livesObjective : 'vidas';
const KICK = death.onNoLives !== 'spectator';
// Margen para que el eliminado vea su animación entera antes de que lo expulsen
const DURATION = Math.max(3.5, Math.min(15, Number(death.durationSeconds) || 6.5));
const KICK_DELAY_TICKS = Math.round((DURATION + 0.5) * 20);
const EVENT_NAME = `${event.name || 'VortexSafio'} ${event.edition || ''}`.trim();
const KICK_MESSAGE = `Te has quedado sin vidas. ¡Gracias por jugar ${EVENT_NAME}!`.replace(/[\r\n]/g, ' ');
const DATA_FORMAT = 121; // Minecraft 26.3 (version.json → pack_version.data_major)
const OUT_DIR = path.join(ROOT, 'server');
const OUT_ZIP = path.join(OUT_DIR, 'vortexsafio-vidas.zip');
const PACK = path.join(ROOT, 'resourcepack', 'assets');

const lines = (...list) => `${list.filter((l) => l !== null).join('\n')}\n`;
const json = (value) => `${JSON.stringify(value, null, 2)}\n`;

// --- Cuchara y tenedor de resurrección ------------------------------------------------------------

const TOOLS = {
  cuchara: {
    name: 'Cuchara de resurrección',
    un: 'una', el: 'la', // artículos para los textos
    lives: 1,
    lore: ['Clic derecho: elige a un jugador eliminado', 'y vuelve a tu lado con 1 vida.'],
    texture: [
      '...........ooo..',
      '..........oWPLO.',
      '.........oWPLLMO',
      '.........OPLLMMO',
      '.........OLLMMDO',
      '..........OMMDO.',
      '.........OMOOO..',
      '........OMO.....',
      '.......OLO......',
      '......OLO.......',
      '.....OLO........',
      '....OMO.........',
      '...OgO..........',
      '..OgGO..........',
      '..OGO...........',
      '...O............',
    ],
  },
  tenedor: {
    name: 'Tenedor de resurrección',
    un: 'un', el: 'el',
    lives: 2,
    lore: ['Clic derecho: elige a un jugador eliminado', 'y vuelve a tu lado con 2 vidas.'],
    texture: [
      '................',
      '.......o..o..o..',
      '......oLooLooLo.',
      '......OLOOLOOLO.',
      '......OLOOLOOLO.',
      '......OMOOMOOMO.',
      '......OMMMMMMMO.',
      '.......OMMMMDO..',
      '........OOLOO...',
      '........OLO.....',
      '.......OLO......',
      '......OMO.......',
      '.....OMO........',
      '....OgO.........',
      '...OgGO.........',
      '...OOO..........',
    ],
  },
};

const livesText = (n) => `${n} ${n === 1 ? 'vida' : 'vidas'}`;
const toolMatch = (id) => `minecraft:carrot_on_a_stick[minecraft:custom_data~{vortexsafio:{resurreccion:"${id}"}}]`;
// 26.x: las funciones de botín van en "modifier" y se identifican con "type"
const toolEntry = (id, tool) => ({
  type: 'minecraft:item',
  name: 'minecraft:carrot_on_a_stick',
  modifier: [
    {
      type: 'minecraft:set_components',
      components: {
        'minecraft:custom_data': { vortexsafio: { resurreccion: id } },
        'minecraft:custom_model_data': { strings: [`vortexsafio:${id}`] },
        'minecraft:item_name': { text: tool.name, color: 'gold' },
        'minecraft:lore': tool.lore.map((text) => ({ text, color: 'gray', italic: false })),
        'minecraft:unbreakable': {},
        'minecraft:tooltip_display': { hidden_components: ['minecraft:unbreakable'] },
      },
    },
  ],
});

// --- Datapack --------------------------------------------------------------------------------------

const files = {
  'pack.mcmeta': json({
    pack: {
      description: [
        { text: 'VortexSafio · ', color: 'gold' },
        { text: `${LIVES} vidas por jugador${KICK ? ' · sin vidas: expulsado' : ''} · resurrección`, color: 'red' },
      ],
      min_format: [DATA_FORMAT, 0],
      max_format: DATA_FORMAT,
    },
  }),
  'data/minecraft/tags/function/load.json': json({ values: ['vortexsafio:load'] }),
  'data/minecraft/tags/function/tick.json': json({ values: ['vortexsafio:tick'] }),
  'data/vortexsafio/function/load.mcfunction': lines(
    '# VortexSafio · vidas. Cada jugador empieza con #inicial vidas y pierde una al morir.',
    `scoreboard objectives add ${OBJECTIVE} dummy {"text":"Vidas","color":"red"}`,
    'scoreboard objectives add vs_muertes deathCount',
    'scoreboard objectives add vs_config dummy',
    KICK ? 'scoreboard objectives add vs_expulsar dummy' : null,
    '# Resurrección: número de cada jugador, clic derecho con la cuchara/tenedor y elección en el menú',
    'scoreboard objectives add vs_id dummy',
    'scoreboard objectives add vs_usar_cos minecraft.used:minecraft.carrot_on_a_stick',
    'scoreboard objectives add vs_revivir trigger',
    'scoreboard objectives add vs_revivir_vidas dummy',
    '# Vidas iniciales (solo la primera vez; luego se cambian con /scoreboard players set #inicial vs_config N)',
    `execute unless score #inicial vs_config matches 1.. run scoreboard players set #inicial vs_config ${LIVES}`,
    '# Las vidas se ven en la lista de jugadores (Tab); así además llegan al mod de los jugadores.',
    `scoreboard objectives setdisplay list ${OBJECTIVE}`,
  ),
  'data/vortexsafio/function/tick.mcfunction': lines(
    '# Jugadores nuevos: empiezan con las vidas iniciales',
    `execute as @a unless score @s ${OBJECTIVE} matches -2147483648.. run scoreboard players operation @s ${OBJECTIVE} = #inicial vs_config`,
    '# Cada muerte resta una vida',
    'execute as @a[scores={vs_muertes=1..}] run function vortexsafio:perder_vida',
    KICK ? '# Sin vidas: cuenta atrás (para que vea su animación) y fuera del servidor; si vuelve a entrar, fuera otra vez' : null,
    KICK ? 'scoreboard players remove @a[scores={vs_expulsar=1..}] vs_expulsar 1' : null,
    KICK ? `execute as @a[scores={${OBJECTIVE}=..0}] unless score @s vs_expulsar matches 1.. run function #vortexsafio:expulsar` : null,
    '# Cuchara y tenedor de resurrección: clic derecho y elección en el menú',
    'execute as @a[scores={vs_usar_cos=1..}] run function vortexsafio:resurreccion/usado',
    'execute as @a[scores={vs_revivir=1..}] run function vortexsafio:resurreccion/elegido',
    '# Revividos (o con vidas devueltas por el staff) en cuanto estén vivos: al reaparecer o al volver a entrar',
    `execute as @a[tag=vs_eliminado,scores={${OBJECTIVE}=1..}] unless data entity @s {Health:0.0f} run function vortexsafio:resurreccion/volver`,
  ),
  'data/vortexsafio/function/perder_vida.mcfunction': lines(
    `scoreboard players operation @s ${OBJECTIVE} -= @s vs_muertes`,
    'scoreboard players set @s vs_muertes 0',
    `execute if score @s ${OBJECTIVE} matches ..0 run function vortexsafio:eliminado`,
  ),
  'data/vortexsafio/function/eliminado.mcfunction': lines(
    KICK ? '# Sin vidas: espectador ya mismo y expulsión cuando termine su animación' : '# Sin vidas: queda eliminado y pasa a espectador',
    `scoreboard players set @s ${OBJECTIVE} 0`,
    'gamemode spectator @s',
    KICK ? `scoreboard players set @s vs_expulsar ${KICK_DELAY_TICKS}` : null,
    '# Entra en la lista de eliminados (la cuchara y el tenedor pueden revivirlo)',
    'tag @s add vs_eliminado',
    'function vortexsafio:resurreccion/registrar',
  ),

  // --- Resurrección: lista de eliminados -------------------------------------------------------------
  'data/vortexsafio/function/resurreccion/registrar.mcfunction': lines(
    '# Número propio (sirve para encontrarlo aunque esté desconectado) y nombre (sale de una cabeza de jugador)',
    'execute unless score @s vs_id matches 1.. run scoreboard players add #siguiente vs_id 1',
    'execute unless score @s vs_id matches 1.. run scoreboard players operation @s vs_id = #siguiente vs_id',
    'data remove storage vortexsafio:resurreccion nuevo',
    'execute store result storage vortexsafio:resurreccion nuevo.id int 1 run scoreboard players get @s vs_id',
    '# La cabeza aparece muy por encima del mundo, lejos de cualquier otro objeto, y se borra al momento',
    'execute positioned ~ ~1000 ~ run loot spawn ~ ~ ~ loot vortexsafio:resurreccion/cabeza',
    'execute positioned ~ ~1000 ~ run data modify storage vortexsafio:resurreccion nuevo.nombre set from entity @e[type=minecraft:item,distance=..3,limit=1] Item.components."minecraft:profile".name',
    'execute positioned ~ ~1000 ~ run kill @e[type=minecraft:item,distance=..3]',
    'function vortexsafio:resurreccion/anotar with storage vortexsafio:resurreccion nuevo',
  ),
  'data/vortexsafio/function/resurreccion/anotar.mcfunction': lines(
    '$data remove storage vortexsafio:resurreccion eliminados[{id:$(id)}]',
    '$data modify storage vortexsafio:resurreccion eliminados append value {id:$(id),nombre:"$(nombre)"}',
  ),
  'data/vortexsafio/loot_table/resurreccion/cabeza.json': json({
    type: 'minecraft:command',
    pools: [
      {
        rolls: 1,
        entries: [{ type: 'minecraft:item', name: 'minecraft:player_head', modifier: [{ type: 'minecraft:fill_player_head', entity: 'this' }] }],
      },
    ],
  }),

  // --- Resurrección: clic derecho y menú --------------------------------------------------------------
  'data/vortexsafio/function/resurreccion/usado.mcfunction': lines(
    '# Clic derecho con una caña con zanahoria: ¿es la cuchara o el tenedor?',
    'scoreboard players reset @s vs_usar_cos',
    ...['mainhand', 'offhand'].flatMap((hand) =>
      Object.entries(TOOLS).map(
        ([id, tool]) => `execute if items entity @s weapon.${hand} ${toolMatch(id)} run return run function vortexsafio:resurreccion/abrir {vidas:${tool.lives},objeto:"${tool.name}",texto:"${livesText(tool.lives)}"}`,
      ),
    ),
  ),
  'data/vortexsafio/function/resurreccion/abrir.mcfunction': lines(
    'execute unless data storage vortexsafio:resurreccion eliminados[0] run return run tellraw @s {"text":"No hay ningún jugador eliminado al que revivir.","color":"gray"}',
    '$scoreboard players set @s vs_revivir_vidas $(vidas)',
    'scoreboard players set @s vs_revivir 0',
    'scoreboard players enable @s vs_revivir',
    '# Un botón por eliminado; al pulsarlo, el jugador ejecuta /trigger vs_revivir set <número>',
    'data modify storage vortexsafio:resurreccion menu set value {acciones:[]}',
    'data modify storage vortexsafio:resurreccion menu.pendientes set from storage vortexsafio:resurreccion eliminados',
    'function vortexsafio:resurreccion/boton',
    '$data modify storage vortexsafio:resurreccion menu.titulo set value "$(objeto)"',
    '$data modify storage vortexsafio:resurreccion menu.texto set value "$(texto)"',
    'function vortexsafio:resurreccion/mostrar with storage vortexsafio:resurreccion menu',
  ),
  'data/vortexsafio/function/resurreccion/boton.mcfunction': lines(
    'execute unless data storage vortexsafio:resurreccion menu.pendientes[0] run return 0',
    'function vortexsafio:resurreccion/boton_uno with storage vortexsafio:resurreccion menu.pendientes[0]',
    'data remove storage vortexsafio:resurreccion menu.pendientes[0]',
    'function vortexsafio:resurreccion/boton',
  ),
  'data/vortexsafio/function/resurreccion/boton_uno.mcfunction': lines(
    '$data modify storage vortexsafio:resurreccion menu.acciones append value {label:"$(nombre)",action:{type:"minecraft:run_command",command:"trigger vs_revivir set $(id)"}}',
  ),
  'data/vortexsafio/function/resurreccion/mostrar.mcfunction': lines(
    '$dialog show @s {type:"minecraft:multi_action",title:{text:"$(titulo)",color:"gold"},body:{type:"minecraft:plain_message",contents:"¿A quién quieres revivir? Volverá a tu lado con $(texto)."},actions:$(acciones),columns:2,pause:false,exit_action:{label:"Cancelar"}}',
  ),

  // --- Resurrección: elegido en el menú ---------------------------------------------------------------
  'data/vortexsafio/function/resurreccion/elegido.mcfunction': lines(
    '# vs_revivir = número del elegido; vs_revivir_vidas = 1 (cuchara) o 2 (tenedor), según con qué abrió el menú',
    'execute store result storage vortexsafio:resurreccion eleccion.id int 1 run scoreboard players get @s vs_revivir',
    'execute store result storage vortexsafio:resurreccion eleccion.vidas int 1 run scoreboard players get @s vs_revivir_vidas',
    'scoreboard players set @s vs_revivir 0',
    'scoreboard players reset @s vs_revivir_vidas',
    'function vortexsafio:resurreccion/revivir with storage vortexsafio:resurreccion eleccion',
  ),
  'data/vortexsafio/function/resurreccion/revivir.mcfunction': lines(
    '$execute unless data storage vortexsafio:resurreccion eliminados[{id:$(id)}] run return run tellraw @s {"text":"Ese jugador ya no está eliminado.","color":"gray"}',
    '# gastar_1 = cuchara, gastar_2 = tenedor: el objeto tiene que seguir en la mano',
    '$function vortexsafio:resurreccion/gastar_$(vidas) {id:$(id)}',
  ),
  'data/vortexsafio/function/resurreccion/traer.mcfunction': lines(
    '# Lo saca de la lista y apunta dónde volverá: junto a quien lo revive',
    '$data modify storage vortexsafio:resurreccion objetivo set from storage vortexsafio:resurreccion eliminados[{id:$(id)}]',
    '$data remove storage vortexsafio:resurreccion eliminados[{id:$(id)}]',
    '$data modify storage vortexsafio:resurreccion objetivo.vidas set value $(vidas)',
    '$data modify storage vortexsafio:resurreccion objetivo.texto set value "$(texto)"',
    'data modify storage vortexsafio:resurreccion objetivo.x set from entity @s Pos[0]',
    'data modify storage vortexsafio:resurreccion objetivo.y set from entity @s Pos[1]',
    'data modify storage vortexsafio:resurreccion objetivo.z set from entity @s Pos[2]',
    'data modify storage vortexsafio:resurreccion objetivo.dim set from entity @s Dimension',
    'function vortexsafio:resurreccion/aplicar with storage vortexsafio:resurreccion objetivo',
  ),
  'data/vortexsafio/function/resurreccion/aplicar.mcfunction': lines(
    '# Recupera las vidas (funciona aunque esté desconectado) y queda pendiente de volver (resurreccion/volver)',
    `$scoreboard players set $(nombre) ${OBJECTIVE} $(vidas)`,
    '$data remove storage vortexsafio:resurreccion pendientes[{id:$(id)}]',
    'data modify storage vortexsafio:resurreccion pendientes append from storage vortexsafio:resurreccion objetivo',
    '$tellraw @a ["",{"text":"✚ ","color":"gold"},{"text":"$(nombre)","color":"yellow","bold":true},{"text":" ha sido revivido por ","color":"gold"},{"selector":"@s","color":"yellow"},{"text":" (vuelve con $(texto))","color":"gold"}]',
    'execute at @s run playsound minecraft:item.totem.use player @a ~ ~ ~ 1 1',
    'execute at @s run particle minecraft:totem_of_undying ~ ~1 ~ 0.6 0.8 0.6 0.35 60 force',
  ),

  // --- Resurrección: vuelta del revivido ----------------------------------------------------------------
  'data/vortexsafio/function/resurreccion/volver.mcfunction': lines(
    'execute store result storage vortexsafio:resurreccion yo.id int 1 run scoreboard players get @s vs_id',
    'function vortexsafio:resurreccion/volver_a with storage vortexsafio:resurreccion yo',
  ),
  'data/vortexsafio/function/resurreccion/volver_a.mcfunction': lines(
    'tag @s remove vs_eliminado',
    'gamemode survival @s',
    '# Si lo revivieron con la cuchara o el tenedor, aparece junto a quien lo revivió',
    '$data remove storage vortexsafio:resurreccion eliminados[{id:$(id)}]',
    '$execute if data storage vortexsafio:resurreccion pendientes[{id:$(id)}] run function vortexsafio:resurreccion/a_su_sitio {id:$(id)}',
    'effect give @s minecraft:resistance 6 4 true',
    'effect give @s minecraft:regeneration 6 1 true',
    `title @s subtitle ["",{"text":"Te han revivido · vidas: ","color":"yellow"},{"score":{"name":"@s","objective":"${OBJECTIVE}"},"color":"white"}]`,
    'title @s title {"text":"¡HAS VUELTO!","color":"gold","bold":true}',
    'execute at @s run playsound minecraft:item.totem.use player @a ~ ~ ~ 1 1.2',
    'execute at @s run particle minecraft:totem_of_undying ~ ~1 ~ 0.5 1 0.5 0.4 80 force',
  ),
  'data/vortexsafio/function/resurreccion/a_su_sitio.mcfunction': lines(
    '$data modify storage vortexsafio:resurreccion destino set from storage vortexsafio:resurreccion pendientes[{id:$(id)}]',
    '$data remove storage vortexsafio:resurreccion pendientes[{id:$(id)}]',
    'function vortexsafio:resurreccion/teletransportar with storage vortexsafio:resurreccion destino',
  ),
  'data/vortexsafio/function/resurreccion/teletransportar.mcfunction': lines('$execute in $(dim) run tp @s $(x) $(y) $(z)'),

  // /function #vortexsafio:info → qué datapacks del evento hay cargados (cada uno añade su línea)
  'data/vortexsafio/tags/function/info.json': json({ values: ['vortexsafio:info/vidas'] }),
  'data/vortexsafio/function/info/vidas.mcfunction': lines(
    `tellraw @s ${JSON.stringify(['', { text: '✔ ', color: 'green' }, { text: 'VortexSafio · vidas, cuchara y tenedor de resurrección', color: 'gold' }, { text: ` (generado el ${new Date().toISOString().slice(0, 10)})`, color: 'gray' }])}`,
  ),

  // --- Resurrección: para el staff ----------------------------------------------------------------------
  'data/vortexsafio/function/resurreccion/lista.mcfunction': lines(
    '# STAFF: Muestra los jugadores eliminados que se pueden revivir con la cuchara o el tenedor.',
    'tellraw @s {"text":"Jugadores eliminados (número y nombre):","color":"gold"}',
    'data get storage vortexsafio:resurreccion eliminados',
  ),
};

for (const [id, tool] of Object.entries(TOOLS)) {
  files[`data/vortexsafio/loot_table/resurreccion/${id}.json`] = json({ type: 'minecraft:command', pools: [{ rolls: 1, entries: [toolEntry(id, tool)] }] });
  files[`data/vortexsafio/function/resurreccion/dar/${id}.mcfunction`] = lines(
    `# STAFF: Te da ${tool.un} ${tool.name.toLowerCase()}. ${tool.lore.join(' ')}`,
    `# Da ${tool.un} ${tool.name} a quien ejecuta la función:`,
    `#   /execute as NombreJugador run function vortexsafio:resurreccion/dar/${id}`,
    `loot give @s loot vortexsafio:resurreccion/${id}`,
  );
  files[`data/vortexsafio/function/resurreccion/gastar_${tool.lives}.mcfunction`] = lines(
    `execute unless items entity @s weapon.* ${toolMatch(id)} run return run tellraw @s {"text":"Necesitas tener ${tool.el} ${tool.name.toLowerCase()} en la mano.","color":"red"}`,
    `clear @s ${toolMatch(id)} 1`,
    `$function vortexsafio:resurreccion/traer {id:$(id),vidas:${tool.lives},texto:"${livesText(tool.lives)}"}`,
  );
}

if (KICK) {
  // /kick necesita nivel 3 (function-permission-level=3 en server.properties). Va en su propio archivo y se
  // llama a través de una etiqueta opcional: si el servidor no lo permite, solo falla esta pieza y el resto sigue.
  files['data/vortexsafio/function/expulsar.mcfunction'] = lines(`kick @s ${KICK_MESSAGE}`);
  files['data/vortexsafio/tags/function/expulsar.json'] = json({ values: [{ id: 'vortexsafio:expulsar', required: false }] });
}

fs.mkdirSync(OUT_DIR, { recursive: true });
const zip = new AdmZip();
for (const [name, content] of Object.entries(files)) zip.addFile(name, Buffer.from(content, 'utf8'));
zip.writeZip(OUT_ZIP);
console.log(
  `✔ ${path.relative(ROOT, OUT_ZIP)} (${LIVES} vidas por jugador, objetivo "${OBJECTIVE}", sin vidas: ${
    KICK ? `expulsado a los ${(KICK_DELAY_TICKS / 20).toFixed(1)} s` : 'espectador'
  }, cuchara y tenedor de resurrección)`,
);

// --- Pack de recursos: la cuchara y el tenedor -------------------------------------------------------

const write = (rel, content) => {
  const target = path.join(PACK, rel);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
};
// La caña con zanahoria normal sigue igual; quien no tenga el pack ve una caña con zanahoria (con su nombre)
write('minecraft/items/carrot_on_a_stick.json', json({
  model: {
    type: 'minecraft:select',
    property: 'minecraft:custom_model_data',
    index: 0,
    cases: Object.keys(TOOLS).map((id) => ({ when: `vortexsafio:${id}`, model: { type: 'minecraft:model', model: `vortexsafio:item/${id}` } })),
    fallback: { type: 'minecraft:model', model: 'minecraft:item/carrot_on_a_stick' },
  },
}));
for (const [id, tool] of Object.entries(TOOLS)) {
  write(`vortexsafio/models/item/${id}.json`, json({ parent: 'minecraft:item/handheld', textures: { layer0: `vortexsafio:item/${id}` } }));
  write(`vortexsafio/textures/item/${id}.png`, texturePng(tool.texture));
}
console.log(`✔ resourcepack: modelos y texturas de ${Object.keys(TOOLS).join(' y ')}`);

// Lista de comandos del staff para tenerla a mano (lee los tres datapacks)
require('./lib/comandos').writeCommandsTxt();
console.log('✔ server/COMANDOS.txt: todos los comandos del staff');
