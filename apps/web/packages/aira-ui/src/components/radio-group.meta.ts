import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Radio Group",
    tags: ["form", "selection", "option", "choice"],
    description: "Radio button group for single selection from a set of options",
    cssClasses: [".aira-radio-group", ".aira-radio-group-item"],
    radix: "@radix-ui/react-radio-group",
    pattern: "function",
    exports: ["RadioGroup", "RadioGroupItem"],
    props: [
      { name: "value", type: "string", description: "Controlled selected value" },
      { name: "onValueChange", type: "(value: string) => void", description: "Selection change callback" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<RadioGroup defaultValue="option-one">\n  <div className="flex items-center gap-2">\n    <RadioGroupItem value="option-one" id="option-one" />\n    <label htmlFor="option-one">Option One</label>\n  </div>\n  <div className="flex items-center gap-2">\n    <RadioGroupItem value="option-two" id="option-two" />\n    <label htmlFor="option-two">Option Two</label>\n  </div>\n</RadioGroup>`,
      },
    ],
    accessibility: [
      "Radix aplica role='radiogroup' no container e role='radio' nos items.",
      "Setas ↑↓ ou ←→ navegam entre items; Tab move o foco para fora do grupo (não entre items).",
      "Apenas o item selecionado recebe tab-stop — convenção nativa de radio group.",
      "Sempre forneça label associada via htmlFor + id no RadioGroupItem.",
    ],
    dos: [
      "Use para escolha exclusiva entre 2-5 opções pré-definidas.",
      "Sempre defina defaultValue ou value para evitar estado 'nenhum' acidental.",
      "Para 6+ opções, considere Select — radio fica visualmente pesado.",
      "Coloque label à direita do radio (convenção LTR/RTL adaptável).",
    ],
    donts: [
      "Não use RadioGroup para múltipla escolha — use Checkbox.",
      "Não esconda items selecionado/não-selecionado por cor — sempre tenha indicador (dot, fill).",
      "Não permita estado 'nenhum selecionado' depois de seleção inicial — radio é exclusivo, não opcional.",
      "Não force layout horizontal sem motivo — vertical é mais legível e padrão.",
    ],
};

export default meta;
