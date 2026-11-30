package com.vortexsafio.death;

import java.util.Locale;
import java.util.UUID;

import net.minecraft.ChatFormatting;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.PlayerFaceExtractor;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ARGB;
import net.minecraft.world.entity.player.PlayerSkin;
import org.joml.Matrix3x2fStack;

/**
 * Dibujo de la animación de muerte (unos 6,5 s):
 *  0,0 s  destello de rayo, la pantalla se oscurece y enrojece, entran franjas negras de cine
 *  0,1 s  el vórtice de VortexSafio aparece girando detrás
 *  0,2 s  la cara del jugador cae de golpe (sacudida y esquirlas); si era su última vida, X roja
 *  0,55 s "PERDISTE UNA VIDA" (o "PERDIÓ UNA VIDA" / "ELIMINADO") letra a letra; luego nombre y causa
 *  1,15 s "TE QUEDAN ♥ 5 VIDAS"; a 2,1 s sale un "-1" y el número cambia a 4
 *  final  el vórtice acelera y se traga la cara en espiral; todo se desvanece
 */
final class DeathOverlay {
    private static final Identifier VORTEX = Identifier.fromNamespaceAndPath("vortexsafio", "textures/gui/death/vortex.png");
    private static final Identifier VIGNETTE = Identifier.fromNamespaceAndPath("vortexsafio", "textures/misc/lowhealth_vignette.png");
    private static final Identifier HEART = Identifier.withDefaultNamespace("hud/heart/full");
    private static final Identifier HEART_EMPTY = Identifier.withDefaultNamespace("hud/heart/container");
    private static final float TAU = 6.2831855f;

    private DeathOverlay() {}

    static void render(GuiGraphicsExtractor g, DeathAnnouncer.Death d, PlayerSkin skin, float t, float total) {
        Minecraft mc = Minecraft.getInstance();
        Font font = mc.font;
        int w = g.guiWidth();
        int h = g.guiHeight();
        g.nextStratum(); // por encima de cualquier pantalla abierta (inventario, chat, pantalla de muerte...)

        float exitStart = total - DeathAnnouncer.EXIT_SECONDS;
        float exit = clamp01((t - exitStart) / DeathAnnouncer.EXIT_SECONDS);
        float appear = easeOut(clamp01(t / 0.4f));
        float fade = 1f - smooth(total - 0.55f, total, t);
        boolean flashes = !mc.options.hideLightningFlash().get();
        float effects = mc.options.screenEffectScale().get().floatValue();

        // ---- 1) Fondo: oscuridad, rojo (intenso al principio), viñeta y destello
        g.fill(0, 0, w, h, ARGB.colorFromFloat(0.42f * appear * fade, 0f, 0f, 0f));
        float red = 0.15f + 0.3f * (1f - clamp01((t - 0.05f) / 0.7f));
        g.fill(0, 0, w, h, ARGB.colorFromFloat(red * appear * fade, 0.55f, 0f, 0.02f));
        g.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.white(0.95f * appear * fade));
        if (flashes && t < 0.14f) g.fill(0, 0, w, h, ARGB.colorFromFloat(0.6f * (1f - t / 0.14f), 1f, 0.95f, 0.95f));

        // ---- 2) Franjas negras de cine (arriba el nombre del evento, abajo las vidas)
        int bar = Math.round(h * 0.11f);
        float barK = easeOut(clamp01(t / 0.35f)) * (1f - smooth(total - 0.45f, total, t));
        int barH = Math.round(bar * barK);
        if (barH > 0) {
            g.fill(0, 0, w, barH, 0xFF000000);
            g.fill(0, h - barH, w, h, 0xFF000000);
            int line = ARGB.colorFromFloat(0.85f * barK, 1f, 0.16f, 0.16f);
            g.fill(0, barH, w, barH + 1, line);
            g.fill(0, h - barH - 1, w, h - barH, line);
        }

