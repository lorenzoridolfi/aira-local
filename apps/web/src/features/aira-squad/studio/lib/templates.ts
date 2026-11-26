/**
 * Os TEMPLATES do entregável na autoria (2026-09-10, noite).
 *
 * Vocabulário (usuário, 10/09): o **template** é o conjunto de componentes;
 * o **entregável** é o template preenchido pela sessão. Em string visível é
 * "template", nunca "forma" (que foi a palavra de 07/09 a 10/09).
 *
 * O corpus tem sete templates em `library/visual-artifacts/readout-*.html`.
 * Quatro são COMPOSTOS: têm `layout.json` ao lado (abas e módulos), a sala
 * os desenha em React pelo registro, e o estúdio consegue mostrá-los com o
 * exemplo de cada contrato. Três são FECHADOS: HTML Jinja monolítico, sem
 * abas nem componentes; a sala os mostra como documento e o estúdio não tem
 * como desenhá-los. Entram na biblioteca mesmo assim (usuário, 10/09: "os
 * componentes são úteis para squads futuras"), sem prévia.
 *
 * NOME: o corpus não nomeia template nenhum; o arquivo leva o nome do
 * processo que o criou (`readout-crisis-committee.html`), e um nome assim
 * não se reaproveita. Os nomes daqui são genéricos de propósito, pela forma
 * do documento e não pelo processo (usuário, 10/09). Moram no front até o
 * backend ter onde guardá-los. Caminho: `nome` e `descricao` no
 * `readout-*.layout.json` (o motor lê só `modulos`, `deliverable.py:2844`,
 * então a chave nova não quebra nada) e, para os três fechados, no
 * `INDEX.md` de `visual-artifacts/` até eles ganharem layout.
 *
 * DE QUEM É: no motor o template é do SQUAD (`entregavel.template:` no
 * `squad.yaml` → `Squad.deliverable_template`, PRD §4.1, N1). O estúdio o
 * lia da receita (`readout-template:` do frontmatter, `recipe.readoutTemplate`),
 * herança de antes da N1. `templateDoSquad` é a leitura certa: o do squad
 * quando declarado, senão o da receita. Caminho para o backend: a fixture
 * (`gera_fixture_estudio.py`) passa a trazer `deliverable_template` do squad,
 * e a rota de escrita grava `entregavel.template`.
 *
 * PONTO DE PARTIDA (desde 29/10): o template é de onde a estrutura do squad
 * parte, não o que ela é. "Usar neste squad" COPIA as abas, o cabeçalho e o nome
 * genérico para o rascunho (`usarTemplate`), e a combinação passa a ser a
 * **Estrutura** do squad, com nome próprio (`renomearEstrutura`), gravada em
 * `deliverable_layout` pelo `lib/deliverable-tabs.ts`. Em string visível:
 * "Estrutura" para a combinação do squad, "template" só para a biblioteca.
 */

import { abasDoLayout, modulosDasAbas, temEscolhaDeEntregavel } from "./deliverable-tabs";
import type { ModulosCorpus } from "./modulos";
import type { StudioRecipe, StudioSquad } from "./studio-types";

/* A decisão de "o squad declarou estrutura" mora com o layout do banco
   (`layoutParaOBanco` a usa); daqui ela segue saindo para a aba Entregável. */
export { temEscolhaDeEntregavel };

export interface TemplateInfo {
  /** O caminho relativo ao corpus: a identidade, a mesma string de `entregavel.template`. */
  path: string;
  nome: string;
  descricao: string;
}

const RAIZ = "library/visual-artifacts/";

