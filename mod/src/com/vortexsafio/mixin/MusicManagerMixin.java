package com.vortexsafio.mixin;

import com.vortexsafio.menu.MenuMusic;
import net.minecraft.client.sounds.MusicManager;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;

/** En el menú principal suena la música del evento y la de Minecraft espera (ver MenuMusic). */
@Mixin(MusicManager.class)
public abstract class MusicManagerMixin {
    @Inject(method = "tick", at = @At("HEAD"), cancellable = true, require = 0)
    private void vortexsafio$menuMusic(CallbackInfo ci) {
        if (MenuMusic.tick((MusicManager) (Object) this)) ci.cancel();
    }
}
