import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Sidebar Accordion",
  tags: ["sidebar", "accordion", "disclosure", "compact", "navigation"],
  description:
    "Disclosure compacto otimizado para sidebars — tipografia text-tiny (10px), padding compacto, slots para ícone (lucide) + contagem + label. Composição sobre AccordionItem ghost.",
  pattern: "function",
  exports: ["SidebarAccordionItem"],
  props: [
    { name: "value", type: "string", description: "Valor único do item (identificador para Radix)." },
    { name: "icon", type: "LucideIcon", description: "Ícone leading (16px)." },
    { name: "label", type: "ReactNode", description: "Texto do item — trunca se passar de uma linha." },
    {
      name: "count",
      type: "number | string",
      description: "Contagem (badge numérico) renderizada antes do label, tabular-nums.",
    },
    { name: "onTriggerClick", type: "() => void", description: "Handler do clique no trigger (além do toggle padrão)." },
    {
      name: "tightContent",
      type: "boolean",
      default: "false",
      description: "Remove o pt-3/pb-3 default — use quando o conteúdo já tem padding próprio.",
    },
    { name: "contentClassName", type: "string", description: "Override de classes no AccordionContent." },
  ],
  examples: [
    {
      tab: "Default",
      code: `import { Accordion } from "@aira/ui/components/accordion";\nimport { SidebarAccordionItem } from "@aira/ui/patterns/sidebar-accordion";\nimport { FileText, Image } from "lucide-react";\n\n<Accordion type="multiple" defaultValue={["docs"]}>\n  <SidebarAccordionItem value="docs" icon={FileText} count={12} label="Documentos">\n    {/* lista de documentos */}\n  </SidebarAccordionItem>\n  <SidebarAccordionItem value="images" icon={Image} count={4} label="Imagens">\n    {/* grid de imagens */}\n  </SidebarAccordionItem>\n</Accordion>`,
    },
  ],
  accessibility: [
    "Herda toda a a11y do Accordion base (role='region', aria-expanded, navegação por seta).",
    "Ícone via prop (lucide) é decorativo — o label já carrega o significado.",
    "Contagem (count) usa tabular-nums para alinhamento vertical em listas de items irmãos.",
  ],
  dos: [
    "Use sempre dentro de <Accordion type='multiple'> raiz — agrupa items semanticamente.",
    "Use tightContent={true} quando o conteúdo já tem spacing próprio (lista de links, por exemplo).",
    "Passe ícones do lucide-react (não SVG inline) — o pattern os redimensiona para size-3.",
  ],
  donts: [
    "Não use SidebarAccordionItem fora de Accordion — Radix quebra.",
    "Não combine com AccordionItem variant='card' — este pattern é para sidebars densas, não cards.",
    "Não passe label longo sem trunca — o pattern aplica truncate, mas overflows ainda dão regressão visual.",
  ],
};

export default meta;
