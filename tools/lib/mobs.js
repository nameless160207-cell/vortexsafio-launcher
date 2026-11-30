'use strict';
// Grupos de mobs que usan los datapacks del evento (etiquetas vortexsafio:... de tipos de entidad).
// Si dos datapacks definen la misma etiqueta, el juego junta las listas, así que deben coincidir.

const MONSTRUOS = [
  'zombie', 'husk', 'drowned', 'zombie_villager', 'skeleton', 'stray', 'bogged', 'wither_skeleton', 'spider', 'cave_spider',
  'creeper', 'enderman', 'witch', 'pillager', 'vindicator', 'evoker', 'ravager', 'piglin', 'piglin_brute', 'hoglin', 'zoglin',
  'zombified_piglin', 'blaze', 'ghast', 'magma_cube', 'slime', 'silverfish', 'endermite', 'phantom', 'guardian', 'vex', 'breeze', 'creaking',
];
const CUERPO_A_CUERPO = [
  'zombie', 'husk', 'drowned', 'zombie_villager', 'wither_skeleton', 'spider', 'cave_spider', 'enderman', 'vindicator', 'ravager',
  'piglin_brute', 'hoglin', 'zoglin', 'zombified_piglin', 'silverfish', 'endermite', 'vex', 'creaking', 'magma_cube', 'slime',
];
const ARQUEROS = ['skeleton', 'stray', 'bogged'];
const ARANAS = ['spider', 'cave_spider'];

const entityTag = (ids) => `${JSON.stringify({ values: ids.map((id) => ({ id: `minecraft:${id}`, required: false })) }, null, 2)}\n`;

module.exports = { MONSTRUOS, CUERPO_A_CUERPO, ARQUEROS, ARANAS, entityTag };
