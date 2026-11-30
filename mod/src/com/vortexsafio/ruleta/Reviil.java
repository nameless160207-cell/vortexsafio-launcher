package com.vortexsafio.ruleta;

import java.util.Locale;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ARGB;
import net.minecraft.world.BossEvent;
import org.joml.Matrix3x2fStack;

/**
 * MOMENTO REVIIL:
 *  - al empezar ("vortexsafio.reviil.inicio"), unos 5 s de pantalla: destello, todo rojo y oscuro, sacudida y
 *    "MOMENTO REVIIL" cayendo letra a letra, con la explicación debajo;
 *  - mientras dura, un contador pequeño arriba del todo. El servidor lo manda como barra de jefe
 *    ("vortexsafio.reviil.barra" con minutos y segundos); BossHealthOverlayMixin la oculta y dibuja esto en su lugar.
 */
public final class Reviil {
    private static final Identifier VIGNETTE = Identifier.fromNamespaceAndPath("vortexsafio", "textures/misc/lowhealth_vignette.png");
    private static final float DURATION = 5.2f;
    private static final String TITLE = "MOMENTO REVIIL";

    private static long start = -1;
    private static int totalSeconds;

    private Reviil() {}

    static void start(Object[] args) {
        Ruleta.fadeOut(); // si la ruleta normal sigue en pantalla (ha salido el MOMENTO REVIIL), se quita ya
        totalSeconds = 0;
        if (args.length > 0) {
            try {
                totalSeconds = Integer.parseInt(Ruleta.text(args[0]).trim());
            } catch (NumberFormatException ignored) {
                // sin duración: no se muestra
            }
        }
        start = System.nanoTime();
    }

    static void end() {
        start = -1;
    }

    /** ¿Es la barra de jefe del contador del MOMENTO REVIIL? */
    public static boolean isTimer(Component name) {
        return name != null && name.getContents() instanceof TranslatableContents tc && "vortexsafio.reviil.barra".equals(tc.getKey());
    }

    static void render(GuiGraphicsExtractor g) {
        if (start < 0) return;
        float t = (System.nanoTime() - start) / 1_000_000_000f;
        if (t > DURATION) {
            start = -1;
            return;
        }
        Minecraft mc = Minecraft.getInstance();
        Font font = mc.font;
        int w = g.guiWidth();
        int h = g.guiHeight();
        g.nextStratum();
        float fade = 1f - RuletaOverlay.smooth(DURATION - 0.7f, DURATION, t);
        float appear = RuletaOverlay.clamp01(t / 0.25f);
        boolean flashes = !mc.options.hideLightningFlash().get();
        float effects = mc.options.screenEffectScale().get().floatValue();

        // Oscuridad roja, viñeta y destello
        float dark = 0.55f * appear * fade;
        g.fill(0, 0, w, h, ARGB.colorFromFloat(dark, 0.05f, 0f, 0f));
        g.fill(0, 0, w, h, ARGB.colorFromFloat((0.25f + 0.25f * (1f - RuletaOverlay.clamp01(t / 0.9f))) * appear * fade, 0.6f, 0f, 0.02f));
        g.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(appear * fade));
        if (flashes && t < 0.18f) g.fill(0, 0, w, h, ARGB.colorFromFloat(0.7f * (1f - t / 0.18f), 1f, 0.85f, 0.85f));
        // Pulso rojo cada segundo, como un latido
        float beat = (float) Math.pow(Math.max(0f, Math.sin(t * Math.PI * 1.6f)), 12);
        g.fill(0, 0, w, h, ARGB.colorFromFloat(0.12f * beat * fade, 1f, 0f, 0f));

        float shake = effects * 4f * (1f - RuletaOverlay.clamp01(t / 0.9f));
        float sx = shake * (float) Math.sin(t * 91f);
        float sy = shake * (float) Math.cos(t * 73f);

