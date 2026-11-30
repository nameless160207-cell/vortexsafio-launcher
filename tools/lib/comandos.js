'use strict';
/*
 * server/COMANDOS.txt: todos los comandos del staff de los datapacks del evento, para tenerlos a mano.
 *
 * Se rehace solo al generar cualquier datapack (npm run datapack / totems / ruleta) o con npm run comandos.
 * Lee los propios datapacks de server/: cada función pensada para el staff empieza por una línea
 *   # STAFF: descripción
 * y aparece aquí sola. Para que un comando nuevo salga en la lista, basta con ponerle esa línea al generarlo.
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');

const ROOT = path.join(__dirname, '..', '..');
const SERVER = path.join(ROOT, 'server');
const OUT = path.join(SERVER, 'COMANDOS.txt');
const WIDTH = 100; // para leerlo en el Bloc de notas sin barra horizontal

const PACKS = [
  { zip: 'vortexsafio-vidas.zip', title: 'VIDAS, CUCHARA Y TENEDOR DE RESURRECCIÓN' },
  { zip: 'vortexsafio-totems.zip', title: 'TÓTEMS ESPECIALES' },
  { zip: 'vortexsafio-ruleta.zip', title: 'RULETA Y MOMENTO REVIIL' },
  { zip: 'vortexsafio-dias.zip', title: 'DÍAS: LA DIFICULTAD SUBE CADA DÍA' },
];

// Orden en que salen; los que no estén aquí (los nuevos) van al final de su apartado, por orden alfabético
const ORDER = [
  'resurreccion/dar/cuchara', 'resurreccion/dar/tenedor', 'resurreccion/lista',
  'totems/dar/creeper', 'totems/dar/enderman', 'totems/dar/blaze', 'totems/dar/phantom', 'totems/dar/wither',
  'ruleta/girar', 'ruleta/girar_reviil', 'ruleta/reviil', 'ruleta/reviil_fin', 'ruleta/pausar', 'ruleta/reanudar',
  'ruleta/bufos/estado', 'ruleta/bufos/quitar_todos',
  'dias/ver', 'dias/siguiente', 'dias/anterior', 'dias/poner', 'dias/pausar', 'dias/reanudar', 'dias/tormenta_quitar',
].map((p) => `vortexsafio:${p}`);
const rank = (id) => (ORDER.includes(id) ? ORDER.indexOf(id) : ORDER.length);

/**
 * Funciones con "# STAFF:" en su primera línea ("# STAFF[{dia:10}]:" si el comando lleva algo detrás). Las que
 * empiezan por "# DIA N: texto" van a la lista de días.
 */
