package com.vortexsafio.death;

import java.io.Reader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.Collection;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.Properties;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import java.util.regex.PatternSyntaxException;

import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.multiplayer.ClientPacketListener;
import net.minecraft.client.multiplayer.PlayerInfo;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.resources.DefaultPlayerSkin;
import net.minecraft.client.resources.sounds.AbstractSoundInstance;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.HoverEvent;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.EntityTypes;
import net.minecraft.world.entity.player.PlayerSkin;
import net.minecraft.world.level.GameType;
import net.minecraft.world.scores.Objective;
import net.minecraft.world.scores.ReadOnlyScoreInfo;
import net.minecraft.world.scores.ScoreHolder;
import net.minecraft.world.scores.Scoreboard;

/**
 * Animación de muerte del evento: cuando muere un jugador, todos los que juegan con el launcher
 * lo ven en pantalla: su cara sobre el vórtice, "PERDISTE UNA VIDA" (o "ELIMINADO" si era la
 * última), nombre, causa y el contador de vidas, que pasa de 5 a 4, de 4 a 3...
 *
 * Se detecta con el mensaje de muerte que el servidor envía a todos los jugadores, como en vanilla
 * ("X fue asesinado por..."), así que funciona en cualquier servidor que mantenga los mensajes de
 * muerte (gamerule showDeathMessages). Para servidores con plugins que los cambian, el launcher
 * puede indicar un patrón propio (chatPattern).
 *
 * Las vidas las lleva el servidor (datapack server/vortexsafio-vidas.zip: marcador "vidas" visible
 * en el Tab, así que llega a todos los clientes). Si el servidor no lo tiene, el mod cuenta las
 * muertes que ve, empezando por las vidas iniciales de la configuración.
 */
public final class DeathAnnouncer {
    static final float EXIT_SECONDS = 1.1f;
    /** Momento de la animación en que se resta la vida (5 → 4). */
    static final float SWAP_SECONDS = 2.1f;
    private static final SoundEvent STING = SoundEvent.createVariableRangeEvent(Identifier.fromNamespaceAndPath("vortexsafio", "death.sting"));
    private static final SoundEvent VORTEX = SoundEvent.createVariableRangeEvent(Identifier.fromNamespaceAndPath("vortexsafio", "death.vortex"));
    private static final long DUPLICATE_NS = 2_000_000_000L;
    private static final long RECENT_NS = 60_000_000_000L;

    /** Una muerte que se va a mostrar (o se está mostrando). */
    static final class Death {
        final UUID id;
        final String name; // nombre del perfil: también es su nombre en el marcador
        final String cause;
        final PlayerSkin skinAtDeath;
        final boolean local;
        final int remaining;
        final boolean fromServer; // las vidas vienen del marcador del servidor
        final int livesBefore;
        int livesAfter;
        boolean confirmed; // ya se sabe (o se ha decidido) cuántas vidas le quedan
        boolean eliminated; // se fija al confirmar: título "ELIMINADO" y la X
        boolean rechecked;
        long start;
        long endAt;
        boolean vortexPlayed;

        Death(UUID id, String name, String cause, PlayerSkin skinAtDeath, boolean local, int remaining,
              boolean fromServer, int livesBefore, int livesAfter, boolean confirmed) {
            this.id = id;
            this.name = name;
            this.cause = cause;
            this.skinAtDeath = skinAtDeath;
            this.local = local;
            this.remaining = remaining;
            this.fromServer = fromServer;
            this.livesBefore = livesBefore;
            this.livesAfter = livesAfter;
            this.confirmed = confirmed;
            this.eliminated = livesAfter <= 0;
        }
    }

    private record Victim(UUID id, String name, String cause) {}

    /** Últimas vidas vistas de cada jugador en el marcador (para saber si el servidor ya restó la vida). */
    private static final class LivesTrack {
        int value;
        Integer previous;
        long changedAt;
    }

    private static final ArrayDeque<Death> QUEUE = new ArrayDeque<>();
    private static final Map<UUID, Long> RECENT = new HashMap<>();
    private static final Map<String, LivesTrack> TRACK = new HashMap<>();
    private static long lastPoll;
    private static Properties localDeaths;
    private static Death current;
    private static int shown;

