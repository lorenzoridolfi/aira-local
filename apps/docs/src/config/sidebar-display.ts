/**
 * Configuração de visibilidade da sidebar do catalog.
 *
 * REVERSÍVEL: para mostrar TODOS os componentes/patterns na sidebar
 * (incluindo os que ainda não têm `*.preview.tsx`), basta trocar
 * `HIDE_ENTRIES_WITHOUT_PREVIEW` para `false`.
 *
 * Esse filtro é puramente de exibição — os componentes continuam no
 * registry e suas páginas (`/docs/components/<id>`) seguem acessíveis
 * por URL direta. Só desaparecem do menu lateral.
 */
export const HIDE_ENTRIES_WITHOUT_PREVIEW = true;

/**
 * IDs de componentes/patterns cujo `*.preview.tsx` retorna apenas um
 * placeholder ("live preview pendente"). Esses são ocultados da sidebar
 * pelo mesmo filtro (`HIDE_ENTRIES_WITHOUT_PREVIEW`).
 *
 * REVERSÍVEL: remover entries deste Set ou setar o flag global para
 * `false`. Quando um `.preview.tsx` real for implementado, basta
 * remover o id correspondente daqui.
 */
export const PENDING_PREVIEW_IDS: ReadonlySet<string> = new Set([
  // components
  "carousel",
  "chart",
  "command",
  "context-menu",
  "drawer",
  "dropzone",
  "faceted-filter",
  "form",
  "input-otp",
  "list-item",
  "menubar",
  "navigation-menu",
  "resizable",
  "sidebar",
  "sonner",
  "table-list",
  // patterns
  "command-palette",
  "data-table",
]);
