/**
 * FeatureGuard.tsx — Guard de rota para as tools revogáveis pelo admin.
 *
 * A entrada do menu some quando a flag é false (ver AppSidebar), e este guard
 * fecha a outra porta: a URL direta. Antes só a visibilidade era controlada e a
 * rota seguia aberta a quem soubesse o caminho — o `66ea6602` chegou a citar isso
 * como argumento para nem esconder. Agora são os dois.
 *
 * Barra NAVEGAÇÃO, não leitura de dados: quem impede ler fora de contexto segue
 * sendo o `useTenantScope`, no hook de dados, e o backend.
 *
 * ⚠ Este guard tem de ficar DENTRO do `AuthGuard`. `useCanUseFeature` devolve
 * false enquanto `user` é null — inclusive durante o refresh de boot —, e o
 * `AuthGuard` é quem segura o render até a sessão resolver. Fora dele, um F5 numa
 * rota guardada redireciona para a home mesmo para quem tem a tool. Fixado em
 * FeatureGuard.test.tsx, "sob o AuthGuard".
 */

import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { toast } from "sonner";
import {
  useCanUseFeature,
  useIsMJV,
  useTenantTool,
  type FeatureKey,
  type TenantToolKey,
} from "@/providers/AuthProvider";
import { useTenant } from "@/providers/TenantProvider";

interface RequireFeatureProps {
  /** Tool exigida para acessar a rota. */
  feature: FeatureKey;
  /** Para onde redirecionar se o guard barrar. Default: `/`. */
  redirectTo?: string;
  /** Mensagem exibida no toast ao barrar. */
  message: string;
}

export function RequireFeature({
  feature,
  redirectTo = "/",
  message,
}: RequireFeatureProps) {
  const allowed = useCanUseFeature(feature);
  return <GuardOutlet allowed={allowed} redirectTo={redirectTo} message={message} />;
}

interface RequireTenantToolProps {
  /** Tool que o TENANT em contexto precisa ter ligada (`tools_enabled`). */
  tool: TenantToolKey;
  /** Para onde redirecionar se o guard barrar. Default: `/`. */
  redirectTo?: string;
  /** Mensagem exibida no toast ao barrar. */
  message: string;
}

/**
 * Abre a ÁREA pela tool do TENANT em contexto, não pela tool do usuário: quem
 * tem o tenant ligado e a tool pessoal desligada entra em modo leitura, e são as
 * telas que escondem as ações (spec `personas-somente-leitura-tool-do-usuario`,
 * PRO-01; `ferramentas-so-no-tenant`, D-4/D-5).
 *
 * `mjv-*` sem cliente selecionado não tem tenant em contexto e mesmo assim entra:
 * a tela mostra "Selecione um cliente" (PRO-02). A mesma ressalva do
 * `RequireFeature` vale aqui: `useTenantTool` é false com `user` null, então este
 * guard também tem de ficar dentro do `AuthGuard`.
 */
export function RequireTenantTool({
  tool,
  redirectTo = "/",
  message,
}: RequireTenantToolProps) {
  const noTenant = useTenantTool(tool);
  const isMJV = useIsMJV();
  const { currentTenantId } = useTenant();
  const allowed = noTenant || (isMJV && currentTenantId === null);
  return <GuardOutlet allowed={allowed} redirectTo={redirectTo} message={message} />;
}

function GuardOutlet({
  allowed,
  redirectTo,
  message,
}: {
  allowed: boolean;
  redirectTo: string;
  message: string;
}) {
  const location = useLocation();

  // Dispara o toast apenas quando o guard efetivamente bloquear o acesso.
  useEffect(() => {
    if (!allowed) toast.error(message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, location.pathname]);

  if (!allowed) return <Navigate to={redirectTo} replace />;
  return <Outlet />;
}
