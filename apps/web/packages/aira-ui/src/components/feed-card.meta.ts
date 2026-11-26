import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Feed Card",
  tags: ["data display", "list", "preview", "container"],
  description:
    "Card pra preview de listas de eventos com 'Ver tudo' implícito. Click no card todo abre a lista completa (drawer/dialog). Items são ReactNode — caller decide tone/typography.",
  pattern: "function",
  exports: ["FeedCard"],
  props: [
    { name: "title", type: "string", description: "Título do card." },
    {
      name: "subtitle",
      type: "ReactNode",
      description: "Slot à direita do título — geralmente count com tone (ex: <span className=destructive>3</span>).",
    },
    {
      name: "variant",
      type: '"stacked" | "inline"',
      description:
        'stacked (default): items com divider, padding maior — entradas de 2 linhas. inline: sem divider, padding menor — listas tipo "label .... value".',
    },
    {
      name: "info",
      type: "string",
      description: "Tooltip explicativo no ícone (i) ao lado do título.",
    },
    {
      name: "items",
      type: "ReactNode[]",
      description: "Array de itens. Cada item vira um <li>. Vazio renderiza o emptyLabel.",
    },
    {
      name: "emptyLabel",
      type: "string",
      description: 'Mensagem quando items=[]. Default "Sem itens".',
    },
    {
      name: "onSeeAll",
      type: "() => void",
      description: "Click no card todo (também Enter/Space). Use pra abrir drawer/dialog com a lista completa.",
    },
  ],
  examples: [
    {
      tab: "Stacked (default)",
      code: `<FeedCard
  title="Atividades recentes"
  items={data.map((e) => (
    <span>{e.actor} — {e.action}</span>
  ))}
  onSeeAll={() => setDrawerOpen("audit")}
/>`,
    },
    {
      tab: "Com count colorido",
      code: `<FeedCard
  title="Erros de sistema"
  subtitle={<span className="text-destructive">{count}</span>}
  items={jobs.map(...)}
  emptyLabel="Sem falhas"
  onSeeAll={openDrawer}
/>`,
    },
    {
      tab: "Inline (uma linha por item)",
      code: `<FeedCard
  variant="inline"
  title="Tenants ativos"
  items={tenants.map((t) => (
    <div className="flex justify-between">
      <span>{t.name}</span>
      <span className="tabular-nums">{t.mrr}</span>
    </div>
  ))}
  onSeeAll={openTenants}
/>`,
    },
  ],
  accessibility: [
    "Card todo é `role=button` + `tabIndex=0` — Enter/Space disparam onSeeAll. Ver tudo aparece no hover.",
    "Botão (i) do tooltip usa stopPropagation pra não acionar o card. Mantém aria-label `Sobre ${title}`.",
    "Items são <li> dentro de <ul> — semântica de lista preservada.",
  ],
  dos: [
    "Use pra preview de 3-5 itens com 'Ver tudo' levando à lista completa.",
    "Centralize labels do card (title + description) em um config compartilhado quando o mesmo card aparecer no preview e no modal.",
    "Use `subtitle` pra count colorido que comunica severidade (destructive em listas de erros, success em sucesso).",
    "Use `variant=\"inline\"` quando cada item couber numa linha (label + valor tabular).",
  ],
  donts: [
    "Não use pra listas que precisam de seleção/checkbox — use ItemList/ItemRow ou tabela.",
    "Não passe mais de 5-7 items — perde a função de preview. Encaminhe pro drawer.",
    "Não envolva o card todo em <a> ou <button> — já é interativo (role=button).",
  ],
};

export default meta;
