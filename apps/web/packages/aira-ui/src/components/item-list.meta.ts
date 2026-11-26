import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Item List",
  tags: ["list", "accordion", "audit", "members", "events", "jobs"],
  description:
    "Generic expandable list with composable slots (icon/title/meta/subtitle/children). Used for members, tenants, audit events, jobs, logs.",
  radix: "@radix-ui/react-accordion",
  pattern: "function",
  exports: ["ItemList", "ItemRow", "ItemRowDetail"],
  props: [
    {
      name: "type (ItemList)",
      type: '"single" | "multiple"',
      default: '"multiple"',
      description:
        "Quantos rows podem ficar abertos ao mesmo tempo. Default 'multiple' — útil em listas comparativas (audit, jobs).",
    },
    {
      name: "value (ItemRow)",
      type: "string",
      description: "Identificador único da entrada (Radix accordion value). Obrigatório.",
    },
    {
      name: "icon (ItemRow)",
      type: "ReactNode",
      description:
        "Ícone à esquerda do conteúdo, depois do chevron. Mantenha em cor neutra (text-muted-foreground) — cor entra em badges, não em ícones.",
    },
    {
      name: "title (ItemRow)",
      type: "ReactNode",
      description: "Linha 1, lado esquerdo — texto principal (ex: nome, actor, tenant).",
    },
    {
      name: "meta (ItemRow)",
      type: "ReactNode",
      description: "Linha 1, lado direito — metadado pequeno (ex: timestamp, badge). Opcional.",
    },
    {
      name: "subtitle (ItemRow)",
      type: "ReactNode",
      description:
        "Linha 2, fonte monoespaçada — detalhe técnico curto (ex: email, action · tenant).",
    },
    {
      name: "children (ItemRow)",
      type: "ReactNode",
      description:
        "Conteúdo do bloco expandido. Sem children, o row vira não-expansível (chevron some). Use <ItemRowDetail> para o pre-block padrão.",
    },
    {
      name: "triggerClassName (ItemRow)",
      type: "string",
      description: "Classes extras no trigger (linha clicável). Útil pra densidade alternativa.",
    },
  ],
  accessibility: [
    "Radix aplica role='region' nos panels expandidos e button + aria-expanded nos triggers.",
    "Setas ↑↓ navegam entre rows; Home/End vão para o primeiro/último.",
    "Enter/Space alterna o row focado; foco-visible-ring aplicado automaticamente.",
    "Subtitle e ItemRowDetail são apenas visuais — não dependa deles para informação crítica de A11y, use title.",
    "Ícone à esquerda é decorativo (aria-hidden via shrink-0 wrapper) — não substitua um label textual.",
  ],
  dos: [
    "Use para listas auditáveis: members, audit events, jobs falhando, logs.",
    "Mantenha title em 1 linha (truncate aplica automaticamente) — densidade é o ponto.",
    "Use subtitle (font-mono) para detalhe técnico curto: email, action·tenant, ID curto.",
    "Use <ItemRowDetail> no children para conteúdo expandido formatado (pre-block alinhado).",
    "Use type='multiple' (default) quando comparar entradas é comum.",
  ],
  donts: [
    "Não aninhe ItemList dentro de ItemList — UX vira labirinto.",
    "Não use ícone colorido — cor é responsabilidade de badges/chips no slot meta.",
    "Não coloque ações interativas (botão, link) dentro do trigger — o trigger inteiro já é clicável.",
    "Não use ItemList para nav primária — esse é Tabs ou NavigationMenu.",
    "Não use para listas com 1 row — Card simples comunica melhor.",
  ],
};

export default meta;
