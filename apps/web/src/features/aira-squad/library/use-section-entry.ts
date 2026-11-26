/**
 * Quantas vezes o usuário ENTROU numa seção da biblioteca vindo de outra — spec
 * `library-recarrega-ao-entrar` (LRE-01/02).
 *
 * As rotas `/canvas/library/*` renderizam o MESMO `LibraryView`, então trocar de seção
 * não remonta nada e o `useFetch` (que não repete uma chave já buscada) não relê a lista.
 * Este número vira o `invalidateKey` do `useFetch` da seção: cada entrada muda a chave e
 * a requisição sai de novo.
 *
 * Nasce 0, inclusive quando a tela já monta na seção: 0 é a mesma chave do `useFetch`
 * sem `invalidateKey`, então a primeira montagem segue com uma requisição só (LRE-04).
 */

import { useEffect, useRef, useState } from "react";

import type { LibraryTab } from "./library-nav";

export function useSectionEntry(activeTab: LibraryTab | null, section: LibraryTab): number {
  const [entries, setEntries] = useState(0);
  const prevTabRef = useRef(activeTab);
  useEffect(() => {
    if (activeTab === section && prevTabRef.current !== section) {
      setEntries((n) => n + 1);
    }
    prevTabRef.current = activeTab;
  }, [activeTab, section]);
  return entries;
}
