import { useCallback, useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { ItemDeAba } from "../../readout-modules/types";
import type { ModulosCorpus } from "../lib/modulos";

/**
 * O ACESO entre o documento e a Estrutura ao lado dele (10/09, noite): quem
 * passa o mouse num bloco do documento acende a linha da Estrutura, e o
 * inverso acende o bloco; clicar na linha abre a aba do bloco e rola até ele
 * (o `scrollIntoView` espera a aba montar).
 *
 * Morava na `DeliverableView`, só para o template em uso. Virou hook em 15/09
 * porque a estrutura só de leitura dos outros templates copiava as linhas do
 * editor sem esse comportamento: pareciam botões e não respondiam ao mouse
 * (usuário). Agora as duas estruturas ligam no documento pelo mesmo caminho.
 *
 * `envolver` embrulha cada módulo desenhado numa `<section data-modulo>` com o
 * anel do foco; vai no `envolver` do `ReadoutComposto`.
 */
export function useAcesoDoDocumento(
  abas: readonly { value: string; modulos: readonly ItemDeAba[] }[],
  corpus: ModulosCorpus,
) {
  /* A aba aberta no documento, espelhada na Estrutura. Começa na primeira. */
  const [abaAtiva, setAbaAtiva] = useState<string | null>(null);
  const abaCorrente = abaAtiva && abas.some((a) => a.value === abaAtiva) ? abaAtiva : (abas[0]?.value ?? null);

  const [aceso, setAceso] = useState<string | null>(null);
  /* O bloco que a Estrutura pediu para ver: rola depois que a aba dele montar. */
  const [pendente, setPendente] = useState<string | null>(null);
  useEffect(() => {
    if (!pendente) return;
    const el = document.querySelector<HTMLElement>(`[data-modulo="${pendente}"][data-bloco]`);
    if (el) {
      el.scrollIntoView({ block: "start", behavior: "smooth" });
      setPendente(null);
    }
  }, [pendente, abaCorrente]);

  const irParaModulo = (slug: string) => {
    const dona = abas.find((a) => a.modulos.flat().includes(slug));
    if (dona) setAbaAtiva(dona.value);
    setPendente(slug);
  };

  const envolver = useCallback(
    (slug: string, node: ReactNode) => (
      <section
        key={slug}
        data-modulo={slug}
        data-bloco=""
        aria-label={corpus.modulos[slug]?.nome ?? slug}
        className={cn(
          "scroll-mt-16 rounded-lg ring-offset-4 ring-offset-background transition-shadow",
          aceso === slug && "ring-2 ring-primary/50",
        )}
        onMouseEnter={() => setAceso(slug)}
        onMouseLeave={() => setAceso((atual) => (atual === slug ? null : atual))}
      >
        {node}
      </section>
    ),
    [aceso, corpus],
  );

  return { abaCorrente, setAbaAtiva, aceso, setAceso, irParaModulo, envolver };
}
