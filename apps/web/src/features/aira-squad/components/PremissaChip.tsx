/**
 * PremissaChip — a premissa de um trecho, como chip inline no fim dele.
 *
 * Por que existe (2026-08-19): a síntese preserva `[premissa: X]` no
 * `deliverable_data` — junto com `[fonte: …]`, é a trilha de grounding do
 * quality-gate. O destino de tela era virar "(premissa: X)" inline
 * (`cleanRefs`), mas duas premissas longas no meio de uma frase desmancham a
 * leitura: a afirmação fica refém da ressalva.
 *
 * O desenho segue a gramática do SourceChips — chip inline colado na frase,
 * popover no clique (não tooltip: hover não existe no totem) — mas é componente
 * IRMÃO, não o mesmo, porque a semântica é oposta:
 *  · Fonte promete documento consultável (ícone de arquivo, caminho, abertura
 *    do dossiê). Premissa é o que o time ASSUMIU sem lastro no acervo — fingir
 *    que é fonte entregaria o estado "fonte ausente" e leria como alucinação.
 *  · Por isso o ícone é círculo tracejado (não sólido: assumido, não provado),
 *    não há nada para buscar, e o popover diz com todas as letras que não há
 *    documento por trás.
 *
 * No papel o chip não existe (mesma regra do SourceChips): a superfície
 * impressa mantém o "(premissa: X)" inline do `cleanRefs`, que funciona sem
 * clique — os blocos de texto trocam de modo via `useReadoutPrint`.
 */

import { CircleDashed } from "lucide-react";

import { Popover, PopoverContent, PopoverTrigger } from "@aira/ui/components/popover";
import { cn } from "@aira/ui/lib/utils";

import { useReadoutPrint } from "./readout-print-context";

interface PremissaChipProps {
  /** Os textos das premissas do trecho — de `premissasDoTexto`. */
  premissas: string[];
  className?: string;
}

export function PremissaChip({ premissas, className }: PremissaChipProps) {
  const print = useReadoutPrint();
  if (premissas.length === 0 || print) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={
            premissas.length === 1
              ? `Premissa deste trecho: ${premissas[0]}`
              : `${premissas.length} premissas deste trecho`
          }
          /* Mesmo hospedeiro do SourceChips (ExpandableCard com onClick no
             elemento inteiro), mesma defesa: sem parar a propagação o card
             fecha, o gatilho some e o popover perde a âncora. */
          onClick={(e) => e.stopPropagation()}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") e.stopPropagation();
          }}
          /* Mesma caixa do SourceChips — os dois chips convivem no fim da mesma
             frase e divergência de altura/respiro leria como defeito. O que os
             distingue é o ícone e o rótulo fixo. */
          className={cn(
            "ml-1 inline-flex shrink-0 translate-y-px items-center gap-1 rounded",
            "border border-border/70 bg-muted/40 px-[3px] py-0.5 align-text-bottom",
            "text-[10px] font-medium leading-none text-muted-foreground",
            "transition-colors hover:border-border hover:bg-muted hover:text-foreground",
            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
            className,
          )}
        >
          <CircleDashed className="size-2.5 shrink-0" aria-hidden />
          {/* Rótulo fixo, não o texto da premissa: o conteúdo mora no popover.
              O nome da CATEGORIA é o que cabe numa linha de texto. */}
          <span>Premissa</span>
          {premissas.length > 1 && (
            <span className="shrink-0 opacity-70">+{premissas.length - 1}</span>
          )}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 max-w-[calc(100vw-2rem)] p-3 text-sm">
        <div className="flex flex-col gap-2">
          <p className="text-[10px] font-medium tracking-wide text-muted-foreground">
            {premissas.length === 1 ? "Premissa assumida" : "Premissas assumidas"}
          </p>
          <ul className="flex flex-col gap-2">
            {premissas.map((p) => (
              <li key={p} className="flex items-start gap-1.5 leading-snug text-foreground">
                <CircleDashed
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden
                />
                <span className="text-xs leading-relaxed">{p}</span>
              </li>
            ))}
          </ul>
          {/* O contrato de honestidade do chip: dizer o estatuto do que está
              acima. Sem isso, o leitor não distingue premissa de fonte. */}
          <p className="border-t border-border pt-2 text-xs leading-relaxed text-muted-foreground">
            O time assumiu {premissas.length === 1 ? "este ponto" : "estes pontos"} para fechar a
            análise. Não há fonte no acervo para consultar.
          </p>
        </div>
      </PopoverContent>
    </Popover>
  );
}
