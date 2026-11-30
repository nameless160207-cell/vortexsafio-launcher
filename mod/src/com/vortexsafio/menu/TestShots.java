package com.vortexsafio.menu;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.Locale;
import java.util.UUID;

import net.minecraft.core.BlockPos;
import net.minecraft.core.Direction;
import net.minecraft.world.InteractionHand;
import net.minecraft.world.phys.BlockHitResult;
import net.minecraft.world.phys.Vec3;
import java.util.function.BooleanSupplier;

import net.minecraft.resources.Identifier;
import net.minecraft.world.level.storage.LevelResource;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.ReadOnlyScoreInfo;
import net.minecraft.world.scores.ScoreHolder;
import net.minecraft.world.scores.Scoreboard;

import net.minecraft.client.Minecraft;
import net.minecraft.client.server.IntegratedServer;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.client.Screenshot;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.server.MinecraftServer;
import net.minecraft.world.level.levelgen.WorldOptions;
import net.minecraft.world.level.levelgen.presets.WorldPresets;

/**
 * Solo para pruebas automáticas (nunca lo activa el launcher):
 *   -Dvortexsafio.test=title       → captura del menú principal y cierra el juego
 *   -Dvortexsafio.test=pause       → al entrar a un mundo abre la pausa, la captura y cierra
 *   -Dvortexsafio.test=music       → comprueba que la música suena en el menú y se apaga al entrar a un mundo
 *   -Dvortexsafio.test=music-loop  → igual, pero espera más que la pista entera para ver que se repite
 *   -Dvortexsafio.test=death       → animación de muerte con vidas: otro jugador (simulada), la propia (real,
 *                                    con el datapack de -Dvortexsafio.test.datapack) y la última vida (ELIMINADO)
 *   -Dvortexsafio.test=totem       → tótem creeper (datapack server/vortexsafio-totems.zip, que test-core.js pone en
 *                                    el mundo antes de crearlo): mano principal, mano secundaria y un tótem normal
 * Las capturas se guardan en la carpeta screenshots/ del juego.
 */
public final class TestShots {
    private TestShots() {}

    public static void start() {
        String mode = System.getProperty("vortexsafio.test");
        if (mode == null || mode.isBlank()) return;
        Thread thread = new Thread(() -> run(mode.trim()), "VortexSafio-Test");
        thread.setDaemon(true);
        thread.start();
    }

