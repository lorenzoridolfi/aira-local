import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Checkbox Accordion",
  tags: ["form", "accordion", "checkbox", "collapsible", "nested"],
  description:
    "Accordion com checkbox no header — pattern para grupos opcionais selecionáveis. v3.1.0: herda `size` do Accordion base — checkbox, padding-x do wrapper e indent do content cascateiam juntos. v3.0.0: composto sobre Accordion, herda variants 'card'/'card-muted' e spacing 'stacked'/'loose'.",
  pattern: "function",
  exports: ["CheckboxAccordion", "CheckboxAccordionItem"],
  props: [
    {
      name: "items",
      type: "CheckboxAccordionItem[]",
      description:
        "Array de { id, label, fields: string[] } — fields aparece como CSV no panel expandido.",
    },
    {
      name: "checkedIds",
      type: "string[]",
      description: "IDs dos itens com checkbox marcado (controlled).",
    },
    {
      name: "onCheckedChange",
      type: "(id: string, checked: boolean) => void",
      description: "Callback ao toggle do checkbox.",
    },
    {
      name: "defaultValue",
      type: "string[]",
      description: "IDs dos accordion items abertos por padrão.",
    },
    {
      name: "variant",
      type: '"default" | "card" | "card-muted"',
      default: '"default"',
      description:
        "Herdado do AccordionItem. Use 'card' para grupos isolados de permissões/preferências.",
    },
    {
      name: "spacing",
      type: '"stacked" | "loose"',
      default: '"stacked"',
      description: "Herdado do Accordion raiz.",
    },
    {
      name: "size",
      type: '"xs" | "sm" | "md" | "lg"',
      default: '"md"',
      description:
        "Cascateia para Accordion + ajusta checkbox-size, padding-x do wrapper e indent do content. Use sm/xs em drill-ins densos (settings, sidebars).",
    },
    {
      name: "triggerClassName",
      type: "string",
      description: "Override de classes do AccordionTrigger interno.",
    },
  ],
  examples: [
    {
      tab: "Default",
      code: `<CheckboxAccordion\n  items={[\n    { id: "a", label: "Permissões avançadas", fields: ["read", "write", "admin"] },\n    { id: "b", label: "Notificações", fields: ["weekly", "alerts"] },\n  ]}\n  checkedIds={["a"]}\n  onCheckedChange={(id, checked) => /* handle */}\n/>`,
    },
    {
      tab: "Card variant",
      code: `<CheckboxAccordion\n  variant="card"\n  spacing="loose"\n  items={items}\n  checkedIds={checkedIds}\n  onCheckedChange={handle}\n/>`,
    },
  ],
  accessibility: [
    "Composição Accordion + Checkbox — clique no checkbox NÃO expande o accordion (stopPropagation no onClick).",
    "Setas ↑↓ navegam triggers; Enter expande; Space alterna o checkbox quando focado.",
    "Cada item tem role='region' + aria-expanded; checkbox tem aria-checked + aria-label dedicado.",
  ],
  dos: [
    "Use para permissões opcionais com detalhes expandíveis (RBAC, settings de privacidade).",
    "Mantenha label curto; conteúdo expandido pode ser longo (descrição + sub-options).",
    "Use variant='card' + spacing='loose' quando os grupos são visualmente independentes.",
    "Use defaultValue para abrir items pré-marcados.",
  ],
  donts: [
    "Não amarre checkbox a expansão — UX confusa, eventos separados é o padrão.",
    "Não aninhe CheckboxAccordion dentro de outro — cascade fica difícil de controlar.",
  ],
};

export default meta;
