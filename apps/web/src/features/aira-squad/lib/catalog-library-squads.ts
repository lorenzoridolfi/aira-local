/**
 * Fonte da aba Squads da biblioteca: TODAS as squads que `GET /squad/v1/catalog/squads`
 * devolve (o v4 só devolve as publicadas — spec `api-ai-squad-v4-library-sessions`, LIB-02).
 *
 * Requisição PRÓPRIA, disparada ao entrar na biblioteca — e não a leitura do
 * `SquadCatalogProvider`. O provider mora no `App` (acima das rotas) e o `useFetch` não
 * repete uma chave já buscada, então ele busca uma vez por sessão do app: a página abria
 * sem requisição nenhuma. E vindo do Estúdio (onde o provider não lê nada), o primeiro
 * render chegava com `loading=false` e lista vazia, que o seed único de `LibraryView`
 * congelava. Aqui `loading` nasce `true` até a resposta chegar. Mesmo arranjo do irmão
 * `use-library-profiles.ts`.
 *
 * Mesmo contrato `LibrarySquads` de `useJsonLibrarySquads`, então trocar a fonte em
 * `LibraryView` é trocar o import. `orchestrators` vem vazio: no v4 o orquestrador é o
 * próprio motor e não há agente de lead (`leadId` chega `""`), só o `leadTitle`.
 */

import { useMemo } from "react";

import useFetch from "@/hooks/use-fetch";
import { useTenantScope } from "@/providers/TenantProvider";

import type { Expert } from "../types";
import type { CatalogSquad, LibrarySquad } from "./squad-catalog";
import type { LibrarySquads } from "./use-library-squads";

export const CATALOG_SQUADS_PATH = "/squad/v1/catalog/squads";

/* Identidade estável: `squadExpertPool` em `LibraryView` tem `orchestrators` nas deps. */
const NO_ORCHESTRATORS: Expert[] = [];
const NO_SQUADS: CatalogSquad[] = [];

/* O `useFetch` exige uma mapperFn; a resposta já chega no shape final. Ele não inclui a
   mapperFn nas deps do efeito (ver use-fetch.ts), então inline é seguro. */
const asSquads = (res: CatalogSquad[]) => res;

/** `recipe` não vem no corpo do catálogo e a aba Squads não o lê. */
export function toLibrarySquad(squad: CatalogSquad): LibrarySquad {
  return { ...squad, engineSlug: squad.engineSlug ?? squad.id, recipe: "" };
}

/**
 * @param entryKey muda a cada entrada na aba Squads (`useSectionEntry`): é o
 *   `invalidateKey` do `useFetch`, e trocá-lo relê a lista (spec
 *   `library-recarrega-ao-entrar`, LRE-01). Ausente/0 = a leitura única de antes.
 */
export function useCatalogLibrarySquads(entryKey?: number): LibrarySquads {
  /* O `x-customer-id` do cliente escolhido entra na chave do `useFetch`: trocar de cliente
     refaz a leitura (o v4 recorta pelo tenant efetivo). */
  const { customerHeaders } = useTenantScope();
  const { data, loading, error } = useFetch<CatalogSquad[], CatalogSquad[]>(
    CATALOG_SQUADS_PATH,
    asSquads,
    entryKey,
    customerHeaders,
  );
  const squads = data ?? NO_SQUADS;
  const librarySquads = useMemo(() => squads.map(toLibrarySquad), [squads]);
  return {
    squads: librarySquads,
    orchestrators: NO_ORCHESTRATORS,
    loading,
    /* O `useFetch` reporta `string`; o contrato daqui é `Error`. */
    error: error ? new Error(error) : null,
  };
}
