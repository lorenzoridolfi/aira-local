/**
 * Publica a implementação real do `Sugerir squad` para a árvore do estúdio: o
 * compositor do v4 (`POST /squad/studio/propose`, 31/10/2026) primeiro, o stub
 * (`proporDoAcervo`) só de reserva. Quem respondeu está na `origem` da proposta,
 * e o plano avisa quando foi o stub. Com processo na tela (AD-49, modo completar
 * ou completo) não há reserva: o stub reescreveria o squad inteiro (`comReserva`).
 *
 * O compositor propõe assentos, processo e entregável de uma vez, conferidos
 * contra o acervo do banco, e não grava nada: o plano aplica a proposta e a
 * pessoa poda e grava pelo header. O caminho anterior (`propor-do-motor.ts`:
 * processo pelo stub, gravar, depois a LLM escolher o elenco) saiu junto.
 *
 * ## Este módulo é LEVE de propósito, e isso é uma exigência medida
 *
 * Ele importa só React, os providers e o contexto. A máquina de proposta
 * (`propose-motor` → `propose` → `lib/modulos` → `modulos-corpus.json`) entra
 * por `import()` DENTRO da função, no clique.
 *
 * Uma versão de 23/09 a importava no topo, e a `AuthoringBoundary` a carregava
 * junto do store: o chunk da autoria engordou e `studio-provider-nesting.test.tsx`
 * passou a falhar 3 de 5 casos sob a concorrência do vitest, com o `Suspense`
 * suspenso além do orçamento do teste. Carregar no clique resolve os dois.
 *
 * ## Por que o `useAuth` mora aqui
 *
 * Porque ele LANÇA sem `AuthProvider`, e concentrá-lo neste módulo mantém
 * `propor-context.ts` importável por quem renderiza as telas sem providers — que
 * é como `ComposeView.test.tsx` e `PlanContent.test.tsx` as montam.
 */

import { useMemo, type ReactNode } from "react";

import { useAuth } from "@/providers/AuthProvider";
import { useTenantScope } from "@/providers/TenantProvider";

import type { ProporSquad } from "../plan/proposal";
import { ProporContextProvider } from "./propor-context";

export function ProporDoMotorProvider({ children }: { children: ReactNode }) {
  const { accessToken } = useAuth();
  /* O cliente escolhido vai no `x-customer-id`: o custo da chamada é dele. */
  const { customerHeaders } = useTenantScope();

  /* Memoizado pelo token e pelo cliente: um valor de contexto instável é a
     armadilha que se paga no primeiro consumidor que o puser em deps. */
  const propor = useMemo<ProporSquad>(
    () => async (entrada, acervo, alvo) => {
      const [{ comReserva, proporDoMotor }, { proporDoAcervo }] = await Promise.all([
        import("../plan/propose-motor"),
        import("../plan/propose"),
      ]);
      const doMotor = proporDoMotor({ token: accessToken, headers: customerHeaders });
      return comReserva(doMotor, proporDoAcervo)(entrada, acervo, alvo);
    },
    [accessToken, customerHeaders],
  );

  return <ProporContextProvider value={propor}>{children}</ProporContextProvider>;
}
