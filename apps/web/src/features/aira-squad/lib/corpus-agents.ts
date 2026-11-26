/**
 * Os agentes do CORPUS prontos para exibir — a lista que a seção Agentes da
 * biblioteca (`/canvas/library/agents`) mostra, disponível para quem mais
 * precisar dela.
 *
 * Nasceu dentro do `LibraryView` e saiu de lá quando a aba Agentes do compor
 * (`/canvas/studio/squads/:slug`) passou a mostrar a MESMA lista: duas
 * telas montando o mesmo dado com regras próprias divergem no primeiro ajuste,
 * e a divergência aqui é MUDA — o agente aparece ilustrado num lugar e com o
 * avatar redondo do DiceBear no outro, sem erro nenhum.
 *
 * O `LibraryView` continua com a lista dele em estado local (ele edita em
 * memória); o que passou a ser compartilhado é a REGRA de apresentação.
 */

import { useMemo } from "react";

import { avatarSrcByName } from "./expert-avatar";
import { useLibraryAgents } from "./use-library-agents";
import { useCatalogExpertsOptional } from "./use-squad-catalog";
import type { Expert } from "../types";

/**
 * Perfil do corpus completado com o que só a VITRINE tem.
 *
 * O corpus (`crew_data/library/agents/*.md`) modela identidade, descrição e
 * habilidades. Avatar, traços e grupo NÃO existem lá — vêm de `crew.experts`,
 * que o backend junta ao perfil em `catalog_profiles._to_expert_dict`. Quando
 * essa junção não acontece (`CREW_CORPUS_SOURCE=files` não consulta a vitrine;
 * e alguns agentes do corpus não têm linha nela), o perfil chega SEM esses
 * campos.
 *
 * Sem este preenchimento, o perfil do corpus sobrescreve o expert homônimo do
 * seed — que tinha a ilustração — e o `AgentCard variant="detail"` cai no
 * avatar redondo do DiceBear em vez da imagem de corpo inteiro, sem os badges
 * de traço e grupo. São 16 ids em colisão entre as duas coleções.
 *
 * O corpus continua vencendo no que ele de fato modela; o seed só tapa buraco.
 *
 * ⚠️ Limite: só dá para restaurar o que chega AUSENTE ou VAZIO. `role`, `tone`,
 * `sexo` e `idade` o backend sempre preenche — com o valor da vitrine quando ela
 * é consultada, ou com um derivado do slug quando não é. Daqui os dois casos são
 * indistinguíveis, então esses quatro ficam como vieram. Corrigi-los é rodar em
 * `CREW_CORPUS_SOURCE=db` (ou semear a vitrine), não mexer no front.
 *
 * O avatar tem um último recurso, `avatarSrcByName` (05/10): seis agentes do
 * corpus tinham linha na vitrine SEM `avatar_url` e caíam no DiceBear na aba
 * Agentes, embora a ficha do squad e o entregável os achassem pelo nome. É a
 * mesma resolução, então as três telas passam a mostrar a mesma cara.
 */
export function withSeedPresentation(profile: Expert, seed: Expert | undefined): Expert {
  const avatarUrl = profile.avatarUrl ?? seed?.avatarUrl ?? avatarSrcByName(profile.name) ?? undefined;
  if (!seed) return avatarUrl === profile.avatarUrl ? profile : { ...profile, avatarUrl };
  return {
    ...profile,
    avatarUrl,
    group: profile.group ?? seed.group,
    traits: profile.traits?.length ? profile.traits : seed.traits,
    knowledgeIds: profile.knowledgeIds?.length ? profile.knowledgeIds : seed.knowledgeIds,
  };
}

export interface CorpusAgents {
  /** Agentes do corpus, com a apresentação do seed onde o corpus não modela. */
  agents: Expert[];
  loading: boolean;
  error: Error | null;
}

/**
 * Agentes do corpus prontos para o `AgentsExplorer`. Só LEITURA: quem edita
 * (o `LibraryView`) mantém a própria cópia em estado, porque o CRUD desta onda
 * é em memória e um hook não teria onde guardá-lo.
 *
 * O `useFetch` por trás do `useLibraryAgents` deduplica por chave, então montar
 * este hook numa tela que já carrega o catálogo não gera requisição a mais.
 */
export function useCorpusAgents(): CorpusAgents {
  const { agents, loading, error } = useLibraryAgents();
  /* Tolerante de propósito: o seed só COMPLETA a apresentação, então uma tela
     montada fora do `SquadCatalogProvider` mostra os agentes sem ilustração em
     vez de não montar. */
  const experts = useCatalogExpertsOptional();

  const comApresentacao = useMemo(() => {
    const seedPorId = new Map(experts.map((e) => [e.id, e]));
    return agents.map((a) => withSeedPresentation(a, seedPorId.get(a.id)));
  }, [agents, experts]);

  return { agents: comApresentacao, loading, error };
}
