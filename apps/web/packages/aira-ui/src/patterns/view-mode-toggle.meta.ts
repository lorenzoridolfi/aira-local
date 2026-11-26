import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "View Mode Toggle",
    tags: ["layout", "grid", "list", "toggle", "list-view"],
    description: "Par de ícones grid/list em pill accent-tinted — padrão para listagens com dupla visualização",
    pattern: "function",
    exports: ["ViewModeToggle", "ViewMode"],
    props: [
      { name: "viewMode", type: '"grid" | "list"', description: "Estado atual (controlled)" },
      { name: "onViewModeChange", type: '(mode: "grid" | "list") => void', description: "Callback ao trocar" },
      { name: "className", type: "string", description: "Override no container" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `const [mode, setMode] = useState<"grid" | "list">("grid");\n\n<ViewModeToggle viewMode={mode} onViewModeChange={setMode} />`,
      },
    ],
    accessibility: [
      "Wrappa ToggleGroup type='single' — herda role='radiogroup' + role='radio' nos items.",
      "Cada modo (grid/list) tem aria-label próprio.",
      "Setas ←→ alternam; Enter/Space ativa.",
    ],
    dos: [
      "Use em listagens com dupla visualização (cards vs. table).",
      "Coloque no topo da listagem, próximo aos filtros.",
      "Persista a escolha em localStorage para preferência do usuário.",
    ],
    donts: [
      "Não use ViewModeToggle para >2 modos — vire SegmentedControl ou Tabs.",
      "Não troque a ordem (grid sempre antes de list) — convenção visual.",
    ],
};

export default meta;
