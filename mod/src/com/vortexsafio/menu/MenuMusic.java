package com.vortexsafio.menu;

import java.util.Locale;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.GenericMessageScreen;
import net.minecraft.client.gui.screens.GenericWaitingScreen;
import net.minecraft.client.gui.screens.LevelLoadingScreen;
import net.minecraft.client.gui.screens.ProgressScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.resources.sounds.AbstractTickableSoundInstance;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.client.sounds.MusicManager;
import net.minecraft.client.sounds.SoundManager;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;

/**
 * Música del menú principal del evento (sonido "vortexsafio:music.menu" del resource pack).
 *  - Empieza en cuanto aparece el menú principal y se repite sin cortes mientras no haya un mundo
 *    cargado (menú principal, opciones, selector de mundos...).
 *  - Al pulsar "Jugar" se apaga con un fundido mientras conecta; dentro del juego (y en el menú de
 *    pausa) no suena. Si no puede conectar, vuelve a sonar.
 *  - Mientras suena, la música normal de Minecraft espera. El volumen sigue el deslizador "Música".
 */
public final class MenuMusic {
    private static final Identifier ID = Identifier.fromNamespaceAndPath("vortexsafio", "music.menu");
    private static final SoundEvent THEME = SoundEvent.createVariableRangeEvent(ID);
    private static final long RETRY_MS = 1500L;

    private static Theme theme;
    private static long lastStart;
    private static int starts;
    private static boolean announced;
    private static boolean missingLogged;
    private static boolean holdingVanilla;

    private MenuMusic() {}

    /**
     * Llamado desde MusicManagerMixin al principio de cada tick de música (20 veces por segundo).
     * Devuelve true si la música normal de Minecraft debe esperar en este tick.
     */
    public static boolean tick(MusicManager vanilla) {
        holdingVanilla = decide(vanilla);
        return holdingVanilla;
    }

    private static boolean decide(MusicManager vanilla) {
        if (!VortexMenus.menuMusicEnabled()) return false;
        Minecraft mc = Minecraft.getInstance();
        if (mc.gui == null) return false;
        SoundManager sounds = mc.getSoundManager();
        Screen screen = mc.gui.screen();
        // Minecraft corta todos los sonidos al cargar un mundo: entonces la pista ya no está activa.
        boolean playing = theme != null && !theme.isStopped() && sounds.isActive(theme);

        // Dentro de un mundo, o en una pantalla con música propia (p. ej. los créditos): manda Minecraft.
        if (mc.level != null || mc.player != null || (screen != null && screen.getBackgroundMusic() != null)) {
            if (playing) {
                theme.fadeOut();
                return true; // la música del juego empieza cuando termina el fundido
            }
            return false;
        }

        // Sin mundo cargado. Mientras se cargan los recursos, silencio hasta que se vea el menú.
        if (mc.gui.overlay() != null || screen == null) {
            vanilla.stopPlaying();
            return true;
        }
        if (sounds.getSoundEvent(ID) == null) {
            // Resource pack del evento desactivado: se queda la música normal del menú.
            if (!missingLogged) {
                missingLogged = true;
                log("no está en los recursos cargados; suena la música normal del menú");
            }
            return false;
        }
        missingLogged = false;
        vanilla.stopPlaying();

        // Conectando al servidor o cargando un mundo: se apaga poco a poco y no vuelve a empezar.
        if (isLoading(screen)) {
            if (playing) theme.fadeOut();
            return true;
        }

        if (playing) {
            theme.fadeIn(); // por si volvió al menú mientras se apagaba (p. ej. no pudo conectar)
        } else if (System.currentTimeMillis() - lastStart > RETRY_MS) {
            if (theme != null) sounds.stop(theme); // nunca dos copias a la vez
            theme = new Theme(VortexMenus.menuMusicVolume());
            lastStart = System.currentTimeMillis();
            starts++;
            sounds.play(theme);
            if (!announced) {
                announced = true;
                log("sonando en el menú principal");
            }
        }
        return true;
    }

    private static boolean isLoading(Screen screen) {
        return screen instanceof ConnectScreen || screen instanceof LevelLoadingScreen || screen instanceof ProgressScreen
            || screen instanceof GenericMessageScreen || screen instanceof GenericWaitingScreen;
    }

    /** Estado legible para las pruebas automáticas (llamar desde el hilo del juego). */
    public static String describe() {
        String vanilla = holdingVanilla ? "la de Minecraft espera" : "la de Minecraft libre";
        if (theme == null) return "sin iniciar, " + vanilla;
        boolean active = Minecraft.getInstance().getSoundManager().isActive(theme);
        String state = theme.isStopped() ? "parada" : active ? "sonando" : "cortada por el juego";
        return String.format(Locale.ROOT, "%s (volumen %.2f%s, arranques: %d), %s", state, theme.getVolume(),
            theme.fadingOut ? ", apagándose" : "", starts, vanilla);
    }

    private static void log(String message) {
        System.out.println("[VortexSafio] Música del menú: " + message);
    }

    /** La pista en bucle, con entrada y salida suaves. */
    private static final class Theme extends AbstractTickableSoundInstance {
        private final float target;
        private float level;
        private boolean fadingOut;

        Theme(float target) {
            super(THEME, SoundSource.MUSIC, SoundInstance.createUnseededRandom());
            this.target = target;
            this.looping = true;
            this.delay = 0;
            this.relative = true;
            this.attenuation = SoundInstance.Attenuation.NONE;
            this.volume = 0.0001f;
        }

        void fadeIn() {
            fadingOut = false;
        }

        void fadeOut() {
            fadingOut = true;
        }

        @Override
        public void tick() {
            // Entrada en 1,5 s y salida en 2,5 s (curva cuadrática: suena más natural que una recta).
            level = fadingOut ? Math.max(0f, level - 1f / 50f) : Math.min(1f, level + 1f / 30f);
            this.volume = Math.max(0.0001f, target * level * level);
            if (fadingOut && level <= 0f) stop();
        }

        @Override
        public boolean canStartSilent() {
            return true;
        }
    }
}
