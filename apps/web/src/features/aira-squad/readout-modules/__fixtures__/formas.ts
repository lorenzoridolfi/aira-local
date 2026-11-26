/**
 * Um `deliverable.data` por forma, com o MÁXIMO de seções preenchidas.
 *
 * São as fixtures do preview dev (`features/dev/readout-fixtures.ts`), que já
 * espelham os testes dos readouts, mais os campos opcionais que elas deixam de
 * fora (primeira ação e critério de sucesso do comitê, o "Como podemos" do
 * brief). Quanto mais bloco a fixture acende, mais o teste de paridade
 * (`paridade.test.tsx`) enxerga — uma seção que a fixture não preenche é uma
 * seção que o refactor pode perder sem ninguém notar.
 */

import {
  conceptFixture,
  crisisRiskFixture,
  ideationFixture,
  opportunityFixture,
} from "@/features/dev/readout-fixtures";
import type {
  ConceptIdeationData,
  CrisisCommitteeData,
  OpportunityCommitteeData,
  ReadoutData,
} from "../../lib/squad-engine";

export const FORMA_OPPORTUNITY: OpportunityCommitteeData = {
  ...opportunityFixture,
  brief: {
    ...opportunityFixture.brief,
    como_podemos: "Como podemos antecipar recebíveis sem assumir risco de crédito?",
  },
  bastidores: {
    ...opportunityFixture.bastidores,
    inventario_conceitos: "Doze ideias em quatro clusters, três sobreviveram à pressão.",
    pressao: "A lente regulatória derrubou a distribuição fora do app.",
    viabilidade: "Sizing bottom-up com 50 mil PMEs elegíveis.",
  },
  recomendacao: {
    ...opportunityFixture.recomendacao,
    primeira_acao: {
      acao: "Fechar a parceria BaaS antes de escrever qualquer linha de código.",
      responsavel: "Diretoria de Produtos PJ",
      recursos: "Time de parcerias e jurídico regulatório",
    },
    criterio_de_sucesso: {
      hipotese: "Recebíveis convertem melhor que conta garantida no mesmo público.",
      o_que_medir: "conversão sobre elegíveis acionados",
      comparado_a: "a régua de crédito atual",
      direcao: "conversão maior e inadimplência não pior",
    },
  },
};

export const FORMA_IDEATION: ReadoutData = ideationFixture;

/* A de risco, e não a do cliente: é a que traz um impacto sem classificação
   completa, que rende no bloco "Impactos sem classificação completa". */
export const FORMA_CRISIS: CrisisCommitteeData = crisisRiskFixture;

export const FORMA_CONCEPT: ConceptIdeationData = conceptFixture;

export const FORMAS = {
  opportunity: FORMA_OPPORTUNITY,
  ideation: FORMA_IDEATION,
  crisis: FORMA_CRISIS,
  "concept-sprint": FORMA_CONCEPT,
} as const;