        // "MOMENTO REVIIL" letra a letra
        float scale = Math.max(2f, Math.round(h / 52f));
        scale = Math.max(1f, Math.min(scale, (float) Math.floor(w * 0.9f / Math.max(1, font.width(TITLE)))));
        float x = w / 2f - font.width(TITLE) * scale / 2f + sx;
        float y = h * 0.38f + sy;
        int advance = 0;
        for (int i = 0; i < TITLE.length(); i++) {
            String ch = String.valueOf(TITLE.charAt(i));
            int cw = font.width(ch);
            float k = RuletaOverlay.clamp01((t - (0.2f + i * 0.055f)) / 0.16f);
            if (k > 0f && !ch.isBlank()) {
                float s = scale * (2.8f - 1.8f * easeOut(k));
                float gx = x + (advance + cw / 2f) * scale;
                float gy = y + 4f * scale;
                if (k < 1f) {
                    glyph(g, font, ch, gx - 2f * scale, gy, s, ARGB.colorFromFloat(0.45f * (1f - k) * fade, 0.1f, 0.9f, 1f));
                    glyph(g, font, ch, gx + 2f * scale, gy, s, ARGB.colorFromFloat(0.45f * (1f - k) * fade, 1f, 0.1f, 0.4f));
                }
                glyph(g, font, ch, gx, gy, s, ARGB.colorFromFloat(easeOut(k) * fade, 1f, 0.12f, 0.12f));
            }
            advance += cw;
        }

        // Explicación y duración
        float lk = RuletaOverlay.clamp01((t - 1.25f) / 0.4f) * fade;
        if (lk > 0f) {
            float s = Math.max(1f, Math.round(scale / 2.5f));
            String line1 = "La ruleta girará cada pocos minutos";
            String line2 = "y cada giro hará el juego más difícil";
            float ly = y + 13f * scale;
            centered(g, font, line1, w / 2f + sx, ly, s, ARGB.colorFromFloat(lk, 1f, 0.88f, 0.88f));
            centered(g, font, line2, w / 2f + sx, ly + 11f * s, s, ARGB.colorFromFloat(lk, 1f, 0.88f, 0.88f));
            if (totalSeconds > 0) {
                float dk = RuletaOverlay.clamp01((t - 1.7f) / 0.4f) * fade;
                String time = String.format(Locale.ROOT, "Durante %d:%02d", totalSeconds / 60, totalSeconds % 60);
                centered(g, font, time, w / 2f + sx, ly + 26f * s, s, ARGB.colorFromFloat(dk, 1f, 0.3f, 0.3f));
            }
        }
    }

    /**
     * El contador, pequeño y arriba del todo: "● MOMENTO REVIIL 12:34" y una línea que se va gastando.
     * others = barras de jefe normales que hay encima (se pone debajo de ellas).
     */
    public static void drawTimer(GuiGraphicsExtractor g, BossEvent event, int others) {
        if (!(event.getName().getContents() instanceof TranslatableContents tc)) return;
        Object[] args = tc.getArgs();
        String time = args.length >= 3 ? Ruleta.text(args[0]) + ":" + Ruleta.text(args[1]) + Ruleta.text(args[2]) : "";
        Font font = Minecraft.getInstance().font;
        int w = g.guiWidth();
        String label = TITLE;
        int gap = 6;
        int textW = 8 + font.width(label) + gap + font.width(time);
        int pillW = textW + 12;
        int x0 = (w - pillW) / 2;
        int y0 = others == 0 ? 2 : 12 + 19 * others - 6;
        int y1 = y0 + 13;
        g.fill(x0, y0, x0 + pillW, y1, 0xC0140306);
        g.fill(x0, y0, x0 + pillW, y0 + 1, 0x80FF3030);
        g.fill(x0, y1 - 1, x0 + Math.round(pillW * Math.max(0f, Math.min(1f, event.getProgress()))), y1, 0xFFE0282E);
        float pulse = 0.5f + 0.5f * (float) Math.sin(System.nanoTime() / 1_000_000_000.0 * 6.0);
        int dot = ARGB.colorFromFloat(0.6f + 0.4f * pulse, 1f, 0.15f, 0.15f);
        g.fill(x0 + 6, y0 + 5, x0 + 9, y0 + 8, dot);
        g.text(font, label, x0 + 13, y0 + 3, 0xFFFF4A4A, true);
        g.text(font, time, x0 + 13 + font.width(label) + gap, y0 + 3, 0xFFFFFFFF, true);
    }

    private static void glyph(GuiGraphicsExtractor g, Font font, String ch, float cx, float cy, float scale, int color) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx - font.width(ch) * scale / 2f, cy - 4f * scale);
        pose.scale(scale, scale);
        g.text(font, ch, 0, 0, color, true);
        pose.popMatrix();
    }

    private static void centered(GuiGraphicsExtractor g, Font font, String text, float cx, float y, float scale, int color) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx - font.width(text) * scale / 2f, y);
        pose.scale(scale, scale);
        g.text(font, text, 0, 0, color, true);
        pose.popMatrix();
    }

    private static float easeOut(float x) {
        float u = 1f - x;
        return 1f - u * u * u;
    }
}