    // Configuración (config/vortexsafio-death.properties, la escribe el launcher)
    private static boolean loaded;
    static boolean enabled = true;
    static String title = "PERDISTE UNA VIDA";
    static String titleOthers = "PERDIÓ UNA VIDA";
    static String titleEliminated = "ELIMINADO";
    static int lives = 5;
    static String livesObjective = "vidas";
    static String eventName = "VortexSafio";
    static float duration = 6.5f;
    static boolean showRemaining = true;
    static float volume = 1f;
    private static Pattern chatPattern;

    private DeathAnnouncer() {}

    // ------------------------------------------------------------ configuración

    /** Al arrancar el juego (desde el inicializador del mod): lee la configuración y lo dice en el log. */
    public static void init() {
        loadConfig();
    }

    private static void loadConfig() {
        if (loaded) return;
        loaded = true;
        try {
            Path file = FabricLoader.getInstance().getConfigDir().resolve("vortexsafio-death.properties");
            if (Files.exists(file)) {
                Properties p = new Properties();
                try (Reader r = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
                    p.load(r);
                }
                enabled = Boolean.parseBoolean(p.getProperty("enabled", "true").trim());
                title = p.getProperty("title", title).trim();
                titleOthers = p.getProperty("titleOthers", titleOthers).trim();
                titleEliminated = p.getProperty("titleEliminated", titleEliminated).trim();
                lives = Math.max(1, Math.min(100, Math.round(parse(p.getProperty("lives"), lives))));
                livesObjective = p.getProperty("livesObjective", livesObjective).trim();
                eventName = p.getProperty("eventName", eventName).trim();
                duration = Math.max(3.5f, Math.min(15f, parse(p.getProperty("durationSeconds"), duration)));
                showRemaining = Boolean.parseBoolean(p.getProperty("showRemaining", "true").trim());
                volume = Math.max(0f, Math.min(1f, parse(p.getProperty("volume"), volume)));
                String pattern = p.getProperty("chatPattern", "").trim();
                if (!pattern.isEmpty()) {
                    try {
                        chatPattern = Pattern.compile(pattern);
                    } catch (PatternSyntaxException e) {
                        log("el patrón de chat no es válido y se ignora: " + e.getDescription());
                    }
                }
            }
        } catch (Exception e) {
            log("no se pudo leer la configuración: " + e);
        }
        if (title.isEmpty()) title = "PERDISTE UNA VIDA";
        if (titleOthers.isEmpty()) titleOthers = "PERDIÓ UNA VIDA";
        if (titleEliminated.isEmpty()) titleEliminated = "ELIMINADO";
        if (livesObjective.isEmpty()) livesObjective = "vidas";
        log(enabled ? "activa (\"" + title + "\", " + lives + " vidas, marcador \"" + livesObjective + "\", " + duration + " s)" : "desactivada");
    }

