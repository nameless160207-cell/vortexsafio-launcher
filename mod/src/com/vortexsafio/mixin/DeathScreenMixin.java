package com.vortexsafio.mixin;

import com.vortexsafio.death.DeathAnnouncer;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.screens.DeathScreen;
import net.minecraft.client.input.MouseButtonEvent;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Mientras el jugador ve su propia animación de muerte, la pantalla de muerte de Minecraft
 * ("¡Has muerto!" y sus botones) espera oculta; aparece en cuanto termina la animación.
 */
@Mixin(DeathScreen.class)
public abstract class DeathScreenMixin {
    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true, require = 0)
    private void vortexsafio$hide(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        if (DeathAnnouncer.hidesDeathScreen()) ci.cancel();
    }

    @Inject(method = "extractBackground", at = @At("HEAD"), cancellable = true, require = 0)
    private void vortexsafio$hideBackground(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float partialTick, CallbackInfo ci) {
        if (DeathAnnouncer.hidesDeathScreen()) ci.cancel();
    }

    @Inject(method = "mouseClicked", at = @At("HEAD"), cancellable = true, require = 0)
    private void vortexsafio$noClicks(MouseButtonEvent event, boolean doubleClick, CallbackInfoReturnable<Boolean> cir) {
        if (DeathAnnouncer.hidesDeathScreen()) cir.setReturnValue(true);
    }
}
