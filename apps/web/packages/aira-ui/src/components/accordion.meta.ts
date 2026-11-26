import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Accordion",
  tags: ["disclosure", "expand", "collapse", "panel", "card"],
  description:
    "Vertically stacked collapsible panels. v3.1.0: prop `size` (xs/sm/md/lg) no Root cascateia para Trigger e Content via context — content sempre 1 escala abaixo do trigger (regra de hierarquia). v3.0.0: variants 'card' / 'card-muted' no Item; spacing 'stacked' / 'loose' no Root; slots subtitle/actions no Trigger; default trigger 'ghost' (full-row hover).",
  radix: "@radix-ui/react-accordion",
  pattern: "function",
  exports: ["Accordion", "AccordionItem", "AccordionTrigger", "AccordionContent"],
  props: [
    {
      name: "type",
      type: '"single" | "multiple"',
      description: "single = só um aberto por vez; multiple = vários simultâneos.",
    },
    {
      name: "collapsible",
      type: "boolean",
      default: "false",
      description: "Em type='single', permite fechar o aberto. Ignorado em multiple.",
    },
    {
      name: "value / onValueChange",
      type: "string | string[]",
      description: "Controlled state (single = string, multiple = string[]).",
    },
    {
      name: "defaultValue",
      type: "string | string[]",
      description: "Uncontrolled initial open value(s).",
    },
    {
      name: "spacing (Accordion)",
      type: '"stacked" | "loose"',
      default: '"stacked"',
      description:
        "stacked = items partilham border-b (lista contínua). loose = items separados por gap-3 (ideal com variant='card').",
    },
    {
      name: "size (Accordion)",
      type: '"xs" | "sm" | "md" | "lg"',
      default: '"md"',
      description:
        "Cascateia via context para Trigger (text/chevron/padding) e Content (text 1 escala abaixo + padding-x espelhado). Use sm/xs em sidebars/drill-ins densos; lg em headers de página.",
    },
    {
      name: "variant (AccordionItem)",
      type: '"default" | "card" | "card-muted"',
      default: '"default"',
      description:
        "default = participa do stacked-list (border-b). card = rounded-lg border bg-card overflow-hidden. card-muted = idem com bg-muted/30 (zonas secundárias).",
    },
    {
      name: "chevronPosition (Trigger)",
      type: '"left" | "right"',
      default: '"right"',
      description:
        "right = label esq + chevron dir (rotação 180°, padrão stacked-list). left = chevron antes do label, rotação 90° (padrão Linear/Notion).",
    },
    {
      name: "variant (Trigger)",
      type: '"ghost" | "text"',
      default: '"ghost"',
      description:
        "v3.0.0 inverteu o default. ghost = full-row hover com bg-accent/10. text = hover:underline (legado).",
    },
    {
      name: "subtitle (Trigger)",
      type: "ReactNode",
      description:
        "Segunda linha sob o título — renderiza com flex-col items-start gap-1, mantém o chevron alinhado ao topo.",
    },
    {
      name: "actions (Trigger)",
      type: "ReactNode",
      description:
        "Slot DEPOIS do trigger (fora do <button>, evita HTML inválido de button aninhado). Use para edit/delete/menu inline no header.",
    },
  ],
  examples: [
    {
      tab: "Stacked (default)",
      code: `<Accordion type="multiple">\n  <AccordionItem value="a">\n    <AccordionTrigger>Section A</AccordionTrigger>\n    <AccordionContent>...</AccordionContent>\n  </AccordionItem>\n  <AccordionItem value="b">\n    <AccordionTrigger>Section B</AccordionTrigger>\n    <AccordionContent>...</AccordionContent>\n  </AccordionItem>\n</Accordion>`,
    },
    {
      tab: "Card mode",
      code: `<Accordion type="multiple" spacing="loose">\n  <AccordionItem value="a" variant="card">\n    <AccordionTrigger subtitle="2 attachments">Project A</AccordionTrigger>\n    <AccordionContent>...</AccordionContent>\n  </AccordionItem>\n  <AccordionItem value="b" variant="card-muted">\n    <AccordionTrigger>Project B</AccordionTrigger>\n    <AccordionContent>...</AccordionContent>\n  </AccordionItem>\n</Accordion>`,
    },
    {
      tab: "With actions",
      code: `import { Button } from "@aira/ui/components/button";\nimport { Pencil, Trash } from "lucide-react";\n\n<AccordionItem value="profile" variant="card">\n  <AccordionTrigger\n    subtitle="Last updated 2 days ago"\n    actions={\n      <>\n        <Button variant="ghost" size="icon-xs"><Pencil /></Button>\n        <Button variant="ghost" size="icon-xs"><Trash /></Button>\n      </>\n    }\n  >\n    Profile\n  </AccordionTrigger>\n  <AccordionContent>...</AccordionContent>\n</AccordionItem>`,
    },
    {
      tab: "Chevron-left (Notion-style)",
      code: `<AccordionTrigger chevronPosition="left">Frequently asked</AccordionTrigger>`,
    },
    {
      tab: "Sizes",
      code: `{/* Defina no Root — content e checkbox interno cascateiam automaticamente. */}\n<Accordion type="multiple" size="sm" spacing="loose">\n  <AccordionItem value="a" variant="card">\n    <AccordionTrigger>Compact panel</AccordionTrigger>\n    <AccordionContent>Texto aqui herda text-xs (1 escala abaixo).</AccordionContent>\n  </AccordionItem>\n</Accordion>`,
    },
  ],
  accessibility: [
    "Radix aplica role='region' nos panels e button + aria-expanded nos triggers.",
    "Setas ↑↓ navegam entre triggers; Home/End vão para primeiro/último.",
    "Enter/Space ativa o trigger; foco-visible-ring aplicado automaticamente.",
    "AccordionContent recebe aria-labelledby apontando para o trigger correspondente.",
    "Slot actions fica FORA do <button> do trigger — evita HTML inválido (button aninhado) e permite focar buttons internos pela ordem de tab.",
  ],
  dos: [
    "Use variant='card' + spacing='loose' para painéis independentes (configurações, projetos, perfis).",
    "Use spacing='stacked' (default) para FAQ, listas compridas e menus densos.",
    "Use size sm/xs em sidebars, drill-ins e painéis densos; size md (default) em conteúdo principal; size lg em headers de página.",
    "Confie na cascade: defina size apenas no <Accordion> raiz — Trigger, Content, e composições (CheckboxAccordion) herdam.",
    "Use subtitle para metadados curtos (data, contagem, status) — não para descrições longas.",
    "Use actions para edit/delete/menu — não para o disclosure primário (o próprio trigger já faz isso).",
    "Use type='single' + collapsible quando o usuário pode preferir 'tudo fechado'.",
    "Use type='multiple' quando comparar conteúdo entre seções é comum.",
  ],
  donts: [
    "Não aninhe Accordion dentro de Accordion — Radix funciona, mas UX vira labirinto.",
    "Não use variant='card' com spacing='stacked' — visualmente confuso (borda de card colada com border-b).",
    "Não force text-size maior que o trigger no AccordionContent — viola a regra de hierarquia (conteúdo nunca pode ser maior que o accordion fechado).",
    "Não passe size diretamente em AccordionTrigger se o Root já define — só use override local em casos pontuais (mistura de densidades).",
    "Não use Accordion para esconder ações primárias da tela — usuário não vai abrir.",
    "Não controle open via onClick em filho — use value/onValueChange para state real.",
    "Não use para nav primária — esse é Tabs ou NavigationMenu.",
    "Não passe <Button> dentro do conteúdo do AccordionTrigger — vira button aninhado. Use o slot actions.",
  ],
};

export default meta;
