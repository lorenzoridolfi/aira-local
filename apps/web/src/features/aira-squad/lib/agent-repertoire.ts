/**
 * O repertório de um agente resolvido contra o CORPUS — os métodos e os dossiês
 * que a lateral lista e que o detalhe abre.
 *
 * Existe porque o repertório vinha de duas metades que não se falavam. Os
 * MÉTODOS chegam no `Expert` da API (`skills`, que o backend monta dos
 * `methodBindings` do agente) mas sem o card; e os DOSSIÊS só chegavam pelos
 * `knowledgeIds` da vitrine — um campo de apresentação que a maioria dos agentes
 * do corpus não tem, e por isso a pasta "Dossiês" aparecia vazia em quase todo
 * mundo. O que o agente de fato declara abrir são os `dossierBindings` do
 * corpus, e é isso que se junta aqui.
 *
 * A saída é o vocabulário das seções da biblioteca — `StudioMethod` (o mesmo do
 * `MethodDetailPanel`) e `KnowledgeDoc` (o mesmo do `KnowledgeDocPanel`) — para
 * abrir um arquivo daqui mostrar exatamente o painel de `/canvas/library/methods`
 * e `/canvas/library/dossiers`, e não uma segunda leitura do mesmo arquivo.
 *
 * Sem o store do corpus (perfil sem autoria, ou tela montada fora da
 * `AuthoringBoundary`) tudo degrada para o que já existia: nenhum dossiê endereçável e
 * nenhum card de método. O chamador chama sempre, sem `if` antes do hook.
 */

import { useCallback, useMemo } from "react";

import type { KnowledgeDoc } from "@/features/knowledge/knowledge-nav";
import { CORPUS_PREFIX, dossierDocs, idDaPasta } from "../studio/lib/dossier-to-knowledge";
import { useStudioStoreOptional } from "../studio/lib/studio-store";
import type { StudioAgent, StudioDossier, StudioMethod } from "../studio/lib/studio-types";
import type { Expert } from "../types";

/** Id de `KnowledgeDoc` de uma slice citada por um vínculo do corpus. O vínculo
    cita o ARQUIVO (`estrutura-e-regulacao.md`) e a slice se endereça pelo nome
    sem extensão — é a mesma conversão que `dossierDocs` faz do outro lado. */
function docIdOfBinding(dossierSlug: string, file: string): string {
  return `${CORPUS_PREFIX}${dossierSlug}/${file.replace(/\.md$/i, "")}`;
}

/** Dossiês que o agente do corpus declara abrir, na ordem dos vínculos. Vínculo sem
    arquivo é o dossiê INTEIRO (D-7 do acervo): vale cada recorte dele, na ordem do
    dossiê — sem isto um agente que abre um dossiê todo aparecia sem nenhum. */
function corpusDocIds(agent: StudioAgent, dossiers: readonly StudioDossier[] = []): string[] {
  /* Os ids que `dossierDocs` dá às fatias do dossiê, na mesma ordem — é contra eles que
     o catálogo resolve. */
  const docsDoDossie = (slug: string) =>
    [...(dossiers.find((d) => d.slug === slug)?.slices ?? [])]
      .sort((a, b) => a.ordinal - b.ordinal)
      .map((s) => `${idDaPasta(slug)}/${s.slice}`);
  return [...agent.dossierBindings]
    .sort((a, b) => a.ordinal - b.ordinal)
    .flatMap((b) =>
      b.files.length > 0
        ? b.files.map((f) => docIdOfBinding(b.dossierSlug, f))
        : docsDoDossie(b.dossierSlug),
    );
}

/** Doc citado por um vínculo que o catálogo não conhece. Vale uma linha com o
    endereço legível — sumir com ela esconderia um vínculo que existe. */
function docDesconhecido(id: string): KnowledgeDoc {
  return {
    id,
    name: id.includes("/") ? id.slice(id.lastIndexOf("/") + 1) : id,
    type: "md",
    category: "",
    description: "",
    tags: [],
    size: 0,
    updatedAt: "",
  };
}

