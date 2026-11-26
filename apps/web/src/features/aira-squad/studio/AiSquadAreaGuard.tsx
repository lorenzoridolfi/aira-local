import { Outlet, useLocation } from "react-router";
import { COPY } from "@/lib/ui/copy";
import { RequireTenantTool } from "@/providers/FeatureGuard";
import { useCanManageSquad } from "@/providers/app-role";
import { isStudioPathname } from "./studio-routes";

/**
 * A porta da área AI Squads: abre pela tool `ai_squad` do TENANT (`RequireTenantTool`),
 * EXCETO o Squad Studio para quem pode autorar (usuário, 15/10).
 *
 * O Studio é autoria da MJV, não tool do cliente — o item do menu já não segue a tool
 * do tenant (spec `sidebar-nav-sync-mock`, D2). Sem esta exceção, o mjv-admin com um
 * cliente escolhido que não tem a tool via o "Squad Studio" na sidebar e, ao clicar,
 * caía na home com o toast de "revogado".
 *
 * Quem barra quem NÃO autora continua sendo o `StudioGuard`, aninhado lá dentro; aqui
 * só se deixa de exigir a tool do cliente para quem passaria nele.
 */
export function AiSquadAreaGuard() {
  const canManage = useCanManageSquad();
  const { pathname } = useLocation();
  if (canManage && isStudioPathname(pathname)) return <Outlet />;
  return <RequireTenantTool tool="ai_squad" message={COPY.revoked.aiSquad} />;
}
