/**
 * Onde o `Sugerir squad` pega a implementação que vai usar.
 *
 * ## Por que contexto, e não um hook direto no `PlanContent`
 *
 * A implementação real precisa do token, e `useAuth` **LANÇA** sem `AuthProvider`
 * (`providers/AuthProvider.tsx`). O `renderCompose` de `ComposeView.test.tsx` e o
 * `PlanContent.test.tsx` renderizam as telas SEM esse provider — é a convenção da casa,
 * documentada em `src/test/providers.tsx`: 45 arquivos de teste substituem o
 * `AuthProvider` por `vi.mock` porque o real chama `/auth/refresh` ao montar.
 *
 * Um `useAuth()` dentro do `PlanContent` deixaria os dois arquivos vermelhos de uma vez
 * — 85 + 42 testes — e o conserto seria mockar auth em ambos. O contexto evita isso: a
 * implementação real é PUBLICADA por quem já vive dentro dos providers
 * (`AuthoringBoundary`, via `ProporDoMotorProvider`), e quem não a encontra usa o stub.
 *
 * `useContext` com valor default nunca lança. É o mesmo padrão do `NO_AUDIENCE` em
 * `features/aira-squad/lib/use-squad-audience.ts`: "o valor fora do provider — sem mapa,
 * sem escrita".
 *
 * ## Por que o default é `null` e não `proporDoAcervo`
 *
 * Bundle. `proporDoAcervo` puxa `lib/modulos`, que carrega `modulos-corpus.json`. Se este
 * módulo o importasse, a `AuthoringBoundary` — que cobre a biblioteca INTEIRA, inclusive
 * para quem não autora — arrastaria esse JSON para o bundle de todo mundo, desfazendo
 * exatamente o cuidado que o `lazy()` dela existe para ter.
 *
 * Então o contexto guarda `null` ("ninguém publicou") e quem consome decide o fallback.
 * O `PlanContent` já importa o stub, e para ele isso não custa nada.
 */

import { createContext, useContext } from "react";

import type { ProporSquad } from "../plan/proposal";

/** `null` = ninguém publicou; o consumidor cai no stub. */
const ProporContext = createContext<ProporSquad | null>(null);

export const ProporContextProvider = ProporContext.Provider;

/** A implementação publicada acima na árvore, ou `null` fora do provider. */
export function useProporSquad(): ProporSquad | null {
  return useContext(ProporContext);
}
