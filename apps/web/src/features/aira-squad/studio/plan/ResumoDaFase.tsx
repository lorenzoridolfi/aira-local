import { AlertTriangle, Crown, Globe, Zap } from "lucide-react";

import { Badge } from "@aira/ui/components/badge";
import { Chip } from "@aira/ui/components/chip";
import { cn } from "@/lib/utils";
import { plural } from "../../lib/readout";
import type { PhaseModuleInfo } from "../compose/page/phase-module";
import { PARTICIPATION_ICON, PARTICIPATION_LABEL, participationOf } from "../compose/phase-run-mode";
import { formaIcon, formaLabel } from "../compose/primitives";
import { buscaNaWeb } from "../compose/sections/BuscaNaWebToggle";
import type { PhaseSpec } from "../lib/studio-types";

/**
 * O que uma fase é, numa linha de título e outra de ícones: o item da fila do
 * Workflows (`ProcessoEmAbas`), e desde 20/10 também o cabeçalho de coluna da grade
 * do processo na aba do cliente (`ProcessoEmGrade`). Saiu da fila para as duas
 * telas dizerem a fase do mesmo jeito.
 *
 * `compacto` é o da grade, em `text-xs` (23/10, com a coluna de 112px): o nome quebra em duas linhas, porque a coluna é estreita, e
 * as reserva mesmo quando cabe em uma, para a linha de ícones de toda coluna ficar na
 * mesma altura; a contagem de gente sai, porque as linhas da grade já mostram quem está na fase; e o
 * número sai, porque a grade o põe fora da moldura, acima da coluna.
 */
export function ResumoDaFase({
  info,
  spec,
  proposta = false,
  compacto = false,
}: {
  info: PhaseModuleInfo;
  spec?: PhaseSpec;
  /** A fase veio de uma proposta ainda não revista (o chip "proposto" do plano). */
  proposta?: boolean;
  compacto?: boolean;
}) {
  const Forma = formaIcon(info.primitive);
  const modo = spec ? participationOf(spec) : null;
  const Modo = modo ? PARTICIPATION_ICON[modo] : null;
  const web = spec ? buscaNaWeb(spec) : false;
  return (
    /* Duas colunas: a primeira mede a badge, e a linha de ícones começa onde o
       título começa. Sem a badge, no compacto, uma coluna só. */
    <span
      className={cn(
        "grid w-full items-center gap-x-2 gap-y-1",
        compacto ? "grid-cols-1" : "grid-cols-[auto_minmax(0,1fr)]",
      )}
    >
      {!compacto && (
        <Badge variant="default" size="2xs" className="col-start-1 row-start-1 shrink-0 tabular-nums">
          {info.index}
        </Badge>
      )}
      <span className={cn("row-start-1 flex min-w-0 items-center gap-2", compacto ? "col-start-1" : "col-start-2")}>
        <span
          title={compacto ? info.title : undefined}
          className={compacto ? "line-clamp-2 min-h-[2lh] min-w-0 text-xs" : "min-w-0 truncate text-small"}
        >
          {info.title}
        </span>
        {proposta && (
          <Chip variant="muted" size="xs">
            proposto
          </Chip>
        )}
      </span>
      {/* A linha de detalhe em ÍCONES: forma, gente (ou a coroa, na fase só do
          orquestrador), assento vago, a web quando a fase busca, e o HITL na
          outra ponta, porque diz quando a fase PARA, decisão de outra natureza. */}
      <span
        className={cn(
          "row-start-2 flex min-w-0 items-center gap-2.5 text-caption text-muted-foreground",
          compacto ? "col-start-1" : "col-start-2",
        )}
      >
        <span className="flex shrink-0" title={formaLabel(info.primitive)}>
          <Forma className="size-3.5" />
        </span>
        {compacto ? null : info.seats === 0 ? (
          <span className="flex shrink-0" title="orquestrador">
            <Crown className="size-3.5" />
          </span>
        ) : (
          <>
            <span className="flex items-center gap-1" title={plural(info.faces.length, "agente", "agentes")}>
              <Zap className="size-3.5 shrink-0" />
              <span className="tabular-nums">{info.faces.length}</span>
            </span>
            {info.vacant > 0 && (
              <span
                className="flex items-center gap-1 text-warning"
                title={plural(info.vacant, "assento vago", "assentos vagos")}
              >
                <AlertTriangle className="size-3.5 shrink-0" />
                <span className="tabular-nums">{info.vacant}</span>
              </span>
            )}
          </>
        )}
        {web && (
          <span className="flex shrink-0" title="Busca na web">
            <Globe className="size-3.5" />
          </span>
        )}
        {Modo && modo && (
          <span className="ml-auto flex shrink-0" title={PARTICIPATION_LABEL[modo]}>
            <Modo className="size-3.5" />
          </span>
        )}
      </span>
      <span className="sr-only">
        {formaLabel(info.primitive)} · {info.whoLabel}
        {web ? " · Busca na web" : ""}
        {modo ? ` · ${PARTICIPATION_LABEL[modo]}` : ""}
      </span>
    </span>
  );
}
