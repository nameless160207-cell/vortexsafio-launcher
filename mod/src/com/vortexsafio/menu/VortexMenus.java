package com.vortexsafio.menu;

import java.io.Reader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;
import java.util.Random;

import net.fabricmc.loader.api.FabricLoader;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.ConnectScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.gui.screens.options.OptionsScreen;
import net.minecraft.client.gui.screens.worldselection.SelectWorldScreen;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.resolver.ServerAddress;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ARGB;
import org.joml.Matrix3x2fStack;

/**
 * Menú principal y menú de pausa de VortexSafio: logo del evento, opciones como texto
 * de color y fondo con lluvia y relámpagos. Los dibujan TitleScreenMixin y PauseScreenMixin.
 */
public final class VortexMenus {
    public static final Identifier LOGO = Identifier.fromNamespaceAndPath("vortexsafio", "textures/gui/menu/logo.png");
    private static final Identifier VIGNETTE = Identifier.fromNamespaceAndPath("vortexsafio", "textures/gui/menu/vignette.png");
    private static final Identifier SHADE = Identifier.fromNamespaceAndPath("vortexsafio", "textures/gui/menu/shade.png");
    private static final float LOGO_ASPECT = 640f / 440f;

    // Colores (ARGB) de cada opción
    public static final int PLAY = 0xFFFFB238;
    public static final int OPTIONS = 0xFF4FE3F0;
    public static final int QUIT = 0xFFFF4E4E;
    public static final int RESUME = 0xFFFFE24A;
    public static final int OPTIONS_PAUSE = 0xFF46D9C8;
    public static final int DISCONNECT = 0xFFFF5C5C;

    private static final long START = System.nanoTime();
    private static final int DROPS = 160;
    private static final float[] RAIN_X = new float[DROPS];
    private static final float[] RAIN_S = new float[DROPS];
    private static final float[] RAIN_O = new float[DROPS];
    private static long nextFlash;
    private static long flashStart;
    private static Properties config;

    static {
        Random r = new Random(42);
        for (int i = 0; i < DROPS; i++) {
            RAIN_X[i] = r.nextFloat();
            RAIN_S[i] = r.nextFloat();
            RAIN_O[i] = r.nextFloat();
        }
    }

    private VortexMenus() {}

    // ------------------------------------------------------------ configuración (la escribe el launcher)

    private static Properties config() {
        if (config == null) {
            Properties p = new Properties();
            try {
                Path file = FabricLoader.getInstance().getConfigDir().resolve("vortexsafio.properties");
                if (Files.exists(file)) {
                    try (Reader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
                        p.load(reader);
                    }
                }
            } catch (Exception e) {
                System.out.println("[VortexSafio] Menú: no se pudo leer la configuración: " + e);
            }
            config = p;
        }
        return config;
    }

    private static String setting(String key) {
        return config().getProperty(key, "").trim();
    }

    /** Música propia en el menú principal (branding.menuMusic en la configuración del launcher). */
    public static boolean menuMusicEnabled() {
        return !"false".equalsIgnoreCase(setting("menuMusic")) && menuMusicVolume() > 0f;
    }

    /** Volumen de esa música, de 0 a 1, antes de aplicar el deslizador "Música" del juego. */
    public static float menuMusicVolume() {
        String value = setting("menuMusicVolume");
        try {
            return value.isEmpty() ? 1f : Math.max(0f, Math.min(1f, Float.parseFloat(value)));
        } catch (NumberFormatException e) {
            return 1f;
        }
    }

    // ------------------------------------------------------------ medidas

    /** Tamaño del texto de las opciones: proporcional a la altura de la pantalla. */
    public static float itemScale(int height) {
        return Math.max(1f, Math.min(2.2f, height / 190f));
    }

    public static int titleLogoHeight(int height) {
        return Math.round(height * 0.4f);
    }

    public static int titleLogoWidth(int height) {
        return Math.round(titleLogoHeight(height) * LOGO_ASPECT);
    }

    public static int titleLogoX(int width) {
        return Math.round(width * 0.05f);
    }

    /** Centro horizontal de la columna de opciones del menú principal (debajo del logo). */
    public static int titleColumnX(int width, int height) {
        return titleLogoX(width) + titleLogoWidth(height) / 2;
    }

    public static int pauseLogoHeight(int height) {
        return Math.round(height * 0.36f);
    }

    // ------------------------------------------------------------ dibujo

    private static float seconds() {
        return (System.nanoTime() - START) / 1e9f;
    }

    private static void drawLogo(GuiGraphicsExtractor g, float x, float y, int w, int h) {
        float bob = (float) Math.sin(seconds() * 1.6f) * h * 0.012f;
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(x, y + bob);
        g.blit(RenderPipelines.GUI_TEXTURED, LOGO, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(1f));
        pose.popMatrix();
    }

