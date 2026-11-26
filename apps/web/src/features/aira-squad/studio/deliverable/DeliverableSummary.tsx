import type { ModulosCorpus } from "../lib/modulos";
import type { StudioAgent, StudioRecipe, StudioSquad } from "../lib/studio-types";
import { nomeDoTemplate, renomearEstrutura } from "../lib/templates";
import { DocumentoDoTemplate } from "./DocumentoDoTemplate";
import { useEdicaoDaEstrutura } from "./use-edicao-da-estrutura";

/**
 * O conteúdo do bloco 4 do plano (2026-09-10, noite; o painel do canva, que
 * também o montava, saiu em 11/09).
 *
 * Desde 2026-09-17 é o ENTREGÁVEL DESENHADO (`DocumentoDoTemplate`): a
 * Estrutura à esquerda e o documento à direita, as mesmas peças da vista
 * Entregável, com `Editar` no cabeçalho do card. O resumo que morava aqui
 * saiu inteiro (usuário: "Tem muita info desnecessaria se o sidebar existir
 * isso basta") — o card "Template do entregável" com o chip e a frase de
 * ajuda, e a lista `N abas · M componentes` com uma linha por aba, que dizia
 * em nomes o que a árvore agora mostra. Antes disso, por algumas horas, o
 * documento esteve num diálogo atrás de um botão.
 *
 * Com `onChangeSquad` (o Workflows), a Estrutura se edita aqui mesmo, com as
 * ações da vista Entregável e o mesmo `useEdicaoDaEstrutura`. Sem ele (as
 * fichas do squad), só leitura. A estrutura é do SQUAD (`templateDoSquad`).
 *
 * Sem estrutura não há o que desenhar: fica a frase do que a sessão vai
 * entregar.
 */
export function DeliverableSummary({
  squad,
  recipe,
  corpus,
  agents = SEM_AGENTES,
  onChangeSquad,
  componentesDoBanco,
  gera,
}: {
  squad: StudioSquad;
  recipe: StudioRecipe;
  corpus: ModulosCorpus;
  /** Os agentes da loja, para listar os componentes que a mesa alcança. */
  agents?: readonly StudioAgent[];
  /** Quem grava o squad. Ausente = só leitura. */
  onChangeSquad?: (updater: (atual: StudioSquad) => StudioSquad) => void;
  /** Os componentes publicados no banco e o `gera` dos métodos do banco (29/10), para os
      Disponíveis do Editar. Ausentes, vale o catálogo do front. */
  componentesDoBanco?: ReadonlySet<string> | null;
  gera?: Record<string, string[]>;
}) {
  /* `nome` é o que a estrutura ganhou no squad (`deliverableNome`, 29/10), ou nulo: aí
     vale o genérico do template. */
  const { template, nome, cabecalho, abas, edicao } = useEdicaoDaEstrutura({
    squad,
    recipe,
    agents,
    corpus,
    onChangeSquad: onChangeSquad ?? semGravar,
    componentesDoBanco,
    gera,
  });

  /* Sem estrutura não há documento a desenhar: fica a frase do que a sessão
     vai entregar. Desde 05/11 não há porta para escolher uma aqui (o
     `Escolher template` saiu junto com o "Usar neste squad" da biblioteca):
     o squad ganha a de partida pelo Sugerir squad do bloco 1. */
  if (!template) {
    return (
      <p className="text-small text-muted-foreground">
        Sem estrutura, o entregável sai como os documentos das fases, em ordem.
      </p>
    );
  }

  return (
    <DocumentoDoTemplate
      nome={nome ?? nomeDoTemplate(template)}
      cabecalho={cabecalho}
      abas={abas}
      corpus={corpus}
      edicao={onChangeSquad ? edicao : undefined}
      /* O nome é do squad (`deliverableNome`): em edição ele se renomeia aqui
         também (05/11), com o mesmo campo da biblioteca. */
      onRenomear={onChangeSquad ? (novo) => onChangeSquad((atual) => renomearEstrutura(atual, novo)) : undefined}
    />
  );
}

const SEM_AGENTES: readonly StudioAgent[] = [];
const semGravar = () => {};
