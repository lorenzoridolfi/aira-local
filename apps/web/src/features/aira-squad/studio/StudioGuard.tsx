import { Navigate, Outlet } from "react-router";
import { useCanEditClientContext, useCanManageSquad } from "@/providers/app-role";

/**
 * Guarda das rotas do Squad Studio (`/canvas/studio/*`) e do editor de agente
 * (`/canvas/library/agents/:slug/edit`) — o primeiro consumidor de
 * `useCanManageSquad` (app-role.ts). Desde 23/09/2026 o gate é **só mjv-admin**:
 * o mjv-member perdeu a entrada por concessão, que nunca teve tela nem claim.
 *
 * Sem toast e sem tela de "acesso negado": quem chega aqui sem a capability
 * chegou por URL colada — devolver à prateleira (/canvas/library/squads) é o
 * destino que existe para todo perfil logado, e é a MESMA tela, só sem as ações
 * de autor. As ações nem renderizam sem o gate, então o caminho normal nunca
 * passa por este redirect.
 *
 * O store NÃO mora mais aqui: subiu para a AuthoringBoundary, que cobre a
 * prateleira e a edição de uma vez — duplicar na prateleira e abrir o compor são
 * rotas irmãs, e um provider por rota descartaria a cópia no caminho.
 *
 * ⚠️ É gate de UI, não de segurança — quem autoriza de verdade será a rota
 * autenticada do painel (contrato §1 de .specs/features/studio-squads/). Mesma
 * nota do TenantsProvider: não afrouxar o backend para "resolver" um redirect
 * daqui.
 */
export function StudioGuard() {
  const canManage = useCanManageSquad();
  /* Desde 19/10 o mjv-member entra pela aba do cliente (spec 2026-10-19 §5.7):
     a capability dele abre a porta, e o `ComposeView` apaga as outras abas. */
  const canEditClientContext = useCanEditClientContext();
  if (!canManage && !canEditClientContext) return <Navigate to="/canvas/library/squads" replace />;
  return <Outlet />;
}