export const TEMPLATES: readonly TemplateInfo[] = [
  {
    path: `${RAIZ}readout-opportunity-committee.html`,
    nome: "Mapa de oportunidades",
    descricao: "Veredito, plano de ação e riscos, com a matriz que ordena as oportunidades.",
  },
  {
    path: `${RAIZ}readout-ideation-workshop.html`,
    nome: "Mural de ideias",
    descricao: "Recomendação, mural de ideias por lente, ranking e plano de teste.",
  },
  {
    path: `${RAIZ}readout-crisis-committee.html`,
    nome: "Mapa de impactos",
    descricao: "Recomendação estratégica, mapa de impactos e a deliberação por especialista.",
  },
  {
    path: `${RAIZ}readout-concept-ideation-sprint.html`,
    nome: "Conceitos 360",
    descricao: "Veredito, ranking e matriz 360 dos conceitos, com os territórios de partida.",
  },
  {
    path: `${RAIZ}readout-decision-council.html`,
    nome: "Decisão deliberada",
    descricao: "A decisão, os argumentos que a sustentam e o dissenso registrado.",
  },
  {
    path: `${RAIZ}readout-structured-debate.html`,
    nome: "Debate com posicionamentos",
    descricao: "As posições em confronto, os pontos de acordo e o veredito.",
  },
  {
    path: `${RAIZ}readout-synthetic-focus-group.html`,
    nome: "Grupo focal sintético",
    descricao: "O que o grupo disse, tema a tema, com as falas que sustentam cada leitura.",
  },
  // O caderno de um squad de consulta (28/09): cada dúvida respondida só com o
  // dossiê, com a fonte, a confiança, a lacuna e o escalonamento.
  {
    path: `${RAIZ}readout-consulta.html`,
    nome: "Consulta com fonte",
    descricao: "Uma resposta por dúvida, com a fonte de cada afirmação, o que falta e o que escalar.",
  },
  // O documento de um squad de diagnóstico (02/10): parte de um problema
  // medido, volta ao passo em que ele nasce, prioriza o que mudar e fecha com a
  // estimativa de cada mudança.
  {
    path: `${RAIZ}readout-diagnostico-e-proposta.html`,
    nome: "Diagnóstico e proposta",
    descricao: "Onde o problema nasce, as oportunidades por lente de impacto e a proposta com benefício, custo e prazo.",
  },
  // O documento de um squad que lê a voz do cliente num conjunto de registros:
  // a distribuição por dimensão da régua, os pontos em que a jornada quebra,
  // as ações priorizadas e a proposta com a estimativa de cada uma.
  {
    path: `${RAIZ}readout-voz-da-cobranca.html`,
    nome: "Leitura de voz e proposta",
    descricao: "O que o cliente diz por dimensão, onde a jornada quebra, as ações por lente de impacto e a proposta com efeito, custo e prazo.",
  },
  // O documento do gate de Descoberta de uma iniciativa de inovação: o
  // problema antes da solução, o cliente por perfil, a candidata comparada
  // com as alternativas e o tamanho da oportunidade com premissas.
  {
    path: `${RAIZ}readout-descoberta-de-iniciativa.html`,
    nome: "Descoberta de iniciativa",
    descricao: "Onde o problema quebra, quem é o cliente, as alternativas de solução por lente e o mercado potencial com premissas.",
  },
  // O documento do gate de Case: o que o experimento vai provar, com que
  // indicador, e se a conta fecha.
  {
    path: `${RAIZ}readout-case-do-experimento.html`,
    nome: "Business case do experimento",
    descricao: "A jornada da solução, as hipóteses por lente, o desenho do teste com indicadores e os cenários de viabilidade.",
  },
  // O documento de um squad que lê, a cada ciclo, os sinais de um canal de
  // distribuição com uma régua (08/10): a leitura por dimensão, onde o grupo
  // ganha e perde, as ações no canal, a proposta e a vigia do ciclo seguinte.
  {
    path: `${RAIZ}readout-leitura-do-canal.html`,
    nome: "Leitura do canal e proposta",
    descricao: "O que os sinais do ciclo mostram por dimensão, onde o grupo ganha e perde, as ações por lente e a proposta, com a vigia do próximo ciclo.",
  },
];

