import { createContext } from "react";
import type { SquadCatalog } from "./use-squad-catalog";

/* O contexto do catálogo mora num arquivo só de propósito: o provider
   (`use-squad-catalog.tsx`) monta a audiência com `use-squad-audience.ts`, e a
   audiência lê o contexto. Os dois importando um ao outro seria ciclo; o `type`
   acima é apagado na compilação, então aqui não há ciclo nenhum. */
export const SquadCatalogContext = createContext<SquadCatalog | null>(null);
