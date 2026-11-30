# VortexSafio Launcher

Launcher propio para el evento **VortexSafio 1**. Inicia sesión con la cuenta de Microsoft, descarga e instala Minecraft (y Java) por su cuenta, y lo abre con el logo **VORTEXSAFIO 1** en el menú principal del juego.

![Launcher](docs/launcher.png)

![Menú principal de Minecraft con el logo del evento](docs/portada-minecraft.png)

## Qué hace

- **Login oficial de Microsoft.** La contraseña se escribe solo en la página de Microsoft. El launcher guarda únicamente el token de sesión, cifrado con DPAPI de Windows.
- **Instalación automática.** Descarga la versión de Minecraft, librerías, recursos y el Java que pide esa versión desde los servidores de Mojang, y comprueba cada archivo con SHA-1.
- **Reutiliza tu `.minecraft`.** Si el jugador ya tiene esos archivos del launcher oficial, los enlaza en vez de descargarlos otra vez (en la prueba se reutilizaron 5.301 de 5.635 archivos).
- **Portada del juego personalizada.** Instala y activa un resource pack con:
  - el logo `VORTEXSAFIO 1` en lugar de `MINECRAFT`,
  - la placa `EVENTO DE MINECRAFT` en lugar de `JAVA EDITION`,
  - frases amarillas propias (splashes) e icono del pack.

  El `pack.mcmeta` se genera en cada arranque con el formato exacto de la versión instalada, así que funciona tanto en 1.20–1.21 como en 26.x.