/**
 * Os templates que a biblioteca do Studio lista (02/11): os que o banco tem
 * (`GET /squad/v1/templates`, que a migration `v4_0023` enche em todo ambiente), com o
 * nome e a descrição de `TEMPLATES`, que passa a ser só o dicionário de nomes. O que o
 * banco tem e a lista daqui não conhece entra depois, pelo nome do arquivo. O template
 * em uso entra sempre, para o squad ver o que tem mesmo quando o banco não o tem.
 *
 * `doBanco` nulo (a lista carregando ou falhando) devolve todos daqui: a tela não bloqueia
 * nada, e o `PUT` segue sendo a guarda.
 */
export function templatesDaBiblioteca(
  doBanco: ReadonlySet<string> | null,
  emUso?: string | null,
): readonly TemplateInfo[] {
  if (doBanco === null) return TEMPLATES;
  const conhecidos = TEMPLATES.filter((t) => doBanco.has(t.path) || t.path === emUso);
  const desconhecidos = [...doBanco, ...(emUso ? [emUso] : [])]
    .filter((path, i, todos) => todos.indexOf(path) === i && !templateInfo(path))
    .sort()
    .map((path) => ({ path, nome: nomeDoTemplate(path), descricao: "" }));
  return [...conhecidos, ...desconhecidos];
}

export function templateInfo(path: string | null): TemplateInfo | undefined {
  return path ? TEMPLATES.find((t) => t.path === path) : undefined;
}

/** O template pela FORMA, o basename sem `.html` (`readout-crisis-committee`), que é
    como o entregável chega à ficha do squad (`SquadDeliverable.form`). */
export function templateDaForma(forma: string | null | undefined): TemplateInfo | undefined {
  return forma ? TEMPLATES.find((t) => t.path === `${RAIZ}${forma}.html`) : undefined;
}

/** O nome visível de um template; o arquivo, quando o front não o conhece. */
export function nomeDoTemplate(path: string | null): string {
  if (!path) return "Sem estrutura";
  return templateInfo(path)?.nome ?? path.split("/").pop() ?? path;
}

/** Composto = tem layout (abas e módulos) e o estúdio consegue desenhar. */
export function templateComposto(path: string | null, corpus: ModulosCorpus): boolean {
  return Boolean(path && corpus.layouts[path]);
}

/** O template que o squad usa: o dele quando declarado, senão o da receita
    (a leitura antiga, que continua valendo para todo squad da fixture). */
export function templateDoSquad(squad: StudioSquad, recipe: StudioRecipe | null): string | null {
  if (squad.deliverableTemplate !== undefined) return squad.deliverableTemplate;
  return recipe?.readoutTemplate ?? null;
}

/**
 * Usar um template (copiando desde 29/10): a estrutura do squad
 * passa a ser a do template, COPIADA para o rascunho: as abas (com os grupos),
 * o cabeçalho, a lista plana e o nome genérico. O que o squad tinha de
 * estrutura dá lugar à nova. Template fechado (sem layout) deixa o squad sem
 * abas, sem cabeçalho e sem componentes, só com o nome. Só o que a sessão
 * futura vai gerar muda; o que já foi gerado com o outro template fica como
 * está (o entregável de cada sessão é dela, não do squad).
 */
export function usarTemplate(squad: StudioSquad, path: string, corpus: ModulosCorpus): StudioSquad {
  const layout = corpus.layouts[path];
  const cabecalho = layout?.cabecalho ?? null;
  const abas = abasDoLayout(layout);
  return {
    ...squad,
    deliverableTemplate: path,
    deliverableCabecalho: cabecalho,
    deliverableTabs: abas,
    deliverableModules: modulosDasAbas(cabecalho, abas),
    deliverableNome: nomeDoTemplate(path),
  };
}

/** Renomeia a estrutura do squad (29/10). Em branco, volta ao nome genérico do template. */
export function renomearEstrutura(squad: StudioSquad, nome: string): StudioSquad {
  return { ...squad, deliverableNome: nome.trim() || null };
}
