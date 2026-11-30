package com.vortexsafio.ruleta;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.renderer.RenderPipelines;
import net.minecraft.resources.Identifier;
import net.minecraft.util.ARGB;
import org.joml.Matrix3x2fStack;

/**
 * Dibujo de la ruleta: a la derecha de la pantalla (deja libre el centro para seguir jugando).
 * Gajos de colores con su nombre, aro dorado con bombillas que parpadean, el emblema del evento en el centro
 * y una flecha arriba. Al pararse, la casilla ganadora brilla y su nombre aparece grande debajo.
 * En el MOMENTO REVIIL, todo en rojo y negro.
 */
final class RuletaOverlay {
    private static final Identifier HUB = Identifier.fromNamespaceAndPath("vortexsafio", "textures/gui/ruleta/centro.png");
    private static final Identifier VIGNETTE = Identifier.fromNamespaceAndPath("vortexsafio", "textures/misc/lowhealth_vignette.png");
    private static final float TAU = Ruleta.TAU;
    private static final int RAYS = 360;

    private RuletaOverlay() {}

    static void render(GuiGraphicsExtractor g, Ruleta.Spin spin, float t) {
        Font font = Minecraft.getInstance().font;
        int w = g.guiWidth();
        int h = g.guiHeight();
        g.nextStratum();

        float appear = easeOutBack(clamp01(t / 0.45f));
        float fade = (1f - smooth(Ruleta.TOTAL - 0.6f, Ruleta.TOTAL, t)) * spin.alpha;
        if (fade <= 0.01f || appear <= 0.01f) return;
        boolean reviil = spin.reviil;
        boolean stopped = t >= Ruleta.SPIN;
        float glow = stopped ? 0.5f + 0.5f * (float) Math.sin((t - Ruleta.SPIN) * 10f) : 0f;

        if (reviil) { // la pantalla se tiñe de rojo por los bordes
            g.blit(RenderPipelines.GUI_TEXTURED, VIGNETTE, 0, 0, 0f, 0f, w, h, w, h, ARGB.colorFromFloat(0.55f * fade, 0.9f, 0.1f, 0.1f));
        }

        float size = Math.max(40f, Math.min(h * 0.27f, w * 0.2f));
        float radius = size * Math.min(1.08f, appear);
        float rim = Math.max(4f, radius * 0.075f);
        float cx = w - size - rim - Math.max(14f, w * 0.05f);
        float cy = h * 0.44f;
        float angle = spin.angleAt(t);
        int n = spin.segments.size();
        float seg = TAU / n;
        Matrix3x2fStack pose = g.pose();

        // Sombra y aro
        disc(g, cx + 3f, cy + 4f, 0f, radius + rim + 1f, ARGB.colorFromFloat(0.35f * fade, 0f, 0f, 0f));
        int rimDark = reviil ? ARGB.colorFromFloat(fade, 0.22f, 0.02f, 0.04f) : ARGB.colorFromFloat(fade, 0.45f, 0.26f, 0.05f);
        int rimLight = reviil ? ARGB.colorFromFloat(fade, 0.62f, 0.06f, 0.1f) : ARGB.colorFromFloat(fade, 0.96f, 0.72f, 0.2f);
        disc(g, cx, cy, radius, radius + rim + 1f, rimDark);
        disc(g, cx, cy, radius + 1f, radius + rim - 0.5f, rimLight);

        // Gajos: muchos rayos finos de su color (así salen círculos de verdad con rectángulos)
        int half = Math.max(1, (int) Math.ceil(TAU * radius / RAYS * 0.7f));
        for (int i = 0; i < RAYS; i++) {
            float local = (i + 0.5f) * TAU / RAYS;
            int s = Math.min(n - 1, (int) (local / seg));
            int color = spin.segments.get(s).color();
            // Al pararse: la ganadora late un poco más clara (sin perder su color) y las demás se apagan
            if (stopped) color = s == spin.winner ? mix(color, 0xFFFFFFFF, 0.06f + 0.16f * glow) : mix(color, 0xFF000000, 0.5f);
            pose.pushMatrix();
            pose.translate(cx, cy);
            pose.rotate(local + angle - TAU / 4f);
            g.fill(0, -half, Math.round(radius), half, withAlpha(color, fade));
            pose.popMatrix();
        }
        // Brillo suave en la mitad exterior (da volumen a los colores) y líneas claras entre casillas.
        // Como en DEDsafio, las casillas no llevan nombre: solo su color.
        disc(g, cx, cy, radius * 0.62f, radius * 0.97f, ARGB.colorFromFloat(0.07f * fade, 1f, 1f, 1f));
        int line = reviil ? ARGB.colorFromFloat(0.9f * fade, 0.05f, 0f, 0f) : ARGB.colorFromFloat(0.85f * fade, 1f, 0.97f, 0.88f);
        for (int s = 0; s < n; s++) {
            pose.pushMatrix();
            pose.translate(cx, cy);
            pose.rotate(s * seg + angle - TAU / 4f);
            g.fill(Math.round(radius * 0.17f), -1, Math.round(radius), 1, line);
            pose.popMatrix();
        }

        // Centro: el emblema del evento, girando con la ruleta
        int hub = Math.max(8, Math.round(radius * 0.36f));
        disc(g, cx, cy, 0f, hub * 0.55f, rimDark);
        pose.pushMatrix();
        pose.translate(cx, cy);
        pose.rotate(angle);
        g.blit(RenderPipelines.GUI_TEXTURED, HUB, -hub / 2, -hub / 2, 0f, 0f, hub, hub, hub, hub, ARGB.white(fade));
        pose.popMatrix();

        // Bombillas del aro (fijas, parpadean; más rápido mientras gira)
        int bulbs = 16;
        int phase = (int) (t * (stopped ? 4f : 10f));
        for (int k = 0; k < bulbs; k++) {
            float a = k * TAU / bulbs - TAU / 4f;
            boolean on = (k + phase) % 2 == 0;
            int color = on ? (reviil ? ARGB.colorFromFloat(fade, 1f, 0.25f, 0.2f) : ARGB.colorFromFloat(fade, 1f, 0.97f, 0.8f))
                : ARGB.colorFromFloat(0.6f * fade, 0.35f, 0.2f, 0.05f);
            float r = radius + rim / 2f;
            square(g, cx + (float) Math.cos(a) * r, cy + (float) Math.sin(a) * r, Math.max(1, Math.round(rim * 0.28f)), color);
        }

        // Flecha arriba, apuntando a la casilla
        pointer(g, cx, cy - radius + Math.max(5f, radius * 0.08f), Math.max(7f, radius * 0.16f), reviil, fade);

        // Título encima y, al pararse, la casilla ganadora debajo
        String title = reviil ? "MOMENTO REVIIL" : "RULETA";
        float titleScale = Math.max(1f, Math.round(size / 45f));
        int titleColor = reviil ? ARGB.colorFromFloat(fade, 1f, 0.18f, 0.18f) : ARGB.colorFromFloat(fade, 1f, 0.82f, 0.23f);
        text(g, font, title, cx - font.width(title) * titleScale / 2f, cy - radius - rim - 11f * titleScale - 4f, titleScale, titleColor);
        if (stopped) {
            float k = easeOutBack(clamp01((t - Ruleta.SPIN) / 0.35f));
            Ruleta.Segment win = spin.segments.get(spin.winner);
            String label = spin.result;
            // Grande, pero sin salirse de la pantalla (la ruleta está a la derecha)
            float scale = Math.min(titleScale * 1.6f, (w * 0.45f) / Math.max(1, font.width(label)));
            scale = Math.max(0.75f, scale) * Math.max(0.01f, k);
            float lw = font.width(label) * scale;
            float lx = Math.max(8f, Math.min(cx - lw / 2f, w - lw - 8f));
            float ly = cy + radius + rim + 8f;
            int bg = ARGB.colorFromFloat(0.65f * fade * Math.min(1f, k), 0.04f, 0.03f, 0.03f);
            g.fill(Math.round(lx - 6f), Math.round(ly - 4f), Math.round(lx + lw + 6f), Math.round(ly + 9f * scale + 3f), bg);
            int color = win.reviil() || reviil ? ARGB.colorFromFloat(fade, 1f, 0.22f, 0.22f) : withAlpha(mix(win.color(), 0xFFFFFFFF, 0.35f), fade);
            text(g, font, label, lx, ly, scale, color);
        }
    }

