import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Command Palette",
    tags: ["keyboard", "shortcut", "search", "navigation", "cmdk", "ctrl-k"],
    description: "Keyboard-activated command dialog (Ctrl+K) for app-wide search and navigation",
    pattern: "function",
    exports: ["CommandPalette", "useCommandPalette"],
    props: [
      { name: "open", type: "boolean", description: "Controlled open state" },
      { name: "onOpenChange", type: "(open: boolean) => void", description: "Open state change callback" },
      { name: "commands", type: "Command[]", description: "Array of available commands" },
      { name: "groupBy", type: "string | (cmd) => string", description: "Agrupa commands por categoria." },
      { name: "shortcut", type: "string", default: '"⌘K"', description: "Atalho global registrado." },
    ],
    accessibility: [
      "useCommandPalette() registra listener de keydown global (Ctrl/Cmd+K).",
      "CommandDialog interno tem role='dialog' aria-modal='true' + focus trap.",
      "Setas ↑↓ navegam entre commands, Enter executa, ESC fecha.",
      "Busca fuzzy via cmdk — leitor anuncia número de resultados.",
    ],
    dos: [
      "Use como entry-point único de navegação rápida (apps editor-style).",
      "Agrupe commands por categoria (Navigate, Actions, Settings).",
      "Cada command deve ter shortcut visível (CommandShortcut) quando aplicável.",
      "Combine com router para navegação SPA via commands.",
    ],
    donts: [
      "Não duplique commands em múltiplas categorias — confunde busca.",
      "Não use CommandPalette como menu primário substituindo nav visível — usuário precisa descobrir.",
      "Não force open=true por default — pal palette é on-demand.",
    ],
};

export default meta;
