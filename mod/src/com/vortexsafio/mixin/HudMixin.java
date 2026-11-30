package com.vortexsafio.mixin;

import com.vortexsafio.death.DeathAnnouncer;
import com.vortexsafio.lowhealth.LowHealthClient;
import net.minecraft.client.DeltaTracker;
import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.screens.PauseScreen;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.Hud;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * - Dibuja la viñeta roja y el destello justo después de las capas de cámara del HUD (debajo de corazones y barra).
 * - Oculta el HUD mientras está abierto el menú de pausa del evento, para que solo se vea el mundo,
 *   y mientras se ve la animación de muerte.
 */
@Mixin(Hud.class)
public abstract class HudMixin {
    @Inject(method = "extractRenderState", at = @At("HEAD"), cancellable = true, require = 0)
    private void vortexsafio$hideUnderPauseMenu(GuiGraphicsExtractor graphics, DeltaTracker delta, CallbackInfo ci) {
        Minecraft mc = Minecraft.getInstance();
        if (mc.gui != null && mc.gui.screen() instanceof PauseScreen pause && pause.showsPauseMenu()) ci.cancel();
        else if (DeathAnnouncer.isPlaying()) ci.cancel(); // animación de muerte: pantalla limpia, como una cinemática
    }

    @Inject(method = "extractCameraOverlays", at = @At("TAIL"), require = 0)
    private void vortexsafio$lowHealthOverlay(GuiGraphicsExtractor graphics, DeltaTracker delta, CallbackInfo ci) {
        LowHealthClient.renderOverlay(graphics);
    }
}
