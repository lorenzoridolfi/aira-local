import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Checkbox",
    tags: ["form", "boolean", "selection", "check"],
    description: "Accessible checkbox with indeterminate state support",
    cssClasses: [".aira-checkbox"],
    radix: "@radix-ui/react-checkbox",
    pattern: "function",
    exports: ["Checkbox"],
    props: [
      { name: "checked", type: 'boolean | "indeterminate"', description: "Controlled checked state" },
      { name: "onCheckedChange", type: "(checked: boolean) => void", description: "Change callback" },
      { name: "disabled", type: "boolean", default: "false", description: "Disables interaction" },
      { name: "size", type: '"sm" | "xs"', default: '"sm"', description: "Tamanho do square. xs = size-3 (densidade alta em listas/dropdowns)." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<div className="flex items-center gap-2">\n  <Checkbox id="terms" />\n  <label htmlFor="terms">Accept terms and conditions</label>\n</div>\n\n<Checkbox checked />\n<Checkbox checked="indeterminate" />\n<Checkbox disabled />`,
      },
    ],
    accessibility: [
      "Radix aplica role='checkbox' + aria-checked (true|false|mixed para indeterminate).",
      "Ativação por Space (não Enter); foco volta ao próximo elemento normalmente após Space.",
      "Sempre associe <label htmlFor> ao Checkbox id — placeholder/aria-label não substitui em form.",
      "Indeterminate é estado visual + semântico (aria-checked='mixed') — usado para seleção parcial em hierarquias.",
    ],
    dos: [
      "Use para múltipla seleção independente em forms ('aceitar termos', 'inscrever em newsletter').",
      "Use checked='indeterminate' em árvores/tabelas onde alguns filhos estão selecionados.",
      "Para escolha exclusiva (só 1 opção), use RadioGroup; Checkbox é múltipla por natureza.",
      "Combine com Form/Field do DS para validação consistente.",
    ],
    donts: [
      "Não use sem label — Checkbox sozinho é inacessível.",
      "Não use Checkbox para toggle de configuração com efeito imediato — Switch comunica isso melhor.",
      "Não force size custom com Tailwind arbitrário — use scale ou crie variant no CVA se realmente preciso.",
      "Não bloqueie clique fora do quadrado (label clicável também) — clique no label deve marcar/desmarcar.",
    ],
};

export default meta;
