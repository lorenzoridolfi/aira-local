/**
 * Perfis da biblioteca — os agentes do CORPUS (`crew_data/library/agents`), servidos
 * por `GET /squad/v1/catalog/profiles` (spec `library-perfis-do-crew-data`).
 *
 * Hook próprio, e NÃO um 5º `useFetch` dentro do `SquadCatalogProvider`, por dois
 * motivos: o `loading` daquele provider é tudo-ou-nada, e ele monta no Canvas e na
 * Triagem — um endpoint a mais ali atrasaria o boot do Canvas por um dado que só a
 * biblioteca consome. Aqui o custo fica onde o benefício está.
 *
 * Passa pelo `useFetch` (e não por um `useEffect` cru sobre `listProfiles`) pela mesma
 * razão documentada em `use-squad-catalog.tsx`: a dedup por chave
 * (`url::token::invalidateKey`) é o que impede o double-invoke do StrictMode de virar
 * duas requisições. A flag `alive` de um efeito cru só descartaria a resposta — o
 * pedido sairia igual.
 */

import useFetch from "@/hooks/use-fetch";

import type { Expert } from "../types";

const PROFILES_PATH = "/squad/v1/catalog/profiles";

/* Vazio com identidade estável: um `?? []` inline criaria um array novo a cada render,
   e todo consumidor que o tivesse em deps re-executaria à toa. Mesmo motivo do
   `NO_EXPERTS` em `use-squad-catalog.tsx`. */
const NO_PROFILES: Expert[] = [];

/* O `useFetch` exige uma mapperFn; a resposta já chega no shape final (o backend
   compõe e serializa em camelCase). Ele não inclui a mapperFn nas deps do efeito
   (ver use-fetch.ts), então inline é seguro. */
const asProfiles = (res: Expert[]) => res;

export interface LibraryProfiles {
  /** Perfis do corpus (22 no corpus atual), já no shape `Expert` do front. */
  profiles: Expert[];
  loading: boolean;
  error: Error | null;
}

/**
 * @param entryKey muda a cada entrada na aba Perfis (`useSectionEntry`): é o
 *   `invalidateKey` do `useFetch`, e trocá-lo relê a lista (spec
 *   `library-recarrega-ao-entrar`, LRE-02). Ausente/0 = a leitura única de antes.
 */
export function useLibraryProfiles(entryKey?: number): LibraryProfiles {
  const { data, loading, error } = useFetch<Expert[], Expert[]>(PROFILES_PATH, asProfiles, entryKey);

  return {
    profiles: data ?? NO_PROFILES,
    loading,
    /* O `useFetch` reporta `string`; o contrato daqui é `Error`, como o do
       `SquadCatalogProvider`. */
    error: error ? new Error(error) : null,
  };
}