        // Sacudida tras el golpe de la cara (respeta "Efectos de distorsión" de Accesibilidad)
        float shake = t >= 0.42f ? effects * 3f * (1f - clamp01((t - 0.42f) / 0.35f)) : 0f;
        float sx = shake * (float) Math.sin(t * 87f);
        float sy = shake * (float) Math.cos(t * 71f);
        float cx = w / 2f + sx;
        float cy = h * 0.36f + sy;
        int size = Math.round(h * 0.46f);

        // ---- 3) Vórtice girando detrás
        float wheelScale = easeOutBack(clamp01((t - 0.08f) / 0.5f)) * (1f - easeIn(clamp01((t - (total - 0.4f)) / 0.4f)));
        if (wheelScale > 0.01f) {
            float spin = 0.9f * t + 5.5f * exit * exit;
            drawWheel(g, cx, cy, size * 1.2f * wheelScale, -0.6f * spin, ARGB.colorFromFloat(0.22f * fade, 0.55f, 0.15f, 0.2f));
            drawWheel(g, cx, cy, size * wheelScale, spin, ARGB.colorFromFloat(0.92f * fade, 0.62f, 0.3f, 0.34f));
        }

        // ---- 4) Esquirlas al golpear y partículas absorbidas al final
        if (t > 0.42f && t < 1.1f) {
            float k = (t - 0.42f) / 0.68f;
            for (int i = 0; i < 18; i++) {
                float a = hash(d.id, i) * TAU;
                float r = size * (0.18f + 0.55f * (0.5f + hash(d.id, i + 50)) * easeOut(k));
                int s = 1 + (int) (hash(d.id, i + 100) * 2.5f);
                int color = i % 3 == 0 ? ARGB.colorFromFloat((1f - k) * fade, 1f, 0.95f, 0.85f) : ARGB.colorFromFloat((1f - k) * fade, 1f, 0.2f, 0.18f);
                square(g, cx + (float) Math.cos(a) * r, cy + (float) Math.sin(a) * r, s, color);
            }
        }
        if (exit > 0f) {
            for (int i = 0; i < 26; i++) {
                float k = clamp01(exit * 1.3f - hash(d.id, 300 + i) * 0.3f);
                if (k <= 0f || k >= 1f) continue;
                float a = hash(d.id, 200 + i) * TAU + k * 5f;
                float r = size * 0.78f * (1f - k * k) * (0.75f + 0.5f * hash(d.id, 400 + i));
                int color = i % 4 == 0 ? ARGB.colorFromFloat(0.9f * (1f - k), 1f, 1f, 1f) : ARGB.colorFromFloat(0.9f * (1f - k), 1f, 0.25f, 0.2f);
                square(g, cx + (float) Math.cos(a) * r, cy + (float) Math.sin(a) * r, 1, color);
            }
        }

        // ---- 5) La cara del jugador, con marco, y la X de eliminado
        int face = Math.max(16, Math.round(h * 0.16f) / 2 * 2);
        if (t >= 0.22f) {
            float slam = clamp01((t - 0.22f) / 0.2f);
            float faceScale = (2.4f - 1.4f * easeOut(slam)) * (1f - easeIn(exit));
            float faceAlpha = easeOut(clamp01((t - 0.22f) / 0.08f)) * (1f - exit * exit * exit);
            if (faceScale > 0.02f && faceAlpha > 0.01f) {
                Matrix3x2fStack pose = g.pose();
                pose.pushMatrix();
                pose.translate(cx, cy);
                pose.rotate(exit * exit * 7f); // se lo traga en espiral
                pose.scale(faceScale, faceScale);
                int half = face / 2;
                g.fill(-half - 3, -half - 3, half + 3, half + 3, ARGB.colorFromFloat(faceAlpha, 0.12f, 0f, 0.02f));
                g.fill(-half - 1, -half - 1, half + 1, half + 1, ARGB.colorFromFloat(faceAlpha, 1f, 0.16f, 0.16f));
                float dead = clamp01((t - 1f) / 0.5f); // la cara se apaga y enrojece (más si queda eliminado)
                float dim = d.eliminated ? 0.55f : 0.35f;
                int tint = ARGB.colorFromFloat(faceAlpha, 1f - 0.22f * dead, 1f - dim * dead, 1f - dim * dead);
                PlayerFaceExtractor.extractRenderState(g, skin, -half, -half, face, tint);
                if (t >= 1f && d.eliminated) drawCross(g, face, clamp01((t - 1f) / 0.12f), faceAlpha); // X solo sin vidas
                pose.popMatrix();
            }
        }

