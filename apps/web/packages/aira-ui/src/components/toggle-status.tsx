"use client";

import * as React from "react";

import { Button, type ButtonProps } from "./button";
import { cn } from "../lib/utils";

/**
 * ToggleStatus — botão de status binário com dot semântico, unifica os padrões
 * que viviam dispersos no app (TenantStatusActions com paleta success/warning,
 * ToggleStatus local do PlansServicesPanel com paleta success/muted).
 *
 * Tone controla a cor de cada lado do toggle:
 *   - "success" (verde) — entidade ativa/habilitada.
 *   - "warning" (âmbar) — pausada/em atenção.
 *   - "muted"   (cinza) — inativa/desabilitada.
 *
 * Defaults: activeTone="success", inactiveTone="muted" — caso canônico
 * "ativo / inativo" do PlansServicesPanel. Para o caso "ativo / pausado" do
 * TenantStatusActions, basta `inactiveTone="warning"`.
 *
 * Diferenças vs irmãos:
 *  - Switch: campo de form para preferências on/off (sem cor semântica).
 *  - Toggle: estado binário visual genérico (Bold/Italic) ou variant="status".
 *  - ToggleIcon: Toggle só com ícone que troca conforme pressed.
 *  - ToggleStatus: prescritivo de STATUS de entidade com dot + label.
 */

export type ToggleStatusTone = "success" | "warning" | "muted";

type ToneClassSet = {
  /** Classes aplicadas no Button quando este tom está ativo (current). */
  button: string;
  /** Classe do dot leading. */
  dot: string;
};

const toneClasses: Record<ToggleStatusTone, ToneClassSet> = {
  success: {
    button:
      "border-success/30 text-success hover:bg-success/10 hover:text-success hover:border-success/40 dark:hover:bg-success/15",
    dot: "bg-success",
  },
  warning: {
    button:
      "border-warning/30 text-warning hover:bg-warning/10 hover:text-warning hover:border-warning/40 dark:hover:bg-warning/15",
    dot: "bg-warning",
  },
  muted: {
    button:
      "border-border text-muted-foreground hover:bg-muted-foreground/10 hover:text-foreground hover:border-muted-foreground/30 dark:hover:bg-muted-foreground/15",
    dot: "bg-muted-foreground",
  },
};

export interface ToggleStatusProps
  extends Omit<
    ButtonProps,
    | "variant"
    | "onClick"
    | "onToggle"
    | "children"
    | "aria-pressed"
    | "aria-label"
  > {
  /** Estado atual. true → activeTone+activeLabel; false → inactiveTone+inactiveLabel. */
  active: boolean;
  /** Callback chamado com o próximo estado a cada click. */
  onToggle: (next: boolean) => void;
  /** Label visível quando active=true. Default 'ativo'. */
  activeLabel?: string;
  /** Label visível quando active=false. Default 'inativo'. */
  inactiveLabel?: string;
  /** aria-label quando active=true (descreve a ação de desativar). */
  activeAriaLabel: string;
  /** aria-label quando active=false (descreve a ação de ativar). */
  inactiveAriaLabel: string;
  /** Tom de cor quando active=true. Default "success". */
  activeTone?: ToggleStatusTone;
  /** Tom de cor quando active=false. Default "muted". */
  inactiveTone?: ToggleStatusTone;
}

function ToggleStatus({
  active,
  onToggle,
  activeLabel = "ativo",
  inactiveLabel = "inativo",
  activeAriaLabel,
  inactiveAriaLabel,
  activeTone = "success",
  inactiveTone = "muted",
  size = "xs",
  className,
  disabled,
  ...props
}: ToggleStatusProps) {
  const tone = active ? activeTone : inactiveTone;
  const tone_ = toneClasses[tone];

  return (
    <Button
      type="button"
      variant="outline"
      size={size}
      disabled={disabled}
      data-slot="toggle-status"
      data-state={active ? "active" : "inactive"}
      data-tone={tone}
      onClick={() => onToggle(!active)}
      aria-pressed={active}
      aria-label={active ? activeAriaLabel : inactiveAriaLabel}
      className={cn(
        "gap-2 shrink-0 transition-[color,background-color,border-color]",
        tone_.button,
        className,
      )}
      {...props}
    >
      <span
        aria-hidden="true"
        className={cn(
          "size-1.5 rounded-full transition-colors",
          tone_.dot,
        )}
      />
      {active ? activeLabel : inactiveLabel}
    </Button>
  );
}

export { ToggleStatus, toneClasses as toggleStatusToneClasses };
