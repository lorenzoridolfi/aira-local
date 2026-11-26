import { Suspense, lazy } from "react";
import { Outlet } from "react-router";
import { useCanEditClientContext, useCanManageSquad } from "@/providers/app-role";

/* O provider entra por `lazy` e NÃO por import estático: `studio-store` puxa a
   fixture do corpus (studio-corpus.json), e um import estático aqui colocaria
   esse JSON no bundle de TODO mundo que abre a biblioteca — inclusive de quem
   não pode autorar e nunca vai lê-lo. */
const StudioProvider = lazy(() =>
  import("./lib/studio-store").then((m) => ({ default: m.StudioProvider })),
);
/* Os arquivos de squads e de agentes do banco entram na loja aqui, e não só quando o
   ComposeView monta: até 21/10 quem abria a biblioteca depois de um F5 via como ativo
   o squad arquivado no banco, porque ninguém tinha despachado `arquivados/loaded`. */
const CargaDosArquivos = lazy(() =>
  import("./lib/carga-dos-arquivos").then((m) => ({ default: m.CargaDosArquivos })),
);
/* O `Sugerir squad` do plano (compositor do v4, stub de reserva). Leve: a máquina de
   proposta só entra no clique (ver o módulo). */
const ProporDoMotorProvider = lazy(() =>
  import("./lib/ProporDoMotorProvider").then((m) => ({ default: m.ProporDoMotorProvider })),
);

/**
 * Fronteira da autoria: monta o store do corpus por cima de TODA a biblioteca,
 * não só das rotas de edição.
 *
 * O motivo é continuidade de estado. Duplicar acontece na prateleira
 * (/canvas/library/squads) e o compor é outra rota
 * (/canvas/studio/squads/:slug, desde 11/09) — com o provider montado só na
 * edição, o store remontaria na navegação e a cópia recém-criada não existiria
 * ao chegar lá. Uma fronteira só, acima das duas, mantém o rascunho vivo entre
 * elas. As rotas do estúdio vivem aninhadas aqui pelo mesmo motivo.
 *
 * Para quem não pode autorar isto é transparente: devolve o `Outlet` puro, sem
 * provider e sem chunk carregado. Quem barra a ENTRADA na edição continua sendo
 * o StudioGuard, aninhado aqui dentro — esta fronteira não é gate.
 */
export function AuthoringBoundary() {
  const canManage = useCanManageSquad();
  /* O mjv-member entra no estúdio pela aba do cliente (spec 2026-10-19 §5.7), e o
     `ComposeView` que a monta lê a loja sem condição: sem o provider ele quebraria
     na porta. O custo é a fixture no chunk dele; uma rota própria sem a loja é o
     caminho certo quando houver tempo. */
  const canEditClientContext = useCanEditClientContext();
  if (!canManage && !canEditClientContext) return <Outlet />;
  return (
    <Suspense fallback={null}>
      <StudioProvider>
        <CargaDosArquivos />
        <ProporDoMotorProvider>
          <Outlet />
        </ProporDoMotorProvider>
      </StudioProvider>
    </Suspense>
  );
}
