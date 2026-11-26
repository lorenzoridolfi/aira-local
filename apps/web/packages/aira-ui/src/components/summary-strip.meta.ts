import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Summary Strip",
  tags: ["layout", "header", "status", "summary", "strip"],
  description:
    "Card horizontal opinion-light com slot leading opcional, título (font-medium), descrição opcional (muted, precedida de ·) e slot trailing à direita. Use pra cabeçalhos de status (plano + renovação + badge), banners de urgência e resumos de entidade.",
  pattern: "function",
  exports: ["SummaryStrip"],
  props: [
    {
      name: "leading",
      type: "ReactNode",
      description: "Slot leading opcional — ícone, logo ou avatar.",
    },
    {
      name: "title",
      type: "ReactNode",
      description: "Texto principal (font-medium foreground).",
    },
    {
      name: "description",
      type: "ReactNode",
      description: "Texto secundário opcional, renderizado em muted precedido de '·'.",
    },
    {
      name: "trailing",
      type: "ReactNode",
      description: "Slot trailing opcional — Badge, Button ou ícone de status.",
    },
    { name: "className", type: "string", description: "Override no container Card." },
  ],
  examples: [
    {
      tab: "Plano + status",
      code: `<SummaryStrip
  title="Plano Pro"
  description="Renova em 14 dias"
  trailing={<Badge variant="success">Ativo</Badge>}
/>`,
    },
    {
      tab: "Com leading",
      code: `<SummaryStrip
  leading={<AiraLogo variant="icon" className="size-5" />}
  title="Workspace Itaú"
  description="3 membros · 12 estudos"
  trailing={<Badge variant="info">Trial</Badge>}
/>`,
    },
    {
      tab: "Banner de urgência",
      code: `<SummaryStrip
  leading={<AlertTriangle className="size-4 text-warning" />}
  title="2 faturas em atraso"
  description="Cliente pode ser pausado em 7 dias"
  trailing={<Button size="xs">Resolver</Button>}
/>`,
    },
  ],
  accessibility: [
    "Display-only por default — sem role, sem tabIndex. Envolva em <Link> ou <button> com aria-label se precisar de navegação.",
    "Separador '·' é aria-hidden — assistive tech ignora; o muted-foreground basta como contexto visual.",
  ],
  dos: [
    "Use pra cabeçalhos de status compactos (plano + renovação + estado).",
    "Use pra banners de alerta com ação à direita.",
    "Mantenha title curto (≤30 chars) — ele tem prioridade visual.",
  ],
  donts: [
    "Não use pra item de lista clicável — use ItemCard/ListItem.",
    "Não empilhe múltiplos descriptions — passe ReactNode pra description e formate inline.",
    "Não force flex-col aqui — pra layouts verticais use Card direto.",
  ],
};

export default meta;