- **Ventana del juego con la marca del evento:** título `VortexSafio 1` e icono del emblema del evento en la barra de título y en la barra de tareas. Minecraft vuelve a poner su título al entrar o salir de un mundo; el launcher lo detecta y lo corrige en menos de un segundo (usa la API de Windows mediante `koffi`).
- **Entrar directo al servidor** del evento al pulsar JUGAR (Quick Play).
- **Selector de versión:** además de la versión del evento, cada jugador puede jugar cualquier versión de Minecraft desde la 1.7.10 (ver más abajo).
- **Estado del servidor en directo:** jugadores, ping, versión y MOTD.
- **Ajustes:** RAM, pantalla completa o resolución, qué hacer con el launcher al abrir el juego, argumentos de Java, reparar archivos y consola con el log del juego.
- **Novedades, enlaces (Discord/Twitch/YouTube/web) y mods de Fabric** desde la configuración, local o remota.
- **Se actualiza solo:** cuando publicas una versión nueva del launcher, los equipos que lo tienen instalado la descargan y se reinstalan solos (ver [Actualizaciones automáticas](#actualizaciones-automáticas-del-launcher)).

## Cambiar de versión

En **Instancias** hay dos tarjetas: la del evento, que viene elegida, y **Otra versión**, que abre una lista con buscador:

![Selector de versión](docs/selector-version.png)

- **Evento (recomendada):** la versión de `minecraft.version` con Fabric, los menús, la música, los efectos de vida baja y la conexión directa al servidor. Es la que viene elegida.
- **Cualquier otra versión de Minecraft**, de la más nueva a la 1.7.10, con la fecha y la marca **Instalada** si ya está descargada. Con **Mostrar snapshots** también aparecen las versiones de prueba.

Las otras versiones se abren **vanilla**: sin los mods del evento y sin entrar al servidor (con otra versión no podría conectar). Desde la 1.20 conservan el logo de VortexSafio en el menú; en las anteriores el logo se dibuja de otra forma y se dejan con el de Minecraft. El launcher descarga solo el Java que pide cada versión (Java 8 para las antiguas) y comparte con todas los mundos y las opciones, como el launcher oficial. La elección se guarda para la próxima vez.

Las versiones de la 1.7 a la 1.18.0 traen un log4j vulnerable a **Log4Shell**. El launcher las protege igual que el launcher oficial de Mojang (filtro de mensajes con `${…}` y `%msg{nolookups}`), con una configuración propia en `assets/log_configs/` que además mantiene legible la consola.

## Menús del evento (mod incluido)

El launcher usa **Fabric** e instala solo el mod `mods/vortexsafio-client-*.jar`, que cambia los menús de Minecraft:

- **Menú principal:** el logo compacto de VortexSafio 1 arriba a la izquierda y, debajo, **Jugar** (naranja), **Opciones** (cian) y **Salir** (rojo) como texto. El fondo es el panorama del juego oscurecido, con lluvia y algún relámpago. "Jugar" entra directamente al servidor de `server.address`; si no hay servidor configurado, abre los mundos de un jugador.
- **Menú de pausa:** el logo centrado arriba y **Volver al juego** (amarillo), **Opciones** (turquesa) y **Desconectar** (rojo). Se sigue viendo el mundo, sin el HUD. Al desconectarte vuelves al menú del evento.
- Las opciones crecen y se iluminan al pasar el ratón. Los textos están en `resourcepack/assets/vortexsafio/lang/` y el logo en `resourcepack/assets/vortexsafio/textures/gui/menu/logo.png` (se regenera con `npm run assets`).

![Menú principal](docs/menu-principal.png)

![Menú de pausa](docs/menu-pausa.png)

## Música del menú principal (mod incluido)

En el menú principal suena un tema propio del evento, épico y oscuro (taikos, metales graves, coro, cuerdas y una campana), en re menor a 96 bpm. Dura 2 minutos y se repite sin cortes.

- Empieza en cuanto aparece el menú y sigue sonando en Opciones, en el selector de mundos y mientras conecta al servidor.
- Al entrar a un mundo o al servidor se apaga con un fundido de 2,5 s, así que en el menú de pausa no suena. Después, Minecraft sigue con su música normal.
- El volumen sigue el deslizador **Música** de Minecraft.
- Es original y está hecha por síntesis, sin muestras de terceros, así que se puede emitir en directo sin problemas de derechos.

Vista previa: [`docs/musica-menu.mp3`](docs/musica-menu.mp3). La pista del juego está en `resourcepack/assets/vortexsafio/sounds/music/menu.ogg` y se regenera con:

```bash
npm run music
```

Para usar otra canción, sustituye ese `.ogg` por la tuya con el mismo nombre (Ogg Vorbis, mejor estéreo) y vuelve a crear el instalador. Si el evento se emite, asegúrate de tener derechos para usarla.

## Animación de muerte y vidas (mod incluido)

Cada jugador tiene **5 vidas**. Cuando alguien muere, **todos los que juegan con el launcher** lo ven en pantalla:

1. Destello de rayo, la pantalla se oscurece y enrojece y entran franjas negras de cine.
2. El vórtice de VortexSafio aparece girando y la **cara del jugador** (con su skin) cae de golpe.
3. **PERDISTE UNA VIDA** (lo que ve quien muere) o **PERDIÓ UNA VIDA** (lo que ven los demás), letra a letra, con el nombre y la causa ("Ha intentado nadar en lava").
4. Abajo, el contador de vidas: **TE QUEDAN ♥ 5 VIDAS**. El 5 tiembla, en su sitio aparece un **-1** rojo y cae un **4** dorado. En la siguiente muerte pasa de 4 a 3, y así hasta la última.
5. Con la última vida: **ELIMINADO**, una X roja sobre la cara, **SIN VIDAS** y, arriba, cuántos jugadores quedan. El jugador pasa a espectador y, al terminar su animación (7 s), **se le expulsa del servidor**.
6. Al final el vórtice acelera y se traga la cara en espiral.

Suena un golpe con campana fúnebre y trueno, dos últimos latidos, el pitido plano de un monitor cardíaco y el remolino final. Son sonidos propios, hechos por síntesis (`npm run death-sound`); la vista previa está en `docs/preview-muerte.mp3`.

![Perdiste una vida](docs/muerte.png)

![El 5 se convierte en 4](docs/muerte-menos-uno.png)

![Última vida: eliminado](docs/muerte-eliminado.png)

Quien muere ve la animación en lugar de la pantalla de muerte de Minecraft, que aparece al terminar. Si mueren varios a la vez, las animaciones se encadenan más rápido. Respeta las opciones de accesibilidad de Minecraft (sin destello con "Ocultar destellos de rayos", sin sacudida con los "Efectos de distorsión" a 0) y su volumen va con el deslizador **Interfaz**.

### Las vidas las lleva el servidor (datapack)

Para que todos vean el mismo número, las vidas se guardan en el servidor con el datapack **`server/vortexsafio-vidas.zip`**. Es vanilla, así que vale para servidores vanilla, Paper, Spigot o Fabric:

1. En `server.properties`, pon `function-permission-level=3` (hace falta para que el datapack pueda usar `/kick`).
2. Copia el zip en la carpeta `world/datapacks/` del servidor.
3. Reinicia el servidor (o escribe `/reload` si ya habías cambiado `server.properties` antes de arrancarlo).

Desde ese momento cada jugador empieza con 5 vidas y cada muerte le resta una. Las vidas se ven junto a cada nombre en la lista de jugadores (Tab), y de ahí las lee el mod para la animación.

**Sin vidas:** el jugador pasa a espectador al momento y, en cuanto termina su animación de muerte, se le expulsa con el mensaje "Te has quedado sin vidas. ¡Gracias por jugar VortexSafio 1!". Si vuelve a entrar sin vidas, se le expulsa otra vez. Si falta el paso 1, la expulsión no funciona (la consola del servidor dirá `Failed to load function vortexsafio:expulsar`), pero el resto sí: el jugador se queda en espectador y no puede seguir jugando.

> **Todos los comandos a mano:** `server/COMANDOS.txt` reúne los comandos del staff de los tres datapacks (vidas, cuchara y tenedor, tótems, ruleta y cada bufo del MOMENTO REVIIL), listos para copiar. Se rehace solo cada vez que se genera un datapack (`npm run datapack`, `totems` o `ruleta`; solo la lista: `npm run comandos`). Sale de los propios datapacks: cada función cuya primera línea es `# STAFF: descripción` aparece en la lista, así que los comandos nuevos se añaden solos.

Comandos para el staff (con permisos de operador):

| Comando | Qué hace |
| --- | --- |
| `/scoreboard players set #inicial vs_config 3` | Cambia las vidas con las que empiezan los jugadores nuevos. |
| `/scoreboard players set Nombre vidas 2` | Pone las vidas de un jugador. |
| `/scoreboard players add Nombre vidas 1` | Le da una vida más. Sirve también para dejar volver a alguien expulsado (funciona aunque no esté conectado): al entrar vuelve solo a supervivencia, donde estaba. |
| `/scoreboard players reset * vidas` | Todos vuelven a las vidas iniciales; los eliminados vuelven solos a supervivencia. |

Las vidas iniciales del datapack salen de `effects.death.lives` (`launcher.config.json`); si lo cambias, vuelve a generarlo:

```bash
npm run datapack
```

Si el servidor no tiene el datapack, el mod cuenta por su cuenta las muertes que ve, empezando por esas vidas. Funciona, pero entonces cada jugador lleva su propia cuenta y, por ejemplo, quien entra más tarde no sabe las muertes de antes.

**Cómo detecta las muertes:** con el mensaje de muerte que el servidor envía a todos ("X fue asesinado por…"). Funciona en cualquier servidor (vanilla, Paper, Spigot…) mientras los mensajes de muerte estén activados (`/gamerule showDeathMessages true`, lo normal). Si un plugin los cambia por mensajes propios, pon en `chatPattern` una expresión regular con un grupo `jugador` (y, si quieres, otro `causa`), por ejemplo `^☠ (?<jugador>\w+) ha muerto: (?<causa>.+)$`.

Para ver cómo llegan los mensajes de tu servidor, añade `-Dvortexsafio.death.debug=true` en Ajustes → Argumentos de Java: la consola del launcher mostrará cada mensaje con su estructura.

**QUEDAN N JUGADORES** (cuando alguien queda eliminado) cuenta los jugadores de la lista (Tab) en supervivencia o aventura, sin el que acaba de morir: los espectadores y el staff en creativo no cuentan.

Se ajusta en `effects.death` de `launcher.config.json`:

| Campo | Para qué sirve |
| --- | --- |
| `enabled` | `false` para desactivarla. |
| `lives` | Vidas de cada jugador al empezar (por defecto `5`). Regenera el datapack con `npm run datapack` si lo cambias. |
| `livesObjective` | Nombre del marcador del servidor con las vidas (por defecto `vidas`, el del datapack). |
| `onNoLives` | Qué pasa al quedarse sin vidas: `kick` (expulsado, por defecto) o `spectator` (se queda mirando). Es del datapack: regenéralo con `npm run datapack`. |
| `title` | Lo que ve quien muere (por defecto `PERDISTE UNA VIDA`). |
| `titleOthers` | Lo que ven los demás (por defecto `PERDIÓ UNA VIDA`). |
| `titleEliminated` | Al perder la última vida (por defecto `ELIMINADO`). |
| `durationSeconds` | Duración, de 3,5 a 15 s (por defecto 6,5). |
| `showRemaining` | `false` para no mostrar "QUEDAN N JUGADORES" al eliminar a alguien. |
| `volume` | Volumen de los sonidos, de 0 a 1. |
| `chatPattern` | Patrón para servidores con mensajes de muerte propios (ver arriba). |

### Cuchara y tenedor de resurrección

![El menú de la cuchara de resurrección](docs/resurreccion.png)

Vienen en el mismo datapack de vidas. Con la cuchara o el tenedor en la mano, **clic derecho**: se abre un menú con los jugadores eliminados (sin vidas). Al pulsar un nombre, ese jugador vuelve junto a quien lo revive, en supervivencia y con **1 vida (cuchara) o 2 (tenedor)**. El objeto se gasta y todos ven en el chat quién ha revivido a quién.

- Si el eliminado ya estaba expulsado (desconectado), recupera las vidas al momento y aparece en ese sitio en cuanto vuelve a entrar.
- Al volver ve «¡HAS VUELTO!», con unos segundos de resistencia y regeneración.
- Si el staff le devuelve vidas a mano (`/scoreboard players add Nombre vidas 1`), al entrar vuelve a supervivencia donde estaba.
- Solo aparecen en el menú los que se quedan sin vidas con este datapack instalado.

Su dibujo (dorado, con la punta verde) viene en el pack del launcher; con otro launcher se ven como cañas con zanahoria con su nombre, pero funcionan igual.

| Comando (operador) | Qué hace |
| --- | --- |
| `/function vortexsafio:resurreccion/dar/cuchara` | Te da una cuchara (cambia `cuchara` por `tenedor` para el tenedor). |
| `/execute as NombreDelJugador run function vortexsafio:resurreccion/dar/cuchara` | Se la da a otro jugador. |
| `/loot give NombreDelJugador loot vortexsafio:resurreccion/tenedor` | Lo mismo, con la tabla de botín (también sirve `/loot insert X Y Z ...` para un cofre). |
| `/function vortexsafio:resurreccion/lista` | Muestra los jugadores eliminados que se pueden revivir. |

## Tótems especiales (datapack del servidor)

![Los cinco tótems en la barra](docs/totems.png)

Cinco tótems que funcionan como el tótem de la inmortalidad: si vas a morir con uno en la mano, te salva igual (regeneración, absorción y resistencia al fuego). Además, cada uno hace algo al saltar:

| Tótem | Al saltar |
| --- | --- |
| **Creeper** | Explotas como un creeper: daña a los jugadores y mobs de alrededor igual que su explosión (radio 3: a 2 bloques mata a un cerdo y a 5 le quita la mitad de la vida). A quien lo lleva no le hace daño ni lo empuja. No rompe bloques, ni objetos del suelo, soportes de armadura, marcos, cuadros, barcas, vagonetas o cristales del End. |
| **Enderman** | Te teletransporta lejos, como un enderman: hasta 32 bloques en cualquier dirección (puede dejarte en una cueva). |
| **Blaze** | Todo lo que esté a 6 bloques o menos (jugadores y mobs) arde durante 8 segundos. No deja fuego en el suelo. |
| **Phantom** | Te lanza unos 12 bloques hacia arriba y bajas planeando con caída lenta, sin daño de caída. |
| **Wither** | Quien te estaba matando (el jugador o mob que te golpeó o te disparó) recibe Wither II durante 10 segundos y le sale una rosa del Wither a los pies. Si mueres sin que nadie te ataque (caída, lava...), no pasa nada más. |

- Las muertes que provocan cuentan para las vidas como cualquier otra (la del creeper sale como "X fue volado por Jugador").
- Si llevas dos tótems, salta primero el de la mano principal, como en vanilla.
- **El Tótem Wither lo suelta el Wither al morir** con un 0,5 % de probabilidad, además de su estrella del Nether. Los demás no se pueden fabricar ni salen en cofres por sí solos: los reparte el staff.

![El tótem creeper al saltar](docs/totem-creeper-salta.png)

![El tótem blaze al saltar: lo de alrededor arde](docs/totem-blaze.png)

Las texturas (las formas de cada mob con los colores del tótem normal) vienen en el pack del launcher y salen también en la animación al saltar. Quien juegue con otro launcher ve tótems normales con su nombre ("Tótem Creeper"...), pero funcionan igual.

**Instalarlo en el servidor** (vanilla, Paper, Spigot o Fabric, Minecraft 26.3):

1. Copia `server/vortexsafio-totems.zip` en la carpeta `world/datapacks/` del servidor.
2. Reinicia el servidor. Con `/reload` no basta: la explosión del creeper usa un encantamiento propio y los encantamientos solo se cargan al arrancar.

El datapack sustituye el botín del Wither (`minecraft:entities/wither`, que en vanilla está vacío). Si otro datapack también lo cambia, gana el que se cargue el último.

**Dar tótems** (con permisos de operador, o con trucos activados en un mundo de un jugador). Cambia `creeper` por `enderman`, `blaze`, `phantom` o `wither`:

| Comando | Qué hace |
| --- | --- |
| `/function vortexsafio:totems/dar/creeper` | Te da un Tótem Creeper a ti. |
| `/execute as NombreDelJugador run function vortexsafio:totems/dar/creeper` | Se lo da a otro jugador: pon su nombre exacto en lugar de `NombreDelJugador`. |
| `/loot give NombreDelJugador loot vortexsafio:totems/creeper` | Lo mismo, con la tabla de botín. Sirve también para meterlo en un cofre: `/loot insert X Y Z loot vortexsafio:totems/creeper`. |

Al escribir el comando, el chat sugiere `with block`, `entity` o `storage`. Es una opción de Minecraft para funciones con parámetros, y estas no los usan: ignórala y pulsa Enter.

El datapack y las texturas se generan con `npm run totems` (cada textura está dibujada en `tools/make-totems.js` como una cuadrícula de letras). Para probarlos en el juego: `node tools/test-core.js --root=.testgame --launch --test=totem`. Esto hace el creeper en la mano principal, en la secundaria, junto a un tótem normal y solo un tótem normal; luego enderman, phantom, blaze, wither con un atacante, 1000 tiradas del botín del Wither y una captura con los cinco.

**Cómo funcionan por dentro:**

- **Creeper:** al saltar, un logro oculto (`used_totem`) ejecuta una función que, un tick después, pone en la mano que ha quedado libre un "detonador" invisible con un encantamiento propio. En el siguiente tick del jugador, ese encantamiento provoca la explosión con el jugador como origen (Minecraft nunca daña al origen de una explosión) y sin tocar bloques, y luego borra el detonador. Se espera ese tick para que la animación del tótem salga con su textura, porque el juego la busca en la mano del jugador.
- **Blaze:** pone un bloque de fuego a los pies de cada ser vivo cercano (solo donde hay aire) y lo quita dos ticks después. Así arden igual jugadores y mobs, y el fuego no llega a propagarse.
- **Wither:** usa `execute on attacker`, el último que te hizo daño en los últimos segundos.
- **Enderman y phantom:** sus efectos van en el propio objeto (los efectos de muerte del tótem), sin funciones.

## Ruleta y MOMENTO REVIIL (datapack del servidor + mod)

![La ruleta](docs/ruleta.png)

La ruleta gira sola cada 30 minutos de juego (solo cuenta el tiempo con jugadores conectados) y el staff puede girarla cuando quiera. Todos la ven girar a la derecha de la pantalla hasta pararse en una casilla.

Como en DEDsafio, **las casillas no tienen nombre: solo color**, y cada color es un tipo de evento. Al pararse, sale uno de los eventos de ese color: su nombre aparece grande debajo de la ruleta y en el chat, y si tiene comandos (dar objetos, poner efectos, hacer de noche...), se ejecutan solos.

| Color | Casillas | Qué suele salir |
| --- | --- | --- |
| Rojo | 2 | Tensión, peligro, castigos, retos difíciles y el MOMENTO REVIIL |
| Verde | 2 | Avisos especiales, «nada» o algo bueno |
| Amarillo | 2 | Mobs nuevos y eventos de criaturas |
| Naranja | 2 | Cambios de dificultad en el juego |
| Azul | 3 | Misiones (del día o secundarias) y avisos informativos |
| Morado | 1 | Retos de crafteo, armaduras y retos personalizados |

Todas las casillas tienen la misma probabilidad (con 12 casillas, cada color sale según las que tenga: el azul, 3 de 12) y están repartidas para que no haya dos del mismo color juntas.

**MOMENTO REVIIL:** es uno de los eventos del rojo (7,4 % de los giros con lo que viene). Si sale:

- La ruleta normal se para en el rojo con «MOMENTO REVIIL» y, un momento después, se quita de la pantalla.
- Pantalla roja con «MOMENTO REVIIL» y un sonido para todos.
- Arriba del todo aparece un contador pequeño, de entre 5 y 20 minutos (al azar).
- Nada más acabar la animación gira la primera ruleta del MOMENTO REVIIL (roja y negra). Después gira otra cada 2–4 minutos. Cada giro añade un **bufo de dificultad** al azar, con el mensaje «☠ MOMENTO REVIIL ☠» y su explicación en el chat.
- Al acabar el contador, los bufos desaparecen.

![MOMENTO REVIIL](docs/momento-reviil.png)

Los bufos no se repiten en el mismo MOMENTO REVIIL. Se aplican también a los mobs que aparecen después, y a los jugadores que entran tarde o que mueren y reaparecen.

| Bufo | Qué hace |
| --- | --- |
| Zombis ágiles | Los zombis corren un 50 % más. |
| Arcos de poder | Los esqueletos llevan arcos con Poder IV y Empuje (no los sueltan). |
| Creepers cargados | Todos los creepers están cargados. |
| Mecha corta | Los creepers explotan el doble de rápido. |
| Creepers fantasma | Los creepers son invisibles. |
| Arañas veloces | Las arañas corren un 60 % más. |
| Golpes brutales | Los monstruos cuerpo a cuerpo hacen 3 de daño más. |
| Empujones | Los golpes de los monstruos os mandan volando. |
| Monstruos duros | Los monstruos tienen un 50 % más de vida. |
| Monstruos blindados | Los monstruos tienen 8 puntos de armadura más. |
| Gigantes | Los monstruos son un 50 % más grandes y os alcanzan desde más lejos. |
| Ojo de halcón | Los monstruos te persiguen desde el doble de lejos. |
| Mobs anfibios | Los monstruos van muchísimo más rápido por el agua. |
| Refuerzos | Al pegar a un zombi, puede llamar a otros zombis. |
| No muertos al sol | Los zombis y esqueletos ya no arden de día. |
| Caídas letales | Los jugadores reciben el doble de daño de caída. |
| Piernas de plomo | Los jugadores saltan un 30 % menos. **Solo 5 minutos**, aunque siga el MOMENTO REVIIL. |
| Oscuridad | Los jugadores ven mucho menos. **Solo 3 minutos.** |
| Hambre voraz | Los jugadores tienen Hambre II todo el rato. |
| Fatiga minera | Los jugadores pican más lento. |
| Agua ácida | Estar en el agua quita un corazón por segundo. |
| Puertas malditas | Abrir o cerrar una puerta mata al instante (solo salva un tótem en la mano). |
| Camas malditas | Usar una cama mata al instante (solo salva un tótem en la mano). |
| Cofres trampa | Abrir un cofre o un barril envenena. |

**Instalarlo en el servidor:** copia `server/vortexsafio-ruleta.zip` en `world/datapacks/` y reinicia el servidor. Quien no use el launcher ve los mensajes en el chat y el contador como una barra de jefe, en vez de la ruleta dibujada.

**Los colores y sus eventos se cambian en `launcher.config.json`**, en `ruleta`, y después se regenera el datapack con `npm run ruleta` (hay que volver a copiarlo al servidor):

| Campo | Para qué sirve |
| --- | --- |
| `intervaloMinutos` | Cada cuánto gira sola (0 = nunca, solo cuando la gire el staff). |
| `colores` | Cada color con su `nombre`, `color` (`#rrggbb`), `casillas` (cuántas ocupa en la ruleta; en total, entre 2 y 24) y `eventos`. |
| `colores[].eventos` | Lo que puede salir en ese color. Cada uno con `nombre` (sale debajo de la ruleta), `peso` (probabilidad dentro de su color: uno de peso 20 sale el doble que uno de 10), `texto` (lo que sale en el chat) y `comandos` (opcional, sin `/`). El que tenga `"reviil": true` es el MOMENTO REVIIL. |
| `reviil.minutosMin` / `minutosMax` | Duración del MOMENTO REVIIL (al azar entre los dos). |
| `reviil.giroMinutosMin` / `giroMinutosMax` | Cada cuánto gira la ruleta durante el MOMENTO REVIIL. |
| `reviil.bufosPermanentes` | `true` para que los bufos se queden al acabar (se quitan con `/function vortexsafio:ruleta/bufos/quitar_todos`). |

Los eventos que vienen son ejemplos, de cada color según su significado. En rojo: castigo, reto difícil y MOMENTO REVIIL. En verde: nada, regalo y velocidad. En amarillo: zombis, arañas y phantoms. En naranja: lentitud, noche y tormenta. En azul: tres misiones. En morado: reto de crafteo y reto del staff. Cámbialos por los de tu evento.

| Comando (operador) | Qué hace |
| --- | --- |
| `/function vortexsafio:ruleta/girar` | Gira la ruleta ya (durante el MOMENTO REVIIL, da un bufo). |
| `/function vortexsafio:ruleta/girar_reviil` | Gira la ruleta normal y hace que se pare en el MOMENTO REVIIL (con toda su animación). |
| `/function vortexsafio:ruleta/reviil` | Empieza un MOMENTO REVIIL directamente, sin ruleta. |
| `/function vortexsafio:ruleta/reviil_fin` | Lo termina antes de tiempo. |
| `/function vortexsafio:ruleta/pausar` | La ruleta deja de girar sola (`/function vortexsafio:ruleta/reanudar` para volver). |
| `/function vortexsafio:ruleta/bufos/estado` | Bufos activos. |
| `/function vortexsafio:ruleta/bufos/quitar_todos` | Quita todos los bufos. |
| `/function #vortexsafio:info` | Dice qué datapacks del evento están cargados (vidas, tótems y ruleta) y de qué fecha son. Si falta uno, sus comandos dan «función desconocida». |

Para probarlo en el juego: `node tools/test-core.js --root=.testgame --launch --test=ruleta`. Hace estas comprobaciones:

- La ruleta normal parándose en el MOMENTO REVIIL, quitándose antes de la animación, y la primera ruleta del MOMENTO REVIIL girando sola.
- Que los bufos de jugador sigan tras morir y reaparecer.
- Que piernas de plomo se acabe sola.
- El agua ácida, que una puerta maldita mate y el final del MOMENTO REVIIL.
- La cuchara de resurrección con un eliminado desconectado, y la vuelta de un revivido.

## Días: la dificultad sube cada día (datapack del servidor)

Como un permadeath, pero más duro: **cada día real que el servidor está abierto trae un cambio nuevo, y los anteriores se quedan**. Al empezar un día, todos ven «DÍA N» en pantalla y el cambio en el chat. Cualquier jugador puede ver el día y los cambios con `/trigger dia`. Es vanilla: no hace falta el mod.

- **Un día = 24 h con el servidor abierto** (`dias.horasPorDia`). El reloj solo corre con el servidor encendido: un datapack no puede leer la fecha real. Si el servidor va con lag, el día dura algo más. El staff puede pasar, volver o poner el día a mano.
- **La progresión dura 40 días** y alterna tres cosas: mobs más duros, eventos que se ven (noches de sangre, tormentas, rayos) y golpes fuertes los días ★ (10, 20, 25, 30 y 40).
- **No tiene final.** Del día 41 en adelante, cada día los monstruos tienen un 5 % más de vida y de daño (`dias.escalaPorcentajePorDia`).
- **Jefes con nombre** (Bruto, Francotirador, Reina Araña, Nigromante, El Titán). Una parte de los mobs normales sale convertida en jefe, y los jefes sueltan **Corazones de Vortex**.
- **Corazón de Vortex:** una manzana de oro especial, con textura propia de corazón hardcore amarillo. Al comerla da +1 corazón de vida máxima para siempre, como mucho 2. Devuelve los 2 corazones del día 10 y se mantiene al morir.
- **Armadura del Vacío:** Yelmo, Peto, Grebas y Botas del Vacío. Tiene los valores de la netherita, es **irrompible**. Las piezas por separado solo protegen: **con las 4 puestas** da **+4 corazones** de vida máxima, **Resistencia II** y **no te pueden empujar** (ni golpes ni explosiones). Si te quitas cualquiera, lo pierdes todo al momento; la Resistencia vuelve sola si bebes leche. Avisa en la barra de acción de cuántas piezas llevas. La sueltan cuatro jefes que aparecen desde ese día, uno por pieza: cada uno tiene un **15 %** de soltarla y **solo si lo mata un jugador** (con `/kill`, lava o caídas no suelta nada). En `launcher.config.json` → `dias.armaduraVacio` se cambian la probabilidad (`probabilidadPiezaPorcentaje`) y los corazones (`corazones`). Antes del día 25 no se puede conseguir jugando. Si el staff la da o invoca a esos jefes antes, la armadura protege, pero sus corazones no cuentan hasta ese día y avisa en la barra de acción. Tiene aspecto de **Warden**, con el diseño del usuario (`tools/assets/armadura-vacio/`, sacado de su imagen en `referencias/`). Los iconos son los suyos, y puesta se ve igual que en la mano: el yelmo es un **modelo 3D con las antenas** (en la cabeza va el modelo del objeto, no una capa de armadura), y el peto, las grebas y las botas usan los píxeles de sus iconos (`node tools/assets/armadura-vacio/montar.js` rehace esas texturas). Viene en el pack de recursos del launcher; el molde es la netherita del juego, que la saca `npm run dias` del 26.3.jar. Con el mod del launcher, su nombre sale animado (un degradado morado que se mueve, con un destello). Sin el mod, se ve en morado.
- **Con la ruleta:** se pueden usar a la vez, y los bufos del MOMENTO REVIIL se suman a los del día.

| Día | Cambio |
| --- | --- |
| 1 | **Tormenta de muerte.** Dificultad difícil siempre. Cada muerte trae una tormenta eléctrica: 10 min por cada día que llevamos (`dias.minutosTormentaPorDia`), y se van sumando. |
| 2 | **Arañas mutantes:** salen con Velocidad II, Fuerza, Invisibilidad, Regeneración o Resistencia. |
| 3 | **Flechas malditas:** los esqueletos disparan flechas de Veneno, Lentitud o Debilidad. |
| 4 | **Phantoms gigantes:** más grandes, con más vida y pegando más fuerte. |
| 5 | **Noches eternas:** dormir ya no hace pasar la noche. |
| 6 | **Creepers eléctricos:** uno de cada cuatro sale cargado. |
| 7 | **Noches de sangre.** Algunas noches, hasta el amanecer, salen hordas de 3 monstruos cada 30 s alrededor de quien esté en el mundo normal (como mucho 12 por jugador). Al principio es un 20 % de las noches, sube un 2 % cada día y llega como mucho al 60 % (`dias.nochesDeSangre`). |
| 8 | **Zombis acorazados:** casco y peto de hierro (que no sueltan). |
| 9 | **Piedra viva:** al picar piedra o pizarra profunda, a veces sale un pez plateado (5 %). |
| 10 ★ | **Corazones rotos:** todos perdéis 2 corazones de vida máxima (se recuperan con Corazones de Vortex). |
| 11 | **El Bruto:** 1 de cada 10 zombis. Más grande, 50 de vida, espada y Fuerza. |
| 12 | **Ahogados armados:** todos llevan tridente. |
| 13 | **Mala suerte:** los tótems fallan un 3 % de las veces (`dias.falloTotemPorcentaje`); ni otro tótem en la otra mano te salva. |
| 14 | **Endermans furiosos:** +50 % de daño y +25 % de velocidad. |
| 15 | **El Francotirador:** 1 de cada 8 esqueletos. Arco con Poder V y Empuje II, y os ve desde 64 bloques. |
| 16 | **El Nether arde:** blazes, esqueletos wither, cubos de magma, brutos piglin y hoglins con Fuerza y Resistencia; y en el Nether os entra Hambre. |
| 17 | **Los caídos se levantan:** quien muere se levanta como un zombi con su cabeza y su nombre, en el sitio donde murió (40 de vida, rápido, fuerte y resistente al fuego). Si lo matáis, suelta la cabeza, que dice el día y la hora de Minecraft de la muerte, la causa (golpes, flechas, explosión, lava, caída, vacío, su tótem falló…) y el asesino, si lo hubo. Si la colocáis (en el suelo o en la pared) y luego la rompéis, la cabeza conserva esa información. |
| 18 | **Mordiscos:** los golpes de zombi dan Hambre y los de araña, Veneno. |
| 19 | **Ghasts infernales:** el doble de vida y explosiones el triple de grandes. |
| 20 ★ | **La horda:** los monstruos tienen un 50 % más de vida. |
| 21 | **La Reina Araña:** 1 de cada 15 arañas. Enorme, con 80 de vida, y cada 10 s pone arañas de cueva si tiene a alguien cerca. |
| 22 | **Monstruos veloces:** +15 % de velocidad. |
| 23 | **Monstruos blindados:** +4 de armadura. |
| 24 | **Slimes colosales:** slimes y cubos de magma un 50 % más grandes y con el doble de vida. |
| 25 ★ | **Corazones rotos II:** otros 2 corazones menos (quedan 6). Desde hoy salen los jefes de la **Armadura del Vacío**: Centinela de Escarcha (1 de cada 8 esqueletos de las nieves), Caballero Infernal (1 de cada 10 esqueletos wither), Rey Ahogado (1 de cada 25 ahogados) y Vigía del Vacío (1 de cada 30 endermans). Cada uno puede soltar su pieza (15 %, solo si lo mata un jugador). |
| 26 | **El End despierta:** el dragón tiene el triple de vida (600). Mientras vive, cada 20 s salen endermitas y un phantom alrededor de quien esté en el End. |
| 27 | **Sin aviso:** la mecha de los creepers dura un tercio menos. |
| 28 | **Miedo a la oscuridad:** a oscuras (luz 3 o menos) entra Debilidad y Lentitud. |
| 29 | **Huesos de cristal:** +50 % de daño de caída. |
| 30 ★ | **Sin regeneración:** la vida ya no se recupera sola; solo curan pociones, manzanas de oro y similares. |
| 31 | **Llamada de los muertos:** los zombis llaman refuerzos al pegarles. |
| 32 | **La Nigromante:** 1 de cada 3 brujas. 60 de vida, y cada 15 s levanta dos zombis si tiene a alguien cerca. |
| 33 | **Explosiones mayores:** las de los creepers son un tercio más grandes. |
| 34 | **Cazadores:** los monstruos os persiguen desde un 50 % más lejos. |
| 35 | **Carne que se cierra:** los monstruos se curan medio corazón cada 2 s (también los no muertos). |
| 36 | **Perlas infestadas:** cada perla de ender trae dos endermitas. |
| 37 | **Tormenta asesina:** durante la tormenta de muerte caen rayos cerca de quien esté al aire libre (y pueden prender fuego). |
| 38 | **El Titán:** 1 de cada 40 zombis. Gigante, con 150 de vida, Fuerza II, hacha de netherita, y no se le puede empujar. |
| 39 | **Sin tregua:** todas las noches son noches de sangre. |
| 40 ★ | **Juicio final:** los monstruos hacen el doble de daño. |
| 41+ | **Cada día peor:** +5 % de vida y daño de los monstruos por día. |

**Alma del Warden** (siempre activa, desde el día 1): cuando un jugador mata un Warden, si hay un **chillador de sculk muerto** a 10 bloques o menos, el alma del Warden vuela hasta el más cercano. Un chillador muerto es uno de los que no pueden invocar, como los que pone un jugador. El chillador revive: chilla y desde entonces sí puede invocar Wardens. Todos los que estén a 32 bloques reciben Oscuridad, y del chillador sale subiendo desde el suelo otro Warden llamado **Warden Resucitado**, más duro que uno normal (el doble de vida, 1000, y Fuerza II y Resistencia II para siempre) y enfadado con el jugador más cercano. Si a ese también lo matan junto a otro chillador muerto, vuelve a pasar. En el chat se anuncia como «¡RESURRECCIÓN DEL WARDEN!». Si rompen el chillador mientras el alma vuela, el alma se pierde.

Botín de los jefes, además del normal de su mob:

| Jefe | Corazón de Vortex | Otros |
| --- | --- | --- |
| Bruto · Francotirador | 8 % | tótem 3 % |
| Centinela de Escarcha | — | Yelmo del Vacío (15 %, solo si lo mata un jugador) |
| Caballero Infernal | — | Peto del Vacío (15 %, solo si lo mata un jugador) |
| Rey Ahogado | — | Grebas del Vacío (15 %, solo si lo mata un jugador) |
| Vigía del Vacío | — | Botas del Vacío (15 %, solo si lo mata un jugador) |
| Reina Araña · Nigromante | 25 % | tótem 5 % |
| El Titán | siempre | 2–4 diamantes; tótem 50 % |

Los jefes pueden salir en cualquier momento, también en las hordas. Los de la Reina y la Nigromante tienen habilidad: ponen crías o levantan zombis, y no dejan más de 6 alrededor.

**Instalarlo en el servidor:** `npm run dias` crea `server/vortexsafio-dias.zip`. Cópialo en `world/datapacks/` y reinicia el servidor. La primera vez que se carga empieza en el día 1.

| Comando (operador) | Qué hace |
| --- | --- |
| `/function vortexsafio:dias/ver` | El día, lo que falta para el siguiente y los cambios activos (los jugadores: `/trigger dia`). |
| `/function vortexsafio:dias/siguiente` | Pasa al día siguiente ya. |
| `/function vortexsafio:dias/anterior` | Vuelve al día anterior (quita el cambio del día en el que estabais). |
| `/function vortexsafio:dias/poner {dia:10}` | Pone el día que digas, con todos sus cambios. |
| `/function vortexsafio:dias/pausar` | Para el reloj de los días (`/function vortexsafio:dias/reanudar` para seguir). |
| `/function vortexsafio:dias/tormenta_quitar` | Quita la tormenta de muerte. |
| `/function vortexsafio:dias/noche_de_sangre` | Se hace de noche y empieza una noche de sangre ya (`noche_de_sangre_fin` para terminarla). |
| `/function vortexsafio:dias/jefes/titan/invocar` | Hace aparecer un jefe donde estás (también `bruto`, `francotirador`, `reina`, `nigromante`, `centinela`, `caballero`, `rey_ahogado`, `vigia`). Útil para eventos de la serie. |
| `/function vortexsafio:dias/dar/corazon` | Te da un Corazón de Vortex. |
| `/function vortexsafio:dias/dar/armadura` | Te da la Armadura del Vacío entera. |
| `/function vortexsafio:dias/alma/probar` | Pone delante de ti un chillador muerto y un Warden quieto con 1 de vida: al matarlo, sale el Warden Resucitado. |

Para probarlo en el juego: `node tools/test-core.js --root=.testgame --launch --test=dias`. Del día 40 en adelante, el jugador de la prueba puede morir a mitad: es así de duro.

## Efecto de vida baja (mod incluido)

El mismo mod también añade esto:

- **Con 1,5 corazones o menos**, suena sin parar un latido "pum-bum" (de 90 a 110 latidos por minuto, más rápido cuanta menos vida) y una respiración agitada. Al curarte, se apagan poco a poco.
- **La pantalla se tiñe de rojo por los bordes**, y el rojo late con cada pulsación.
- **Cada vez que pierdes vida**, aunque tengas la vida llena, la pantalla da un destello rojo muy suave.
- Solo lo oye y lo ve quien tiene poca vida, y no actúa en creativo ni en espectador. El volumen depende del deslizador "Jugadores" de Minecraft.

Se ajusta en `effects.lowHealth` de `launcher.config.json`:

| Campo | Para qué sirve |
| --- | --- |
| `threshold` | Vida (en puntos: 2 = 1 corazón) a partir de la cual empieza el efecto. `3` = 1,5 corazones. |
| `heartbeatMinBpm`, `heartbeatMaxBpm` | Ritmo del corazón al llegar al umbral y con medio corazón. |
| `heartbeatVolume`, `breathingVolume` | Volumen del latido y de la respiración (1 = normal). |
| `redOverlay` | Intensidad del rojo en pantalla (0 = sin rojo, 1 = normal, 1,5 = más). |
| `hurtFlash` | Intensidad del destello al recibir daño (0 = desactivado, 0,08 = muy suave). |

Los sonidos y la viñeta son propios, generados por síntesis: `npm run effects`. Están en `resourcepack/assets/vortexsafio/` y puedes sustituirlos por grabaciones reales con el mismo nombre (Ogg Vorbis mono). La vista previa del sonido está en `docs/preview-vida-baja.wav`. El código del mod está en `mod/` y se compila con `npm run mod` (necesita un JDK 21 o superior).

Para probarlo sin hacerte daño, abre el juego en modo demo con el efecto forzado a 1 corazón:

```bash
node tools/test-core.js --launch --simulate=2
```

Pruebas automáticas de los menús: el juego hace una captura en `screenshots/` y se cierra solo.

```bash
node tools/test-core.js --launch --test=title
```

```bash
node tools/test-core.js --launch --test=pause
```

Prueba de la música: escribe en el log si suena en el menú principal y si se apaga al entrar a un mundo (`--test=music-loop` además espera más de 2 minutos para comprobar que se repite).

```bash
node tools/test-core.js --launch --test=music
```

Prueba de la animación de muerte con vidas: instala el datapack en el mundo de prueba, simula la muerte de otro jugador, mata al jugador de la prueba con lava (5 → 4) y luego con su última vida (ELIMINADO), y hace capturas.

```bash
node tools/test-core.js --launch --test=death
```

> Si lanzas estas pruebas desde la app de Claude (u otra app empaquetada que redirija `AppData`), añade `--root=.testgame` para usar una carpeta de juego fuera de `AppData`; si no, Fabric no arranca.

## Uso rápido (desarrollo)

Necesitas Node.js 22 o superior.

```bash
npm install
```

```bash
npm start
```

## Configurar el evento: `launcher.config.json`

| Campo | Para qué sirve |
| --- | --- |
| `event.name`, `event.edition` | Texto del logo: `VortexSafio` + `1`. |
| `event.subtitle` | Texto de la placa bajo el logo en el juego. |
| `event.tagline` | Frase bajo el logo en el launcher. |
| `event.links` | `discord`, `twitch`, `youtube`, `web` (solo `https://`). Si un enlace está vacío, no se muestra. |
| `minecraft.version` | Versión exacta, por ejemplo `26.3` o `1.21.11`. Tiene que coincidir con la del servidor. |
| `minecraft.loader` | `fabric` (necesario para el efecto de vida baja) o `vanilla`. |
| `server.address`, `server.port` | IP del servidor del evento. Mientras esté vacía, el launcher muestra "se anunciará pronto". |
| `server.autoConnect` | Si es `true`, JUGAR entra directamente al servidor. |
| `branding.versionType` | Texto que aparece abajo a la izquierda en el menú: `Minecraft 26.3/VortexSafio 1`. |
| `branding.windowTitle` | Título de la ventana del juego. Si lo dejas vacío, se queda el de Minecraft. |
| `branding.windowIcon` | `true` para poner el icono del evento en la ventana del juego. |
| `branding.defaultLanguage` | Idioma del juego la primera vez (`es_es`). |
| `branding.menuMusic` | `true` para que suene la música del evento en el menú principal; con `false` se queda la de Minecraft. |
| `branding.menuMusicVolume` | Volumen de esa música, de `0` a `1`. Después se aplica el deslizador "Música" de cada jugador. |
| `memory.defaultMb` | RAM por defecto (cada jugador puede cambiarla en Ajustes). |
| `news` | Tarjetas de novedades: `tag`, `title`, `body`, `date`, y opcionalmente `image` y `url` (https). |
| `mods` | Mods de Fabric: `[{ "url": "https://...jar", "sha1": "...", "fileName": "mod.jar" }]`. El launcher instala solo esos y borra los que quites de la lista. |
| `updates.url` | Carpeta web donde publicas las versiones nuevas del launcher (ver [Actualizaciones automáticas](#actualizaciones-automáticas-del-launcher)). Vacía = no busca actualizaciones. |
| `remoteConfigUrl` | URL https con un JSON que sobrescribe `event`, `minecraft`, `server`, `branding`, `news`, `mods`, `memory` y `effects` sin recompilar. `updates` no se puede cambiar desde ahí. |

### Cambiar el logo, el número o el subtítulo

Edita `event.name`, `event.edition` o `event.subtitle` y regenera las imágenes:

```bash
npm run assets
```

El logo mantiene los colores de siempre en un estilo sobrio: un **emblema de vórtice** con las 8 aspas en espiral de los colores de la rueda original (rojo, magenta, morado, azul, cian, verde, amarillo y naranja), bisel dorado y la V dorada en el centro. Al lado o debajo va el rótulo **VORTEXSAFIO 1** en oro metálico con contorno oscuro y relieve. Todo se dibuja con código (`src/renderer/logo.js`, fuente Inter), así que el launcher, el juego, los iconos y el instalador siempre coinciden. El acento del launcher y del instalador es el mismo dorado.

Se regeneran:

- el logo del menú principal y del de pausa (`resourcepack/assets/vortexsafio/textures/gui/menu/logo.png`);
- el logo y la placa de las versiones vanilla (`resourcepack/assets/minecraft/textures/gui/title/`);
- el vórtice blanco que el mod tiñe y hace girar en la animación de muerte (`textures/gui/death/vortex.png`);
- `pack.png` y los iconos de la app (`build/icon.ico`, `build/icon.png`, `src/renderer/img/`). En los tamaños pequeños se usa una versión simplificada: el anillo de colores con la V dorada.

Las frases amarillas están en `resourcepack/assets/minecraft/texts/splashes.txt`. Después de cambiar el logo, regenera también el instalador con `npm run installer-art`.

## Crear el instalador para los jugadores

```bash
npm run dist
```

En `dist/` aparecen (`X.Y.Z` es la versión de `package.json`):

- `VortexSafio-Launcher-Setup-X.Y.Z.exe`: instalador con acceso directo en el escritorio. Se actualiza solo.
- `VortexSafio-Launcher-X.Y.Z-portable.exe`: un solo `.exe` que no necesita instalación. Avisa de las versiones nuevas, pero no puede actualizarse solo.
- `latest.yml` y `VortexSafio-Launcher-Setup-X.Y.Z.exe.blockmap`: los usan las actualizaciones automáticas.

La configuración del instalador está en `electron-builder.config.js`.

El instalador tiene la misma estética que el launcher:

- Las páginas de bienvenida y final tienen fondo negro y un lateral con el logo, el subtítulo, «Instalador oficial» y la versión.
- La cabecera del resto de páginas es oscura, con el emblema.
- La página final tiene la casilla para abrir el launcher y el enlace **Únete al Discord del evento**.
- Abajo pone «VortexSafio Launcher 1.2.0 · Instalador oficial».

![Bienvenida del instalador](docs/instalador.png) ![Página final del instalador](docs/instalador-final.png)

Lo genera `npm run installer-art` a partir de `launcher.config.json` y `package.json`:

- `build/installerSidebar.bmp` (164 × 314) y `build/installerHeader.bmp` (150 × 57): imágenes del lateral y de la cabecera.
- `build/installer.nsh`: colores y textos de las páginas, y el enlace al Discord (`event.links.discord`). No lo edites a mano: cambia `tools/make-installer-art.js`.

Como el lateral muestra la versión, `npm run release` lo vuelve a generar solo antes de compilar.

El `.exe` no está firmado, así que Windows SmartScreen puede avisar la primera vez ("Más información → Ejecutar de todas formas"). Para quitar ese aviso hay que firmarlo con un certificado de firma de código. Las actualizaciones automáticas no muestran ese aviso.

## Actualizaciones automáticas del launcher

Con la versión instalada (`Setup`), los jugadores no tienen que reinstalar nada cuando cambias el launcher:

- Al abrirse, y luego cada 30 minutos, el launcher mira si hay una versión nueva en `updates.url`.
- Si la hay, la descarga en segundo plano (arriba aparece "Actualizando a la X · N %") y comprueba con la huella SHA-512 de `latest.yml` que ha llegado entera.
- Cuando el launcher está en reposo, se cierra, se instala sin preguntar nada y vuelve a abrirse solo en unos segundos. Si el jugador está jugando, preparando el juego o iniciando sesión, espera a que termine. Si cierra el launcher antes, se instala al cerrarlo.
- La versión portátil no puede sustituirse a sí misma: muestra "Nueva versión X · Descargar", que abre la descarga del portátil nuevo.
- Nunca baja de versión: solo instala versiones mayores que la suya.
- El instalador pregunta si instalar "solo para mí" (por defecto) o "para todos los usuarios". Con la primera opción se actualiza sin preguntar nada. Con la segunda está en `Archivos de programa` y Windows puede pedir permiso de administrador en cada actualización.

### Dónde se publican

En GitHub Releases, en el repositorio público <https://github.com/nameless160207-cell/vortexsafio-launcher>, que solo contiene un README para los jugadores y las versiones publicadas (el código no se sube). La primera versión publicada allí es la 1.2.0. El README se cambia desde la web de GitHub, con el lápiz de `README.md`. En `launcher.config.json`:

```json
"updates": { "url": "https://github.com/nameless160207-cell/vortexsafio-launcher/releases/latest/download/" }
```

Esa dirección apunta siempre a la última release. Enlace de descarga para los jugadores: <https://github.com/nameless160207-cell/vortexsafio-launcher/releases/latest>.

Los launchers compilados sin `updates.url` (como el 1.0.0) no saben dónde buscar. Esos equipos tienen que instalar a mano la 1.1.0 o una posterior; a partir de ahí se actualizan solos.

`updates.url` va dentro del `.exe` y no se puede cambiar con `remoteConfigUrl`. Así, aunque alguien tocara esa configuración remota, no podría hacer que los launchers instalen un programa distinto. Si algún día cambias la dirección, los launchers ya instalados seguirán buscando en la antigua.

### Publicar una versión nueva

Primero escribe en `novedades.json` lo que trae la versión nueva. Va al principio de la lista:

```json
{ "version": "1.2.9", "date": "2026-12-01", "title": "Título corto", "items": ["Lo que ha cambiado", "Otra cosa"] }
```

Es lo que verán los jugadores en **Novedades** al abrir el launcher ya actualizado. La primera vez sale arriba con la etiqueta «Nuevo en el launcher» en dorado; si se han saltado versiones, salen todas las que se perdieron (hasta 3). Después queda como la entrada «Launcher» de la versión que tienen. Esas mismas novedades son las notas de la release de GitHub. `npm run release` no compila si falta la entrada de la versión que va a sacar.

```bash
npm run release
```

Sube la versión (por ejemplo 1.2.0 → 1.2.1), regenera las imágenes del instalador y compila. Si quieres, prueba el instalador de `dist/` y después:

```bash
npm run publicar
```

Crea en GitHub la release de esa versión (por ejemplo `v1.2.1`) con los archivos de abajo y la marca como "Latest". Antes comprueba que `latest.yml` sea de esa versión y coincida con el instalador, que la compilación busque actualizaciones en `updates.url` y que esa versión no esté ya publicada. Las notas salen de `novedades.json`; para poner otras: `npm run publicar -- --notas="Arreglado el sonido de muerte"`.

Necesita GitHub CLI con la sesión iniciada en la cuenta del repositorio. En este PC ya está hecho: la sesión de `nameless160207-cell` se guarda en el Administrador de credenciales de Windows. En otro PC hay que hacerlo una vez: `winget install --id GitHub.cli` y `gh auth login --web`. A «Authenticate Git with your GitHub credentials?» se puede contestar `n`.

Los launchers abiertos la detectan en menos de 30 minutos; los demás, al abrirse.

#### Publicarla a mano

Si no tienes GitHub CLI, crea la release en la web de GitHub (etiqueta `v1.2.1`, por ejemplo), arrastra estos archivos de `dist/` y publícala marcada como "Latest":

| Archivo | Para qué sirve |
| --- | --- |
| `latest.yml` | Anuncia la versión nueva. |
| `VortexSafio-Launcher-Setup-X.Y.Z.exe` | Lo que descargan e instalan los launchers instalados. |
| `VortexSafio-Launcher-Setup-X.Y.Z.exe.blockmap` | Permite descargar solo lo que ha cambiado. |
| `VortexSafio-Launcher-X.Y.Z-portable.exe` | Lo que abre el aviso de la versión portátil. |

Si añades también el `.blockmap` de la versión anterior (está en su release), quien la tenga descarga solo las partes que han cambiado; si no, descarga el instalador entero (unos 120 MB). `npm run publicar` lo añade solo.

Con tu propia web en vez de GitHub vale cualquier carpeta `https`: pon su dirección en `updates.url`, compila y sube ahí los cuatro archivos (`latest.yml` el último), dejando los `.blockmap` de versiones anteriores.

No hace falta versión nueva para lo que se puede cambiar con `remoteConfigUrl`: noticias, servidor, enlaces, efectos, etc. Sí hace falta para cambios en el código del launcher, en el mod incluido (`mods/`) o en el resource pack.

### Probarlo sin instalar nada

Ejecutando desde el código, el launcher puede comprobar, descargar y verificar una actualización de prueba sin instalarla. Sirve cualquier carpeta servida por HTTP con un `latest.yml` cuya `version` sea mayor que la de `package.json`, junto al instalador que nombra:

```powershell
$env:VORTEX_UPDATE_TEST=1; $env:VORTEX_UPDATE_URL="http://127.0.0.1:8080/"; npm start
```

El progreso se ve en la píldora de arriba. Al acabar, `logs\launcher.log` dice "[prueba] aquí se instalaría la actualización" y el launcher se cierra. La descarga de prueba va a `%LOCALAPPDATA%\vortexsafio-launcher-updater-prueba` (puedes borrarla después).

## Inicio de sesión de Microsoft

Por defecto, `auth.clientId` usa el identificador público del launcher oficial (`00000000402b5328`), el mismo que usan muchos launchers de la comunidad. Para distribuirlo a mucha gente, lo correcto es registrar una aplicación propia en Azure, solicitar acceso a la API de Minecraft en <https://aka.ms/mce-reviewappid> y poner su ID en `auth.clientId`. El launcher detecta solo qué flujo usar.

Para jugar hace falta una cuenta con **Minecraft: Java Edition**.

## Dónde se guardan las cosas

- `%APPDATA%\.vortexsafio`: el juego (versiones, librerías, Java, mundos, `options.txt`, resource pack, logs del juego).
- `%APPDATA%\VortexSafio Launcher`: ajustes del launcher, cuenta (cifrada) y `logs\launcher.log`.
- `%LOCALAPPDATA%\vortexsafio-launcher-updater`: actualizaciones descargadas y una copia del instalador (para las descargas parciales).

## Probar sin abrir la interfaz

```bash
npm run test:core
```

Instala la versión configurada y muestra la línea de comandos. Con `node tools/test-core.js --launch` abre el juego en **modo demo** (no necesita cuenta), que sirve para comprobar el logo del menú.

Para probar otra versión como si la eligiera un jugador (vanilla), y cerrarla sola pasado un minuto:

```bash
node tools/test-core.js --version=1.8.9 --launch --quit-after=60
```

## Estructura

```
launcher.config.json      Configuración del evento
electron-builder.config.js  Cómo se crea el instalador (y desde dónde se actualiza)
resourcepack/             Resource pack (logo, placa, splashes, música del menú, sonidos, viñeta y tótems especiales)
mod/                      Código del mod del cliente (menús, su música y vida baja, Fabric)
mods/                     Mods que el launcher instala en el juego
server/                   Datapacks para el servidor del evento: vidas y resurrección (npm run datapack),
                          tótems (npm run totems), ruleta con el MOMENTO REVIIL (npm run ruleta), días (npm run dias)
                          y COMANDOS.txt con todos los comandos del staff (se rehace solo)
src/main/                 Proceso principal de Electron
  updater.js              Actualizaciones automáticas del launcher
  core/                   Descargas, versiones, Java, instalación, arranque, ping
  auth/microsoft.js       Login de Microsoft → Xbox → Minecraft
src/renderer/             Interfaz (HTML/CSS/JS) y generador del logo
tools/                    Generadores de imágenes, sonidos y música, y prueba del núcleo
build/                    Iconos, imágenes y textos del instalador
```

Fuente: Inter, con licencia SIL Open Font License (ver `src/renderer/fonts/`), en la interfaz y en el logo. Minecraft es una marca de Mojang/Microsoft; este launcher no es un producto oficial de Mojang.
