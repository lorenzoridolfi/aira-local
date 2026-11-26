/**
 * ReviewGuard.tsx — Guards de rota para fluxos que dependem de ReviewContext.
 *
 * Em dev, `ReviewContext` é seeded com `MOCK_REVIEW_STATE` então guards não
 * disparam. Em produção (sem mock), se o usuário navegar direto para uma rota
 * profunda (ex: `/personas/selection`) sem ter iniciado o briefing, o guard
 * redireciona para a rota raiz do fluxo com um toast explicativo.
 */

import { useEffect } from "react";
import { Navigate, Outlet, useLocation } from "react-router";
import { toast } from "sonner";
import {
  getReachablePhases,
  useReview,
  type ProjectPhase,
} from "@/providers/ReviewContext";

interface RequirePhaseProps {
  /** Fase mínima necessária para acessar a rota. */
  phase: ProjectPhase;
  /** Para onde redirecionar se o guard barrar. Default: `/`. */
  redirectTo?: string;
  /** Mensagem exibida no toast ao barrar. */
  message?: string;
}

export function RequirePhase({
  phase,
  redirectTo = "/",
  message = "Comece uma nova pesquisa para acessar esta página.",
}: RequirePhaseProps) {
  const { review } = useReview();
  const location = useLocation();

  const reachable = getReachablePhases(review?.phase);
  const allowed = review !== null && reachable.has(phase);

  // Dispara o toast apenas quando o guard efetivamente bloquear o acesso.
  useEffect(() => {
    if (!allowed) toast.error(message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [allowed, location.pathname]);

  if (!allowed) return <Navigate to={redirectTo} replace />;
  return <Outlet />;
}
