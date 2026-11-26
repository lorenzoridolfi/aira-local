import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Tabs",
    tags: ["navigation", "cva", "panel"],
    description: "Tabbed navigation — 5 variants (tray/ghost/outline/underline/text), 3 sizes, auto-propagating context, mobile-friendly overflow=scroll. Default variant: ghost.",
    cssClasses: [".tab-aira", ".tabs-list-tray", ".tabs-trigger-tray", ".tabs-list-underline", ".tabs-trigger-underline", ".tabs-list-ghost", ".tabs-trigger-ghost", ".tabs-sm", ".tabs-md", ".tabs-xs"],
    radix: "@radix-ui/react-tabs",
    pattern: "function",
    exports: ["Tabs", "TabsContent", "TabsList", "TabsTrigger"],
    props: [
      { name: "variant", type: '"tray" | "ghost" | "outline" | "underline" | "text"', default: '"ghost"', description: "Visual style of tab list and triggers. v2.0.0: renomeado (default→tray, button→ghost, line→underline, ghost→text); outline é novo." },
      { name: "size", type: '"xs" | "sm" | "md"', default: '"md"', description: "Size applied to list and triggers. v2.0.0: 'lg' removido — usar 'md'." },
      { name: "shape", type: '"default" | "pill"', default: '"default"', description: "Shape of the tab list container (pill arredonda também os triggers de tray/ghost/outline)" },
      { name: "overflow", type: '"visible" | "scroll"', default: '"visible"', description: "When 'scroll', TabsList overflows horizontally with hidden scrollbar — for dense tab groups in tight viewports (mobile, narrow sidebars)" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `{/* ghost — default */}\n<Tabs defaultValue="t1">\n  <TabsList>\n    <TabsTrigger value="t1">Tab A</TabsTrigger>\n    <TabsTrigger value="t2">Tab B</TabsTrigger>\n  </TabsList>\n  <TabsContent value="t1">Content A</TabsContent>\n</Tabs>\n\n{/* tray — segmented control */}\n<Tabs defaultValue="t1">\n  <TabsList variant="tray">\n    <TabsTrigger value="t1">Tab A</TabsTrigger>\n    <TabsTrigger value="t2">Tab B</TabsTrigger>\n  </TabsList>\n</Tabs>\n\n{/* underline — page-level nav */}\n<Tabs defaultValue="t1">\n  <TabsList variant="underline">\n    <TabsTrigger value="t1">Tab A</TabsTrigger>\n    <TabsTrigger value="t2">Tab B</TabsTrigger>\n  </TabsList>\n</Tabs>\n\n{/* outline — ghost com border */}\n<Tabs defaultValue="t1">\n  <TabsList variant="outline">\n    <TabsTrigger value="t1">Tab A</TabsTrigger>\n    <TabsTrigger value="t2">Tab B</TabsTrigger>\n  </TabsList>\n</Tabs>\n\n{/* text — só texto, mini-nav */}\n<Tabs defaultValue="t1">\n  <TabsList variant="text">\n    <TabsTrigger value="t1">Tab A</TabsTrigger>\n    <TabsTrigger value="t2">Tab B</TabsTrigger>\n  </TabsList>\n</Tabs>`,
      },
      {
        tab: "Overflow scroll",
        code: `<Tabs defaultValue="t1">\n  <TabsList variant="underline" overflow="scroll">\n    <TabsTrigger value="t1">Resumo</TabsTrigger>\n    <TabsTrigger value="t2">Parâmetros</TabsTrigger>\n    <TabsTrigger value="t3">Audiência</TabsTrigger>\n    <TabsTrigger value="t4">Roteiro</TabsTrigger>\n    <TabsTrigger value="t5">Logística</TabsTrigger>\n    <TabsTrigger value="t6">Análise</TabsTrigger>\n    <TabsTrigger value="t7">Relatório</TabsTrigger>\n  </TabsList>\n  <TabsContent value="t1">Conteúdo da aba ativa.</TabsContent>\n</Tabs>\n\n{/* Em <sm vira scroll horizontal silencioso (touch swipe + wheel). */}`,
      },
    ],
    accessibility: [
      "Radix aplica roles automáticos: tablist, tab (cada trigger), tabpanel (cada content).",
      "Setas ←→ navegam entre tabs; Home/End vão para primeira/última; Enter/Space ativam.",
      "Foco visível via focus-visible:ring-2 ring-ring — auditado em ambos os temas.",
      "Aba ativa marcada com aria-selected=true e data-state='active' (CSS hooks).",
      "TabsContent é montado apenas para a aba ativa por padrão; use forceMount se precisar manter estado oculto.",
    ],
    dos: [
      "Use variant='underline' para nav primária da página (visual editorial, espaçamento amplo).",
      "Use variant='tray' (segmented) em painéis densos com 2-4 abas onde o agrupamento visual ajuda.",
      "Use variant='ghost' (default) para tabs leves dentro de cards/forms.",
      "Use variant='text' para mini-nav com aparência de link (sidebars, breadcrumb-like).",
      "Em mobile com >4 abas, ative overflow='scroll' — evita quebra ou ellipsis.",
    ],
    donts: [
      "Não aninhe Tabs dentro de Tabs — quebra navegação por teclado e estado do Radix.",
      "Não use para navegação entre páginas; tabs são para conteúdo dentro da MESMA tela.",
      "Não force largura nos triggers (w-full, flex-1) em variant='underline' — quebra o ritmo da underline.",
      "Não esconda a aba ativa via overflow='scroll' sem scroll-into-view automático em mudanças programáticas.",
    ],
};

export default meta;