    /** Fondo del menú principal: panorama oscurecido, sombra lateral, viñeta, lluvia y relámpagos. */
    public static void drawTitleBackdrop(GuiGraphicsExtractor g, int w, int h) {
        g.fill(0, 0, w, h, 0x5A04000E);
        int shadeWidth = Math.round(w * 0.62f);
        g.blit(RenderPipelines.GUI_TEXTURED, SHADE, 0, 0, 0f, 0f, shadeWidth, h, shadeWidth, h, ARGB.white(1f));
        g.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(1f));
        drawRain(g, w, h);
        drawLightning(g, w, h);
    }

    /** Logo arriba a la izquierda y textos legales abajo, como en el menú del evento. */
    public static void drawTitleForeground(GuiGraphicsExtractor g, Font font, int w, int h) {
        drawLogo(g, titleLogoX(w), h * 0.05f, titleLogoWidth(h), titleLogoHeight(h));
        String version = setting("versionLabel");
        if (!version.isEmpty()) g.text(font, version, 3, h - 10, 0xFF9C93BC, true);
        Component credits = Component.translatable("title.credits");
        g.text(font, credits, w - font.width(credits) - 3, h - 10, 0xFF847C9E, true);
    }

    /** Fondo del menú de pausa: el mundo se sigue viendo, solo un poco más oscuro por los bordes. */
    public static void drawPauseBackdrop(GuiGraphicsExtractor g, int w, int h) {
        g.fill(0, 0, w, h, 0x30000000);
        g.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(0.85f));
    }

    public static void drawPauseForeground(GuiGraphicsExtractor g, int w, int h) {
        int lh = pauseLogoHeight(h);
        int lw = Math.round(lh * LOGO_ASPECT);
        drawLogo(g, (w - lw) / 2f, h * 0.06f, lw, lh);
    }

    private static void drawRain(GuiGraphicsExtractor g, int w, int h) {
        int gs = Math.max(1, Minecraft.getInstance().getWindow().getGuiScale());
        float pw = w * gs;
        float ph = h * gs;
        double t = (System.nanoTime() - START) / 1e9;
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.scale(1f / gs, 1f / gs); // en píxeles reales: gotas finas
        pose.translate(pw / 2f, ph / 2f);
        pose.rotate(0.2f); // lluvia inclinada
        pose.translate(-pw / 2f, -ph / 2f);
        float span = ph * 1.4f;
        for (int i = 0; i < DROPS; i++) {
            float speed = (0.9f + RAIN_S[i] * 0.9f) * ph;
            float len = (0.025f + RAIN_S[i] * 0.035f) * ph;
            float x = RAIN_X[i] * pw * 1.5f - pw * 0.25f;
            float y = (float) ((t * speed + RAIN_O[i] * span) % span) - ph * 0.2f;
            int alpha = Math.round(28 + RAIN_S[i] * 58);
            int thickness = RAIN_S[i] > 0.7f ? 2 : 1;
            g.fill(Math.round(x), Math.round(y), Math.round(x) + thickness, Math.round(y + len), (alpha << 24) | 0x00BFD4FF);
        }
        pose.popMatrix();
    }

    private static void drawLightning(GuiGraphicsExtractor g, int w, int h) {
        long now = System.nanoTime();
        if (nextFlash == 0L) nextFlash = now + (long) (6e9 + Math.random() * 8e9);
        if (now >= nextFlash) {
            flashStart = now;
            nextFlash = now + (long) (14e9 + Math.random() * 14e9);
        }
        if (flashStart == 0L) return;
        float t = (now - flashStart) / 1e9f;
        float a;
        if (t < 0.07f) a = 0.2f;
        else if (t < 0.15f) a = 0.03f;
        else if (t < 0.22f) a = 0.14f;
        else a = 0.14f * (float) Math.exp(-(t - 0.22f) / 0.2f);
        if (a < 0.004f) {
            if (t > 0.3f) flashStart = 0L;
            return;
        }
        g.fill(0, 0, w, h, (Math.round(a * 255) << 24) | 0x00DDE6FF);
    }

    // ------------------------------------------------------------ acciones

    /** "Jugar": entra al servidor del evento si está configurado; si no, abre los mundos de un jugador. */
    public static void play(Screen parent) {
        Minecraft mc = Minecraft.getInstance();
        String address = setting("serverAddress");
        if (!address.isEmpty() && ServerAddress.isValidAddress(address)) {
            String name = setting("serverName");
            ServerData data = new ServerData(name.isEmpty() ? "VortexSafio" : name, address, ServerData.Type.OTHER);
            ConnectScreen.startConnecting(parent, mc, ServerAddress.parseString(address), data, false, null);
        } else {
            mc.gui.setScreen(new SelectWorldScreen(parent));
        }
    }

    public static void openOptions(Screen parent) {
        Minecraft mc = Minecraft.getInstance();
        mc.gui.setScreen(new OptionsScreen(parent, mc.options));
    }

    public static void resume() {
        Minecraft mc = Minecraft.getInstance();
        mc.gui.setScreen(null);
        mc.mouseHandler.grabMouse();
    }

    /** "Desconectar": sale del mundo o del servidor y vuelve al menú del evento. */
    public static void disconnect() {
        Minecraft mc = Minecraft.getInstance();
        boolean multiplayer = !mc.isLocalServer();
        mc.disconnectFromWorld(ClientLevel.DEFAULT_QUIT_MESSAGE);
        if (multiplayer) mc.gui.setScreen(new TitleScreen());
    }

    public static void quit() {
        Minecraft.getInstance().stop();
    }
}
