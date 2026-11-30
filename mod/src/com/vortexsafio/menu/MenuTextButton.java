package com.vortexsafio.menu;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.Font;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.AbstractButton;
import net.minecraft.client.gui.narration.NarrationElementOutput;
import net.minecraft.client.input.InputWithModifiers;
import net.minecraft.network.chat.Component;
import org.joml.Matrix3x2fStack;

/** Botón de solo texto de color (sin caja), que crece y se ilumina al pasar el ratón. */
public final class MenuTextButton extends AbstractButton {
    private final int color;
    private final float scale;
    private final Runnable action;
    private float hover;
    private long lastFrame;

    public MenuTextButton(int centerX, int centerY, Component label, int color, float scale, Runnable action) {
        super(centerX - boxWidth(label, scale) / 2, centerY - boxHeight(scale) / 2, boxWidth(label, scale), boxHeight(scale), label);
        this.color = color;
        this.scale = scale;
        this.action = action;
    }

    private static int boxWidth(Component label, float scale) {
        return Math.round(Minecraft.getInstance().font.width(label) * scale) + 24;
    }

    private static int boxHeight(float scale) {
        return Math.round(Minecraft.getInstance().font.lineHeight * scale) + 8;
    }

    @Override
    public void onPress(InputWithModifiers input) {
        action.run();
    }

    @Override
    protected void extractContents(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick) {
        long now = System.nanoTime();
        float dt = lastFrame == 0L ? 0f : Math.min(0.1f, (now - lastFrame) / 1e9f);
        lastFrame = now;
        float target = this.isHoveredOrFocused() ? 1f : 0f;
        hover += (target - hover) * (1f - (float) Math.exp(-dt / 0.07f));

        Font font = Minecraft.getInstance().font;
        Component label = this.getMessage();
        int textWidth = font.width(label);
        float s = scale * (1f + 0.12f * hover);
        int c = mix(color, 0xFFFFFFFF, 0.3f * hover);

        Matrix3x2fStack pose = graphics.pose();
        pose.pushMatrix();
        pose.translate(this.getX() + this.getWidth() / 2f, this.getY() + this.getHeight() / 2f);
        pose.scale(s, s);
        graphics.text(font, label, -textWidth / 2, -4, c, true);
        if (hover > 0.03f) {
            int arrow = (Math.round(255 * hover) << 24) | (c & 0x00FFFFFF);
            graphics.text(font, "»", -textWidth / 2 - 11, -4, arrow, true);
            graphics.text(font, "«", textWidth / 2 + 5, -4, arrow, true);
        }
        pose.popMatrix();
    }

    @Override
    protected void updateWidgetNarration(NarrationElementOutput output) {
        this.defaultButtonNarrationText(output);
    }

    private static int mix(int a, int b, float t) {
        int r = Math.round(((a >> 16) & 0xFF) + ((((b >> 16) & 0xFF) - ((a >> 16) & 0xFF)) * t));
        int g = Math.round(((a >> 8) & 0xFF) + ((((b >> 8) & 0xFF) - ((a >> 8) & 0xFF)) * t));
        int bl = Math.round((a & 0xFF) + (((b & 0xFF) - (a & 0xFF)) * t));
        return (a & 0xFF000000) | (r << 16) | (g << 8) | bl;
    }
}
