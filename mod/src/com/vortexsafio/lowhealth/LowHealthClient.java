package com.vortexsafio.lowhealth;

import java.io.Reader;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;
import java.util.concurrent.atomic.AtomicBoolean;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.client.resources.sounds.AbstractSoundInstance;
import net.minecraft.client.resources.sounds.AbstractTickableSoundInstance;
import net.minecraft.client.resources.sounds.SoundInstance;
import net.minecraft.resources.Identifier;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.util.ARGB;

/**
 * VortexSafio · vida baja.
 *  - Con poca vida (por defecto 1,5 corazones o menos) suenan siempre un latido "pum-bum"
 *    y una respiración agitada, y los bordes de la pantalla se tiñen de rojo al ritmo del corazón.
 *  - Cada vez que pierdes vida, la pantalla da un destello rojo muy suave.
 * Los sonidos y la viñeta vienen del resource pack del launcher (namespace "vortexsafio").
 */
public final class LowHealthClient implements ClientModInitializer {
    private static final SoundEvent HEARTBEAT =
        SoundEvent.createVariableRangeEvent(Identifier.fromNamespaceAndPath("vortexsafio", "lowhealth.heartbeat"));
    private static final SoundEvent BREATHING =
        SoundEvent.createVariableRangeEvent(Identifier.fromNamespaceAndPath("vortexsafio", "lowhealth.breathing"));
    private static final Identifier VIGNETTE =
        Identifier.fromNamespaceAndPath("vortexsafio", "textures/misc/lowhealth_vignette.png");
    private static final AtomicBoolean SCHEDULED = new AtomicBoolean();

    // Configuración (config/vortexsafio-lowhealth.properties, la escribe el launcher)
    private static boolean enabled = true;
    private static float threshold = 3f; // 1,5 corazones
    private static float minBpm = 90f;
    private static float maxBpm = 110f;
    private static float heartbeatVolume = 1f;
    private static float breathingVolume = 1f;
    private static float redOverlay = 1f;
    private static float hurtFlash = 0.08f;
    private static float simulate = -1f; // solo pruebas: -Dvortexsafio.lowhealth.simulate=2

    // Estado (todo se usa desde el hilo de render)
    private static Breathing breathing;
    private static long nextBeat;
    private static long lastBreathStart;
    private static boolean active;
    private static float overlayTarget;
    private static float overlay;
    private static long lastFrame;
    private static long lastBeatAt;
    private static long lastHurtAt;
    private static LocalPlayer trackedPlayer;
    private static float lastHealth = -1f;
    private static boolean overlayLogged;

    @Override
    public void onInitializeClient() {
        com.vortexsafio.menu.TestShots.start();
        com.vortexsafio.death.DeathAnnouncer.init();
        loadConfig();
        if (!enabled) {
            log("desactivado");
            return;
        }
        Thread ticker = new Thread(() -> {
            while (true) {
                try {
                    Thread.sleep(20L);
                } catch (InterruptedException e) {
                    return;
                }
                Minecraft mc = Minecraft.getInstance();
                if (mc != null && SCHEDULED.compareAndSet(false, true)) mc.execute(LowHealthClient::tick);
            }
        }, "VortexSafio-LowHealth");
        ticker.setDaemon(true);
        ticker.start();
        log("activo: latido y respiración con " + threshold + " de vida o menos (" + minBpm + "-" + maxBpm + " lpm)");
    }

    private static void loadConfig() {
        try {
            Path file = FabricLoader.getInstance().getConfigDir().resolve("vortexsafio-lowhealth.properties");
            if (Files.exists(file)) {
                Properties p = new Properties();
                try (Reader r = Files.newBufferedReader(file)) {
                    p.load(r);
                }
                enabled = Boolean.parseBoolean(p.getProperty("enabled", "true"));
                threshold = parse(p.getProperty("threshold"), threshold);
                minBpm = parse(p.getProperty("heartbeatMinBpm"), minBpm);
                maxBpm = Math.max(minBpm, parse(p.getProperty("heartbeatMaxBpm"), maxBpm));
                heartbeatVolume = parse(p.getProperty("heartbeatVolume"), heartbeatVolume);
                breathingVolume = parse(p.getProperty("breathingVolume"), breathingVolume);
                redOverlay = parse(p.getProperty("redOverlay"), redOverlay);
                hurtFlash = parse(p.getProperty("hurtFlash"), hurtFlash);
            }
        } catch (Exception e) {
            log("no se pudo leer la configuración: " + e);
        }
        simulate = parse(System.getProperty("vortexsafio.lowhealth.simulate"), -1f);
        if (threshold <= 0f) enabled = false;
    }

    private static float parse(String value, float fallback) {
        try {
            return value == null ? fallback : Float.parseFloat(value.trim());
        } catch (NumberFormatException e) {
            return fallback;
        }
    }

    private static float health(Minecraft mc) {
        if (simulate > 0f) return simulate;
        LocalPlayer p = mc.player;
        if (p == null || mc.level == null || !p.isAlive() || p.isDeadOrDying() || p.isCreative() || p.isSpectator()) return -1f;
        return p.getHealth();
    }

