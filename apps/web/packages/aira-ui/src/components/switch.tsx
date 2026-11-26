"use client";

import * as React from "react";
import * as SwitchPrimitive from "@radix-ui/react-switch";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "../lib/utils";

/**
 * Switch — toggle binário com variantes de tamanho alinhadas ao
 * CardItemToggle e ao restante do DS (xs/sm/md).
 *
 * Math (border 2px de cada lado):
 *   xs:  track 28×16 → inner 24×12 → thumb 12 → translate 12
 *   sm:  track 36×20 → inner 32×16 → thumb 16 → translate 16  (default)
 *   md:  track 44×24 → inner 40×20 → thumb 20 → translate 20
 */

const switchTrackVariants = cva(
  // Disabled (data-[disabled]) anula o bg dos estados on/off e revela só a borda
  // do track e do thumb — "vazio com contorno", igual em light e dark mode.
  // `!` força precedência sobre data-[state=checked]:bg-primary que vem antes.
  "peer group/switch inline-flex shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] disabled:cursor-not-allowed data-[state=checked]:bg-primary data-[state=unchecked]:bg-input data-[disabled]:!bg-transparent data-[disabled]:!border-input",
  {
    variants: {
      size: {
        xs: "h-[16px] w-[28px]",
        sm: "h-[20px] w-[36px]",
        md: "h-[24px] w-[44px]",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

const switchThumbVariants = cva(
  // group-data-[disabled] (track propagation) tira fill/shadow do thumb e
  // mantém apenas o anel de borda — espelha o tratamento "vazio" do track.
  // `!` força precedência sobre bg-white.
  "pointer-events-none block rounded-full bg-white shadow-lg ring-0 transition-transform data-[state=unchecked]:translate-x-0 group-data-[disabled]/switch:!bg-transparent group-data-[disabled]/switch:!shadow-none group-data-[disabled]/switch:border group-data-[disabled]/switch:border-input",
  {
    variants: {
      size: {
        xs: "h-[12px] w-[12px] data-[state=checked]:translate-x-[12px]",
        sm: "h-[16px] w-[16px] data-[state=checked]:translate-x-[16px]",
        md: "h-[20px] w-[20px] data-[state=checked]:translate-x-[20px]",
      },
    },
    defaultVariants: { size: "sm" },
  },
);

export interface SwitchProps
  extends React.ComponentProps<typeof SwitchPrimitive.Root>,
    VariantProps<typeof switchTrackVariants> {}

function Switch({ className, size, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root
      data-slot="switch"
      className={cn(switchTrackVariants({ size }), className)}
      {...props}
    >
      <SwitchPrimitive.Thumb
        data-slot="switch-thumb"
        className={cn(switchThumbVariants({ size }))}
      />
    </SwitchPrimitive.Root>
  );
}

export { Switch, switchTrackVariants };
