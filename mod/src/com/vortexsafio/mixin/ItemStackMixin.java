package com.vortexsafio.mixin;

import com.vortexsafio.vacio.VoidName;
import net.minecraft.network.chat.Component;
import net.minecraft.world.item.ItemStack;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Nombre animado de las piezas de la Armadura del Vacío (ver VoidName). */
@Mixin(ItemStack.class)
public abstract class ItemStackMixin {
    @Inject(method = "getHoverName", at = @At("RETURN"), cancellable = true, require = 0)
    private void vortexsafio$voidName(CallbackInfoReturnable<Component> cir) {
        ItemStack self = (ItemStack) (Object) this;
        if (VoidName.isVoidArmor(self)) cir.setReturnValue(VoidName.animate(cir.getReturnValue()));
    }
}
