import { Navigate, Outlet } from "react-router";
import { useAuth } from "./AuthProvider";
import { isKnownAppRole } from "./app-role";
import { NoAccessView } from "@/features/auth/NoAccessView";
import { FullPageLoader } from "@aira/ui/components/full-page-loader";

/**
 * Protege rotas que exigem autenticação.
 * - Restaurando sessão (refresh) → spinner, evita flash de /login.
 * - Não autenticado → /login.
 * - Autenticado sem role válida → NoAccessView (A-NEW-1), em vez de degradar
 *   a customer silenciosamente. Choke point único: cobre login, SSO e boot.
 */
export function AuthGuard() {
  const { isAuthenticated, isLoading, user } = useAuth();

  if (isLoading) {
    return <FullPageLoader label="Carregando sessão" />;
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  if (!isKnownAppRole(user?.appRole)) {
    return <NoAccessView />;
  }

  return <Outlet />;
}
