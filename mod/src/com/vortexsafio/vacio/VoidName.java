package com.vortexsafio.vacio;

import net.minecraft.core.component.DataComponents;
import net.minecraft.network.chat.Component;
import net.minecraft.network.chat.MutableComponent;
import net.minecraft.network.chat.Style;
import net.minecraft.network.chat.TextColor;
import net.minecraft.world.item.ItemStack;
import net.minecraft.world.item.component.CustomModelData;

/**
 * Nombre animado de la Armadura del Vacío (datapack de días): un degradado morado que se desplaza por las letras,
 * con un destello blanco que lo recorre de vez en cuando. Las piezas se reconocen por custom_model_data
 * "vortexsafio:vacio". Quien no tiene el mod ve el nombre en morado fijo.
 */
public final class VoidName {
    public static final String MARK = "vortexsafio:vacio";

    // Degradado cíclico: morado oscuro → violeta → rosa → violeta
    private static final int[] GRADIENT = {0x4a1170, 0x8a2be2, 0xd36bff, 0xff9ef5, 0xd36bff, 0x8a2be2};
    private static final double SPEED = 0.45;   // vueltas del degradado por segundo
    private static final double SPREAD = 0.06;  // desfase de color entre letras
    private static final double SHINE_EVERY = 3.2; // segundos entre destellos

    private VoidName() {}

    public static boolean isVoidArmor(ItemStack stack) {
        if (stack == null || stack.isEmpty()) return false;
        CustomModelData data = stack.get(DataComponents.CUSTOM_MODEL_DATA);
        return data != null && data.strings().contains(MARK);
    }

    /** El mismo texto, letra a letra, con el color que le toca en este instante. */
    public static Component animate(Component original) {
        String text = original.getString();
        if (text.isEmpty()) return original;
        Style base = original.getStyle();
        double now = System.currentTimeMillis() / 1000.0;
        int length = text.codePointCount(0, text.length());
        // El destello va de la primera a la última letra en 0,6 s, cada SHINE_EVERY segundos
        double cycle = (now % SHINE_EVERY) / 0.6;
        double shineAt = cycle * (length + 4) - 2;

        MutableComponent out = Component.empty();
        int index = 0;
        for (int offset = 0; offset < text.length(); ) {
            int codePoint = text.codePointAt(offset);
            int rgb = gradient(now * SPEED - index * SPREAD);
            double distance = Math.abs(index - shineAt);
            if (cycle <= 1.0 && distance < 2) rgb = mix(rgb, 0xffffff, (2 - distance) / 2 * 0.85);
            int color = rgb;
            out.append(Component.literal(new String(Character.toChars(codePoint)))
                .setStyle(base.withColor(TextColor.fromRgb(color)).withItalic(false)));
            offset += Character.charCount(codePoint);
            index++;
        }
        return out;
    }

    private static int gradient(double position) {
        double p = position - Math.floor(position);
        double scaled = p * GRADIENT.length;
        int i = (int) Math.floor(scaled);
        return mix(GRADIENT[i % GRADIENT.length], GRADIENT[(i + 1) % GRADIENT.length], scaled - i);
    }

    private static int mix(int a, int b, double t) {
        int r = (int) Math.round(((a >> 16) & 0xff) * (1 - t) + ((b >> 16) & 0xff) * t);
        int g = (int) Math.round(((a >> 8) & 0xff) * (1 - t) + ((b >> 8) & 0xff) * t);
        int bl = (int) Math.round((a & 0xff) * (1 - t) + (b & 0xff) * t);
        return (r << 16) | (g << 8) | bl;
    }

    /** Para las pruebas: los colores de las primeras letras ahora mismo. */
    public static String describe(Component animated) {
        StringBuilder out = new StringBuilder();
        int n = 0;
        for (Component part : animated.getSiblings()) {
            TextColor color = part.getStyle().getColor();
            out.append(part.getString()).append(color == null ? "?" : String.format("#%06x", color.getValue())).append(' ');
            if (++n >= 5) break;
        }
        return out.toString().trim();
    }
}