function staffFunctions(zip, days = []) {
  const out = [];
  for (const entry of zip.getEntries()) {
    const m = entry.entryName.match(/^data\/([^/]+)\/function\/(.+)\.mcfunction$/);
    if (!m) continue;
    const first = entry.getData().toString('utf8').split(/\r?\n/)[0];
    const staff = first.match(/^#\s*STAFF(?:\[(.+?)\])?:\s*(.+)$/);
    if (staff) out.push({ id: `${m[1]}:${m[2]}`, args: staff[1] || '', desc: staff[2].trim() });
    const day = first.match(/^#\s*DIA\s+(\d+)(\+?):\s*(.+)$/);
    if (day) days.push({ n: Number(day[1]) + (day[2] ? 0.5 : 0), label: `Día ${day[1]}${day[2]}`, desc: day[3].trim() });
  }
  return out.sort((a, b) => rank(a.id) - rank(b.id) || a.id.localeCompare(b.id));
}

/** Parte un texto en líneas de como mucho WIDTH caracteres, con la sangría dada. */
function wrap(text, indent, first = indent) {
  const out = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const prefix = out.length ? indent : first;
    if (line && prefix.length + line.length + 1 + word.length > WIDTH) {
      out.push(prefix + line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) out.push((out.length ? indent : first) + line);
  return out;
}

const command = (lines, cmd, desc) => lines.push(cmd, ...wrap(desc, '    '), '');
const bullet = (text) => wrap(text, '  ', '- ');
const list = (words) => (words.length > 1 ? `${words.slice(0, -1).join(', ')} o ${words[words.length - 1]}` : words[0]);

function writeCommandsTxt() {
  const cfg = JSON.parse(fs.readFileSync(path.join(ROOT, 'launcher.config.json'), 'utf8'));
  const death = (cfg.effects && cfg.effects.death) || {};
  const objective = /^[A-Za-z0-9_.+-]{1,16}$/.test(death.livesObjective || '') ? death.livesObjective : 'vidas';
  const rule = '='.repeat(WIDTH);
  const lines = [
    'VORTEXSAFIO · COMANDOS DE LOS DATAPACKS DEL SERVIDOR',
    `Generado automáticamente el ${new Date().toISOString().slice(0, 10)} con los datapacks de esta carpeta.`,
    'No lo edites a mano: se rehace solo cada vez que se generan los datapacks.',
    '',
    'ANTES DE NADA',
    ...bullet('Hace falta ser operador del servidor (en la consola del servidor: op TuNombre).'),
    ...bullet('Se escriben en el chat del juego, con la barra. En la consola del servidor van sin la barra.'),
    ...bullet('Donde pone Nombre, escribe el nombre exacto del jugador.'),
    ...bullet('Los comandos que «te dan» algo se lo dan a quien los escribe. Para dárselo a otro jugador (o desde '
      + 'la consola): /execute as Nombre run function ... (con la misma función).'),
    ...bullet('Si al escribir /function el chat sugiere «with block / entity / storage», ignóralo y pulsa Enter.'),
    ...bullet('Si un comando da «función desconocida», ese datapack no está en el servidor o es una versión vieja '
      + '(cópialo otra vez de esta carpeta a world/datapacks y reinicia). Para ver cuáles hay cargados:'),
    '',
  ];
  command(lines, '/function #vortexsafio:info', 'Dice qué datapacks del evento están cargados (vidas, tótems y ruleta) y de qué fecha son.');

  for (const pack of PACKS) {
    const zipPath = path.join(SERVER, pack.zip);
    lines.push(rule, `${pack.title}   (datapack ${pack.zip})`, rule, '');
    if (!fs.existsSync(zipPath)) {
      lines.push('(Este datapack todavía no se ha generado.)', '');
      continue;
    }
    const zip = new AdmZip(zipPath);
    if (pack.zip === 'vortexsafio-vidas.zip') {
      command(lines, `/scoreboard players set Nombre ${objective} 3`, 'Pone las vidas de un jugador (aquí, 3).');
      command(lines, `/scoreboard players add Nombre ${objective} 1`,
        'Le da una vida más. Sirve también para dejar volver a un eliminado sin cuchara (aunque no esté '
        + 'conectado): vuelve solo a supervivencia, donde estaba.');
      command(lines, '/scoreboard players set #inicial vs_config 5',
        'Vidas con las que empiezan los jugadores nuevos (aquí, 5). #inicial se escribe tal cual.');
      command(lines, `/scoreboard players reset * ${objective}`,
        'Todos vuelven a las vidas iniciales; los eliminados vuelven solos a supervivencia.');
    }

    const days = [];
    const functions = staffFunctions(zip, days);
    const buffs = [];
    for (const fn of functions) {
      const buff = fn.id.match(/^vortexsafio:ruleta\/bufos\/([^/]+)\/(activar|quitar)$/);
      if (buff) {
        if (buff[2] === 'activar') buffs.push({ id: buff[1], desc: fn.desc });
        continue;
      }
      command(lines, `/function ${fn.id}${fn.args ? ` ${fn.args}` : ''}`, fn.desc);
    }

    // Lo que se da con .../dar/<cosa>: cómo dárselo a otro y con la tabla de botín
    const given = new Map();
    for (const fn of functions) {
      const m = fn.id.match(/^([^:]+):(.+)\/dar\/([^/]+)$/);
      if (m) given.set(`${m[1]}:${m[2]}`, [...(given.get(`${m[1]}:${m[2]}`) || []), m[3]]);
    }
    for (const [group, items] of given) {
      const [ns, dir] = group.split(':');
      const [first, ...rest] = items;
      const all = rest.length ? ` Sirve para todos: cambia ${first} por ${list(rest)}.` : '';
      command(lines, `/execute as Nombre run function ${group}/dar/${first}`,
        `Igual, pero para otro jugador (escribe su nombre exacto en lugar de Nombre).${all}`);
      if (zip.getEntry(`data/${ns}/loot_table/${dir}/${first}.json`)) {
        command(lines, `/loot give Nombre loot ${group}/${first}`, 'Lo mismo, con la tabla de botín.');
        command(lines, `/loot insert X Y Z loot ${group}/${first}`,
          'Lo mete en el cofre o barril que hay en esas coordenadas (X Y Z).');
      }
    }

    if (pack.zip === 'vortexsafio-dias.zip') {
      command(lines, '/trigger dia', 'La pueden usar todos los jugadores, sin ser operadores: muestra el día y los cambios activos.');
    }
    if (days.length) {
      lines.push('CAMBIOS DE CADA DÍA (se van sumando: el día 12 tiene los cambios del 1 al 12; ★ = día especial)', '');
      for (const d of days.sort((a, b) => a.n - b.n)) lines.push(...wrap(`${d.label} · ${d.desc}`, '         ', ''), '');
    }
    if (buffs.length) {
      const end = zip.getEntry('data/vortexsafio/function/ruleta/reviil/terminar.mcfunction');
      const permanent = end && !end.getData().toString('utf8').includes('quitar_todos');
      lines.push(
        `BUFOS DEL MOMENTO REVIIL (${buffs.length})`,
        ...wrap(`Salen solos en las ruletas del MOMENTO REVIIL y ${permanent ? 'se quedan cuando termina' : 'se quitan solos cuando termina'}. `
          + 'También se pueden poner o quitar a mano (todos ven el aviso en el chat). Uno puesto a mano fuera de un '
          + 'MOMENTO REVIIL se queda hasta que lo quites, salvo los que dicen cuánto duran.', ''),
        '',
      );
      buffs.sort((a, b) => a.desc.localeCompare(b.desc, 'es'));
      for (const b of buffs) {
        lines.push(
          ...wrap(b.desc, '  ', ''),
          `    /function vortexsafio:ruleta/bufos/${b.id}/activar`,
          `    /function vortexsafio:ruleta/bufos/${b.id}/quitar`,
          '',
        );
      }
    }
  }
  lines.push(rule, 'Más detalles en el README del proyecto (apartados de vidas, tótems especiales, ruleta y días).', '');

  fs.mkdirSync(SERVER, { recursive: true });
  fs.writeFileSync(OUT, lines.join('\r\n'), 'utf8'); // saltos de línea de Windows (Bloc de notas)
  return OUT;
}

module.exports = { writeCommandsTxt };

if (require.main === module) {
  console.log(`✔ ${path.relative(ROOT, writeCommandsTxt())}`);
}
