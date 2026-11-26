/**
 * Squads da biblioteca — os manifestos do CORPUS (`crew_data/squads/*.yaml`, ingeridos em
 * `crew_squad_manifests`), servidos por `GET /squad/catalog/library-squads`
 * (spec `library-squads-do-corpus`).
 *
 * Hook próprio, e NÃO um `useFetch` a mais dentro do `SquadCatalogProvider`, pelos mesmos
 * dois motivos do irmão `use-library-profiles.ts`: o `loading` daquele provider é
 * tudo-ou-nada, e ele monta no Canvas e na Triagem — um endpoint a mais ali atrasaria o
 * boot do Canvas por um dado que só a biblioteca consome.
 *
 * Passa pelo `useFetch` (e não por um `useEffect` cru sobre `listLibrarySquads`) porque a
 * dedup por chave (`url::token::invalidateKey`) é o que impede o double-invoke do
 * StrictMode de virar duas requisições. A flag `alive` de um efeito cru só descartaria a
 * resposta — o pedido sairia igual.
 */

import useFetch from "@/hooks/use-fetch";

import type { Expert } from "../types";
import type { LibrarySquad, LibrarySquadsResponse } from "./squad-catalog";

const LIBRARY_SQUADS_PATH = "/squad/catalog/library-squads";

/* Vazios com identidade estável: um `?? []` inline criaria um array novo a cada render, e
   todo consumidor que o tivesse em deps re-executaria à toa. Mesmo motivo do `NO_PROFILES`
   em `use-library-profiles.ts`. */
const NO_SQUADS: LibrarySquad[] = [];
const NO_ORCHESTRATORS: Expert[] = [];

/* O `useFetch` exige uma mapperFn; a resposta já chega no shape final (o backend compõe e
   serializa em camelCase). Ele não inclui a mapperFn nas deps do efeito (ver use-fetch.ts),
   então inline é seguro. */
const asResponse = (res: LibrarySquadsResponse) => res;

export interface LibrarySquads {
  /** Times do corpus (6 no corpus atual), já no shape `ExpertSquad` do front. */
  squads: LibrarySquad[];
  /** Leads sintéticos, um por time — o front os junta à sua pool de experts para o
      `SquadsExplorer` conseguir resolver `leadId`. */
  orchestrators: Expert[];
  loading: boolean;
  error: Error | null;
}

export function useLibrarySquads(): LibrarySquads {
  const { data, loading, error } = useFetch<LibrarySquadsResponse, LibrarySquadsResponse>(
    LIBRARY_SQUADS_PATH,
    asResponse,
  );

  return {
    squads: data?.squads ?? NO_SQUADS,
    orchestrators: data?.orchestrators ?? NO_ORCHESTRATORS,
    loading,
    /* O `useFetch` reporta `string`; o contrato daqui é `Error`, como o do
       `SquadCatalogProvider`. */
    error: error ? new Error(error) : null,
  };
}