    private static void run(String mode) {
        try {
            waitUntil(() -> Minecraft.getInstance() != null, 120_000);
            Minecraft mc = Minecraft.getInstance();
            waitUntil(() -> mc.gui != null && mc.gui.screen() instanceof TitleScreen, 180_000);
            if ("title".equals(mode)) {
                Thread.sleep(7000);
                shot(mc);
            } else if ("pause".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(8000);
                    mc.execute(() -> mc.gui.setScreen(new PauseScreen(true)));
                    Thread.sleep(3000);
                    shot(mc);
                }
            } else if ("death".equals(mode)) {
                System.setProperty("vortexsafio.death.testRemaining", "23"); // en un mundo de un jugador no hay a quién contar
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(5000);
                    installLivesDatapack(mc); // el mismo datapack que irá en el servidor
                    waitUntil(() -> lives(mc) != null, 30_000);
                    log("vidas al empezar: " + lives(mc));
                    checkKickSyntax(mc);

                    log("1) muerte de otro jugador (mismo mensaje que enviaría un servidor; no está en el marcador)");
                    mc.execute(() -> mc.gui.chatListener().handleSystemMessage(fakeDeath("RivalVortex"), false));
                    Thread.sleep(1750);
                    shot(mc); // "PERDIÓ UNA VIDA", LE QUEDAN 5
                    Thread.sleep(600);
                    shot(mc); // en el sitio del 5, el "-1"
                    Thread.sleep(750);
                    shot(mc); // LE QUEDAN 4
                    Thread.sleep(4300);

                    log("2) muerte real del jugador de la prueba (lava): el datapack le resta una vida");
                    mc.execute(() -> killLocalPlayer(mc));
                    Thread.sleep(3100);
                    shot(mc); // "PERDISTE UNA VIDA", TE QUEDAN 4
                    Thread.sleep(4300);
                    log("vidas después: " + lives(mc));

                    log("3) última vida: ELIMINADO");
                    String name = mc.player.getScoreboardName();
                    command(mc, "scoreboard players set " + name + " vidas 1");
                    Thread.sleep(1000);
                    killLocalPlayerNow(mc); // muerte directa: en el mundo demo, tras reaparecer, el jugador puede seguir protegido
                    Thread.sleep(1000);
                    serverReport(mc, name, "1 s después");
                    Thread.sleep(2100);
                    shot(mc); // ELIMINADO, X y SIN VIDAS
                    Thread.sleep(5000);
                    serverReport(mc, name, "8 s después");
                    mc.execute(() -> log("vidas: " + lives(mc) + ", modo de juego: " + mc.gameMode.getPlayerMode()
                        + " · " + com.vortexsafio.death.DeathAnnouncer.describe()));
                }
            } else if ("totem".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    totemTest(mc);
                }
            } else if ("ruleta".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    ruletaTest(mc);
                }
            } else if ("vacio".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    vacioTest(mc);
                }
            } else if ("warden".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    wardenTest(mc);
                }
            } else if ("cabeza".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    cabezaTest(mc);
                }
            } else if ("dias".equals(mode)) {
                Thread.sleep(2000);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(4000);
                    diasTest(mc);
                }
            } else if (mode.startsWith("music")) {
                Thread.sleep(6000);
                music(mc, "en el menú principal");
                if ("music-loop".equals(mode)) {
                    Thread.sleep(125_000); // más que la pista (2:00): si el bucle falla, se vería un nuevo arranque
                    music(mc, "2 minutos después");
                }
                // Conexión que falla al momento (puerto local cerrado): la música se apaga y vuelve.
                mc.execute(() -> ConnectScreen.startConnecting(mc.gui.screen(), mc, ServerAddress.parseString("127.0.0.1:1"),
                    new ServerData("Prueba", "127.0.0.1:1", ServerData.Type.OTHER), false, null));
                Thread.sleep(500);
                music(mc, "conectando");
                Thread.sleep(4500);
                music(mc, "tras no poder conectar");
                mc.execute(() -> mc.gui.setScreen(new TitleScreen()));
                Thread.sleep(1500);
                if (enterDemoWorld(mc)) {
                    Thread.sleep(6000);
                    music(mc, "dentro del mundo");
                }
            }
            Thread.sleep(3000);
            log("prueba terminada, cerrando");
            mc.execute(mc::stop);
        } catch (Exception e) {
            log("error en la prueba: " + e);
            Minecraft mc = Minecraft.getInstance();
            if (mc != null) mc.execute(mc::stop);
        }
    }

    /** Bloque donde está el jugador al empezar la prueba de los tótems: la escena se monta en coordenadas fijas. */
    private static volatile int[] totemBase;

    /**
     * Tótems especiales, sobre una plataforma en coordenadas fijas. Tótem creeper: cerdos a 2 bloques (debe morir) y a 5
     * (algo de daño), soporte de armadura, diamante en el suelo y cristal del End (no deben romperse) y bloques al lado;
     * en la mano principal, en la secundaria, un tótem normal y los dos a la vez. Después enderman, phantom, blaze,
     * wither (con un atacante), el botín del Wither y una captura con los cinco en la barra.
     */

    private static void totemTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        check(mc, "datapacks activos", "datapack list enabled");
        command(mc, "time set noon");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone_bricks", x - 7, y - 1, z - 7, x + 7, y - 1, z + 7));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 7, y, z - 7, x + 7, y + 4, z + 7));
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:glass", x + 1, y, z + 1));
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:oak_planks", x - 1, y, z - 1));

        totemRound(mc, p, "1) tótem creeper en la mano principal", null, null, true);
        totemRound(mc, p, "2) tótem creeper en la mano secundaria, espada en la principal", "minecraft:stone_sword", "creeper", false);
        check(mc, "la espada sigue en la mano principal", "execute if items entity " + p + " weapon.mainhand minecraft:stone_sword");
        totemRound(mc, p, "3) tótem normal en la secundaria: salva pero no explota (el cerdo cercano debe seguir con 10)", null, "minecraft:totem_of_undying", false);
        totemRound(mc, p, "4) tótem normal en la principal y creeper en la secundaria: salta el normal, sin explosión", "minecraft:totem_of_undying", "creeper", false);
        check(mc, "el tótem creeper sigue en la mano secundaria",
            "execute if items entity " + p + " weapon.offhand minecraft:totem_of_undying[minecraft:custom_data~{vortexsafio:{totem:\"creeper\"}}]");

        log("5) tótem enderman: debe teletransportarte lejos");
        resetRound(mc, p);
        command(mc, "execute as " + p + " run function vortexsafio:totems/dar/enderman");
        Thread.sleep(1500);
        hurtLocalPlayer(mc);
        Thread.sleep(1500);
        check(mc, "vida del jugador", "data get entity " + p + " Health");
        playerOffset(mc, "distancia al centro después de saltar (debe ser > 2)");

        log("6) tótem phantom: te lanza al aire y bajas con caída lenta, sin daño");
        resetRound(mc, p);
        command(mc, "execute as " + p + " run function vortexsafio:totems/dar/phantom");
        Thread.sleep(1500);
        hurtLocalPlayer(mc);
        Thread.sleep(1700);
        playerOffset(mc, "1,7 s después (altura sobre la plataforma)");
        check(mc, "efectos", "data get entity " + p + " active_effects");
        shot(mc); // desde el aire
        Thread.sleep(9000);
        playerOffset(mc, "10 s después (debe haber aterrizado)");
        check(mc, "vida del jugador (sin daño de caída)", "data get entity " + p + " Health");

        log("7) tótem blaze: lo cercano arde y no queda fuego en el suelo");
        resetRound(mc, p);
        scene(mc);
        command(mc, "execute as " + p + " run function vortexsafio:totems/dar/blaze");
        Thread.sleep(1500);
        hurtLocalPlayer(mc);
        Thread.sleep(400);
        shot(mc);
        check(mc, "fuego del cerdo a 2 bloques (ticks)", "data get entity @e[tag=cerca,limit=1] Fire");
        check(mc, "fuego del cerdo a 5 bloques (ticks)", "data get entity @e[tag=lejos,limit=1] Fire");
        check(mc, "fuego del jugador (no debe arder)", "data get entity " + p + " Fire");
        Thread.sleep(600);
        check(mc, "bloques de fuego que quedan (no debe haber)",
            String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air replace #minecraft:fire", x - 7, y, z - 7, x + 7, y + 3, z + 7));
        check(mc, "marcadores que quedan (no debe haber)", "execute if entity @e[type=minecraft:marker,tag=vs_totem_fuego]");
        check(mc, "diamante del suelo", "execute if entity @e[tag=objeto]");
        check(mc, "soporte de armadura", "execute if entity @e[tag=soporte]");

        log("8) tótem wither: el atacante recibe Wither y una rosa a sus pies");
        resetRound(mc, p);
        command(mc, String.format(Locale.ROOT, "summon minecraft:vindicator %d.5 %d %d.5 {NoAI:1b,Tags:[\"vs_test\",\"atacante\"]}", x + 3, y, z));
        command(mc, "execute as " + p + " run function vortexsafio:totems/dar/wither");
        Thread.sleep(1500);
        command(mc, "damage " + p + " 1000 minecraft:mob_attack by @e[tag=atacante,limit=1]");
        Thread.sleep(900);
        shot(mc);
        check(mc, "vida del jugador", "data get entity " + p + " Health");
        check(mc, "efectos del atacante (debe tener wither)", "data get entity @e[tag=atacante,limit=1] active_effects");
        check(mc, "posición del atacante", "data get entity @e[tag=atacante,limit=1] Pos");
        check(mc, "rosa del Wither a sus pies", "execute at @e[tag=atacante,limit=1] if block ~ ~ ~ minecraft:wither_rose");
        command(mc, "execute at @e[tag=atacante,limit=1] if block ~ ~ ~ minecraft:wither_rose run setblock ~ ~ ~ minecraft:air");

        log("9) botín del Wither: 1000 tiradas con un 0,5 % (deberían salir unos 5 tótems wither)");
        resetRound(mc, p);
        server.execute(() -> {
            for (int i = 0; i < 1000; i++) {
                server.getCommands().performPrefixedCommand(server.createCommandSourceStack().withSuppressedOutput(),
                    String.format(Locale.ROOT, "loot spawn %d.5 %d %d.5 loot minecraft:entities/wither", x + 3, y + 1, z));
            }
        });
        Thread.sleep(1500);
        check(mc, "tótems wither soltados",
            "execute if entity @e[type=minecraft:item,nbt={Item:{components:{\"minecraft:custom_data\":{vortexsafio:{totem:\"wither\"}}}}}]");

        log("10) los cinco tótems en la barra");
        resetRound(mc, p);
        for (String totem : new String[] {"creeper", "enderman", "blaze", "phantom", "wither"}) {
            command(mc, "execute as " + p + " run function vortexsafio:totems/dar/" + totem);
        }
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 -90 10", p, x, y, z));
        Thread.sleep(2000);
        shot(mc);
    }

    /**
     * Ruleta (datapack vortexsafio-ruleta), MOMENTO REVIIL con sus bufos y cuchara de resurrección (datapack de vidas).
     * test-core.js pone los dos datapacks en el mundo antes de crearlo.
     */
    private static void ruletaTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        check(mc, "datapacks activos", "datapack list enabled");
        command(mc, "time set noon");
        command(mc, "weather clear");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone_bricks", x - 7, y - 1, z - 7, x + 7, y - 1, z + 7));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 7, y, z - 7, x + 7, y + 4, z + 7));
        resetRound(mc, p);
        command(mc, "effect clear " + p);
        Thread.sleep(1500);

        log("0) datapacks del evento cargados (/function #vortexsafio:info)");
        command(mc, "execute as " + p + " run function #vortexsafio:info");

        log("1) ruleta normal que se para en el MOMENTO REVIIL (girar_reviil)");
        command(mc, "function vortexsafio:ruleta/girar_reviil");
        Thread.sleep(1200);
        mc.execute(() -> log("en pantalla: " + com.vortexsafio.ruleta.Ruleta.describe()));
        Thread.sleep(5200);
        shot(mc); // parada en rojo: "MOMENTO REVIIL"
        Thread.sleep(1400);
        mc.execute(() -> log("al empezar el MOMENTO REVIIL (7,6 s): " + com.vortexsafio.ruleta.Ruleta.describe()));
        Thread.sleep(500);
        mc.execute(() -> log("medio segundo después (la ruleta normal ya no debe estar): " + com.vortexsafio.ruleta.Ruleta.describe()));
        shot(mc); // animación del MOMENTO REVIIL sin la ruleta encima
        check(mc, "duración del MOMENTO REVIIL (segundos)", "bossbar get vortexsafio:reviil max");

        log("2) la primera ruleta del MOMENTO REVIIL gira sola al acabar la animación");
        Thread.sleep(5500);
        mc.execute(() -> log("en pantalla: " + com.vortexsafio.ruleta.Ruleta.describe()));
        shot(mc); // ruleta roja girando sola
        Thread.sleep(6500);
        command(mc, "execute as " + p + " run function vortexsafio:ruleta/bufos/estado");

        log("3) bufos de jugador al morir y reaparecer (no se deben perder)");
        command(mc, String.format(Locale.ROOT, "summon minecraft:zombie %d.5 %d %d.5 {NoAI:1b,Tags:[\"vs_test\",\"zombi\"]}", x + 4, y, z + 3));
        command(mc, "function vortexsafio:ruleta/bufos/zombis/activar");
        command(mc, "function vortexsafio:ruleta/bufos/caidas/activar");
        command(mc, "function vortexsafio:ruleta/bufos/salto/activar");
        command(mc, "function vortexsafio:ruleta/bufos/hambre/activar");
        command(mc, "function vortexsafio:ruleta/bufos/anfibios/activar");
        Thread.sleep(1500);
        check(mc, "velocidad del zombi (normal 0.23; con el bufo 0.345)", "attribute @e[tag=zombi,limit=1] minecraft:movement_speed get");
        check(mc, "zombi en el agua (con el bufo 1)", "attribute @e[tag=zombi,limit=1] minecraft:water_movement_efficiency get");
        check(mc, "salto antes de morir (normal 0.42; con el bufo 0.294)", "attribute " + p + " minecraft:jump_strength get");
        command(mc, "kill " + p);
        Thread.sleep(1500);
        mc.execute(() -> mc.player.respawn());
        Thread.sleep(3000);
        check(mc, "salto después de reaparecer (debe seguir en 0.294)", "attribute " + p + " minecraft:jump_strength get");
        check(mc, "caída después de reaparecer (debe seguir en 2)", "attribute " + p + " minecraft:fall_damage_multiplier get");
        check(mc, "efectos después de reaparecer (debe tener hambre)", "data get entity " + p + " active_effects");

        log("4) PIERNAS DE PLOMO se acaba sola (aquí se adelanta su cuenta atrás de 5 minutos)");
        command(mc, "scoreboard players set #bufo_11_t vs_ruleta 2"); // 11 = salto (orden de los bufos en make-ruleta.js)
        Thread.sleep(3500);
        check(mc, "estado de PIERNAS DE PLOMO (2 = acabado)", "scoreboard players get #bufo_11 vs_ruleta");
        check(mc, "salto (de vuelta a 0.42)", "attribute " + p + " minecraft:jump_strength get");
        check(mc, "caída (sigue en 2: los demás no se acaban)", "attribute " + p + " minecraft:fall_damage_multiplier get");

        log("5) AGUA ÁCIDA");
        resetRound(mc, p);
        command(mc, "effect clear " + p);
        command(mc, "function vortexsafio:ruleta/bufos/agua/activar");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:water", x, y, z));
        Thread.sleep(1200);
        check(mc, "vida al meterse en el agua", "data get entity " + p + " Health");
        Thread.sleep(2500);
        check(mc, "vida 2,5 s después (debe bajar)", "data get entity " + p + " Health");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:air", x, y, z));
        command(mc, "function vortexsafio:ruleta/bufos/agua/quitar");

        log("6) PUERTAS MALDITAS: abrir una puerta mata, salvo con un tótem en la mano");
        command(mc, "function vortexsafio:ruleta/bufos/puertas/activar");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:oak_door[half=lower,facing=west]", x + 2, y, z));
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:oak_door[half=upper,facing=west]", x + 2, y + 1, z));
        command(mc, "item replace entity " + p + " weapon.offhand with minecraft:totem_of_undying");
        check(mc, "vidas antes de la puerta", "scoreboard players get " + p + " vidas");
        Thread.sleep(1200);
        mc.execute(() -> {
            BlockPos door = new BlockPos(x + 2, y, z);
            log("abre la puerta con un tótem: " + mc.gameMode.useItemOn(mc.player, InteractionHand.MAIN_HAND,
                new BlockHitResult(Vec3.atCenterOf(door), Direction.WEST, door, false)));
        });
        Thread.sleep(1500);
        check(mc, "vidas con tótem (las mismas: el tótem le salva)", "scoreboard players get " + p + " vidas");
        check(mc, "tótem gastado (mano secundaria vacía)", "execute unless items entity " + p + " weapon.offhand *");
        Thread.sleep(1500); // fin de la invulnerabilidad tras el tótem
        mc.execute(() -> {
            BlockPos door = new BlockPos(x + 2, y, z);
            log("abre la puerta sin tótem: " + mc.gameMode.useItemOn(mc.player, InteractionHand.MAIN_HAND,
                new BlockHitResult(Vec3.atCenterOf(door), Direction.WEST, door, false)));
        });
        Thread.sleep(1500);
        check(mc, "vidas sin tótem (una menos)", "scoreboard players get " + p + " vidas");
        mc.execute(() -> mc.player.respawn());
        Thread.sleep(2500);
        command(mc, "function vortexsafio:ruleta/bufos/puertas/quitar");

        log("7) fin del MOMENTO REVIIL: los bufos desaparecen");
        command(mc, "function vortexsafio:ruleta/reviil_fin");
        Thread.sleep(1500);
        check(mc, "velocidad del zombi", "attribute @e[tag=zombi,limit=1] minecraft:movement_speed get");
        check(mc, "multiplicador de caída del jugador", "attribute " + p + " minecraft:fall_damage_multiplier get");
        check(mc, "contador (ya no debe existir)", "bossbar get vortexsafio:reviil value");
        command(mc, "effect clear " + p);
        resetRound(mc, p);

        log("5) cuchara de resurrección con un eliminado desconectado (RivalVortex)");
        command(mc, "scoreboard players set RivalVortex vidas 0");
        command(mc, "data modify storage vortexsafio:resurreccion eliminados append value {id:99,nombre:\"RivalVortex\"}");
        command(mc, "execute as " + p + " run function vortexsafio:resurreccion/dar/cuchara");
        Thread.sleep(1200);
        shot(mc); // la cuchara en la mano
        command(mc, "scoreboard players set " + p + " vs_usar_cos 1"); // como un clic derecho
        Thread.sleep(1200);
        mc.execute(() -> {
            Object screen = mc.gui.screen();
            log("pantalla abierta tras el clic: " + (screen == null ? "ninguna" : screen.getClass().getSimpleName()));
        });
        shot(mc); // el menú
        Thread.sleep(500);
        mc.execute(() -> mc.gui.setScreen(null));
        command(mc, "execute as " + p + " run trigger vs_revivir set 99");
        Thread.sleep(1200);
        check(mc, "vidas de RivalVortex (debe ser 1)", "scoreboard players get RivalVortex vidas");
        check(mc, "pendiente de volver", "data get storage vortexsafio:resurreccion pendientes");
        check(mc, "eliminados que quedan", "data get storage vortexsafio:resurreccion eliminados");
        check(mc, "cucharas que quedan (debe ser 0)", "clear " + p + " minecraft:carrot_on_a_stick 0");

        log("6) nombre de un eliminado de verdad (sale de una cabeza de jugador)");
        command(mc, "execute as " + p + " at @s run function vortexsafio:resurreccion/registrar");
        Thread.sleep(500);
        check(mc, "eliminados", "data get storage vortexsafio:resurreccion eliminados");
        check(mc, "número del jugador", "scoreboard players get " + p + " vs_id");

        log("7) el jugador eliminado vuelve al recuperar vidas: aparece donde lo revivieron");
        command(mc, "scoreboard players set " + p + " vs_expulsar 100000"); // que no lo expulse durante la prueba
        command(mc, "tag " + p + " add vs_eliminado");
        command(mc, "gamemode spectator " + p);
        command(mc, "scoreboard players set " + p + " vidas 0");
        command(mc, String.format(Locale.ROOT, "data modify storage vortexsafio:resurreccion pendientes append value {id:1,nombre:\"%s\",vidas:2,x:%d.5d,y:%d.0d,z:%d.5d,dim:\"minecraft:overworld\"}", p, x, y, z + 4));
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5", p, x, y + 6, z - 3));
        Thread.sleep(800);
        command(mc, "scoreboard players set " + p + " vidas 2");
        Thread.sleep(1500);
        shot(mc); // "¡HAS VUELTO!"
        check(mc, "en supervivencia", "execute if entity @a[name=" + p + ",gamemode=survival]");
        check(mc, "sigue marcado como eliminado (no debe)", "execute if entity @a[name=" + p + ",tag=vs_eliminado]");
        check(mc, String.format(Locale.ROOT, "posición (debe ser %d.5, %d, %d.5)", x, y, z + 4), "data get entity " + p + " Pos");
        command(mc, "scoreboard players set " + p + " vs_expulsar 0");
    }

    /**
     * Días de dificultad (datapack vortexsafio-dias, con el de tótems al lado). test-core.js pone los datapacks en el
     * mundo antes de crearlo.
     */
    private static void diasTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        check(mc, "datapacks activos", "datapack list enabled");
        command(mc, "gamerule minecraft:spawn_monsters false");
        command(mc, "time set midnight");
        command(mc, "weather clear");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone_bricks", x - 9, y - 1, z - 9, x + 9, y - 1, z + 9));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 9, y, z - 9, x + 9, y + 6, z + 9));
        resetRound(mc, p);
        Thread.sleep(1500);

        log("0) recién instalado: día 1");
        command(mc, "execute as " + p + " run function #vortexsafio:info");
        check(mc, "día (debe ser 1)", "scoreboard players get #dia vs_dias");
        check(mc, "dificultad (difícil)", "difficulty");
        check(mc, "dormir (100 = normal)", "gamerule minecraft:players_sleeping_percentage");

        log("1) día 40: todos los cambios");
        command(mc, "function vortexsafio:dias/poner {dia:40}");
        Thread.sleep(800);
        shot(mc); // "DÍA 30 · SIN REGENERACIÓN"
        check(mc, "dormir (101: no pasa la noche)", "gamerule minecraft:players_sleeping_percentage");
        check(mc, "regeneración natural (false)", "gamerule minecraft:natural_health_regeneration");
        Thread.sleep(1500);
        check(mc, "vida máxima del jugador (12)", "attribute " + p + " minecraft:max_health get");
        check(mc, "caída del jugador (1.5)", "attribute " + p + " minecraft:fall_damage_multiplier get");

        log("2) mobs");
        String[][] mobs = {
            {"spider", "arana"}, {"skeleton", "esqueleto"}, {"phantom", "phantom"}, {"creeper", "creeper"}, {"zombie", "zombi"},
            {"drowned", "ahogado"}, {"enderman", "enderman"}, {"ghast", "ghast"}, {"blaze", "blaze"}, {"slime", "slime"},
        };
        for (int i = 0; i < mobs.length; i++) {
            command(mc, String.format(Locale.ROOT, "summon minecraft:%s %d.5 %d %d.5 {NoAI:1b,PersistenceRequired:1b,Tags:[\"vs_test\",\"%s\"]}",
                mobs[i][0], x - 8 + (i % 5) * 4, y, z + (i < 5 ? 5 : -5), mobs[i][1]));
        }
        Thread.sleep(2000);
        shot(mc);
        check(mc, "araña: efecto al azar", "data get entity @e[tag=arana,limit=1] active_effects");
        check(mc, "esqueleto: flecha en la otra mano", "data get entity @e[tag=esqueleto,limit=1] equipment.offhand");
        check(mc, "phantom: tamaño (3-6)", "data get entity @e[tag=phantom,limit=1] size");
        check(mc, "phantom: vida máxima (30)", "attribute @e[tag=phantom,limit=1] minecraft:max_health get");
        check(mc, "creeper: mecha (20)", "data get entity @e[tag=creeper,limit=1] Fuse");
        check(mc, "creeper: explosión (4)", "data get entity @e[tag=creeper,limit=1] ExplosionRadius");
        check(mc, "zombi: armadura puesta", "data get entity @e[tag=zombi,limit=1] equipment");
        check(mc, "zombi: vida máxima (30)", "attribute @e[tag=zombi,limit=1] minecraft:max_health get");
        check(mc, "zombi: armadura (2+4+6 = 12+)", "attribute @e[tag=zombi,limit=1] minecraft:armor get");
        check(mc, "zombi: velocidad (0.23 × 1.15 = 0.2645)", "attribute @e[tag=zombi,limit=1] minecraft:movement_speed get");
        check(mc, "zombi: refuerzos (con +0.25)", "attribute @e[tag=zombi,limit=1] minecraft:spawn_reinforcements get");
        command(mc, "data modify entity @e[tag=zombi,limit=1] Health set value 10.0f");
        Thread.sleep(2600);
        check(mc, "zombi: se cura solo (vida 10 → 11 o más)", "data get entity @e[tag=zombi,limit=1] Health");
        check(mc, "ahogado: tridente", "data get entity @e[tag=ahogado,limit=1] equipment.mainhand");
        check(mc, "enderman: daño (7 × 1.5 = 10.5)", "attribute @e[tag=enderman,limit=1] minecraft:attack_damage get");
        check(mc, "ghast: potencia (3)", "data get entity @e[tag=ghast,limit=1] ExplosionPower");
        check(mc, "ghast: vida máxima (10 × 2.5 = 25)", "attribute @e[tag=ghast,limit=1] minecraft:max_health get");
        check(mc, "blaze: efectos (fuerza y resistencia)", "data get entity @e[tag=blaze,limit=1] active_effects");
        check(mc, "slime: escala (1.5)", "attribute @e[tag=slime,limit=1] minecraft:scale get");

        log("2b) jefes con nombre (invocados por el staff)");
        String[] jefes = {"bruto", "francotirador", "reina", "nigromante", "titan"};
        for (int i = 0; i < jefes.length; i++) {
            command(mc, String.format(Locale.ROOT, "execute positioned %d.5 %d %d.5 run function vortexsafio:dias/jefes/%s/invocar", x - 8 + i * 4, y, z + 8, jefes[i]));
            command(mc, "execute as @e[tag=vs_jefe_" + jefes[i] + "] run data merge entity @s {NoAI:1b,PersistenceRequired:1b}");
            command(mc, "tag @e[tag=vs_jefe_" + jefes[i] + "] add vs_test");
        }
        Thread.sleep(1500);
        shot(mc);
        for (String j : jefes) {
            check(mc, j + ": nombre", "data get entity @e[tag=vs_jefe_" + j + ",limit=1] CustomName");
            check(mc, j + ": vida máxima", "attribute @e[tag=vs_jefe_" + j + ",limit=1] minecraft:max_health get");
            check(mc, j + ": botín", "data get entity @e[tag=vs_jefe_" + j + ",limit=1] DeathLootTable");
        }
        check(mc, "titán: escala (2.2)", "attribute @e[tag=vs_jefe_titan,limit=1] minecraft:scale get");
        log("2c) habilidades: la reina pone arañas y la nigromante levanta zombis (con alguien a menos de 16 bloques)");
        command(mc, "effect give " + p + " minecraft:resistance 40 4 true");
        Thread.sleep(16_000);
        check(mc, "arañas de cueva (2 o más)", "execute store result score #test vs_dias if entity @e[type=minecraft:cave_spider]");
        check(mc, "zombis levantados (2 o más, sin contar al bruto ni al titán ni al zombi de prueba)", "execute store result score #test vs_dias if entity @e[type=minecraft:zombie,tag=!vs_test]");
        command(mc, "kill @e[type=minecraft:cave_spider]");
        command(mc, "kill @e[type=minecraft:zombie,tag=!vs_test]");
        command(mc, "kill @e[tag=vs_jefe_reina]");
        command(mc, "kill @e[tag=vs_jefe_nigromante]");
        command(mc, "kill @e[type=minecraft:item]");

        log("2d) el dragón del End (aquí en el mundo normal): triple de vida");
        command(mc, String.format(Locale.ROOT, "summon minecraft:ender_dragon %d.5 %d %d.5 {NoAI:1b,Tags:[\"vs_test\"]}", x, y + 30, z));
        Thread.sleep(1500);
        check(mc, "dragón: vida máxima (600)", "attribute @e[type=minecraft:ender_dragon,limit=1] minecraft:max_health get");
        command(mc, "kill @e[type=minecraft:ender_dragon]");

        log("2e) Corazón de Vortex: comérselo de verdad");
        command(mc, "effect clear " + p);
        command(mc, "execute as " + p + " run function vortexsafio:dias/dar/corazon");
        Thread.sleep(500);
        check(mc, "corazón en la mano", "data get entity " + p + " SelectedItem");
        mc.execute(() -> {
            mc.options.keyUse.setDown(true);
            mc.gameMode.useItem(mc.player, InteractionHand.MAIN_HAND);
        });
        Thread.sleep(2500);
        mc.execute(() -> mc.options.keyUse.setDown(false));
        Thread.sleep(800);
        check(mc, "corazones de Vortex comidos (1)", "scoreboard players get " + p + " vs_d_corazon");
        check(mc, "vida máxima (12 + 2 = 14)", "attribute " + p + " minecraft:max_health get");

        log("2f) noche de sangre");
        command(mc, "function vortexsafio:dias/noche_de_sangre");
        Thread.sleep(1500);
        shot(mc); // NOCHE DE SANGRE
        check(mc, "noche de sangre (1)", "scoreboard players get #sangre vs_dias");
        check(mc, "monstruos de la horda (3)", "execute store result score #test vs_dias if entity @e[tag=vs_d_horda]");
        command(mc, "time set minecraft:day");
        Thread.sleep(1500);
        check(mc, "al amanecer se acaba (0)", "scoreboard players get #sangre vs_dias");
        command(mc, "kill @e[tag=vs_d_horda]");
        // Que ningún monstruo suelto (arañas de cueva, mobs de las cuevas...) estropee el resto de la prueba
        command(mc, "kill @e[type=#vortexsafio:monstruos,tag=!vs_test]");
        command(mc, "kill @e[tag=vs_jefe_francotirador]");
        command(mc, "effect clear " + p);
        // Desde el día 39 todas las noches son de sangre: se marca que ya era de noche para que no empiece otra
        command(mc, "scoreboard players set #noche_antes vs_dias 1");
        command(mc, "time set minecraft:midnight");

        log("3) día 45: +25 % de vida y daño a los monstruos");
        command(mc, "function vortexsafio:dias/poner {dia:45}");
        Thread.sleep(2000);
        shot(mc); // "DÍA 35 · Monstruos +25 %"
        check(mc, "zombi: vida máxima (20 × 1.75 = 35)", "attribute @e[tag=zombi,limit=1] minecraft:max_health get");
        check(mc, "zombi: daño (3 × 1.25)", "attribute @e[tag=zombi,limit=1] minecraft:attack_damage get");

        log("4) mordiscos: golpe de zombi → hambre");
        command(mc, "effect clear " + p);
        command(mc, "damage " + p + " 1 minecraft:mob_attack by @e[tag=zombi,limit=1]");
        Thread.sleep(1500);
        check(mc, "efectos del jugador (hambre)", "data get entity " + p + " active_effects");

        log("5) piedra viva y perlas infestadas");
        command(mc, "scoreboard players set " + p + " vs_d_piedra 20");
        command(mc, "scoreboard players set " + p + " vs_d_perla 1");
        Thread.sleep(3500);
        check(mc, "piedra picada (ya contada)", "scoreboard players get " + p + " vs_d_piedra");
        check(mc, "peces plateados (al azar, ~1 de 20)", "execute store result score #test vs_dias if entity @e[type=minecraft:silverfish]");
        check(mc, "endermitas (2)", "execute store result score #test vs_dias if entity @e[type=minecraft:endermite]");
        command(mc, "kill @e[type=minecraft:silverfish]");
        command(mc, "kill @e[type=minecraft:endermite]");

        log("6) miedo a la oscuridad: una caja de piedra a oscuras");
        command(mc, "effect clear " + p);
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone hollow", x - 1, y + 10, z - 1, x + 1, y + 13, z + 1));
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5", p, x, y + 11, z));
        Thread.sleep(2500);
        check(mc, "efectos a oscuras (debilidad y lentitud)", "data get entity " + p + " active_effects");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 1, y + 10, z - 1, x + 1, y + 13, z + 1));
        resetRound(mc, p);

        log("7) muerte: tormenta de muerte y el caído se levanta");
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5", p, x + 3, y, z));
        killLocalPlayerNow(mc);
        Thread.sleep(300);
        check(mc, "zombis justo después de morir", "execute store result score #test vs_dias if entity @e[type=minecraft:zombie]");
        check(mc, "etiquetas del zombi más cercano", "execute at " + p + " run data get entity @n[type=minecraft:zombie] Tags");
        Thread.sleep(1200);
        check(mc, "tormenta (segundos: 45 días × 10 min = 27000)", "scoreboard players get #tormenta vs_dias");
        mc.execute(() -> mc.player.respawn());
        Thread.sleep(3000);
        // Mientras el jugador está muerto su zona no está cargada: el caído se comprueba al reaparecer
        check(mc, "caído: nombre", "data get entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] CustomName");
        check(mc, "caído: cabeza", "data get entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] equipment.head");
        check(mc, "caído: vida máxima (40 × 1.75 de la escala y la horda = 70)", "attribute @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] minecraft:max_health get");
        shot(mc);
        check(mc, "vida máxima tras reaparecer (14: el corazón de Vortex sigue)", "attribute " + p + " minecraft:max_health get");
        log("7b) tormenta asesina: rayos cerca de quien está al aire libre");
        command(mc, "effect give " + p + " minecraft:resistance 20 4 true");
        command(mc, "scoreboard players set #rayos vs_dias 0");
        Thread.sleep(7000);
        check(mc, "rayos caídos (1 o más)", "scoreboard players get #rayos vs_dias");
        command(mc, "kill @e[type=minecraft:zombie,tag=vs_dia_caido]");
        command(mc, "function vortexsafio:dias/tormenta_quitar");
        resetRound(mc, p);

        log("8) mala suerte: el tótem falla (aquí, siempre)");
        command(mc, "scoreboard players set #fallo vs_dias 100");
        command(mc, "kill @e[type=minecraft:zombie,tag=vs_dia_caido]");
        command(mc, "item replace entity " + p + " weapon.offhand with minecraft:totem_of_undying");
        Thread.sleep(500);
        hurtLocalPlayer(mc);
        Thread.sleep(1500);
        check(mc, "jugador muerto (Health 0)", "data get entity " + p + " Health");
        check(mc, "tótems que quedan (0)", "clear " + p + " minecraft:totem_of_undying 0");
        mc.execute(() -> mc.player.respawn());
        Thread.sleep(2500);
        check(mc, "vida tras reaparecer", "data get entity " + p + " Health");
        command(mc, "scoreboard players set #fallo vs_dias 0");
        check(mc, "fallo (0)", "scoreboard players get #fallo vs_dias");
        command(mc, "function vortexsafio:dias/tormenta_quitar");
        resetRound(mc, p);
        command(mc, "kill @e[type=minecraft:zombie,tag=vs_dia_caido]");
        command(mc, "item replace entity " + p + " weapon.offhand with minecraft:totem_of_undying");
        Thread.sleep(500);
        check(mc, "otra mano antes del golpe", "data get entity " + p + " equipment.offhand");
        hurtLocalPlayer(mc);
        Thread.sleep(300);
        check(mc, "vida justo después del golpe", "data get entity " + p + " Health");
        Thread.sleep(1200);
        check(mc, "con 0 % de fallo el tótem salva (Health > 0)", "data get entity " + p + " Health");

        log("9) /trigger dia y vuelta al día 1");
        command(mc, "execute as " + p + " run trigger dia");
        Thread.sleep(1500);
        shot(mc); // la lista en el chat
        command(mc, "kill @e[type=minecraft:zombie,tag=vs_dia_caido]");
        command(mc, String.format(Locale.ROOT, "summon minecraft:zombie %d.5 %d %d.5 {NoAI:1b,PersistenceRequired:1b,Tags:[\"vs_test\",\"zombi\"]}", x + 6, y, z));
        command(mc, String.format(Locale.ROOT, "summon minecraft:ghast %d.5 %d %d.5 {NoAI:1b,PersistenceRequired:1b,Tags:[\"vs_test\",\"ghast\"]}", x - 6, y + 2, z));
        Thread.sleep(1500);
        command(mc, "function vortexsafio:dias/poner {dia:1}");
        Thread.sleep(2000);
        check(mc, "dormir (100)", "gamerule minecraft:players_sleeping_percentage");
        check(mc, "regeneración natural (true)", "gamerule minecraft:natural_health_regeneration");
        check(mc, "vida máxima del jugador (20 + 2 del corazón = 22)", "attribute " + p + " minecraft:max_health get");
        check(mc, "zombi: vida máxima (20)", "attribute @e[tag=zombi,limit=1] minecraft:max_health get");
        check(mc, "zombi: velocidad (0.23)", "attribute @e[tag=zombi,limit=1] minecraft:movement_speed get");
        check(mc, "ghast: potencia (1)", "data get entity @e[tag=ghast,limit=1] ExplosionPower");

        log("10) el reloj: un día pasa al llegar a 24 h");
        command(mc, "scoreboard players set #seg vs_dias 86398");
        Thread.sleep(3500);
        check(mc, "día (debe ser 2)", "scoreboard players get #dia vs_dias");
        shot(mc); // "DÍA 2 · ARAÑAS MUTANTES"
    }

    /** Armadura del Vacío (nombre animado), Corazón de Vortex (textura y tope de 2) y los jefes que sueltan la armadura. */
    private static void vacioTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        command(mc, "gamerule minecraft:spawn_monsters false");
        command(mc, "time set minecraft:noon");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone_bricks", x - 8, y - 1, z - 8, x + 8, y - 1, z + 8));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 8, y, z - 8, x + 8, y + 5, z + 8));
        log("0) día 24: la armadura puesta no da corazones todavía");
        command(mc, "function vortexsafio:dias/poner {dia:24}");
        resetRound(mc, p);
        command(mc, "effect give " + p + " minecraft:resistance 600 4 true");
        command(mc, "execute as " + p + " run function vortexsafio:dias/dar/armadura");
        Thread.sleep(400);
        String[] ranuras = {"head", "chest", "legs", "feet"};
        for (int i = 0; i < 4; i++) {
            command(mc, "item replace entity " + p + " armor." + ranuras[i] + " from entity " + p + " hotbar." + i);
            command(mc, "item replace entity " + p + " hotbar." + i + " with minecraft:air");
        }
        Thread.sleep(2000);
        shot(mc); // aviso en la barra de acción
        check(mc, "vida máxima en el día 24 con las 4 piezas (16: 20 − 4 del día 10; la armadura aún no suma)", "attribute " + p + " minecraft:max_health get");
        command(mc, "function vortexsafio:dias/poner {dia:25}");
        Thread.sleep(2000);
        check(mc, "al llegar el día 25, con las 4 piezas (20: 20 − 8 + 8 del conjunto)", "attribute " + p + " minecraft:max_health get");
        check(mc, "sin empuje (1)", "attribute " + p + " minecraft:knockback_resistance get");
        check(mc, "sin empuje de explosiones (1)", "attribute " + p + " minecraft:explosion_knockback_resistance get");
        check(mc, "Resistencia II (amplifier 1, infinita)", "data get entity " + p + " active_effects");
        command(mc, "effect clear " + p + " minecraft:resistance");
        Thread.sleep(1500);
        check(mc, "tras beber leche vuelve la Resistencia II", "data get entity " + p + " active_effects");
        command(mc, "item replace entity " + p + " armor.head with minecraft:air");
        Thread.sleep(1500);
        check(mc, "quitando solo el yelmo (12: se pierde el bono)", "attribute " + p + " minecraft:max_health get");
        check(mc, "sin el yelmo: empuje (0.3 de la netherita)", "attribute " + p + " minecraft:knockback_resistance get");
        check(mc, "sin el yelmo: sin Resistencia", "data get entity " + p + " active_effects");
        shot(mc); // aviso "3/4 piezas"
        for (String r : ranuras) command(mc, "item replace entity " + p + " armor." + r + " with minecraft:air");
        Thread.sleep(1500);
        check(mc, "vida máxima en el día 25 sin armadura (12)", "attribute " + p + " minecraft:max_health get");

        log("1) la Armadura del Vacío puesta");
        command(mc, "execute as " + p + " run function vortexsafio:dias/dar/armadura");
        Thread.sleep(400);
        command(mc, "item replace entity " + p + " armor.head from entity " + p + " hotbar.0");
        command(mc, "item replace entity " + p + " armor.chest from entity " + p + " hotbar.1");
        command(mc, "item replace entity " + p + " armor.legs from entity " + p + " hotbar.2");
        command(mc, "item replace entity " + p + " armor.feet from entity " + p + " hotbar.3");
        for (int i = 0; i < 4; i++) command(mc, "item replace entity " + p + " hotbar." + i + " with minecraft:air");
        Thread.sleep(800);
        check(mc, "vida máxima con las 4 piezas (20)", "attribute " + p + " minecraft:max_health get");
        check(mc, "armadura (20)", "attribute " + p + " minecraft:armor get");
        check(mc, "yelmo: componentes", "data get entity " + p + " equipment.head.components");
        log("1b) la armadura puesta (aspecto de Warden), vista de frente");
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 180 0", p, x, y, z));
        mc.execute(() -> { mc.gui.setScreen(null); mc.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_FRONT); });
        Thread.sleep(10_500); // que se desvanezca el chat
        Thread.sleep(1500);
        shot(mc);
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 135 10", p, x, y, z));
        Thread.sleep(800);
        shot(mc); // de lado
        mc.execute(() -> mc.options.setCameraType(net.minecraft.client.CameraType.THIRD_PERSON_BACK));
        Thread.sleep(1000);
        shot(mc);
        mc.execute(() -> mc.options.setCameraType(net.minecraft.client.CameraType.FIRST_PERSON));

        log("2) nombre animado");
        command(mc, "execute as " + p + " run function vortexsafio:dias/dar/armadura");
        for (int i = 1; i < 4; i++) command(mc, "item replace entity " + p + " hotbar." + i + " with minecraft:air");
        Thread.sleep(600);
        mc.execute(() -> mc.player.getInventory().setSelectedSlot(1));
        Thread.sleep(100);
        mc.execute(() -> mc.player.getInventory().setSelectedSlot(0));
        for (int i = 0; i < 3; i++) {
            mc.execute(() -> log("nombre ahora: " + com.vortexsafio.vacio.VoidName.describe(mc.player.getMainHandItem().getHoverName())));
            Thread.sleep(450);
        }
        shot(mc);
        Thread.sleep(300);
        shot(mc);

        log("3) Corazón de Vortex: textura y como mucho 2");
        command(mc, "item replace entity " + p + " hotbar.0 with minecraft:air");
        command(mc, "execute as " + p + " run function vortexsafio:dias/dar/corazon");
        Thread.sleep(600);
        mc.execute(() -> mc.player.getInventory().setSelectedSlot(1));
        Thread.sleep(100);
        mc.execute(() -> mc.player.getInventory().setSelectedSlot(0));
        Thread.sleep(500);
        shot(mc); // el corazón amarillo en la mano
        for (int i = 0; i < 3; i++) command(mc, "execute as " + p + " run function vortexsafio:dias/corazon/comer");
        Thread.sleep(500);
        check(mc, "corazones comidos (2, aunque se coman 3)", "scoreboard players get " + p + " vs_d_corazon");
        check(mc, "vida máxima (20 + 4 = 24)", "attribute " + p + " minecraft:max_health get");
        check(mc, "yelmo puesto: irrompible", "data get entity " + p + " equipment.head.components.\"minecraft:unbreakable\"");

        log("4) los jefes de la armadura");
        String[] jefes = {"centinela", "caballero", "rey_ahogado", "vigia"};
        for (int i = 0; i < jefes.length; i++) {
            command(mc, String.format(Locale.ROOT, "execute positioned %d.5 %d %d.5 run function vortexsafio:dias/jefes/%s/invocar", x - 6 + i * 4, y, z + 6, jefes[i]));
            command(mc, "execute as @e[tag=vs_jefe_" + jefes[i] + "] run data merge entity @s {NoAI:1b}");
        }
        Thread.sleep(1500);
        shot(mc);
        for (String j : jefes) {
            check(mc, j + ": nombre", "data get entity @e[tag=vs_jefe_" + j + ",limit=1] CustomName");
            check(mc, j + ": vida máxima", "attribute @e[tag=vs_jefe_" + j + ",limit=1] minecraft:max_health get");
        }
        command(mc, "kill @e[type=minecraft:item]");
        for (String j : jefes) command(mc, "kill @e[tag=vs_jefe_" + j + "]");
        Thread.sleep(1500);
        check(mc, "piezas con /kill (0: no los mató un jugador)", "execute store result score #test vs_dias if entity @e[type=minecraft:item,nbt={Item:{components:{\"minecraft:custom_data\":{vortexsafio:{}}}}}]");
        log("4b) matados por un jugador: 25 de cada jefe (~15 % sueltan pieza)");
        command(mc, "kill @e[type=minecraft:item]");
        for (int n = 0; n < 25; n++) {
            for (int i = 0; i < jefes.length; i++) {
                command(mc, String.format(Locale.ROOT, "execute positioned %d.5 %d %d.5 run function vortexsafio:dias/jefes/%s/invocar", x - 6 + i * 4, y, z + 6, jefes[i]));
            }
        }
        command(mc, "execute as @e[tag=vs_dia_jefe] run data merge entity @s {NoAI:1b}");
        Thread.sleep(500);
        check(mc, "jefes invocados (100)", "execute store result score #test vs_dias if entity @e[tag=vs_dia_jefe]");
        command(mc, "execute as @e[tag=vs_dia_jefe] run damage @s 1000 minecraft:player_attack by " + p);
        Thread.sleep(1500);
        check(mc, "jefes que quedan (0)", "execute store result score #test vs_dias if entity @e[tag=vs_dia_jefe]");
        check(mc, "piezas soltadas de 100 (~15)", "execute store result score #test vs_dias if entity @e[type=minecraft:item,nbt={Item:{components:{\"minecraft:custom_data\":{vortexsafio:{}}}}}]");
        for (String pieza : new String[] {"casco", "peto", "grebas", "botas"}) {
            check(mc, "suelta: " + pieza, "execute store result score #test vs_dias if entity @e[type=minecraft:item,nbt={Item:{components:{\"minecraft:custom_data\":{vortexsafio:{vacio:\"" + pieza + "\"}}}}}]");
        }
    }

    /** Alma del Warden: al morir junto a un chillador muerto, el chillador revive y sale el «Warden Resucitado». */
    private static void wardenTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        command(mc, "gamerule minecraft:spawn_monsters false");
        command(mc, "time set minecraft:noon");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:deepslate", x - 10, y - 5, z - 4, x + 10, y - 1, z + 12));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 10, y, z - 4, x + 10, y + 6, z + 12));
        resetRound(mc, p);
        command(mc, "effect give " + p + " minecraft:resistance 600 4 true");
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 0 20", p, x, y, z));

        log("1) un chillador vivo (can_summon=true) no cuenta: no pasa nada");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:sculk_shrieker[can_summon=true]", x + 3, y, z + 8));
        command(mc, String.format(Locale.ROOT, "summon minecraft:warden %d.5 %d %d.5 {Health:1.0f,NoAI:1b,Tags:[\"vs_test\"]}", x, y, z + 5));
        Thread.sleep(500);
        command(mc, "damage @e[type=minecraft:warden,limit=1] 50 minecraft:player_attack by " + p);
        Thread.sleep(2500);
        check(mc, "almas (0)", "execute store result score #test vs_dias if entity @e[type=minecraft:marker,tag=vs_w_alma]");
        check(mc, "wardens (0)", "execute store result score #test vs_dias if entity @e[type=minecraft:warden]");

        log("2) un chillador muerto (can_summon=false) a 6 bloques: el alma vuela y revive");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:sculk_shrieker[can_summon=false]", x - 4, y, z + 9));
        command(mc, String.format(Locale.ROOT, "summon minecraft:warden %d.5 %d %d.5 {Health:1.0f,NoAI:1b,Tags:[\"vs_test\"]}", x, y, z + 5));
        Thread.sleep(500);
        command(mc, "damage @e[type=minecraft:warden,limit=1] 50 minecraft:player_attack by " + p);
        Thread.sleep(700);
        check(mc, "almas volando (1)", "execute store result score #test vs_dias if entity @e[type=minecraft:marker,tag=vs_w_alma]");
        shot(mc);
        Thread.sleep(1500);
        check(mc, "chillador revivido (can_summon=true)", String.format(Locale.ROOT, "execute if block %d %d %d minecraft:sculk_shrieker[can_summon=true]", x - 4, y, z + 9));
        check(mc, "warden saliendo: nombre", "data get entity @e[type=minecraft:warden,limit=1] CustomName");
        check(mc, "warden saliendo: posición", "data get entity @e[type=minecraft:warden,limit=1] Pos");
        shot(mc);
        Thread.sleep(800);
        shot(mc);
        Thread.sleep(1500);
        check(mc, "warden fuera: NoAI (0) y posición", "data get entity @e[type=minecraft:warden,limit=1] NoAI");
        check(mc, "warden fuera: posición (encima del chillador)", "data get entity @e[type=minecraft:warden,limit=1] Pos");
        check(mc, "warden fuera: enfado", "data get entity @e[type=minecraft:warden,limit=1] anger");
        check(mc, "warden fuera: vida máxima (1000)", "attribute @e[type=minecraft:warden,limit=1] minecraft:max_health get");
        check(mc, "warden fuera: vida (1000)", "data get entity @e[type=minecraft:warden,limit=1] Health");
        check(mc, "warden fuera: Fuerza II y Resistencia II", "data get entity @e[type=minecraft:warden,limit=1] active_effects");
        check(mc, "oscuridad en el jugador", "data get entity " + p + " active_effects");
        check(mc, "marcas que quedan (1: la sombra del Warden nuevo)", "execute store result score #test vs_dias if entity @e[type=minecraft:marker]");
        shot(mc);

        log("3) el comando del staff para probarlo");
        command(mc, "kill @e[type=minecraft:warden]");
        Thread.sleep(500);
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 180 10", p, x, y, z));
        command(mc, "execute as " + p + " at @s run function vortexsafio:dias/alma/probar");
        Thread.sleep(500);
        command(mc, "damage @e[type=minecraft:warden,limit=1] 50 minecraft:player_attack by " + p);
        Thread.sleep(4500);
        check(mc, "warden resucitado (nombre)", "data get entity @e[type=minecraft:warden,limit=1] CustomName");
    }

    /** La cabeza que suelta un caído dice cuándo, de qué y a manos de quién murió. */
    private static void cabezaTest(Minecraft mc) throws InterruptedException {
        String p = mc.player.getScoreboardName();
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) totemBase = new int[] {player.getBlockX(), player.getBlockY() + 3, player.getBlockZ()};
        });
        waitUntil(() -> totemBase != null, 10_000);
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        command(mc, "gamerule minecraft:spawn_monsters false");
        command(mc, "gamerule minecraft:immediate_respawn true");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:stone_bricks", x - 6, y - 1, z - 6, x + 6, y - 1, z + 6));
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 6, y, z - 6, x + 6, y + 4, z + 6));
        command(mc, "function vortexsafio:dias/poner {dia:17}");
        command(mc, "scoreboard players set #noche_antes vs_dias 1");
        command(mc, "time set minecraft:midnight");
        resetRound(mc, p);
        Thread.sleep(1500);

        log("1) muerte a golpes de un zombi, a medianoche (debe poner 0:00, A golpes, Asesino: Zombi)");
        command(mc, String.format(Locale.ROOT, "summon minecraft:zombie %d.5 %d %d.5 {NoAI:1b,Tags:[\"vs_test\",\"pegon\"]}", x + 2, y, z));
        Thread.sleep(1200);
        command(mc, "damage " + p + " 1000 minecraft:mob_attack by @e[tag=pegon,limit=1]");
        Thread.sleep(2500);
        check(mc, "cabeza del caído", "data get entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] equipment.head.components");
        command(mc, "item replace entity " + p + " weapon.mainhand from entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] armor.head");
        command(mc, "kill @e[type=minecraft:zombie]");
        Thread.sleep(800);
        mc.execute(() -> mc.gui.setScreen(new net.minecraft.client.gui.screens.inventory.InventoryScreen(mc.player)));
        Thread.sleep(1200);
        shot(mc); // la cabeza en el inventario (para ver el texto hay que pasar el ratón por encima)
        mc.execute(() -> mc.gui.setScreen(null));

        log("2) muerte en lava, sin nadie atacando (Lava, sin Asesino)");
        resetRound(mc, p);
        command(mc, "time set 6000");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:lava", x, y, z));
        Thread.sleep(9000);
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:air", x, y, z));
        Thread.sleep(1500);
        check(mc, "cabeza del caído (lava, a las 12:xx)", "data get entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] equipment.head.components");

        log("3) la cabeza colocada (suelo y pared) y rota conserva la información de la muerte");
        command(mc, String.format(Locale.ROOT, "fill %d %d %d %d %d %d minecraft:air", x - 6, y, z - 6, x + 6, y + 4, z + 6)); // la lava que corría
        command(mc, "effect give " + p + " minecraft:fire_resistance 60 0 true");
        command(mc, "effect give " + p + " minecraft:resistance 60 4 true");
        Thread.sleep(1000);
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 0 30", p, x, y, z));
        command(mc, "kill @e[type=minecraft:item]");
        command(mc, String.format(Locale.ROOT, "setblock %d %d %d minecraft:stone_bricks", x - 2, y, z + 2));
        int[][] sitios = {{x, y - 1, z + 2, 0}, {x - 2, y, z + 2, 1}}; // suelo (cara de arriba) y pared (cara este)
        for (int[] s : sitios) {
            command(mc, "item replace entity " + p + " weapon.mainhand from entity @e[type=minecraft:zombie,tag=vs_dia_caido,limit=1] armor.head");
            Thread.sleep(600);
            BlockPos apoyo = new BlockPos(s[0], s[1], s[2]);
            Direction cara = s[3] == 0 ? Direction.UP : Direction.EAST;
            BlockPos cabeza = apoyo.relative(cara);
            mc.execute(() -> log("coloca la cabeza: " + mc.gameMode.useItemOn(mc.player, InteractionHand.MAIN_HAND,
                new BlockHitResult(Vec3.atCenterOf(apoyo).relative(cara, 0.5), cara, apoyo, false))));
            Thread.sleep(1000);
            String pos = cabeza.getX() + " " + cabeza.getY() + " " + cabeza.getZ();
            check(mc, "bloque colocado (" + (s[3] == 0 ? "suelo" : "pared") + ")", "data get block " + pos);
            check(mc, "es cabeza de pared", "execute if block " + pos + " minecraft:player_wall_head");
            shot(mc);
            command(mc, "setblock " + pos + " minecraft:air destroy");
            Thread.sleep(1000);
            check(mc, "cabezas sueltas en el mundo", "execute store result score #test vs_dias if entity @e[type=minecraft:item,nbt={Item:{id:\"minecraft:player_head\"}}]");
            check(mc, "cabezas en el inventario", "clear " + p + " minecraft:player_head 0");
            check(mc, "cabeza al romperla (debe llevar la descripción)", "data get entity @e[type=minecraft:item,nbt={Item:{id:\"minecraft:player_head\"}},limit=1] Item.components");
            command(mc, "kill @e[type=minecraft:item]");
        }
    }

    /** Deja al jugador en el centro mirando al este, sin efectos, con el inventario vacío y sin restos de la ronda anterior. */
    private static void resetRound(Minecraft mc, String p) {
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        command(mc, "kill @e[tag=vs_test]");
        command(mc, "kill @e[type=minecraft:item,distance=..20," + "x=" + x + ",y=" + y + ",z=" + z + "]");
        command(mc, "clear " + p);
        command(mc, "effect clear " + p);
        command(mc, String.format(Locale.ROOT, "tp %s %d.5 %d %d.5 -90 20", p, x, y, z));
        // Quieto durante la ronda aunque alguien toque la ventana del juego (no cambia nada del tótem)
        command(mc, "effect give " + p + " minecraft:slowness 8 255 true");
    }

    /** Cerdos quietos a 2 y 5 bloques al este, soporte de armadura, diamante en el suelo y cristal del End. */
    private static void scene(Minecraft mc) {
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        String tags = ",Tags:[\"vs_test\",\"%s\"]}";
        command(mc, String.format(Locale.ROOT, "summon minecraft:pig %d.5 %d %d.5 {NoAI:1b" + tags, x + 2, y, z, "cerca"));
        command(mc, String.format(Locale.ROOT, "summon minecraft:pig %d.5 %d %d.5 {NoAI:1b" + tags, x + 5, y, z, "lejos"));
        command(mc, String.format(Locale.ROOT, "summon minecraft:armor_stand %d.5 %d %d.5 {NoGravity:1b" + tags, x - 2, y, z, "soporte"));
        command(mc, String.format(Locale.ROOT, "summon minecraft:item %d.5 %d %d.5 {Item:{id:\"minecraft:diamond\",count:1},PickupDelay:32767" + tags, x, y, z - 2, "objeto"));
        command(mc, String.format(Locale.ROOT, "summon minecraft:end_crystal %d.5 %d %d.5 {ShowBottom:0b" + tags, x - 2, y, z + 2, "cristal"));
    }

    /** Distancia del jugador al centro de la plataforma (horizontal) y altura sobre ella. */
    private static void playerOffset(Minecraft mc, String label) {
        IntegratedServer server = mc.getSingleplayerServer();
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player == null) return;
            double dx = player.getX() - (totemBase[0] + 0.5), dz = player.getZ() - (totemBase[2] + 0.5);
            log(String.format(Locale.ROOT, "· %s: %.1f bloques en horizontal, %.1f de altura", label,
                Math.sqrt(dx * dx + dz * dz), player.getY() - totemBase[1]));
        });
    }

    /**
     * Una ronda: el jugador en el centro mirando al este; cerdos quietos a 2 y 5 bloques al este, soporte de armadura,
     * diamante en el suelo y cristal del End al lado; daño mortal y comprobaciones. "creeper" = tótem creeper.
     */
    private static void totemRound(Minecraft mc, String p, String title, String mainhand, String offhand, boolean shots)
            throws InterruptedException {
        int x = totemBase[0], y = totemBase[1], z = totemBase[2];
        log(title);
        resetRound(mc, p);
        scene(mc);
        if (mainhand == null && offhand == null) {
            command(mc, "execute as " + p + " run function vortexsafio:totems/dar/creeper"); // a la mano principal (inventario vacío)
        }
        if (mainhand != null) giveTo(mc, p, "weapon.mainhand", mainhand);
        if (offhand != null) giveTo(mc, p, "weapon.offhand", offhand);
        Thread.sleep(1500);
        if (shots) shot(mc); // el tótem en la mano y en la barra
        hurtLocalPlayer(mc);
        Thread.sleep(120);
        check(mc, "vida del cerdo cercano 0,1 s después", "data get entity @e[tag=cerca,limit=1] Health");
        Thread.sleep(230);
        if (shots) shot(mc); // animación del tótem
        Thread.sleep(550);
        if (shots) shot(mc);
        Thread.sleep(2200);
        check(mc, "vida del jugador", "data get entity " + p + " Health");
        check(mc, "posición del jugador (debe seguir en el centro)", "data get entity " + p + " Pos");
        check(mc, "cerdo a 2 bloques vivo", "execute if entity @e[tag=cerca]");
        check(mc, "vida del cerdo a 2 bloques", "data get entity @e[tag=cerca,limit=1] Health");
        check(mc, "vida del cerdo a 5 bloques", "data get entity @e[tag=lejos,limit=1] Health");
        check(mc, "soporte de armadura", "execute if entity @e[tag=soporte]");
        check(mc, "diamante del suelo", "execute if entity @e[tag=objeto]");
        check(mc, "diamante vuelve a ser vulnerable", "data get entity @e[tag=objeto,limit=1] Invulnerable");
        check(mc, "cristal del End", "execute if entity @e[tag=cristal]");
        check(mc, "bloque de cristal", String.format(Locale.ROOT, "execute if block %d %d %d minecraft:glass", x + 1, y, z + 1));
        check(mc, "tablones", String.format(Locale.ROOT, "execute if block %d %d %d minecraft:oak_planks", x - 1, y, z - 1));
        check(mc, "suelo bajo el jugador", String.format(Locale.ROOT, "execute if block %d %d %d minecraft:stone_bricks", x, y - 1, z));
        check(mc, "detonadores que quedan (debe ser 0)", "clear " + p + " minecraft:stick 0");
    }

    private static void giveTo(Minecraft mc, String p, String slot, String item) {
        if ("creeper".equals(item)) command(mc, "loot replace entity " + p + " " + slot + " loot vortexsafio:totems/creeper");
        else command(mc, "item replace entity " + p + " " + slot + " with " + item);
    }

    /** Daño mortal (genérico, no atraviesa tótems) en el servidor integrado. */
    private static void hurtLocalPlayer(Minecraft mc) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server == null || mc.player == null) return;
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) player.hurtServer(player.level(), player.damageSources().generic(), 1000f);
        });
    }

    /** Ejecuta un comando en el servidor y deja su resultado en el registro, precedido de una etiqueta. */
    private static void check(Minecraft mc, String label, String command) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server == null) return;
        server.execute(() -> {
            log("· " + label + ":");
            server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), command);
        });
    }

    /** Igual que el botón original del modo demo: crea y abre el mundo "Demo_World". */
    private static boolean enterDemoWorld(Minecraft mc) throws InterruptedException {
        log("creando un mundo demo nuevo");
        mc.execute(() -> {
            try {
                mc.createWorldOpenFlows().createFreshLevel("Demo_World", MinecraftServer.DEMO_SETTINGS,
                    WorldOptions.DEMO_OPTIONS, WorldPresets::createNormalWorldDimensions, mc.gui.screen());
            } catch (Exception e) {
                log("no se pudo crear el mundo: " + e);
            }
        });
        try {
            waitUntil(() -> mc.player != null && mc.level != null, 90_000);
        } catch (IllegalStateException e) {
            Object screen = mc.gui.screen();
            log("el mundo no cargó; pantalla actual: " + (screen == null ? "ninguna" : screen.getClass().getName()));
            shot(mc);
            return false;
        }
        log("dentro del mundo");
        // El modo demo abre su pantalla de bienvenida, que pausa el mundo: se cierra para que el servidor siga avanzando.
        Thread.sleep(1500);
        mc.execute(() -> {
            Object screen = mc.gui.screen();
            if (screen != null) {
                log("cerrando la pantalla abierta al entrar: " + screen.getClass().getSimpleName());
                mc.gui.setScreen(null);
            }
        });
        return true;
    }

    /** Mensaje de muerte como el que envía el servidor: "X fue asesinado por Zombi", con X identificado como jugador. */
    private static Component fakeDeath(String name) {
        UUID id = UUID.nameUUIDFromBytes(("OfflinePlayer:" + name).getBytes(StandardCharsets.UTF_8));
        Component victim = Component.literal(name).withStyle(style -> style.withHoverEvent(
            new HoverEvent.ShowEntity(new HoverEvent.EntityTooltipInfo(EntityTypes.PLAYER, id, Component.literal(name)))));
        return Component.translatable("death.attack.mob", victim, Component.translatable("entity.minecraft.zombie"));
    }

    /** Copia el datapack de vidas (-Dvortexsafio.test.datapack) en el mundo de prueba y hace /reload. */
    private static void installLivesDatapack(Minecraft mc) throws Exception {
        String zip = System.getProperty("vortexsafio.test.datapack");
        IntegratedServer server = mc.getSingleplayerServer();
        if (zip == null || server == null) {
            log("sin datapack de vidas (se usará la cuenta local)");
            return;
        }
        Path dir = server.getWorldPath(LevelResource.DATAPACK_DIR);
        Path target = dir.resolve("vortexsafio-vidas.zip");
        if (Files.exists(target)) {
            log("el mundo de prueba ya tenía el datapack de vidas");
            return; // ya cargado (y Windows no deja sobrescribirlo mientras el mundo está abierto)
        }
        Files.createDirectories(dir);
        Files.copy(Path.of(zip), target, StandardCopyOption.REPLACE_EXISTING);
        command(mc, "reload");
        log("datapack de vidas instalado en el mundo de prueba (/reload)");
    }

    private static void command(Minecraft mc, String command) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server != null) server.execute(() -> server.getCommands().performPrefixedCommand(server.createCommandSourceStack(), command));
    }

    /** Comprueba que la línea de /kick del datapack es correcta con permisos de administrador (sin ejecutarla). */
    private static void checkKickSyntax(Minecraft mc) throws Exception {
        String zip = System.getProperty("vortexsafio.test.datapack");
        IntegratedServer server = mc.getSingleplayerServer();
        if (zip == null || server == null) return;
        String line;
        try (java.util.zip.ZipFile file = new java.util.zip.ZipFile(zip)) {
            java.util.zip.ZipEntry entry = file.getEntry("data/vortexsafio/function/expulsar.mcfunction");
            if (entry == null) {
                log("el datapack no expulsa (onNoLives = spectator)");
                return;
            }
            line = new String(file.getInputStream(entry).readAllBytes(), StandardCharsets.UTF_8).trim();
        }
        String command = line;
        server.execute(() -> {
            var parse = server.getCommands().getDispatcher().parse(command, server.createCommandSourceStack());
            boolean ok = !parse.getReader().canRead() && parse.getExceptions().isEmpty();
            log("línea de expulsión con permisos de administrador: " + (ok ? "correcta" : "ERROR " + parse.getExceptions()) + " → " + command);
        });
    }

    /** Estado del datapack en el servidor: funciones cargadas, etiqueta de expulsión y cuenta atrás. */
    private static void serverReport(Minecraft mc, String player, String when) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server == null) return;
        server.execute(() -> {
            StringBuilder sb = new StringBuilder("servidor " + when + ":");
            for (String fn : new String[] {"tick", "perder_vida", "eliminado", "expulsar"}) {
                sb.append(' ').append(fn).append('=')
                    .append(server.getFunctions().get(Identifier.fromNamespaceAndPath("vortexsafio", fn)).isPresent() ? "ok" : "no");
            }
            sb.append(", etiqueta expulsar=").append(server.getFunctions().getTag(Identifier.fromNamespaceAndPath("vortexsafio", "expulsar")).size());
            for (String objectiveName : new String[] {"vidas", "vs_expulsar"}) {
                Objective objective = server.getScoreboard().getObjective(objectiveName);
                ReadOnlyScoreInfo score = objective == null ? null : server.getScoreboard().getPlayerScoreInfo(ScoreHolder.forNameOnly(player), objective);
                sb.append(", ").append(objectiveName).append('=').append(score == null ? "-" : String.valueOf(score.value()));
            }
            log(sb.toString());
        });
    }

    /** Vidas del jugador de la prueba según el marcador que ve el cliente. */
    private static Integer lives(Minecraft mc) {
        if (mc.level == null || mc.player == null) return null;
        Scoreboard board = mc.level.getScoreboard();
        Objective objective = board.getObjective("vidas");
        if (objective == null) return null;
        ReadOnlyScoreInfo score = board.getPlayerScoreInfo(ScoreHolder.forNameOnly(mc.player.getScoreboardName()), objective);
        return score == null ? null : score.value();
    }

    /** El servidor integrado le hace daño de lava al jugador: muerte real, con su mensaje real. */
    private static void killLocalPlayer(Minecraft mc) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server == null || mc.player == null) {
            log("no hay servidor integrado");
            return;
        }
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player != null) player.hurtServer(player.level(), player.damageSources().lava(), 1000f);
        });
    }

    /** Muerte directa en el servidor integrado (mensaje de muerte, estadística y marcador como una muerte normal). */
    private static void killLocalPlayerNow(Minecraft mc) {
        IntegratedServer server = mc.getSingleplayerServer();
        if (server == null || mc.player == null) return;
        UUID id = mc.player.getUUID();
        server.execute(() -> {
            ServerPlayer player = server.getPlayerList().getPlayer(id);
            if (player == null) return;
            player.setHealth(0f);
            player.die(player.damageSources().genericKill());
        });
    }

    private static void music(Minecraft mc, String when) {
        mc.execute(() -> log("música del menú " + when + ": " + MenuMusic.describe()));
    }

    private static void shot(Minecraft mc) {
        mc.execute(() -> Screenshot.grab(mc.gameDirectory, mc.gameRenderer.mainRenderTarget(),
            message -> log("captura: " + message.getString())));
    }

    private static void waitUntil(BooleanSupplier condition, long timeoutMs) throws InterruptedException {
        long end = System.currentTimeMillis() + timeoutMs;
        while (!condition.getAsBoolean()) {
            if (System.currentTimeMillis() > end) throw new IllegalStateException("tiempo de espera agotado");
            Thread.sleep(250);
        }
    }

    private static void log(String message) {
        System.out.println("[VortexSafio] Test: " + message);
    }
}