        // ---- 6) "PERDISTE UNA VIDA" / "PERDIÓ UNA VIDA" / "ELIMINADO", letra a letra
        String title = DeathAnnouncer.titleFor(d).toUpperCase(Locale.ROOT);
        float baseScale = Math.max(2f, Math.round(h / 66f));
        // escala entera (letras nítidas) y que quepa en pantalla aunque el texto sea largo
        float titleScale = Math.max(1f, Math.min(baseScale, (float) Math.floor(w * 0.92f / Math.max(1, font.width(title)))));
        float letterDelay = Math.min(0.045f, 0.6f / Math.max(1, title.length()));
        float titleY = h * 0.585f + sy;
        float startX = w / 2f - font.width(title) * titleScale / 2f + sx;
        float glitch = 0f;
        if (t > 0.55f && t < 2.2f) {
            int frame = (int) (t * 24f);
            if (hash(d.id, 500 + frame) > 0.86f) glitch = (hash(d.id, 600 + frame) - 0.5f) * 6f;
        }
        int advance = 0;
        for (int i = 0; i < title.length(); i++) {
            String ch = String.valueOf(title.charAt(i));
            int cw = font.width(ch);
            float k = clamp01((t - (0.55f + i * letterDelay)) / 0.14f);
            if (k > 0f && !ch.isBlank()) {
                float scale = titleScale * (2.6f - 1.6f * easeOut(k));
                float gx = startX + (advance + cw / 2f) * titleScale + glitch;
                float gy = titleY + 4f * titleScale;
                if (k < 1f) { // aberración cromática mientras cae
                    glyph(g, font, ch, gx - 1.5f * titleScale, gy, scale, ARGB.colorFromFloat(0.45f * (1f - k) * fade, 0.2f, 0.9f, 1f), false);
                    glyph(g, font, ch, gx + 1.5f * titleScale, gy, scale, ARGB.colorFromFloat(0.45f * (1f - k) * fade, 1f, 0.2f, 0.9f), false);
                }
                glyph(g, font, ch, gx, gy, scale, ARGB.colorFromFloat(easeOut(k) * fade, 1f, 0.17f, 0.17f), true);
            }
            advance += cw;
        }

        // ---- 7) Nombre (con líneas a los lados) y causa de la muerte
        float nameScale = Math.max(1f, Math.round(baseScale / 2f));
        float nameY = titleY + 9f * titleScale + 5f;
        float nk = easeOut(clamp01((t - 0.95f) / 0.35f));
        if (nk > 0f) {
            float nw = font.width(d.name) * nameScale;
            float ny = nameY + (1f - nk) * 6f;
            text(g, font, Component.literal(d.name), w / 2f + sx - nw / 2f, ny, nameScale, ARGB.colorFromFloat(nk * fade, 1f, 1f, 1f), true);
            int lineW = Math.round(Math.min(w * 0.18f, 60f) * nk);
            int ly = Math.round(ny + 4f * nameScale);
            int lc = ARGB.colorFromFloat(0.85f * nk * fade, 1f, 0.2f, 0.2f);
            int left = Math.round(w / 2f + sx - nw / 2f) - 6 - lineW;
            int right = Math.round(w / 2f + sx + nw / 2f) + 6;
            g.fill(left, ly, left + lineW, ly + 1, lc);
            g.fill(right, ly, right + lineW, ly + 1, lc);
        }
        float ck = easeOut(clamp01((t - 1.3f) / 0.35f));
        if (ck > 0f && !d.cause.isEmpty()) {
            int max = Math.round(w * 0.9f);
            String cause = font.width(d.cause) > max ? font.plainSubstrByWidth(d.cause, max - font.width("…")) + "…" : d.cause;
            Component line = Component.literal(cause).withStyle(ChatFormatting.ITALIC);
            float cy2 = nameY + 9f * nameScale + 4f + (1f - ck) * 4f;
            text(g, font, line, w / 2f + sx - font.width(line) / 2f, cy2, 1f, ARGB.colorFromFloat(ck * fade, 0.86f, 0.78f, 0.78f), true);
        }

