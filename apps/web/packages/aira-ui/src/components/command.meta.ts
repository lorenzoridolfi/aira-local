import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Command",
    tags: ["search", "filter", "cmdk", "palette", "list"],
    description: "cmdk-powered command list with search input, groups, empty state, and shortcuts",
    pattern: "function",
    exports: ["Command", "CommandDialog", "CommandInput", "CommandList", "CommandEmpty", "CommandGroup", "CommandItem", "CommandShortcut", "CommandSeparator"],
    props: [
      { name: "value (CommandItem)", type: "string", description: "Valor de busca interno (usado para filtragem fuzzy)." },
      { name: "onSelect (CommandItem)", type: "(value: string) => void", description: "Callback quando item é selecionado." },
      { name: "heading (CommandGroup)", type: "string", description: "Título do grupo." },
      { name: "shouldFilter (Command)", type: "boolean", default: "true", description: "Desligar para filtrar manualmente." },
    ],
    accessibility: [
      "cmdk gerencia role='combobox' + role='listbox' + role='option' automaticamente.",
      "Setas ↑↓ navegam, Enter seleciona, ESC fecha (em CommandDialog).",
      "Filtragem por substring/fuzzy ocorre conforme digitação no CommandInput.",
      "CommandEmpty é REQUIRED para a11y — leitor anuncia ausência de resultados.",
    ],
    dos: [
      "Use Command standalone para search inline; CommandDialog para palette modal (⌘K).",
      "Use CommandGroup com heading semântico para agrupar resultados.",
      "CommandShortcut visualiza atalho — implemente o handler real separadamente.",
    ],
    donts: [
      "Não use Command para Select fixo (use Select); ele é otimizado para busca.",
      "Não esconda CommandInput — esse é o ponto do cmdk.",
      "Não force className quebrando layout interno do cmdk.",
    ],
};

export default meta;
