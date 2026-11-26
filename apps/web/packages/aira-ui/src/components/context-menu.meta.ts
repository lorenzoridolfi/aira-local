import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Context Menu",
    tags: ["overlay", "menu", "right-click", "actions"],
    description: "Right-click context menu with submenus, checkbox, radio items, and shortcuts",
    radix: "@radix-ui/react-context-menu",
    pattern: "function",
    exports: ["ContextMenu", "ContextMenuTrigger", "ContextMenuContent", "ContextMenuItem", "ContextMenuCheckboxItem", "ContextMenuRadioItem", "ContextMenuLabel", "ContextMenuSeparator", "ContextMenuShortcut", "ContextMenuGroup", "ContextMenuPortal", "ContextMenuSub", "ContextMenuSubContent", "ContextMenuSubTrigger", "ContextMenuRadioGroup"],
    props: [
      { name: "modal", type: "boolean", default: "true", description: "Bloqueia interação fora; desligue se precisa permitir scroll do body." },
      { name: "onSelect (Item)", type: "(e: Event) => void", description: "Callback de seleção; e.preventDefault() impede o close automático." },
    ],
    accessibility: [
      "Radix aplica role='menu' + role='menuitem' + ARIA states automaticamente.",
      "Acionado via right-click no ContextMenuTrigger; também acessível via menu key (Shift+F10).",
      "Setas ↑↓ navegam; ↦ abre submenu; Enter/Space ativa.",
      "ESC fecha; clique fora fecha; foco volta ao trigger.",
    ],
    dos: [
      "Use para ações contextuais sobre items (lista, tabela) — copy, delete, edit.",
      "Limite a 5-7 items no menu raiz; submenus para opções menos usadas.",
      "Use ContextMenuShortcut quando o atalho global existe.",
    ],
    donts: [
      "Não use como menu primário do app — usuários não descobrem right-click sozinhos.",
      "Não substitua DropdownMenu (botão visível) por ContextMenu — ações precisam descoberta.",
      "Não anin submenus além de 2 níveis.",
    ],
};

export default meta;
