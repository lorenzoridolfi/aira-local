import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Button Group",
    tags: ["form", "action", "group", "toolbar"],
    description: "Horizontally joined buttons that share borders for toolbar-style actions",
    cssClasses: [".aira-button-group"],
    pattern: "function",
    exports: ["ButtonGroup"],
    props: [
      { name: "className", type: "string", description: "Forwarded to wrapper <div role='group'>." },
      { name: "children", type: "ReactNode", description: "Series of <Button> elements; group strips inner borders/radius automatically." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<ButtonGroup>\n  <Button variant="outline">Left</Button>\n  <Button variant="outline">Center</Button>\n  <Button variant="outline">Right</Button>\n</ButtonGroup>`,
      },
    ],
    accessibility: [
      "Container neutro — não impõe role. Para grupo de ações relacionadas, adicione role='group' aria-label='Opções de view'.",
      "Cada Button mantém suas a11y individuais (focus, keyboard).",
      "Para toggle group (selecionável, mutually exclusive), use ToggleGroup em vez de ButtonGroup — semântica diferente.",
    ],
    dos: [
      "Use para ações relacionadas que aparecem juntas (Save/Cancel, Edit/Delete, Day/Week/Month).",
      "Mantenha mesma variant em todos os botões do grupo — outline + outline, default + default.",
      "Para indicar ação ativa em grupo de filtro, use ToggleGroup (com aria-pressed); ButtonGroup é estado neutro.",
    ],
    donts: [
      "Não misture variants no mesmo group (default + outline + ghost) — visualmente confuso.",
      "Não use ButtonGroup para 5+ botões em row — vire ToggleGroup ou Select.",
      "Não force gap entre botões — o ponto é parecerem unidos. Para separados, use flex gap-2.",
    ],
};

export default meta;
