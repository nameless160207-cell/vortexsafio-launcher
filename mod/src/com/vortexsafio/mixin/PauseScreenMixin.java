package com.vortexsafio.mixin;

import com.vortexsafio.menu.MenuTextButton;
import com.vortexsafio.menu.VortexMenus;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Menú de pausa del evento: logo centrado arriba y "Volver al juego", "Opciones" y
 * "Desconectar" como texto de color, con el mundo visible detrás (sin desenfoque).
 * Con F3+Esc (pausa sin menú) se deja el comportamiento original.
 */
@Mixin(PauseScreen.class)
public abstract class PauseScreenMixin extends Screen {
    protected PauseScreenMixin(Component title) {
        super(title);
    }

    @Shadow
    public abstract boolean showsPauseMenu();

    @Inject(method = "init", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$init(CallbackInfo ci) {
        if (!this.showsPauseMenu()) return;
        ci.cancel();
        Screen self = (Screen) (Object) this;
        float scale = VortexMenus.itemScale(this.height);
        int x = this.width / 2;
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.505f),
            Component.translatable("menu.vortexsafio.resume"), VortexMenus.RESUME, scale, VortexMenus::resume));
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.625f),
            Component.translatable("menu.vortexsafio.options"), VortexMenus.OPTIONS_PAUSE, scale, () -> VortexMenus.openOptions(self)));
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.745f),
            Component.translatable("menu.vortexsafio.disconnect"), VortexMenus.DISCONNECT, scale, VortexMenus::disconnect));
    }

    @Inject(method = "extractBackground", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$background(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        if (!this.showsPauseMenu()) return;
        ci.cancel();
        VortexMenus.drawPauseBackdrop(graphics, this.width, this.height);
    }

    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$render(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        if (!this.showsPauseMenu()) return;
        ci.cancel();
        VortexMenus.drawPauseForeground(graphics, this.width, this.height);
        super.extractRenderState(graphics, mouseX, mouseY, partialTick);
    }
}
