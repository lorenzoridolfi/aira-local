import { useEffect, useRef } from "react";
import { Navigate, Outlet, useLocation, useSearchParams } from "react-router";
import { trimTrailingSlashes } from "@/lib/slugify";
import { useAuth } from "./AuthProvider";
import { canAccessSettings } from "./app-role";

/**
 * Guarda das rotas `/settings/*` (spec `settings-somente-mjv-admin`, SET-01..03).
 * A matriz inteira mora em `canAccessSettings` (app-role.ts); aqui fica só o
 * comportamento de rota.
 *
 * Negado → DESLOGA e manda para `/login` (decisão D2). Diferente do
 * `StudioGuard`, não há "a mesma tela sem as ações" para onde devolver: nenhum
 * link visível leva um perfil a uma URL negada (SET-05/06), então quem chega
 * aqui barrado chegou por URL colada ou editada — e a regra de produto é
 * encerrar a sessão.
 *
 * Três escolhas que não são óbvias:
 *
 * - O `<Navigate>` NÃO carrega `state.from`. Se carregasse, o login devolveria
 *   o usuário à mesma URL negada, que o deslogaria de novo: loop.
 * - O `<Outlet/>` nunca renderiza no ramo negado, nem por um frame: o
 *   `SettingsView` dispara `GET /admin/*` no mount, e o bloqueio tem de vir
 *   antes da primeira chamada (SET-03).
 * - O `logout()` vai num efeito com trava de ref: é efeito colateral (POST
 *   `/auth/logout`), não render, e o StrictMode roda o efeito duas vezes no
 *   mesmo componente — a ref sobrevive a essa dupla execução e segura o segundo
 *   POST. Assim que o `logout()` zera o `user`, o `AuthGuard` acima também
 *   passa a mandar para `/login`; os dois destinos coincidem.
 *
 * ⚠ Tem de ficar DENTRO do `AuthGuard`: com `user` null (boot/refresh) o
 * predicado dá false e, fora dele, um F5 em `/settings?tab=profile` deslogaria
 * quem tem acesso. Mesma ressalva do `FeatureGuard`.
 *
 * ⚠ É gate de UI. Quem autoriza os dados é o backend (`@Roles` + guard de
 * atribuição do mjv-member, SET-07..10).
 */
export function RequireSettingsAccess() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [searchParams] = useSearchParams();

  const allowed = canAccessSettings(
    user?.appRole,
    trimTrailingSlashes(location.pathname),
    searchParams.get("tab"),
  );

  const loggedOut = useRef(false);
  useEffect(() => {
    if (allowed || loggedOut.current) return;
    loggedOut.current = true;
    logout();
  }, [allowed, logout]);

  if (!allowed) return <Navigate to="/login" replace />;
  return <Outlet />;
}