    // ------------------------------------------------------------ piezas

    /** Anillo (o disco, con inner = 0) hecho de rayos. */
    private static void disc(GuiGraphicsExtractor g, float cx, float cy, float inner, float outer, int color) {
        Matrix3x2fStack pose = g.pose();
        int rays = 180;
        int half = Math.max(1, (int) Math.ceil(TAU * outer / rays * 0.7f));
        for (int i = 0; i < rays; i++) {
            pose.pushMatrix();
            pose.translate(cx, cy);
            pose.rotate(i * TAU / rays);
            g.fill(Math.round(inner), -half, Math.round(outer), half, color);
            pose.popMatrix();
        }
    }

    /** Flecha triangular con borde oscuro, con la punta en (cx, tipY). */
    private static void pointer(GuiGraphicsExtractor g, float cx, float tipY, float height, boolean reviil, float fade) {
        int h = Math.round(height);
        int outline = ARGB.colorFromFloat(fade, 0.12f, 0.06f, 0.02f);
        int fill = reviil ? ARGB.colorFromFloat(fade, 0.95f, 0.15f, 0.15f) : ARGB.colorFromFloat(fade, 1f, 0.88f, 0.4f);
        int light = reviil ? ARGB.colorFromFloat(fade, 1f, 0.45f, 0.4f) : ARGB.colorFromFloat(fade, 1f, 0.98f, 0.8f);
        int x = Math.round(cx);
        int top = Math.round(tipY) - h;
        for (int row = 0; row <= h; row++) { // de arriba (ancha) a abajo (la punta)
            int halfW = Math.round((h - row) * 0.62f);
            g.fill(x - halfW - 1, top + row - 1, x + halfW + 2, top + row + 1, outline);
        }
        for (int row = 0; row < h; row++) {
            int halfW = Math.round((h - row) * 0.62f) - 1;
            if (halfW < 0) continue;
            g.fill(x - halfW, top + row, x + halfW + 1, top + row + 1, fill);
            g.fill(x - halfW, top + row, x - halfW + 1, top + row + 1, light);
        }
    }