    private static float parse(String value, float fallback) {
        try {
            return value == null ? fallback : Float.parseFloat(value.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    // ------------------------------------------------------------ detección

    /** Llamado desde ChatListenerMixin con cada mensaje del sistema (no los del chat de jugadores). */
    public static void onSystemMessage(Component message) {
        loadConfig();
        if (!enabled || message == null) return;
        try {
            if (Minecraft.getInstance().level == null) return;
            if (Boolean.getBoolean("vortexsafio.death.debug")) log("mensaje: " + structure(message));
            Victim victim = vanillaDeath(message);
            if (victim == null) victim = patternDeath(message);
            if (victim != null) announce(victim);
        } catch (RuntimeException e) {
            log("no se pudo procesar un mensaje: " + e);
        }
    }

    /** Diagnóstico (-Dvortexsafio.death.debug=true): cómo está construido un mensaje. */
    private static String structure(Component c) {
        StringBuilder sb = new StringBuilder(c.getContents().getClass().getSimpleName());
        if (c.getContents() instanceof TranslatableContents tc) {
            sb.append(" key=").append(tc.getKey()).append(" args=[");
            for (Object a : tc.getArgs()) {
                sb.append(a == null ? "null" : a.getClass().getSimpleName());
                if (a instanceof Component ac) {
                    sb.append('{').append(ac.getContents().getClass().getSimpleName()).append(" hover=").append(ac.getStyle().getHoverEvent())
                        .append(" hijos=").append(ac.getSiblings().size()).append(" texto=").append(ac.getString()).append('}');
                }
                sb.append("; ");
            }
            sb.append(']');
        }
        sb.append(" hijos=").append(c.getSiblings().size());
        if (!c.getSiblings().isEmpty()) sb.append(" primero=(").append(structure(c.getSiblings().get(0))).append(')');
        return sb.toString();
    }

    /** Mensaje de muerte de Minecraft: clave "death.*" cuyo primer argumento es el jugador que ha muerto. */
    private static Victim vanillaDeath(Component message) {
        if (!(message.getContents() instanceof TranslatableContents tc) || !tc.getKey().startsWith("death.")) return null;
        Object[] args = tc.getArgs();
        if (args.length == 0 || !(args[0] instanceof Component victim)) return null;
        String shownName = victim.getString();
        UUID id = null;
        if (victim.getStyle().getHoverEvent() instanceof HoverEvent.ShowEntity show) {
            if (show.entity().type != EntityTypes.PLAYER) return null; // p. ej. una mascota con nombre
            id = show.entity().uuid;
        }
        PlayerInfo info = id != null ? playerInfo(id) : playerInfoByName(shownName);
        if (id == null) {
            if (info == null) return null;
            id = info.getProfile().id();
        }
        String name = info != null ? info.getProfile().name() : shownName;
        String full = message.getString();
        String cause = full.startsWith(shownName) ? full.substring(shownName.length()).trim() : full;
        return new Victim(id, name, capitalize(cause));
    }

    /** Servidores con plugins: patrón del launcher con un grupo "jugador" (y opcionalmente "causa"). */
    private static Victim patternDeath(Component message) {
        if (chatPattern == null) return null;
        Matcher m = chatPattern.matcher(message.getString());
        if (!m.find()) return null;
        String name = group(m, "jugador", 1);
        if (name == null || name.isBlank()) return null;
        String cause = group(m, "causa", -1);
        PlayerInfo info = playerInfoByName(name.trim());
        UUID id = info != null ? info.getProfile().id()
            : UUID.nameUUIDFromBytes(("OfflinePlayer:" + name.trim()).getBytes(StandardCharsets.UTF_8));
        return new Victim(id, info != null ? info.getProfile().name() : name.trim(), cause == null ? "" : capitalize(cause.trim()));
    }

    private static String group(Matcher m, String named, int fallback) {
        try {
            return m.group(named);
        } catch (IllegalArgumentException e) {
            return fallback >= 0 && m.groupCount() >= fallback ? m.group(fallback) : null;
        }
    }

    private static String capitalize(String s) {
        if (s == null || s.isEmpty()) return "";
        return s.substring(0, 1).toUpperCase(Locale.ROOT) + s.substring(1);
    }

    private static PlayerInfo playerInfo(UUID id) {
        ClientPacketListener c = Minecraft.getInstance().getConnection();
        return c == null ? null : c.getPlayerInfo(id);
    }

    private static PlayerInfo playerInfoByName(String name) {
        ClientPacketListener c = Minecraft.getInstance().getConnection();
        return c == null ? null : c.getPlayerInfoIgnoreCase(name);
    }

    private static void announce(Victim v) {
        long now = System.nanoTime();
        Long last = RECENT.get(v.id());
        if (last != null && now - last < DUPLICATE_NS) return; // el mismo mensaje repetido
        RECENT.put(v.id(), now);
        RECENT.values().removeIf(t -> now - t > RECENT_NS);
        Minecraft mc = Minecraft.getInstance();
        boolean local = mc.player != null && v.id().equals(mc.player.getUUID());
        int remaining = showRemaining ? countRemaining(v.id(), now) : -1;
        PlayerInfo info = playerInfo(v.id());
        PlayerSkin skin = info != null ? info.getSkin() : DefaultPlayerSkin.get(v.id());

        // Vidas antes y después: del marcador del servidor o, si no lo hay, de la cuenta local.
        pollLives(now, true);
        Integer board = boardLives(v.name());
        boolean fromServer = board != null;
        int before;
        int after;
        boolean confirmed;
        if (fromServer) {
            LivesTrack track = TRACK.get(v.name());
            // Solo si bajó exactamente una vida en el último instante (un plugin que la resta antes del mensaje);
            // un cambio hecho a mano poco antes no cuenta.
            if (track != null && track.previous != null && track.value == board && track.previous - board == 1
                && now - track.changedAt < 300_000_000L) {
                before = track.previous; // el servidor restó la vida justo antes del mensaje
                after = board;
                confirmed = true;
            } else {
                before = board; // lo normal: el datapack la resta un instante después del mensaje
                after = board - 1;
                confirmed = false;
            }
        } else {
            int deaths = localDeaths(v.id());
            before = lives - deaths;
            after = before - 1;
            confirmed = true;
            saveLocalDeaths(v.id(), deaths + 1);
        }
        before = Math.max(0, before);
        after = Math.max(0, Math.min(before, after));
        if (QUEUE.size() < 8) {
            QUEUE.add(new Death(v.id(), v.name(), v.cause(), skin, local, remaining, fromServer, before, after, confirmed));
        }
        log("muerte de " + v.name() + (v.cause().isEmpty() ? "" : " (" + v.cause() + ")") + ", vidas " + before + " → " + after
            + (fromServer ? " (servidor)" : " (cuenta local)") + (remaining >= 0 ? ", quedan " + remaining : ""));
    }

    // ------------------------------------------------------------ vidas

    /** Vidas de un jugador según el marcador del servidor, o null si el servidor no las lleva. */
    private static Integer boardLives(String playerName) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.level == null || playerName == null) return null;
        Scoreboard board = mc.level.getScoreboard();
        Objective objective = board.getObjective(livesObjective);
        if (objective == null) return null;
        ReadOnlyScoreInfo score = board.getPlayerScoreInfo(ScoreHolder.forNameOnly(playerName), objective);
        return score == null ? null : score.value();
    }

    /** Anota las vidas de todos los jugadores 4 veces por segundo para ver cuándo bajan. */
    private static void pollLives(long now, boolean force) {
        if (!force && now - lastPoll < 250_000_000L) return;
        lastPoll = now;
        Minecraft mc = Minecraft.getInstance();
        ClientPacketListener connection = mc.getConnection();
        if (connection == null || mc.level == null || mc.level.getScoreboard().getObjective(livesObjective) == null) {
            TRACK.clear();
            return;
        }
        for (PlayerInfo p : connection.getOnlinePlayers()) {
            String name = p.getProfile().name();
            Integer value = boardLives(name);
            if (value == null) continue;
            LivesTrack track = TRACK.get(name);
            if (track == null) {
                track = new LivesTrack();
                track.value = value;
                TRACK.put(name, track);
            } else if (track.value != value) {
                track.previous = track.value;
                track.value = value;
                track.changedAt = now;
            }
        }
    }

    /** Cuando el servidor confirma las vidas (llega un instante después del mensaje de muerte). */
    private static void confirmLives(Death d, boolean finalCheck) {
        if (!d.fromServer) return;
        Integer board = boardLives(d.name);
        if (board != null && board < d.livesBefore) d.livesAfter = Math.max(0, board);
        if (!finalCheck) {
            d.confirmed = true;
            d.eliminated = d.livesAfter <= 0;
        }
    }

    // Cuenta local (solo si el servidor no lleva las vidas): muertes vistas por servidor y jugador.
    private static Path localDeathsFile() {
        return FabricLoader.getInstance().getConfigDir().resolve("vortexsafio-vidas-locales.properties");
    }

    private static String localKey(UUID id) {
        ServerData server = Minecraft.getInstance().getCurrentServer();
        return (server != null && server.ip != null ? server.ip.toLowerCase(Locale.ROOT) : "un-jugador") + "|" + id;
    }

    private static int localDeaths(UUID id) {
        if (localDeaths == null) {
            localDeaths = new Properties();
            try {
                if (Files.exists(localDeathsFile())) {
                    try (Reader r = Files.newBufferedReader(localDeathsFile(), StandardCharsets.UTF_8)) {
                        localDeaths.load(r);
                    }
                }
            } catch (Exception e) {
                log("no se pudo leer la cuenta local de vidas: " + e);
            }
        }
        return Math.max(0, Math.round(parse(localDeaths.getProperty(localKey(id)), 0f)));
    }

    private static void saveLocalDeaths(UUID id, int deaths) {
        localDeaths.setProperty(localKey(id), String.valueOf(deaths));
        try (Writer w = Files.newBufferedWriter(localDeathsFile(), StandardCharsets.UTF_8)) {
            localDeaths.store(w, "VortexSafio: muertes vistas en cada servidor (solo se usan si el servidor no tiene el datapack de vidas)");
        } catch (Exception e) {
            log("no se pudo guardar la cuenta local de vidas: " + e);
        }
    }

    /** Texto grande de la animación. */
    static String titleFor(Death d) {
        return d.eliminated ? titleEliminated : d.local ? title : titleOthers;
    }

    /** Jugadores que siguen en pie: en supervivencia o aventura, sin contar al que acaba de morir. */
    private static int countRemaining(UUID victim, long now) {
        String forced = System.getProperty("vortexsafio.death.testRemaining"); // solo pruebas
        if (forced != null) return (int) parse(forced, -1f);
        ClientPacketListener c = Minecraft.getInstance().getConnection();
        if (c == null) return -1;
        Collection<PlayerInfo> players = c.getOnlinePlayers();
        if (players.size() < 2) return -1; // en un mundo de un jugador no tiene sentido
        int n = 0;
        for (PlayerInfo p : players) {
            UUID id = p.getProfile().id();
            if (id.equals(victim)) continue;
            Long died = RECENT.get(id);
            if (died != null && now - died < RECENT_NS) continue;
            GameType mode = p.getGameMode();
            if (mode == GameType.SURVIVAL || mode == GameType.ADVENTURE) n++;
        }
        return n;
    }

    // ------------------------------------------------------------ reproducción

    /** Llamado desde ToastManagerMixin cada fotograma, después de las pantallas (encima de todo). */
    public static void render(GuiGraphicsExtractor graphics) {
        long now = System.nanoTime();
        if (enabled) pollLives(now, false);
        if (current == null && QUEUE.isEmpty()) return;
        if (current != null && now >= current.endAt) current = null;
        if (current == null) {
            current = QUEUE.poll();
            if (current == null) return;
            current.start = now;
            current.endAt = now + (long) (duration * 1e9);
            shown++;
            play(STING);
        }
        // Si hay más muertes esperando, esta termina antes (pero se ve al menos 3,4 s).
        if (!QUEUE.isEmpty()) current.endAt = Math.min(current.endAt, Math.max(now + 1_200_000_000L, current.start + 3_400_000_000L));
        float t = (now - current.start) / 1e9f;
        float total = (current.endAt - current.start) / 1e9f;
        // El datapack resta la vida un instante después del mensaje: se confirma antes de que salga el título
        // y se vuelve a mirar justo antes de que cambie el número.
        if (!current.confirmed && t >= 0.45f) confirmLives(current, false);
        if (!current.rechecked && t >= SWAP_SECONDS - 0.25f) {
            current.rechecked = true;
            confirmLives(current, true);
        }
        if (!current.vortexPlayed && t >= total - EXIT_SECONDS) {
            current.vortexPlayed = true;
            play(VORTEX);
        }
        try {
            DeathOverlay.render(graphics, current, currentSkin(current), t, total);
        } catch (RuntimeException e) {
            log("error dibujando la animación: " + e);
            current = null;
        }
    }

    /** La piel puede terminar de descargarse durante la animación: se pide cada vez. */
    private static PlayerSkin currentSkin(Death d) {
        PlayerInfo info = playerInfo(d.id);
        return info != null ? info.getSkin() : d.skinAtDeath;
    }

    /** Mientras se ve una animación, el HUD (chat, corazones...) se oculta como en una cinemática. */
    public static boolean isPlaying() {
        return current != null && System.nanoTime() < current.endAt;
    }

    /** Mientras se ve la propia muerte, la pantalla de muerte de Minecraft espera debajo. */
    public static boolean hidesDeathScreen() {
        return current != null && current.local && System.nanoTime() < current.endAt;
    }

    /** Para las pruebas automáticas. */
    public static String describe() {
        return "mostradas " + shown + (current != null ? ", en curso: " + current.name + " (vidas " + current.livesBefore + " → "
            + current.livesAfter + ", " + titleFor(current) + ")" : "") + ", en cola " + QUEUE.size();
    }

    private static void play(SoundEvent event) {
        if (volume <= 0f) return;
        Minecraft.getInstance().getSoundManager().play(new UiSound(event, volume));
    }

    static void log(String message) {
        System.out.println("[VortexSafio] Muerte: " + message);
    }

    /** Sonido sin posición en la categoría "Interfaz" (cada jugador puede bajarlo con ese deslizador). */
    private static final class UiSound extends AbstractSoundInstance {
        UiSound(SoundEvent event, float volume) {
            super(event, SoundSource.UI, SoundInstance.createUnseededRandom());
            this.volume = volume;
            this.relative = true;
            this.attenuation = SoundInstance.Attenuation.NONE;
        }
    }
}
