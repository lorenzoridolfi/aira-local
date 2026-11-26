import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Section Card",
  tags: ["data display", "container", "section"],
  description:
    "Wrapper de seção com título + ícone (Lucide). `default` agrupa charts e blocos de dados em dashboards (padding p-5); `stack` empilha blocos com moldura própria (CodeBlock, linhas) rentes à borda, com o cabeçalho separado por divisor.",
  pattern: "function",
  exports: ["SectionCard"],
  props: [
    { name: "title", type: "string", description: "Título da seção (renderiza como h3)." },
    {
      name: "variant",
      type: '"default" | "stack"',
      description:
        "`default`: padding uniforme, título respirando acima do conteúdo. `stack`: cabeçalho com divisor e miolo SEM padding, para empilhar blocos que já têm moldura.",
    },
    {
      name: "meta",
      type: "ReactNode",
      description: "Dado discreto ao lado do título — contagem, data, procedência.",
    },
    {
      name: "actions",
      type: "ReactNode",
      description: "Canto direito do cabeçalho: ações sobre o conjunto.",
    },
    {
      name: "bodyClassName",
      type: "string",
      description:
        "Classes do miolo. Só vale em `stack`, onde o miolo é um elemento próprio — no `default` o children segue filho direto do card.",
    },
    {
      name: "icon",
      type: "LucideIcon",
      description: "Componente de ícone Lucide (passe a referência, não JSX).",
    },
    {
      name: "className",
      type: "string",
      description: "Classes extras aplicadas ao container (merge com defaults).",
    },
    {
      name: "children",
      type: "ReactNode",
      description: "Conteúdo da seção — geralmente charts, tabelas ou blocos.",
    },
  ],
  examples: [
    {
      tab: "Com chart",
      code: `<SectionCard title="MRR" icon={TrendingUp}>
  <MrrChart data={data} />
</SectionCard>`,
    },
    {
      tab: "stack (pilha de blocos)",
      code: `<SectionCard
  variant="stack"
  icon={FolderOpen}
  title="setor-financeiro"
  meta="26 documentos"
>
  {docs.map((doc) => (
    <CodeBlock key={doc.id} frame="plain" collapsible defaultOpen={false} title={doc.name} />
  ))}
</SectionCard>`,
    },
    {
      tab: "Múltiplas seções (grid)",
      code: `<div className="grid grid-cols-3 gap-3">
  <SectionCard title="MRR" icon={TrendingUp}><MrrChart /></SectionCard>
  <SectionCard title="Custo IA" icon={BarChart3}><AiCostChart /></SectionCard>
  <SectionCard title="Infra" icon={Server}><InfraCostChart /></SectionCard>
</div>`,
    },
  ],
  accessibility: [
    "Title renderiza como <h3> — caller é responsável por garantir hierarquia heading correta na página (se outra seção já tem h1/h2, este vira nó filho coerente).",
    "Ícone usa text-muted-foreground por padrão — passa por contraste auditado em ambos os modes.",
    "Ícone é decorativo (passado como referência LucideIcon, não JSX) — render com aria-hidden implícito; texto do title carrega o significado.",
  ],
  dos: [
    "Use pra agrupar charts em dashboards admin (DimensionChart, MrrChart, etc).",
    "Escolha `stack` quando o conteúdo JÁ tem moldura (CodeBlock, linhas com divisor) — é o que evita caixa dentro de caixa.",
    "Use `meta` pra contagem (\"26 documentos\") em vez de escrever no `title` — ele fica em tom secundário e não disputa com o nome.",
    "Passe `icon` como referência do componente (`icon={TrendingUp}`), não como JSX (`icon={<TrendingUp />}`) — SectionCard renderiza com size-4 padrão.",
    "Use grid externo (`grid-cols-3 gap-3`) pra dispor múltiplos SectionCards lado a lado.",
  ],
  donts: [
    "Não force padding diferente do default sem motivo — quebra alinhamento visual entre seções na mesma página.",
    "Não ponha conteúdo solto (texto, chart) num `stack`: sem moldura própria ele encosta na borda. Conteúdo solto pede `default`.",
    "Não use pra conteúdo não-titulado — sem título, prefira `<Card>` direto ou `<div>`.",
    "Não aninhe SectionCard dentro de SectionCard — usa o mesmo radius/border, fica confuso.",
  ],
};

export default meta;
