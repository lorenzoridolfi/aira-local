import type { ReactNode } from "react";
import { IconButton } from "@aira/ui/components/icon-button";
import { Switch } from "@aira/ui/components/switch";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";
import { cn } from "@/lib/utils";
import type { ModuleFace } from "../page/phase-module";

/**
 * UMA pessoa na lista de "Quem participa" (`PhaseSeats`): rosto, nome, os botões de
 * ícone do que a fase pede a ela, e o interruptor na ponta. Extraída em 21/10 (as
 * decisões de 2026-09-09 a 14/09 estão no cabeçalho de lá). A linha tem altura
 * fixa, a pessoa fora vai para o `bg-background` com o rosto em preto e branco, o
 * `label` cobre rosto e nome e aponta para o interruptor, e os botões só aparecem
 * em quem está ligada.
 */
export function LinhaDaPessoa({
  controleId,
  face,
  nome,
  ligada,
  dataSeat,
  dataAddr,
  acoes,
  rotuloDoInterruptor,
  onToggle,
}: {
  /** O id do interruptor, para o `label` da linha apontar para ele. */
  controleId: string;
  /** Quem senta. Ausente = assento declarado e vago. */
  face?: ModuleFace;
  /** O nome para o `title` (o assento, quando vago). */
  nome: string;
  ligada: boolean;
  dataSeat?: string;
  dataAddr?: string;
  /** Os botões da linha (`BotaoDaLinha`), só na pessoa ligada. */
  acoes?: ReactNode;
  rotuloDoInterruptor: string;
  onToggle: () => void;
}) {
  return (
    <li
      data-seat={dataSeat}
      data-addr={dataAddr}
      className={cn(
        "flex min-h-10 items-center gap-2 px-3 py-1.5 transition-colors hover:bg-accent/10",
        !ligada && "bg-background",
      )}
    >
      <label htmlFor={controleId} className="flex min-w-0 flex-1 cursor-pointer items-center gap-2">
        {face?.avatarSrc ? (
          <img
            src={face.avatarSrc}
            alt=""
            className={cn("size-6 shrink-0 rounded-full bg-muted transition-[filter]", !ligada && "grayscale")}
          />
        ) : (
          <span aria-hidden className="size-6 shrink-0 rounded-full border border-dashed border-border" />
        )}
        <span
          title={nome}
          className={cn(
            "min-w-0 flex-1 truncate text-small",
            !face ? "text-muted-foreground" : !ligada && "text-foreground/70",
          )}
        >
          {face?.name ?? "Assento vago"}
        </span>
      </label>
      {ligada && acoes}
      <Switch
        id={controleId}
        size="xs"
        className="shrink-0"
        checked={ligada}
        aria-label={rotuloDoInterruptor}
        onCheckedChange={onToggle}
      />
    </li>
  );
}

/**
 * Um botão da linha: só ícone, `outline`, com o rótulo no tooltip (desde 21/10;
 * até então era o botão com texto `Definir tarefa` → `Tarefa específica`, e dois
 * por linha não cabiam). O ícone diz o estado (o `IconeDeInstrucao` tracejado ou
 * cheio, o globo aceso), e o rótulo muda com ele. O nome acessível leva o nome da
 * pessoa, porque vários botões iguais na mesma lista são indistinguíveis para quem
 * navega por controles (WCAG 2.5.3); o tooltip fica curto.
 */
export function BotaoDaLinha({
  icone,
  definida,
  rotulo,
  rotuloDefinido,
  nome,
  onClick,
}: {
  icone: ReactNode;
  definida: boolean;
  rotulo: string;
  rotuloDefinido: string;
  nome: string;
  onClick: () => void;
}) {
  const texto = definida ? rotuloDefinido : rotulo;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <IconButton
          label={`${texto} de ${nome}`}
          tooltip={false}
          variant="outline"
          size="xs"
          /* `bg-transparent`: o `outline` do DS traz `bg-background`, que sobre o
             `bg-popover` da lista virava um quadrado claro: o botão da linha é
             `outline` sem fundo. O hover do DS continua. */
          className="shrink-0 bg-transparent"
          onClick={onClick}
        >
          {icone}
        </IconButton>
      </TooltipTrigger>
      <TooltipContent side="top">{texto}</TooltipContent>
    </Tooltip>
  );
}
