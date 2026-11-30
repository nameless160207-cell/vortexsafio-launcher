package com.vortexsafio.ruleta;

import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ThreadLocalRandom;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.resources.sounds.SimpleSoundInstance;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.TextColor;
import net.minecraft.network.chat.contents.TranslatableContents;
import net.minecraft.sounds.SoundEvents;

/**
 * La ruleta del evento. La gira el servidor (datapack vortexsafio-ruleta) y avisa con un mensaje
 * "vortexsafio.ruleta.girar" cuyos argumentos son: la casilla ganadora (desde 0), el modo ("normal" o "reviil")
 * y las casillas (texto y color). Aquí se dibuja girando hasta pararse justo en la ganadora; el resultado
 * lo escribe después el servidor en el chat.
 * También escucha "vortexsafio.reviil.inicio" y "vortexsafio.reviil.fin" para la pantalla del MOMENTO REVIIL.
 */
public final class Ruleta {
    /** Lo que tarda en pararse (el servidor anuncia el resultado medio segundo después). */
    static final float SPIN = 6.0f;
    /** Cuánto se queda en pantalla en total. */
    static final float TOTAL = 9.6f;
    static final float TAU = 6.2831855f;

    record Segment(String label, int color, boolean reviil) {}

    static final class Spin {
        final List<Segment> segments;
        final int winner;
        final boolean reviil;
        /** Lo que ha salido (el evento del color ganador); se ve debajo de la ruleta al pararse. */
        String result = "";
        /** Segundo en que se la manda quitar antes de tiempo (al empezar el MOMENTO REVIIL); -1 = no. */
        float cutAt = -1f;
        /** Opacidad extra al quitarla antes de tiempo (1 = normal). */
        float alpha = 1f;
        final long start = System.nanoTime();
        final float endAngle;
        int lastIndex = -1;
        boolean stopSound;

        Spin(List<Segment> segments, int winner, boolean reviil) {
            this.segments = segments;
            this.winner = winner;
            this.reviil = reviil;
            float seg = TAU / segments.size();
            float jitter = (ThreadLocalRandom.current().nextFloat() - 0.5f) * 0.6f; // no siempre en el centro de la casilla
            this.endAngle = TAU * 5f - (winner + 0.5f + jitter) * seg;
        }

        /** Giro de la ruleta (radianes, sentido de las agujas del reloj): rápido al principio y frenando. */
        float angleAt(float t) {
            float k = Math.min(1f, Math.max(0f, t / SPIN));
            float u = 1f - k;
            return endAngle * (1f - u * u * u * u);
        }

        /** Casilla que hay bajo la flecha (arriba) con este giro. */
        int indexUnderPointer(float angle) {
            float local = ((-angle) % TAU + TAU) % TAU;
            return Math.min(segments.size() - 1, (int) (local / (TAU / segments.size())));
        }
    }

    private static Spin current;

    private Ruleta() {}

    public static void onSystemMessage(Component message) {
        if (!(message.getContents() instanceof TranslatableContents tc)) return;
        switch (tc.getKey()) {
            case "vortexsafio.ruleta.girar" -> start(tc.getArgs(), message.getStyle().getInsertion());
            case "vortexsafio.reviil.inicio" -> Reviil.start(tc.getArgs());
            case "vortexsafio.reviil.fin" -> Reviil.end();
            default -> {}
        }
    }

    /** result = nombre del evento que ha salido (va en "insertion" del mensaje; las casillas solo llevan color). */
    private static void start(Object[] args, String result) {
        if (args.length < 4) return;
        int winner;
        try {
            winner = Integer.parseInt(text(args[0]).trim());
        } catch (NumberFormatException e) {
            return;
        }
        boolean reviil = "reviil".equals(text(args[1]).trim());
        List<Segment> segments = new ArrayList<>();
        for (int i = 2; i < args.length; i++) {
            if (args[i] instanceof Component c) {
                TextColor color = c.getStyle().getColor();
                segments.add(new Segment(c.getString(), 0xFF000000 | (color == null ? 0x888888 : color.getValue()),
                    "reviil".equals(c.getStyle().getInsertion())));
            } else {
                segments.add(new Segment(String.valueOf(args[i]), 0xFF888888, false));
            }
        }
        if (segments.size() < 2 || winner < 0 || winner >= segments.size()) return;
        Spin spin = new Spin(segments, winner, reviil);
        spin.result = result != null && !result.isBlank() ? result.trim() : segments.get(winner).label();
        current = spin;
    }

    static String text(Object arg) {
        return arg instanceof Component c ? c.getString() : String.valueOf(arg);
    }

    public static void render(GuiGraphicsExtractor graphics) {
        Reviil.render(graphics);
        Spin spin = current;
        if (spin == null) return;
        float t = (System.nanoTime() - spin.start) / 1_000_000_000f;
        if (spin.cutAt >= 0f) { // empieza el MOMENTO REVIIL: la ruleta se va rápido para no taparlo
            spin.alpha = 1f - Math.min(1f, Math.max(0f, (t - spin.cutAt) / 0.35f));
            if (spin.alpha <= 0f) {
                current = null;
                return;
            }
        }
        if (t > TOTAL) {
            current = null;
            return;
        }
        // Un "clic" cada vez que pasa una casilla por la flecha; un golpe seco al pararse
        int index = spin.indexUnderPointer(spin.angleAt(t));
        if (t < SPIN && index != spin.lastIndex) {
            if (spin.lastIndex >= 0) play(spin.reviil ? 0.75f : 1.45f + ThreadLocalRandom.current().nextFloat() * 0.15f, 0.35f);
            spin.lastIndex = index;
        }
        if (t >= SPIN && !spin.stopSound) {
            spin.stopSound = true;
            play(spin.reviil ? 0.55f : 0.9f, 0.6f);
        }
        RuletaOverlay.render(graphics, spin, t);
    }

    /** La ruleta que haya en pantalla se va en un momento (la llama Reviil.start). */
    static void fadeOut() {
        Spin spin = current;
        if (spin != null && spin.cutAt < 0f) spin.cutAt = (System.nanoTime() - spin.start) / 1_000_000_000f;
    }

    private static void play(float pitch, float volume) {
        Minecraft.getInstance().getSoundManager().play(SimpleSoundInstance.forUI(SoundEvents.UI_BUTTON_CLICK.value(), pitch, volume));
    }

    /** Para las pruebas: ¿se está viendo la ruleta? */
    public static String describe() {
        Spin spin = current;
        if (spin == null) return "sin ruleta en pantalla";
        return "ruleta " + (spin.reviil ? "REVIIL" : "normal") + " con " + spin.segments.size() + " casillas, para en la "
            + (spin.winner + 1) + "ª (color #" + Integer.toHexString(spin.segments.get(spin.winner).color() & 0xFFFFFF) + "): " + spin.result;
    }
}
