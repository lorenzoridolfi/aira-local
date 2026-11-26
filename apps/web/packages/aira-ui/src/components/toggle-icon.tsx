"use client";

import * as React from "react";

import { Toggle } from "./toggle";
import { cn } from "../lib/utils";

/**
 * ToggleIcon — Toggle compacto que troca de ícone conforme o estado pressed.
 *
 * Caso canônico no DS: o botão de alternar tema (sun ↔ moon) usado em
 * `apps/docs/src/components/ThemeToggle.astro`. Outros usos: pin/unpin,
 * mute/unmute, fullscreen on/off.
 *
 * Renderiza:
 *   pressed=false → unpressedIcon (ex: <Sun />)
 *   pressed=true  → pressedIcon   (ex: <Moon />)
 *
 * Suporta controlled e uncontrolled (via defaultPressed). aria-label é
 * obrigatório — Toggle só-ícone é inacessível sem texto associado.
 */

type ToggleProps = React.ComponentProps<typeof Toggle>;

export interface ToggleIconProps
  extends Omit<ToggleProps, "children" | "aria-label"> {
  /** Ícone exibido quando pressed=false. */
  unpressedIcon: React.ReactNode;
  /** Ícone exibido quando pressed=true. */
  pressedIcon: React.ReactNode;
  /** aria-label obrigatório (Toggle só-ícone é inacessível sem texto). */
  "aria-label": string;
}

function ToggleIcon({
  unpressedIcon,
  pressedIcon,
  pressed,
  defaultPressed,
  onPressedChange,
  className,
  ...rest
}: ToggleIconProps) {
  const [internal, setInternal] = React.useState(defaultPressed ?? false);
  const isControlled = pressed !== undefined;
  const current = isControlled ? !!pressed : internal;

  const handleChange = (next: boolean) => {
    if (!isControlled) setInternal(next);
    onPressedChange?.(next);
  };

  return (
    <Toggle
      data-slot="toggle-icon"
      pressed={pressed}
      defaultPressed={defaultPressed}
      onPressedChange={handleChange}
      className={cn(className)}
      {...rest}
    >
      <span aria-hidden="true" className="inline-flex">
        {current ? pressedIcon : unpressedIcon}
      </span>
    </Toggle>
  );
}

export { ToggleIcon };
