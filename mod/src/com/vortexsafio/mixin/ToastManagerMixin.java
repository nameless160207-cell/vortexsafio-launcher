package com.vortexsafio.mixin;

import com.vortexsafio.death.DeathAnnouncer;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.toasts.ToastManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Los avisos (toasts) se dibujan después del HUD y de cualquier pantalla abierta: justo antes
 * se dibuja la animación de muerte, para que se vea por encima de todo.
 */
@Mixin(ToastManager.class)
public abstract class ToastManagerMixin {
    @Inject(method = "extractRenderState", at = @At("HEAD"), require = 0)
    private void vortexsafio$deathAnimation(GuiGraphicsExtractor graphics, CallbackInfo ci) {
        com.vortexsafio.ruleta.Ruleta.render(graphics); // ruleta y MOMENTO REVIIL (debajo de la animación de muerte)
        DeathAnnouncer.render(graphics);
    }
}
