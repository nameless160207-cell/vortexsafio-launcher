package com.vortexsafio.mixin;

import java.util.Map;
import java.util.UUID;

import com.vortexsafio.ruleta.Reviil;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.BossHealthOverlay;
import net.minecraft.client.gui.components.LerpingBossEvent;
import org.spongepowered.asm.mixin.Final;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.Shadow;
import org.spongepowered.asm.mixin.Unique;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * El contador del MOMENTO REVIIL llega como barra de jefe (así lo ve también quien no tiene el mod).
 * Con el mod, esa barra no se dibuja: en su lugar sale un contador pequeño arriba del todo (Reviil.drawTimer).
 */
@Mixin(BossHealthOverlay.class)
public abstract class BossHealthOverlayMixin {
    @Shadow @Final private Map<UUID, LerpingBossEvent> events;
    @Unique private UUID vortexsafio$timerId;
    @Unique private LerpingBossEvent vortexsafio$timer;

    @Inject(method = "extractRenderState", at = @At("HEAD"), require = 0)
    private void vortexsafio$hideReviilBar(GuiGraphicsExtractor graphics, CallbackInfo ci) {
        vortexsafio$timer = null;
        for (Map.Entry<UUID, LerpingBossEvent> entry : events.entrySet()) {
            if (Reviil.isTimer(entry.getValue().getName())) {
                vortexsafio$timerId = entry.getKey();
                vortexsafio$timer = entry.getValue();
                break;
            }
        }
        if (vortexsafio$timer != null) events.remove(vortexsafio$timerId);
    }

    @Inject(method = "extractRenderState", at = @At("RETURN"), require = 0)
    private void vortexsafio$drawReviilTimer(GuiGraphicsExtractor graphics, CallbackInfo ci) {
        if (vortexsafio$timer == null) return;
        int others = events.size();
        events.put(vortexsafio$timerId, vortexsafio$timer);
        Reviil.drawTimer(graphics, vortexsafio$timer, others);
        vortexsafio$timer = null;
    }
}
