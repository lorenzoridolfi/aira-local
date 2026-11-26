/**
 * Redirect do formato antigo da URL da sessão para o novo (CSU-6 / D2).
 *
 *   /canvas/library/sessions/<id>          → /canvas/<id>/entregavel
 *   /canvas/library/sessions/<id>/<aba>    → /canvas/<id>/<aba>
 *
 * Aba ausente ou com slug inválido cai em `entregavel`, a canônica. Sempre com
 * `replace`: a URL antiga não fica no histórico do navegador.
 */

import { Navigate, useParams } from "react-router";
import { hubTabFromSlug, sessionTabPath } from "./lib/session-route";

export function LegacySessionRedirect() {
  const { sessionId, tab } = useParams();
  // Sem id não há sessão para onde ir — volta para a lista de sessões.
  if (!sessionId) return <Navigate to="/canvas/library/sessions" replace />;
  return <Navigate to={sessionTabPath(sessionId, hubTabFromSlug(tab))} replace />;
}