export interface AgentRepertoire {
  /** Dossiês do agente: os do corpus (`dossierBindings`) mais os da vitrine
      (`knowledgeIds`), sem repetir. */
  dossiersOf: (expert: Expert) => KnowledgeDoc[];
  /** O card do método por slug — `null` quando o corpus não está montado. */
  methodOf: (slug: string) => StudioMethod | null;
  /** Nomes dos agentes que declaram este método (o "Usado por" do detalhe). */
  agentsUsingMethod: (slug: string) => string[];
  /** Nomes dos agentes que declaram este dossiê. Varre o corpus e a lista
      exibida — um agente da vitrine sem linha no corpus vincula por
      `knowledgeIds`, e ele conta igual. */
  agentsUsingDossier: (docId: string, experts: readonly Expert[]) => string[];
}

export function useAgentRepertoire(): AgentRepertoire {
  const store = useStudioStoreOptional();
  const corpus = store?.state ?? null;

  /**
   * Todo dossiê endereçável: as slices do acervo, e nada além delas.
   *
   * O `MOCK_KNOWLEDGE_DOCS` saiu daqui na T18. Ele era o acervo de antes do CRUD de
   * dossiês, e desde que `state.dossiers` passou a vir de `GET /squad/v1/dossiers` ele
   * só podia fazer uma de duas coisas: nomear um doc que o banco não tem, ou sombrear um
   * que ele tem. Um id que o acervo não conhece continua virando `docDesconhecido` — uma
   * linha com o endereço legível, que é o certo para um vínculo pendurado em nada.
   */
  const catalogo = useMemo(() => {
    const docs = new Map<string, KnowledgeDoc>();
    for (const doc of dossierDocs(corpus?.dossiers ?? [])) docs.set(doc.id, doc);
    return docs;
  }, [corpus]);

  const docIdsPorAgente = useMemo(() => {
    const mapa = new Map<string, string[]>();
    for (const agent of corpus?.agents ?? []) {
      mapa.set(agent.slug, corpusDocIds(agent, corpus?.dossiers));
    }
    return mapa;
  }, [corpus]);

  const nomePorSlug = useMemo(
    () => new Map((corpus?.agents ?? []).map((a) => [a.slug, a.name])),
    [corpus],
  );

  const dossiersOf = useCallback(
    (expert: Expert): KnowledgeDoc[] => {
      const ids = [
        ...(docIdsPorAgente.get(expert.id) ?? []),
        ...(expert.knowledgeIds ?? []),
      ];
      const vistos = new Set<string>();
      const docs: KnowledgeDoc[] = [];
      for (const id of ids) {
        if (vistos.has(id)) continue;
        vistos.add(id);
        docs.push(catalogo.get(id) ?? docDesconhecido(id));
      }
      return docs;
    },
    [catalogo, docIdsPorAgente],
  );

  const methodOf = useCallback(
    (slug: string) => corpus?.methods.find((m) => m.slug === slug) ?? null,
    [corpus],
  );

  const agentsUsingMethod = useCallback(
    (slug: string) =>
      (corpus?.agents ?? [])
        .filter((a) => a.methodBindings.some((b) => b.methodSlug === slug))
        .map((a) => a.name),
    [corpus],
  );

  const agentsUsingDossier = useCallback(
    (docId: string, experts: readonly Expert[]) => {
      const nomes = [
        ...(corpus?.agents ?? [])
          .filter((a) => corpusDocIds(a, corpus?.dossiers).includes(docId))
          .map((a) => nomePorSlug.get(a.slug) ?? a.slug),
        ...experts.filter((e) => e.knowledgeIds?.includes(docId)).map((e) => e.name),
      ];
      // O nome é o que o menu mostra E a `key` do `.map` — dois iguais são
      // ruído visual e chave duplicada, ainda que de entidades distintas.
      return [...new Set(nomes)];
    },
    [corpus, nomePorSlug],
  );

  return { dossiersOf, methodOf, agentsUsingMethod, agentsUsingDossier };
}