    /** Destello al perder vida (a cualquier nivel de vida). */
    private static void trackDamage(Minecraft mc) {
        LocalPlayer p = mc.player;
        if (p != trackedPlayer) {
            trackedPlayer = p;
            lastHealth = p != null ? p.getHealth() : -1f;
            return;
        }
        if (p == null) return;
        float hp = p.getHealth();
        if (lastHealth > 0f && hp < lastHealth - 0.01f && !p.isCreative() && !p.isSpectator()) lastHurtAt = System.nanoTime();
        lastHealth = hp;
    }

    private static void tick() {
        SCHEDULED.set(false);
        Minecraft mc = Minecraft.getInstance();
        trackDamage(mc);
        float hp = health(mc);
        boolean now = hp > 0f && hp <= threshold;
        if (!now) {
            if (active && breathing != null) breathing.fadingOut = true;
            active = false;
            nextBeat = 0L;
            overlayTarget = 0f;
            return;
        }
        active = true;
        float severity = Math.max(0f, Math.min(1f, (threshold - hp + 1f) / threshold));
        overlayTarget = redOverlay * (0.5f + 0.4f * severity);
        if (mc.isPaused()) {
            nextBeat = 0L;
            return;
        }
        long t = System.nanoTime();
        if (nextBeat == 0L || t >= nextBeat) {
            float bpm = minBpm + (maxBpm - minBpm) * severity;
            long interval = (long) (60_000_000_000L / bpm);
            mc.getSoundManager().play(new OneShot(HEARTBEAT, heartbeatVolume * (0.7f + 0.3f * severity), 0.98f + 0.04f * severity));
            lastBeatAt = t;
            nextBeat = (nextBeat == 0L || t - nextBeat > interval) ? t + interval : nextBeat + interval;
        }
        float target = breathingVolume * (0.35f + 0.35f * severity);
        if (target > 0.01f) {
            boolean playing = breathing != null && !breathing.isStopped() && mc.getSoundManager().isActive(breathing);
            if (!playing && t - lastBreathStart > 500_000_000L) {
                breathing = new Breathing();
                lastBreathStart = t;
                mc.getSoundManager().play(breathing);
            }
            if (breathing != null) {
                breathing.target = target;
                breathing.fadingOut = false;
                breathing.speed = 0.98f + 0.04f * severity;
            }
        }
    }

    /** Llamado desde HudMixin cada fotograma, después de las capas de cámara (calabaza, nieve...). */
    public static void renderOverlay(GuiGraphicsExtractor graphics) {
        if (!enabled) return;
        long t = System.nanoTime();
        float dt = lastFrame == 0L ? 0f : Math.min(0.1f, (t - lastFrame) / 1e9f);
        lastFrame = t;
        overlay += (overlayTarget - overlay) * (1f - (float) Math.exp(-dt / 0.35f));
        int w = graphics.guiWidth();
        int h = graphics.guiHeight();
        if (overlay > 0.004f) {
            if (!overlayLogged) {
                overlayLogged = true;
                log("pantalla roja activa");
            }
            float pulse = (float) Math.exp(-((t - lastBeatAt) / 1e9) / 0.22);
            float alpha = Math.min(1f, overlay * (0.6f + 0.35f * pulse));
            graphics.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(alpha));
        }
        if (lastHurtAt != 0L && hurtFlash > 0f) {
            float flash = (float) Math.exp(-((t - lastHurtAt) / 1e9) / 0.22);
            if (flash < 0.02f) {
                lastHurtAt = 0L;
            } else {
                int a = Math.round(Math.min(1f, hurtFlash * flash) * 255f);
                graphics.fill(0, 0, w, h, (a << 24) | 0x00C80000);
            }
        }
    }

    private static void log(String message) {
        System.out.println("[VortexSafio] Vida baja: " + message);
    }

    /** Sonido sin posición (se oye "dentro de la cabeza"), categoría Jugadores. */
    private static final class OneShot extends AbstractSoundInstance {
        OneShot(SoundEvent event, float volume, float pitch) {
            super(event, SoundSource.PLAYERS, SoundInstance.createUnseededRandom());
            this.volume = volume;
            this.pitch = pitch;
            this.relative = true;
            this.attenuation = SoundInstance.Attenuation.NONE;
        }
    }

    /** Respiración en bucle con entrada y salida suaves. */
    private static final class Breathing extends AbstractTickableSoundInstance {
        float target = 0.4f;
        float speed = 1f;
        boolean fadingOut;

        Breathing() {
            super(BREATHING, SoundSource.PLAYERS, SoundInstance.createUnseededRandom());
            this.looping = true;
            this.delay = 0;
            this.volume = 0.02f;
            this.relative = true;
            this.attenuation = SoundInstance.Attenuation.NONE;
        }

        @Override
        public void tick() {
            float goal = fadingOut ? 0f : target;
            this.volume += (goal - this.volume) * (fadingOut ? 0.15f : 0.1f);
            this.pitch += (speed - this.pitch) * 0.1f;
            if (fadingOut && this.volume < 0.015f) stop();
        }

        @Override
        public boolean canStartSilent() {
            return true;
        }
    }
}
