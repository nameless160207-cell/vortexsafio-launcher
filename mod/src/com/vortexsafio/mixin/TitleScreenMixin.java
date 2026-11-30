package com.vortexsafio.mixin;

import com.vortexsafio.menu.MenuTextButton;
import com.vortexsafio.menu.VortexMenus;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.client.gui.screens.TitleScreen;
import net.minecraft.client.input.MouseButtonEvent;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Sustituye el menú principal de Minecraft por el del evento: logo arriba a la izquierda
 * y "Jugar", "Opciones" y "Salir" como texto de color debajo.
 */
@Mixin(TitleScreen.class)
public abstract class TitleScreenMixin extends Screen {
    protected TitleScreenMixin(Component title) {
        super(title);
    }

    @Inject(method = "init", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$init(CallbackInfo ci) {
        ci.cancel();
        Screen self = (Screen) (Object) this;
        float scale = VortexMenus.itemScale(this.height);
        int x = VortexMenus.titleColumnX(this.width, this.height);
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.6f),
            Component.translatable("menu.vortexsafio.play"), VortexMenus.PLAY, scale, () -> VortexMenus.play(self)));
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.735f),
            Component.translatable("menu.vortexsafio.options"), VortexMenus.OPTIONS, scale, () -> VortexMenus.openOptions(self)));
        this.addRenderableWidget(new MenuTextButton(x, Math.round(this.height * 0.87f),
            Component.translatable("menu.vortexsafio.quit"), VortexMenus.QUIT, scale, VortexMenus::quit));
    }

    @Inject(method = "extractBackground", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$background(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        ci.cancel();
        this.extractPanorama(graphics, partialTick);
        VortexMenus.drawTitleBackdrop(graphics, this.width, this.height);
    }

    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$render(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        ci.cancel();
        VortexMenus.drawTitleForeground(graphics, this.font, this.width, this.height);
        super.extractRenderState(graphics, mouseX, mouseY, partialTick);
    }

    @Inject(method = "mouseClicked", at = @At("HEAD"), cancellable = true)
    private void vortexsafio$click(MouseButtonEvent event, boolean doubleClick, CallbackInfoReturnable<Boolean> cir) {
        cir.setReturnValue(super.mouseClicked(event, doubleClick));
    }
}
