import { useMemo, useRef, type KeyboardEvent, type ReactNode } from "react";

import { cn } from "@/lib/utils";
import type { PhaseModuleInfo } from "../compose/page/phase-module";
import type { StudioPhase } from "../lib/studio-types";
import { ResumoDaFase } from "./ResumoDaFase";

/**
 * O processo em abas: a fila de fases à esquerda, como `tablist`, e o painel da fase
 * escolhida à direita, como `tabpanel`. É o bloco 3 do plano ("O processo"), extraído
 * em 19/10 para a aba do cliente; desde 20/10 ela mostra a grade (`ProcessoEmGrade`) e
 * só divide com a fila o item de cada fase (`ResumoDaFase`). Quem monta decide o painel
 * (`painel`) e o pé da fila (`rodapeDaFila`, o "Adicionar fase" do plano); a fila, a
 * navegação por seta e a marca da aba aberta são daqui.
 *
 * Duas colunas e não uma faixa: as fases empilhadas se leem de cima para baixo (é
 * como o índice do plano desenha), e o formulário ganha a largura que precisa. A fila
 * ENCOSTA no painel (`md:gap-x-0`), porque é a borda dele que a barra da aba marcada
 * tem de tocar.
 */
export function ProcessoEmAbas({
  fases,
  resumoDasFases,
  faseAtiva,
  onEscolherFase,
  proposta,
  rodapeDaFila,
  painel,
  idBase = "plano",
}: {
  /** As fases em ordem de exibição (`fasesEmOrdem`). */
  fases: StudioPhase[];
  /** `describePhase` de cada uma, no mesmo índice de `fases`. */
  resumoDasFases: PhaseModuleInfo[];
  /** A fase marcada; há sempre uma enquanto houver fases. */
  faseAtiva: string | null;
  onEscolherFase: (phaseId: string) => void;
  /** A fase veio de uma proposta ainda não revista (o chip "proposto" do plano). */
  proposta?: (phaseId: string) => boolean;
  rodapeDaFila?: ReactNode;
  painel: (fase: StudioPhase, index: number) => ReactNode;
  /** Prefixo dos ids de aba e painel, para duas telas não colidirem. */
  idBase?: string;
}) {
  const emEdicao = useMemo(() => {
    const i = fases.findIndex((f) => f.phaseId === faseAtiva);
    return i === -1 ? null : { fase: fases[i], index: i + 1 };
  }, [fases, faseAtiva]);

  /* Foco rotativo: em `tablist` quem anda entre as abas são as setas, e só a marcada
     fica no caminho do Tab. A seleção acompanha o foco (default WAI-ARIA para abas):
     trocar de fase é só trocar o painel, sem rede. */
  const abas = useRef<(HTMLButtonElement | null)[]>([]);
  const andar = (e: KeyboardEvent<HTMLButtonElement>, i: number) => {
    const n = fases.length;
    if (n === 0) return;
    const alvo =
      e.key === "ArrowDown" ? (i + 1) % n
      : e.key === "ArrowUp" ? (i - 1 + n) % n
      : e.key === "Home" ? 0
      : e.key === "End" ? n - 1
      : -1;
    if (alvo === -1) return;
    e.preventDefault();
    onEscolherFase(fases[alvo].phaseId);
    abas.current[alvo]?.focus();
  };

  return (
    <div className="grid gap-3 md:grid-cols-[minmax(11rem,15rem)_minmax(0,1fr)] md:items-start md:gap-x-0">
      <div className="grid gap-2">
        {/* `tablist`, não acordeão: o painel abre AO LADO e abrir uma fecha a outra.
            Quem diz qual está marcada é a barra de acento, sem chevron. */}
        <ol role="tablist" aria-orientation="vertical" aria-label="Fases do processo">
          {resumoDasFases.map((info, i) => {
            const aberta = faseAtiva === info.phaseId;
            return (
              <li key={info.phaseId} className="min-w-0">
                <button
                  type="button"
                  role="tab"
                  id={`${idBase}-aba-${info.phaseId}`}
                  ref={(el) => {
                    abas.current[i] = el;
                  }}
                  aria-selected={aberta}
                  aria-controls={`${idBase}-fase-${info.phaseId}`}
                  tabIndex={aberta ? 0 : -1}
                  onKeyDown={(e) => andar(e, i)}
                  onClick={() => onEscolherFase(info.phaseId)}
                  className={cn(
                    "block w-full px-3 py-5 text-left transition-colors",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring/50",
                    /* A barra à DIREITA, colada no painel; existe sempre, transparente
                       quando não marcada, para o conteúdo não pular 2px. */
                    "border-r-2",
                    aberta ? "border-primary bg-accent/10" : "border-transparent hover:bg-accent/10",
                  )}
                >
                  <ResumoDaFase info={info} spec={fases[i]?.spec} proposta={proposta?.(info.phaseId)} />
                </button>
              </li>
            );
          })}
        </ol>
        {rodapeDaFila}
      </div>

      {emEdicao && (
        <div
          role="tabpanel"
          id={`${idBase}-fase-${emEdicao.fase.phaseId}`}
          aria-labelledby={`${idBase}-aba-${emEdicao.fase.phaseId}`}
          /* `p-6`: o gap horizontal da grade é zero de propósito, então quem afasta
             o formulário da fila é o padding daqui. */
          className="rounded-md border border-border p-6"
        >
          {painel(emEdicao.fase, emEdicao.index)}
        </div>
      )}
    </div>
  );
}
