'use strict';
/*
 * Arma las texturas de la Armadura del Vacío puesta a partir de los iconos del usuario (casco.png, peto.png,
 * grebas.png y botas.png, de 16 x 16), para que puesta se vea igual que en la mano:
 *   humanoid.png            peto (pecho, espalda, lados y brazos) y botas
 *   humanoid_leggings.png   grebas (piernas y cintura)
 *   casco_3d.png            textura del yelmo 3D que se ve en la cabeza (con las antenas)
 * Uso: node tools/assets/armadura-vacio/montar.js
 */
const fs = require('fs');
const path = require('path');
const { readPng, writePng } = require('../../lib/png-read');

const DIR = __dirname;
const icono = (n) => {
  const p = readPng(fs.readFileSync(path.join(DIR, `${n}.png`)));
  return (x, y) => {
    if (x < 0 || y < 0 || x > 15 || y > 15) return null;
    const i = (y * 16 + x) * 4;
    return p.pixels[i + 3] ? [p.pixels[i], p.pixels[i + 1], p.pixels[i + 2]] : null;
  };
};
const OSCURO = [10, 30, 36];
const lienzo = (w, h) => {
  const px = new Uint8Array(w * h * 4);
  return {
    px, w, h,
    set(x, y, c) { if (c) px.set([...c, 255], (y * w + x) * 4); },
    /** Copia un rectángulo de un icono (con relleno oscuro donde el icono es transparente) */
    copia(dx, dy, ic, sx, sy, w2, h2, { espejo = false, relleno = OSCURO } = {}) {
      for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) {
        const c = ic(espejo ? sx + w2 - 1 - x : sx + x, sy + y) || relleno;
        this.set(dx + x, dy + y, c);
      }
    },
  };
};

const peto = icono('peto'), grebas = icono('grebas'), botas = icono('botas'), casco = icono('casco');

// --- Capa del cuerpo: peto y botas (el yelmo es un modelo 3D aparte) ---
const L1 = lienzo(64, 32);
// Pecho (8 x 12, delante x 20-27, y 20-31): el centro del icono del peto
L1.copia(20, 20, peto, 4, 2, 8, 12);
L1.copia(32, 20, peto, 4, 2, 8, 12, { espejo: true });          // espalda
L1.copia(16, 20, peto, 3, 2, 4, 12);                            // lados del cuerpo
L1.copia(28, 20, peto, 9, 2, 4, 12);
L1.copia(20, 16, peto, 4, 2, 8, 4);                             // hombros de arriba
L1.copia(28, 16, peto, 4, 10, 8, 4);
// Brazos (4 x 12): las hombreras del icono
L1.copia(44, 20, peto, 0, 1, 4, 12);
L1.copia(40, 20, peto, 0, 1, 4, 12);
L1.copia(48, 20, peto, 0, 1, 4, 12, { espejo: true });
L1.copia(52, 20, peto, 0, 1, 4, 12, { espejo: true });
L1.copia(44, 16, peto, 0, 1, 4, 4);
// Botas: las 5 filas de abajo de las piernas (y 27-31), con la bota izquierda del icono
for (const x0 of [0, 4, 8, 12]) L1.copia(x0, 27, botas, 3, 8, 4, 5, { espejo: x0 >= 8 });
L1.copia(8, 16, botas, 3, 11, 4, 4);                            // suela
fs.writeFileSync(path.join(DIR, 'humanoid.png'), writePng({ width: 64, height: 32, pixels: L1.px }));

// --- Capa de las piernas: grebas ---
const L2 = lienzo(64, 32);
for (const x0 of [0, 4, 8, 12]) L2.copia(x0, 20, grebas, x0 >= 8 ? 9 : 3, 2, 4, 11, { espejo: x0 >= 8 });
L2.copia(4, 16, grebas, 3, 2, 4, 4);
// Cintura (y 27-31 del cuerpo): la parte de arriba del icono de las grebas
L2.copia(20, 27, grebas, 4, 1, 8, 5);
L2.copia(32, 27, grebas, 4, 1, 8, 5, { espejo: true });
L2.copia(16, 27, grebas, 3, 1, 4, 5);
L2.copia(28, 27, grebas, 9, 1, 4, 5);
fs.writeFileSync(path.join(DIR, 'humanoid_leggings.png'), writePng({ width: 64, height: 32, pixels: L2.px }));

// --- Yelmo 3D: hoja de 32 x 32 (caras de 8 x 8 y trozos de las antenas) ---
const C = lienzo(32, 32);
C.copia(0, 0, casco, 4, 5, 8, 8);                    // delante
C.copia(8, 0, casco, 4, 5, 8, 8, { espejo: true });  // detrás
C.copia(16, 0, casco, 2, 5, 8, 8);                   // lado derecho
C.copia(24, 0, casco, 6, 5, 8, 8);                   // lado izquierdo
C.copia(0, 8, casco, 4, 4, 8, 8);                    // arriba
C.copia(8, 8, casco, 4, 9, 8, 8);                    // abajo
C.copia(16, 8, casco, 1, 3, 4, 4);                   // tallo de la antena
C.copia(24, 8, casco, 0, 2, 4, 4);                   // punta de la antena (cian)
// Punta: el color cian más vivo del icono, para que brille
let brillo = null;
for (let y = 0; y < 16; y++) for (let x = 0; x < 16; x++) { const c = casco(x, y); if (c && (!brillo || c[2] + c[1] > brillo[2] + brillo[1])) brillo = c; }
for (let y = 8; y < 12; y++) for (let x = 24; x < 28; x++) C.set(x, y, brillo);
fs.writeFileSync(path.join(DIR, 'casco_3d.png'), writePng({ width: 32, height: 32, pixels: C.px }));
console.log('✔ texturas de la Armadura del Vacío montadas desde los iconos');
