/**
 * RunModeToggle — modo de execução do squad, dropdown no composer (estilo
 * seletor de modo do Claude): gatilho compacto com ícone + rótulo do modo
 * atual + caret; o menu lista as duas opções com descrição e check na ativa.
 *
 * Lê e escreve o RunModeProvider, então está presente e coerente em todo o
 * flow (home → triagem → canvas).
 *
 * Na V1 (16/10) o seletor fica fora da tela: com `RUN_MODE_TOGGLE_ENABLED`
 * desligada rende `null` nos três composers, sem os chamadores saberem. Quem
 * decide onde o squad para é a fase, no Squad Studio, e o motor v4 não lê o
 * modo da sessão. Ligar a chave devolve o seletor como ele era.
 */

import { Check, ChevronDown, FastForward, Hand } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@aira/ui/components/dropdown-menu";
import { RUN_MODE_TOGGLE_ENABLED } from "@/lib/env";
import { cn } from "@/lib/utils";
import { useRunMode } from "@/providers/RunModeProvider";

const MODES = [
  {
    auto: false,
    icon: Hand,
    title: "Manual",
    description: "A Flint para e pergunta a você em cada fase que pede a sua decisão.",
  },
  {
    auto: true,
    icon: FastForward,
    title: "Auto",
    /* Nunca "sem pausas": a fase com validação obrigatória para mesmo em Auto. */
    description: "A Flint roda direto até o entregável. Só para onde a fase exige você.",
  },
] as const;

export function RunModeToggle() {
  const { auto, setAuto } = useRunMode();
  const current = MODES.find((m) => m.auto === auto) ?? MODES[0];

  if (!RUN_MODE_TOGGLE_ENABLED) return null;

  // Sem toast na troca: o gatilho mostra o modo atual de forma persistente e
  // as descrições já estão nos itens do menu — o aviso só repetia o clicado.
  const select = (next: boolean) => {
    if (next !== auto) setAuto(next);
  };

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Modo de execução: ${current.title}`}
        className={cn(
          "flex h-7 items-center gap-1 rounded-full border border-border bg-muted/60 px-2",
          "text-xs text-muted-foreground transition-colors hover:text-foreground",
          "data-[state=open]:text-foreground",
        )}
      >
        <current.icon className="size-3.5" />
        <span>{current.title}</span>
        <ChevronDown className="size-3 opacity-60" />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" size="sm" className="w-72">
        {MODES.map((mode) => (
          <DropdownMenuItem
            key={mode.title}
            onSelect={() => select(mode.auto)}
            className="items-start gap-2 py-2"
          >
            <mode.icon className="mt-0.5 size-3.5" />
            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
              <span className="font-medium text-foreground">{mode.title}</span>
              <span className="text-xs text-muted-foreground">{mode.description}</span>
            </span>
            {mode.auto === auto && <Check className="mt-0.5 size-3.5 text-primary" />}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
