package com.vortexsafio.mixin;

import com.vortexsafio.death.DeathAnnouncer;
import net.minecraft.client.multiplayer.chat.ChatListener;
import net.minecraft.network.chat.Component;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/**
 * Los mensajes del sistema (entre ellos los de muerte) pasan por aquí: la animación los escucha.
 * En 26.x los mensajes sobre la barra de acción van por otro método (handleOverlay), así que aquí
 * llegan todos los del chat; el segundo parámetro ya no indica "overlay" (los del servidor llegan con true).
 */
@Mixin(ChatListener.class)
public abstract class ChatListenerMixin {
    @Inject(method = "handleSystemMessage", at = @At("HEAD"), require = 0)
    private void vortexsafio$deaths(Component message, boolean flag, CallbackInfo ci) {
        DeathAnnouncer.onSystemMessage(message);
        com.vortexsafio.ruleta.Ruleta.onSystemMessage(message); // ruleta y MOMENTO REVIIL
    }
}