        // ---- 8) Franjas: arriba el evento (y cuántos jugadores quedan si alguien queda eliminado); abajo, las vidas
        if (barH > 6) {
            float ek = clamp01((t - 0.3f) / 0.4f) * fade;
            String top = DeathAnnouncer.eventName.toUpperCase(Locale.ROOT);
            if (d.eliminated && d.remaining >= 0) {
                top += "  ·  " + Component.translatable("death.vortexsafio.players", d.remaining).getString().toUpperCase(Locale.ROOT);
            }
            text(g, font, Component.literal(top), w / 2f - font.width(top) / 2f, barH / 2f - 4f, 1f, ARGB.colorFromFloat(0.8f * ek, 1f, 0.82f, 0.23f), false);
            drawLives(g, font, d, t, w, h, barH, Math.max(1f, Math.round(baseScale / 2f)), fade);
        }
    }

    /**
     * Contador de vidas: "TE QUEDAN ♥ 5 VIDAS". El 5 tiembla y enrojece, en su sitio aparece un "-1"
     * rojo (5 − 1), el corazón suelta esquirlas y cae el 4 dorado (o "SIN VIDAS" si era la última).
     */
    private static void drawLives(GuiGraphicsExtractor g, Font font, DeathAnnouncer.Death d, float t, int w, int h, int barH, float s, float fade) {
        float appear = easeOut(clamp01((t - 1.15f) / 0.3f)) * fade;
        if (appear <= 0f) return;
        float swap = DeathAnnouncer.SWAP_SECONDS;
        float reveal = swap + 0.45f; // momento en que cae el número nuevo
        boolean swapped = t >= swap;
        boolean revealed = t >= reveal;
        int lives = revealed ? d.livesAfter : d.livesBefore;
        String who = d.local ? "you" : "other";
        String one = lives == 1 ? ".one" : "";
        String prefix = lives <= 0 ? "" : Component.translatable("death.vortexsafio.lives." + who + one).getString();
        String unit = Component.translatable(lives <= 0 ? "death.vortexsafio.lives.none" : "death.vortexsafio.lives.unit" + one).getString();
        String number = lives <= 0 ? "" : String.valueOf(lives);
        Component minus = Component.literal("-1").withStyle(ChatFormatting.BOLD);

        float gap = 4f * s;
        float heart = 9f * s;
        float prefixW = font.width(prefix) * s;
        // el hueco del número no cambia de ancho entre el 5, el "-1" y el 4 (sin saltos); sin vidas, desaparece
        float numberW = number.isEmpty() && revealed ? 0f
            : Math.max(Math.max(font.width(String.valueOf(d.livesBefore)), font.width(minus)), font.width(String.valueOf(d.livesAfter))) * s;
        float total = (prefix.isEmpty() ? 0f : prefixW + gap) + heart + gap + (numberW == 0f ? 0f : numberW + gap) + font.width(unit) * s;
        float x = w / 2f - total / 2f;
        float y = h - barH / 2f - 4f * s;
        int white = ARGB.colorFromFloat(appear, 1f, 1f, 1f);
        float shake = (t > swap - 0.35f && t < swap + 0.08f) ? 1.4f * s * (float) Math.sin(t * 95f) : 0f;

        if (!prefix.isEmpty()) {
            text(g, font, Component.literal(prefix), x, y, s, white, true);
            x += prefixW + gap;
        }

        // Corazón: late al perder la vida, suelta esquirlas y se queda vacío si ya no quedan
        float hit = swapped ? clamp01((t - swap) / 0.35f) : 0f;
        float pulse = swapped ? 1f + 0.55f * (1f - easeOut(hit)) : 1f;
        Identifier sprite = revealed && lives <= 0 ? HEART_EMPTY : HEART;
        float hcx = x + heart / 2f + shake;
        float hcy = y + 3.5f * s;
        sprite(g, sprite, hcx, hcy, heart * pulse, ARGB.white(appear));
        if (swapped && t < swap + 0.6f) {
            float k = (t - swap) / 0.6f;
            for (int i = 0; i < 10; i++) {
                float a = hash(d.id, 700 + i) * TAU;
                float r = heart * (0.4f + 1.4f * easeOut(k) * (0.6f + 0.4f * hash(d.id, 720 + i)));
                square(g, hcx + (float) Math.cos(a) * r, hcy + (float) Math.sin(a) * r, Math.max(1, Math.round(s / 2f)),
                    ARGB.colorFromFloat((1f - k) * fade, 1f, 0.15f, 0.15f));
            }
        }
        x += heart + gap;

        // Número, todo en el mismo sitio: el de antes (tiembla y enrojece) → "-1" rojo → el nuevo cae dorado
        float numCx = x + numberW / 2f;
        float numCy = y + 4f * s;
        if (!swapped) {
            float warn = clamp01((t - (swap - 0.35f)) / 0.35f);
            String old = String.valueOf(d.livesBefore);
            text(g, font, Component.literal(old), numCx - font.width(old) * s / 2f + shake, y, s,
                ARGB.colorFromFloat(appear, 1f, 1f - 0.75f * warn, 1f - 0.75f * warn), true);
        } else {
            float k = clamp01((t - swap) / 0.25f); // el viejo se hincha en rojo y desaparece
            if (k < 1f) {
                String old = String.valueOf(d.livesBefore);
                float os = s * (1f + 0.8f * k);
                text(g, font, Component.literal(old), numCx - font.width(old) * os / 2f, numCy - 4f * os, os, ARGB.colorFromFloat((1f - k) * fade, 1f, 0.2f, 0.2f), true);
            }
            if (!revealed) { // "-1" en su lugar
                float k2 = clamp01((t - swap - 0.05f) / 0.15f);
                float out = clamp01((t - (reveal - 0.1f)) / 0.1f);
                float ms = s * (1.8f - 0.8f * easeOutBack(k2)) * (1f - 0.3f * out);
                text(g, font, minus, numCx - font.width(minus) * ms / 2f, numCy - 4f * ms, ms,
                    ARGB.colorFromFloat(k2 * (1f - out) * fade, 1f, 0.22f, 0.22f), true);
            } else if (!number.isEmpty()) { // y cae el número nuevo
                float k3 = clamp01((t - reveal) / 0.32f);
                float ns = s * (1.8f - 0.8f * easeOutBack(k3));
                float gold = clamp01((t - reveal - 0.15f) / 0.4f);
                int color = ARGB.colorFromFloat(clamp01(k3 * 3f) * fade, 1f, 1f - 0.18f * gold, 1f - 0.77f * gold);
                text(g, font, Component.literal(number), numCx - font.width(number) * ns / 2f, numCy - 4f * ns, ns, color, true);
            }
        }
        if (numberW > 0f) x += numberW + gap;
        text(g, font, Component.literal(unit), x, y, s, lives <= 0 && revealed ? ARGB.colorFromFloat(appear, 1f, 0.3f, 0.3f) : white, true);
    }

    /** Un sprite de la interfaz de Minecraft (9×9) centrado en (cx, cy) con el tamaño dado. */
    private static void sprite(GuiGraphicsExtractor g, Identifier sprite, float cx, float cy, float size, int color) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx - size / 2f, cy - size / 2f);
        pose.scale(size / 9f, size / 9f);
        g.blitSprite(RenderPipelines.GUI_TEXTURED, sprite, 0, 0, 9, 9, color);
        pose.popMatrix();
    }

    // ------------------------------------------------------------ piezas

    private static void drawWheel(GuiGraphicsExtractor g, float cx, float cy, float diameter, float angle, int color) {
        int half = Math.max(1, Math.round(diameter / 2f));
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx, cy);
        pose.rotate(angle);
        g.blit(RenderPipelines.GUI_TEXTURED, VORTEX, -half, -half, 0f, 0f, half * 2, half * 2, half * 2, half * 2, color);
        pose.popMatrix();
    }

    /** X roja que se estampa sobre la cara (dos barras giradas 45°, con borde oscuro). */
    private static void drawCross(GuiGraphicsExtractor g, int face, float k, float alpha) {
        float scale = 1.8f - 0.8f * easeOut(k);
        float a = easeOut(k) * alpha;
        int len = Math.round(face * 0.62f);
        int thick = Math.max(1, Math.round(face * 0.07f));
        Matrix3x2fStack pose = g.pose();
        for (float angle : new float[] {0.7853982f, -0.7853982f}) {
            pose.pushMatrix();
            pose.scale(scale, scale);
            pose.rotate(angle);
            g.fill(-len - 1, -thick - 1, len + 1, thick + 1, ARGB.colorFromFloat(a * 0.9f, 0.1f, 0f, 0f));
            g.fill(-len, -thick, len, thick, ARGB.colorFromFloat(a, 0.95f, 0.1f, 0.12f));
            pose.popMatrix();
        }
    }

    /** Una letra centrada en (cx, cy) con la escala dada. */
    private static void glyph(GuiGraphicsExtractor g, Font font, String ch, float cx, float cy, float scale, int color, boolean shadow) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(cx - font.width(ch) * scale / 2f, cy - 4f * scale);
        pose.scale(scale, scale);
        g.text(font, ch, 0, 0, color, shadow);
        pose.popMatrix();
    }

    private static void text(GuiGraphicsExtractor g, Font font, Component text, float x, float y, float scale, int color, boolean shadow) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(x, y);
        pose.scale(scale, scale);
        g.text(font, text, 0, 0, color, shadow);
        pose.popMatrix();
    }

    private static void square(GuiGraphicsExtractor g, float x, float y, int s, int color) {
        int px = Math.round(x);
        int py = Math.round(y);
        g.fill(px - s, py - s, px + s, py + s, color);
    }

    // ------------------------------------------------------------ curvas y azar (fijo por jugador)

    private static float clamp01(float x) {
        return x < 0f ? 0f : x > 1f ? 1f : x;
    }

    private static float easeOut(float x) {
        float u = 1f - x;
        return 1f - u * u * u;
    }

    private static float easeIn(float x) {
        return x * x * x;
    }

    private static float easeOutBack(float x) {
        float c1 = 1.70158f;
        float u = x - 1f;
        return 1f + (c1 + 1f) * u * u * u + c1 * u * u;
    }

    private static float smooth(float a, float b, float x) {
        float k = clamp01((x - a) / (b - a));
        return k * k * (3f - 2f * k);
    }

    private static float hash(UUID id, int i) {
        long x = id.getMostSignificantBits() ^ (id.getLeastSignificantBits() * 31L) ^ (i * 0x9E3779B97F4A7C15L);
        x ^= x >>> 33;
        x *= 0xff51afd7ed558ccdL;
        x ^= x >>> 33;
        x *= 0xc4ceb9fe1a85ec53L;
        x ^= x >>> 33;
        return (x >>> 40) / (float) (1 << 24);
    }
}
