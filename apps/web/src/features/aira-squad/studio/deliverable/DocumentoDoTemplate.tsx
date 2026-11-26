import { useMemo } from "react";
import { cn } from "@/lib/utils";
import { ReadoutComposto } from "../../readout-modules/ReadoutComposto";
import { modulosDasAbas } from "../lib/deliverable-tabs";
import { dadosDeExemplo, layoutDoDocumento } from "../lib/documento-do-squad";
import type { ModulosCorpus } from "../lib/modulos";
import type { StudioDeliverableTab } from "../lib/studio-types";
import { DeliverableStructure, EstruturaDoTemplate } from "./DeliverableStructure";
import { useAcesoDoDocumento } from "./use-aceso-do-documento";
import type { EdicaoDaEstrutura } from "./use-edicao-da-estrutura";

/**
 * O entregável NA TELA, no bloco 4 do plano (2026-09-17): as MESMAS peças da
 * vista Entregável — a Estrutura à esquerda (`EstruturaDoTemplate`, embutida),
 * o documento à direita (`ReadoutComposto` sobre o exemplo de cada contrato) e
 * o aceso entre os dois (`useAcesoDoDocumento`: o mouse num bloco acende a
 * linha, a linha acende o bloco, e clicar abre a aba e rola até ele).
 *
 * O nome do template encabeça a Estrutura. Com a Estrutura ao lado, o resto do resumo saiu do bloco (usuário: "se o
 * sidebar existir isso basta"): o card do "Template do entregável" com o chip
 * e a frase de ajuda, a lista `N abas · M componentes` com uma linha por aba,
 * e a nota de que o conteúdo é exemplo. A árvore diz as abas e os
 * componentes, e o documento mostra o conteúdo.
 *
 * Em FLUXO: nem o documento nem a árvore têm rolagem própria (`fluxo` do
 * `ReadoutShell`, `embutida` da Estrutura), porque quem rola é o slide do
 * plano. É por isso também que o slide do Entregável é `largo`.
 *
 * Com `edicao`, a Estrutura é a EDITÁVEL (`DeliverableStructure` embutida),
 * com as mesmas ações da vista Entregável: renomear, excluir, tirar, mover e
 * adicionar, gravando no squad. É o Workflows, onde se edita sem sair da
 * página. Sem `edicao` (as fichas do squad, só de leitura) a Estrutura só lê.
 * Em edição, o nome no topo também se renomeia (05/11), com o mesmo campo da
 * biblioteca; a estrutura em si não se troca em lugar nenhum desde o mesmo dia.
 */
export function DocumentoDoTemplate({
  nome,
  cabecalho,
  abas,
  corpus,
  edicao,
  onRenomear,
}: {
  /** O nome da estrutura do squad (`deliverableNome`), ou o genérico; encabeça a coluna. */
  nome: string;
  cabecalho: string | null;
  abas: readonly StudioDeliverableTab[];
  corpus: ModulosCorpus;
  /** Ausente = só leitura. */
  edicao?: EdicaoDaEstrutura;
  /** Renomeia a estrutura do squad. Só vale com `edicao`. */
  onRenomear?: (nome: string) => void;
}) {
  /* `abasDoEntregavel` devolve arrays NOVOS a cada render, e o plano renderiza
     a cada tecla do bloco 1: a chave por conteúdo é o que impede o layout e o
     exemplo de refazerem sem as abas terem mudado. */
  const chave = `${cabecalho ?? ""}::${JSON.stringify(abas)}`;
  const layout = useMemo(() => layoutDoDocumento(cabecalho, abas), [chave]);
  const data = useMemo(() => dadosDeExemplo(modulosDasAbas(cabecalho, abas), corpus), [chave, corpus]);
  const leitura = useAcesoDoDocumento(layout?.abas ?? [], corpus);

  return (
    <div className="overflow-hidden rounded-lg border border-border bg-card">
      {layout ? (
        <div className="flex items-stretch">
          <aside
            aria-label="Estrutura do entregável"
            /* 288px só de leitura: o suficiente para "Cabeçalho da simulação"
               não truncar, e menos que os 320 da coluna da vista Entregável,
               porque aqui o documento divide a largura do slide. Editável, os
               320 de lá, porque os botões da linha (tirar, mover) ocupam o
               lugar mesmo escondidos e truncavam os nomes. */
            className={cn(
              "shrink-0 border-r border-border/50 bg-muted/30",
              edicao ? "w-80" : "w-72",
            )}
          >
            {edicao ? (
              <DeliverableStructure
                cabecalho={cabecalho}
                abas={abas}
                corpus={corpus}
                abaAtiva={leitura.abaCorrente}
                aceso={leitura.aceso}
                onAcender={leitura.setAceso}
                onAbrirAba={leitura.setAbaAtiva}
                onIrParaModulo={leitura.irParaModulo}
                {...edicao}
                onAdicionarAba={(label) => {
                  const nova = edicao.onAdicionarAba(label);
                  leitura.setAbaAtiva(nova);
                  return nova;
                }}
                embutida
                titulo={nome}
                onRenomearTitulo={onRenomear}
              />
            ) : (
              <EstruturaDoTemplate
                layout={layout}
                corpus={corpus}
                abaAtiva={leitura.abaCorrente}
                aceso={leitura.aceso}
                onAcender={leitura.setAceso}
                onAbrirAba={leitura.setAbaAtiva}
                onIrParaModulo={leitura.irParaModulo}
                embutida
                titulo={nome}
              />
            )}
          </aside>
          <section aria-label="Documento do entregável" className="min-w-0 flex-1">
            <ReadoutComposto
              data={data}
              layout={layout}
              aba={leitura.abaCorrente ?? undefined}
              onAbaChange={leitura.setAbaAtiva}
              envolver={leitura.envolver}
              fluxo
            />
          </section>
        </div>
      ) : (
        /* Template fechado: a mesma explicação que o detalhe dele dá na
           biblioteca, porque aqui também não há o que desenhar. */
        <p className="px-4 py-6 text-small text-muted-foreground">
          Esta estrutura é um documento fechado: a sessão a preenche inteira, sem abas nem
          componentes para escolher.
        </p>
      )}
    </div>
  );
}
