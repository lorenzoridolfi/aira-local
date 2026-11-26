/**
 * Provider + hook do catálogo aira-squad (Experts, Squads, sugestão, script de triagem).
 *
 * Carrega o catálogo REAL do backend UMA vez no mount e o expõe aos consumidores
 * (Canvas/Triage/Library), substituindo os mocks (`@/mocks`). SEM fallback para mock
 * (decisão D3): enquanto carrega, `loading`; em falha, `error` — a UI trata os estados.
 * Os derivadores (squadById/expertById/…) reproduzem as buscas que os consumidores
 * faziam sobre os arrays de mock, só que sobre a fonte real.
 *
 * As quatro leituras passam pelo `useFetch` (mesmo formato do `useAdminDashboard`), e
 * não por um `useEffect` + `Promise.all` como antes. O motivo é a chave de deduplicação
 * do `useFetch` (`url::token::invalidateKey`): sob `React.StrictMode` o efeito é
 * invocado duas vezes, e o efeito cru anterior disparava as 4 requisições DE NOVO — a
 * flag `alive` do cleanup só descartava a resposta, nunca o pedido. Eram 8 requisições
 * para 4 endpoints. Continuam paralelas (4 efeitos independentes), agora uma vez cada.
 *
 * O `nonce` do `refresh()` entra como `invalidateKey`: muda a chave dos 4 de uma vez.
 */

import { useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { useLocation } from "react-router";

import useFetch from "@/hooks/use-fetch";
import { useTenantScope } from "@/providers/TenantProvider";

import { isLibraryListPath } from "../library/library-nav";
import { STUDIO_ROOT } from "../studio/studio-routes";
import type { Expert, ExpertSquad } from "../types";
import type { CatalogSquad, TriageScript } from "./squad-catalog";
import { SquadCatalogContext } from "./squad-catalog-context";
import { squadNameBySlug } from "./squad-display-name";
import { useSquadAudienceState, type SquadAudience } from "./use-squad-audience";

/* Paths lidos direto pelo `useFetch` (ele chama a `apiFetch` por dentro, anexando o
   Bearer). As funções de `squad-catalog.ts` seguem exportadas e testadas para os
   demais chamadores — este provider é que passou a não usá-las. */
const EXPERTS_PATH = "/squad/v1/catalog/agents";
const SQUADS_PATH = "/squad/v1/catalog/squads";
const TRIAGE_SCRIPT_PATH = "/squad/v1/session/triage";

/** `/canvas/studio` e o que há abaixo dele — não `/canvas/studioX`. */
export function isStudioPath(pathname: string): boolean {
  return pathname === STUDIO_ROOT || pathname.startsWith(`${STUDIO_ROOT}/`);
}

/* Vazios com identidade estável. `useFetch` devolve `data: T | null`, e um `?? []`
   inline criaria um array novo a cada render — o `useMemo` do `value` recomputaria
   sempre e TODOS os consumidores re-renderizariam a cada render do provider. */
const NO_EXPERTS: Expert[] = [];
const NO_SQUADS: CatalogSquad[] = [];

/* O `useFetch` exige uma mapperFn; estas respostas já chegam no shape final. Ele não
   inclui a mapperFn nas deps do efeito (ver use-fetch.ts), então inline é seguro. */
const asExperts = (res: Expert[]) => res;
const asSquads = (res: CatalogSquad[]) => res;
const asTriageScript = (res: TriageScript) => res;

export interface SquadCatalog {
  /** Todos os experts do catálogo. */
  experts: Expert[];
  /** Todos os squads (live + preview). */
  squads: CatalogSquad[];
  /** Squads plugados no motor / escolhíveis na triagem (status "live"). */
  liveSquads: CatalogSquad[];
  /** Vitrine "Em breve" (status "preview"). */
  previewSquads: CatalogSquad[];
  /** Templates de narração da triagem (ou null enquanto carrega). */
  triageScript: TriageScript | null;
  loading: boolean;
  error: Error | null;
  refresh: () => void;

  // Derivadores (espelham as buscas antes feitas sobre MOCK_SQUADS/MOCK_EXPERTS).
  squadById: (id: string | undefined) => CatalogSquad | undefined;
  expertById: (id: string | undefined) => Expert | undefined;
  /** Experts membros do squad (na ordem), resolvidos do catálogo. */
  expertsOf: (squad: ExpertSquad | undefined) => Expert[];
  leadOf: (squad: ExpertSquad | undefined) => Expert | undefined;
  /** Slug do time/receita no motor (antes hardcoded em engine-squads.ts). */
  engineSlugOf: (squadId: string | undefined) => string | undefined;
  /** A audiência dos squads (quem vê e roda, por cliente): mapa e escrita, só MJV. */
  audience: SquadAudience;
}

export function SquadCatalogProvider({ children }: { children: ReactNode }) {
  const [nonce, setNonce] = useState(0);
  const refresh = useCallback(() => setNonce((n) => n + 1), []);
  /* Por fora do tudo-ou-nada abaixo: o mapa é só da MJV e um selo atrasado não
     segura o Canvas. */
  const audience = useSquadAudienceState();
  const { customerHeaders } = useTenantScope();

  /* Sem sessão, o `useFetch` não dispara nada e segue em `loading` — as leituras
     cairiam em 401 no gateway. Ele re-tenta sozinho quando o accessToken chega. */
  /* No Squad Studio os agentes vêm da v3 (`/squad/v1/agents`, lidos pelo
     próprio compor — spec `studio-agentes-via-v3`), e a vitrine só servia para
     completar a apresentação deles: a leitura não sai (AV3-02). */
  const { pathname } = useLocation();
  const noStudio = isStudioPath(pathname);
  /* Nas listas da biblioteca a leitura de squads é do próprio `LibraryView`
     (`useCatalogLibrarySquads`, relida a cada entrada na aba): ler aqui também mandava
     `GET /squad/v1/catalog/squads` duas vezes ao abrir a página (spec
     `library-loading-requisicao-unica`, LLR-05). Lá, `squads` fica vazio e o
     `useSquadNameBySlug` cai no nome gravado na sessão, que já é o de exibição. */
  const skipSquads = noStudio || isLibraryListPath(pathname);
  const expertsRes = useFetch<Expert[], Expert[]>(
    noStudio ? null : EXPERTS_PATH,
    asExperts,
    nonce,
  );
  /* Com o cliente escolhido no seletor, a vitrine vem recortada pela audiência
     dele (a API faz o recorte por `x-customer-id`, 21/09): é o que a triagem e o
     START da MJV com cliente enxergam. Sem cliente, a MJV vê tudo, com
     `audience` em cada item. O header entra na chave do `useFetch`, então trocar
     de cliente refaz a leitura. */
  /* No Squad Studio a lista de squads é a da v3 (`/squad/v1/squads`, lida pela
     própria estante — spec `studio-estante-via-v3`, 25/09), e nada ali consome a
     vitrine: a leitura não sai. `squads` fica vazio e `loading` falso, então o
     tudo-ou-nada abaixo não prende nada nessas rotas. */
  const squadsRes = useFetch<CatalogSquad[], CatalogSquad[]>(
    skipSquads ? null : SQUADS_PATH,
    asSquads,
    nonce,
    customerHeaders,
  );
  /* O script de triagem só serve ao Canvas e à triagem: no Squad Studio nada o lê,
     então a leitura não sai. A sugestão proativa (`/squad/v1/catalog/suggestion`)
     não é lida: a v4 responde sempre 204. */
  const triageScriptRes = useFetch<TriageScript, TriageScript>(
    noStudio ? null : TRIAGE_SCRIPT_PATH,
    asTriageScript,
    nonce,
  );

  const experts = expertsRes.data ?? NO_EXPERTS;
  const squads = squadsRes.data ?? NO_SQUADS;
  const triageScript = triageScriptRes.data ?? null;

  /* Tudo-ou-nada, como antes: o Canvas só sai do skeleton com o catálogo inteiro. */
  const loading =
    expertsRes.loading || squadsRes.loading || triageScriptRes.loading;

  /* O `useFetch` reporta `string`; o contrato público daqui é `Error`. Memoizado pela
     mensagem para não fabricar um Error novo (identidade nova) a cada render. */
  const errorMessage =
    expertsRes.error ?? squadsRes.error ?? triageScriptRes.error ?? null;
  const error = useMemo(() => (errorMessage ? new Error(errorMessage) : null), [errorMessage]);

  const value = useMemo<SquadCatalog>(() => {
    const expertIndex = new Map(experts.map((e) => [e.id, e]));
    const squadIndex = new Map(squads.map((s) => [s.id, s]));
    const expertById = (id: string | undefined) => (id ? expertIndex.get(id) : undefined);
    const squadById = (id: string | undefined) => (id ? squadIndex.get(id) : undefined);
    return {
      experts,
      squads,
      liveSquads: squads.filter((s) => (s.status ?? "live") === "live"),
      previewSquads: squads.filter((s) => s.status === "preview"),
      triageScript,
      loading,
      error,
      refresh,
      squadById,
      expertById,
      expertsOf: (squad) =>
        squad
          ? squad.members
              .map((m) => expertIndex.get(m.expertId))
              .filter((e): e is Expert => !!e)
          : [],
      leadOf: (squad) => expertById(squad?.leadId),
      engineSlugOf: (squadId) => squadById(squadId)?.engineSlug,
      audience,
    };
  }, [experts, squads, triageScript, loading, error, refresh, audience]);

  return <SquadCatalogContext.Provider value={value}>{children}</SquadCatalogContext.Provider>;
}

/** Acesso ao catálogo. Lança fora do provider (erro de montagem, não de dados). */
export function useSquadCatalog(): SquadCatalog {
  const ctx = useContext(SquadCatalogContext);
  if (!ctx) {
    throw new Error("useSquadCatalog precisa de <SquadCatalogProvider> na árvore.");
  }
  return ctx;
}

/**
 * Experts do catálogo, TOLERANTE à ausência do provider — mesma razão do
 * `useSquadNameBySlug` abaixo: quem usa o seed só para COMPLETAR a apresentação
 * de outra coleção (é o caso do `useCorpusAgents`) não pode derrubar a tela
 * inteira quando o provider não está na árvore. Fora dele, devolve a lista
 * vazia e cada perfil fica com o que a própria fonte modela.
 */
export function useCatalogExpertsOptional(): Expert[] {
  return useContext(SquadCatalogContext)?.experts ?? NO_EXPERTS;
}

/** Nome de exibição de um time pelo `squad_slug` da sessão (ver squad-display-name.ts).
 *
 * TOLERANTE à ausência do provider, ao contrário de `useSquadCatalog`: o nome é um
 * rótulo, e a lista de sessões continua íntegra com o nome gravado — exigir o catálogo
 * aqui derrubaria a lista inteira por causa de um badge. Fora do provider, e enquanto
 * o catálogo carrega, devolve sempre o `fallback` (o `squad` gravado). */
export function useSquadNameBySlug(): (slug: string | undefined, fallback: string) => string {
  const ctx = useContext(SquadCatalogContext);
  const squads = ctx?.squads ?? NO_SQUADS;
  return useCallback(
    (slug: string | undefined, fallback: string) => squadNameBySlug(squads, slug) ?? fallback,
    [squads],
  );
}
