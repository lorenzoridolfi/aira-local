/**
 * Contrato da URL da sessão do canvas — `/canvas/<sessionId>/<aba>`.
 *
 * Fonte única lida pelo `CanvasView`, pelo redirect do formato antigo, pelos
 * chamadores que abrem uma sessão (biblioteca, triagem) e pelos testes. A URL é
 * a fonte de verdade do id da sessão: não há mais persistência em storage nem
 * `squadSessionId` viajando no router state.
 *
 * Ver `.specs/features/canvas-sessao-na-url/spec.md`.
 */

import type { HubTab } from "../types";
import type { SquadStatus } from "./squad-engine";

/* Abas da sessão no path, em PT-BR. O tipo interno segue em inglês
   (`HubTab`), então a tradução mora aqui — nos dois sentidos. */
export const SESSION_TAB_SLUG: Record<HubTab, string> = {
  deliverable: "entregavel",
  files: "arquivos",
};

export const HUB_TAB_BY_SLUG: Record<string, HubTab> = {
  entregavel: "deliverable",
  arquivos: "files",
};

/** Aba a partir do slug da URL. Slug ausente ou desconhecido → Entregável (é a
    aba canônica da sessão; ver CSU-2). */
export function hubTabFromSlug(slug: string | undefined): HubTab {
  return HUB_TAB_BY_SLUG[slug ?? ""] ?? "deliverable";
}

/** Path da sessão numa aba. */
export function sessionTabPath(sessionId: string, tab: HubTab): string {
  return `/canvas/${encodeURIComponent(sessionId)}/${SESSION_TAB_SLUG[tab]}`;
}

/**
 * Aba em que ABRIR uma sessão, pelo status dela.
 *
 * A escolha é de quem abre (a biblioteca, que tem o status na listagem), não do
 * canvas: dentro do canvas a URL é a fonte de verdade, e trocar de aba na
 * reidratação contradiria um link colado. Sessão em andamento abre em Arquivos —
 * é onde as fases aparecem; o Entregável ainda não existe. Sessão na fila
 * (`queued`) também: vai rodar sozinha, e as fases chegam ali. A pausada (`paused`) idem:
 * as fases feitas estão ali, e ela volta de onde parou.
 */
export function initialSessionTab(status: SquadStatus | undefined): HubTab {
  return status === "queued" ||
    status === "running" ||
    status === "awaiting" ||
    status === "paused"
    ? "files"
    : "deliverable";
}

/**
 * Segmentos que NÃO são id de sessão em `/canvas/<segmento>`.
 *
 * `triage` e `library` têm rota estática própria (que vence a dinâmica no
 * ranking do react-router), mas `squads` não tem rota nenhuma: os itens de
 * `library/library-nav.ts` apontam `/canvas/squads*` e hoje caem no catch-all
 * (`Navigate to="/"`). Sem esta lista, `/canvas/squads` viraria uma sessão de id
 * "squads" e dispararia `GET /squad/sessions/squads`.
 */
export const RESERVED_CANVAS_SEGMENTS: ReadonlySet<string> = new Set([
  "triage",
  "library",
  "squads",
  // O Squad Studio (`/canvas/studio/*`, desde 2026-09-11) tem rota estática
  // própria, como `library`; está aqui pelo mesmo motivo que ela.
  "studio",
]);

/** O segmento é um id de sessão utilizável? Falso para vazio e reservados. */
export function isSessionId(segment: string | undefined): segment is string {
  return !!segment && !RESERVED_CANVAS_SEGMENTS.has(segment);
}
