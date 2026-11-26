/**
 * As URLs do Squad Studio — fonte única de segmento, aba e destino.
 *
 * O estúdio tem um SLOT de squad e uma ABA, e a URL diz os dois:
 *
 *   /canvas/studio/squads               a aba Squads: a lista dos autorados
 *   /canvas/studio/squads/:slug         a lista com o squad escolhido (a ficha dele)
 *   /canvas/studio/squads/:slug/:tab    workflow · agents · dossiers · methods · deliverable
 *   /canvas/studio/:tab                 as mesmas abas, sem squad (sem Workflows)
 *
 * Até 2026-09-11 o estúdio só existia como `/canvas/library/squads/:slug/edit`,
 * e as abas de biblioteca (Agentes, Dossiês, Métodos, Entregável) moravam
 * debaixo de um slug: a sidebar precisava criar um squad em branco para abrir
 * qualquer coisa. Squads é a lista e Workflows é o plano de um squad; sem
 * slug, o Workflows não existe. Spec: docs/superpowers/specs/2026-09-11-squad-studio-sem-squad-design.md.
 *
 * `/canvas/studio` existiu em 01/09 e saiu por duplicar componentes da
 * biblioteca. Não é o caso agora: o shell e as abas reutilizam os explorers;
 * o que volta é só a URL.
 */
export const STUDIO_ROOT = "/canvas/studio";

/** A aba do estúdio. `squads` é a lista, `workflows` o plano de um squad, e
    os outros são as seções da biblioteca, com os mesmos nomes de
    `library-nav.ts`. Na URL, com slug, a lista é o segmento ausente e o
    plano é `workflow` (ver `studioTabOfSegment`). */
export type StudioTab =
  | "client"
  | "squads"
  | "workflows"
  | "agents"
  | "dossiers"
  | "methods"
  | "deliverable";

const TABS: ReadonlySet<string> = new Set<StudioTab>([
  /* O contexto do cliente (spec 2026-10-19 §5.1): a primeira aba, com o nome
     do cliente escolhido; sem cliente ela existe apagada. */
  "client",
  "squads",
  "workflows",
  "agents",
  "dossiers",
  "methods",
  "deliverable",
]);

export const DEFAULT_STUDIO_TAB: StudioTab = "squads";

export function isStudioTab(segment: string | undefined): segment is StudioTab {
  return segment !== undefined && TABS.has(segment);
}

/** O segmento do Workflows debaixo do slug (26/09, usuário: singular). */
const WORKFLOW_SEGMENT = "workflow";

/**
 * A aba que a URL diz, ou `null` quando o segmento não é aba NAQUELE slot.
 *
 * Com squad: o segmento ausente é a lista, `workflow` é o plano, e `squads`/
 * `workflows` não existem (a lista não se repete no fim da URL). Sem squad:
 * o segmento é a própria aba, e o Workflows não existe.
 */
export function studioTabOfSegment(
  slug: string | undefined,
  segment: string | undefined,
): StudioTab | null {
  if (!slug) {
    if (segment === undefined) return DEFAULT_STUDIO_TAB;
    return isStudioTab(segment) && segment !== "workflows" ? segment : null;
  }
  if (segment === undefined) return "squads";
  if (segment === WORKFLOW_SEGMENT) return "workflows";
  return isStudioTab(segment) && segment !== "squads" && segment !== "workflows" ? segment : null;
}

/**
 * A URL de uma aba do estúdio, com ou sem squad.
 *
 * Squads é a LISTA (aba própria desde 11/09, à noite: o usuário separou a
 * lista do Workflows, que é o plano de UM squad). Sem slug, o Workflows não
 * existe e cai na lista. Com slug, a lista com o squad escolhido é
 * `/squads/:slug` (o seletor do header não perde o squad ao passar pela aba)
 * e o Workflows é `/squads/:slug/workflow` — até 26/09 era o contrário, com a
 * lista em `/squads/:slug/squads`.
 */
export function studioPath(slug: string | null, tab?: StudioTab): string {
  /* Sem aba: o destino natural de cada slot. Com squad é o Workflows dele;
     sem squad é a lista. */
  const aba = tab ?? (slug ? "workflows" : DEFAULT_STUDIO_TAB);
  if (!slug) return `${STUDIO_ROOT}/${aba === "workflows" ? "squads" : aba}`;
  const base = `${STUDIO_ROOT}/squads/${slug}`;
  if (aba === "squads") return base;
  return `${base}/${aba === "workflows" ? WORKFLOW_SEGMENT : aba}`;
}

/**
 * A porta do estúdio por quem entra: quem autora cai na lista (`studioPath(null)`);
 * quem só edita o contexto do cliente (o mjv-member, spec 2026-10-19 §5.7) cai na
 * aba do cliente, a única que tem ligada.
 */
export function studioHome({ canManage }: { canManage: boolean }): string {
  return canManage ? studioPath(null) : studioPath(null, "client");
}

/** As telas do Squad Studio: `/canvas/studio/*` e o editor de agente, que ainda mora sob
    a biblioteca (`/canvas/library/agents/:slug/edit`). É o mesmo conjunto que o
    `StudioGuard` fecha e que acende o item do menu. */
export function isStudioPathname(pathname: string): boolean {
  return (
    pathname === STUDIO_ROOT ||
    pathname.startsWith(`${STUDIO_ROOT}/`) ||
    /^\/canvas\/library\/agents\/[^/]+\/edit$/.test(pathname)
  );
}

/** A porta sem pergunta: cria um squad em branco e abre o Workflows dele. */
export const STUDIO_NEW_SQUAD_PATH = `${STUDIO_ROOT}/squads/new`;

/**
 * A URL antiga do compor (`/canvas/library/squads/:slug/edit?view=…`) no
 * vocabulário novo. `?view=deliverable` era a única vista que a query abria
 * de fora (o bloco 4 do plano); `?view=plan` e a ausência de query abrem o
 * Workflows, como sempre abriram.
 */
export function legacyComposePath(slug: string, view: string | null): string {
  return studioPath(slug, view === "deliverable" ? "deliverable" : "workflows");
}
