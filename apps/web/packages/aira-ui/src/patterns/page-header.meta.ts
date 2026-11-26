import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Page Header",
    tags: ["layout", "landmark", "title", "heading", "actions"],
    description: "Landmark de página com title (h3 font-dm-sans), subtitle opcional e slot de actions alinhado à direita",
    pattern: "function",
    exports: ["PageHeader"],
    props: [
      { name: "title", type: "string", description: "Título da página — renderizado como h1 com visual h3 (24px DM Sans semi-bold)" },
      { name: "subtitle", type: "ReactNode", description: "Texto secundário em muted-foreground/70 abaixo do título" },
      { name: "actions", type: "ReactNode", description: "Buttons ou grupo de actions alinhados à direita (flex flex-wrap gap-2)" },
      { name: "leading", type: "ReactNode", description: "Slot opcional antes do título (avatar, ícone, breadcrumb)" },
      { name: "className", type: "string", description: "Override no container (default: mb-8)" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<PageHeader\n  title="Settings"\n  subtitle="Manage your workspace and team"\n  actions={<Button>New member</Button>}\n/>\n\n<PageHeader title="Dashboard" />`,
      },
    ],
    accessibility: [
      "title renderiza <h1> — landmark de página obrigatório (apenas um h1 por rota).",
      "subtitle renderiza <p> com aria-describedby implícito ao h1.",
      "actions são naturalmente focáveis via Tab.",
    ],
    dos: [
      "Use no topo de cada rota como landmark de página.",
      "Mantenha title curto (≤6 palavras); use subtitle para contexto adicional.",
      "Coloque ações primárias da página em actions (max 2-3 buttons).",
    ],
    donts: [
      "Não use múltiplos PageHeader na mesma rota — só um h1 por página.",
      "Não use PageHeader em modais/sheets — esse é DialogHeader/SheetHeader.",
      "Não force className quebrando o layout flex (title left, actions right).",
    ],
};

export default meta;