    private static void text(GuiGraphicsExtractor g, Font font, String text, float x, float y, float scale, int color) {
        Matrix3x2fStack pose = g.pose();
        pose.pushMatrix();
        pose.translate(x, y);
        pose.scale(scale, scale);
        g.text(font, text, 0, 0, color, true);
        pose.popMatrix();
    }

    private static void square(GuiGraphicsExtractor g, float x, float y, int s, int color) {
        int px = Math.round(x);
        int py = Math.round(y);
        g.fill(px - s, py - s, px + s, py + s, color);
    }

    // ------------------------------------------------------------ colores y curvas

    private static int withAlpha(int color, float alpha) {
        return ARGB.color(Math.round(Math.max(0f, Math.min(1f, alpha)) * ARGB.alpha(color)), color);
    }

    private static int mix(int a, int b, float k) {
        return ARGB.color(255,
            Math.round(ARGB.red(a) + (ARGB.red(b) - ARGB.red(a)) * k),
            Math.round(ARGB.green(a) + (ARGB.green(b) - ARGB.green(a)) * k),
            Math.round(ARGB.blue(a) + (ARGB.blue(b) - ARGB.blue(a)) * k));
    }

    private static float luminance(int color) {
        return (0.2126f * ARGB.red(color) + 0.7152f * ARGB.green(color) + 0.0722f * ARGB.blue(color)) / 255f;
    }

    static float clamp01(float x) {
        return x < 0f ? 0f : x > 1f ? 1f : x;
    }

    static float easeOutBack(float x) {
        float c1 = 1.70158f;
        float u = x - 1f;
        return 1f + (c1 + 1f) * u * u * u + c1 * u * u;
    }

    static float smooth(float a, float b, float x) {
        float k = clamp01((x - a) / (b - a));
        return k * k * (3f - 2f * k);
    }
}
