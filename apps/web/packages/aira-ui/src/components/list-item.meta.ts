import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "List Item",
  tags: ["primitive", "composition", "list", "row"],
  description:
    "Primitivo de composição de linha de lista (leading + title + subtitle + trailing). Pure layout — o consumidor decide container externo (button, link, li, DropdownMenuItem, SidebarMenuButton) e gerencia estado (selected, hover, focus).",
  pattern: "function",
  exports: ["ListItem"],
  props: [
    {
      name: "leading",
      type: "React.ReactNode",
      description:
        "Conteúdo à esquerda — tipicamente Avatar, ícone Lucide ou wordmark. Renderiza com shrink-0.",
    },
    {
      name: "title",
      type: "React.ReactNode",
      description:
        "Linha 1 — texto principal (nome, label). Tipografia herdada do contexto, truncate aplicado.",
    },
    {
      name: "subtitle",
      type: "React.ReactNode",
      description:
        "Linha 2 — texto secundário opcional (email, status). text-xs muted-foreground.",
    },
    {
      name: "trailing",
      type: "React.ReactNode",
      description:
        "Conteúdo à direita — badge, ação inline, chevron, contador. Renderiza com shrink-0.",
    },
    {
      name: "className",
      type: "string",
      description: "Classes extras no wrapper externo (span por default).",
    },
  ],
  examples: [
    {
      tab: "Avatar + email",
      code: `<ListItem\n  leading={<Avatar><AvatarFallback>FS</AvatarFallback></Avatar>}\n  title="franklin silverio"\n  subtitle="franklin.s@mjv.com.br"\n  trailing={<ChevronRight />}\n/>`,
    },
    {
      tab: "Dentro de DropdownMenuItem",
      code: `<DropdownMenuItem>\n  <ListItem\n    leading={<Settings className="size-4" />}\n    title="Configurações"\n    trailing={<Badge>NEW</Badge>}\n  />\n</DropdownMenuItem>`,
    },
    {
      tab: "Como botão",
      code: `<button onClick={...} className="w-full text-left rounded-md p-2 hover:bg-accent/10">\n  <ListItem\n    leading={<Inbox className="size-4" />}\n    title="Inbox"\n    trailing={<Badge size="2xs">3</Badge>}\n  />\n</button>`,
    },
  ],
  accessibility: [
    "ListItem renderiza <span> — não impõe role; o container externo (button, li, DropdownMenuItem) carrega a semântica.",
    "title aceita ReactNode mas mantenha texto plano quando possível — facilita anúncio do screen reader.",
    "Quando leading for ícone-only, garanta que o título já carrega o significado textual (ícone não precisa de aria-label se redundante).",
  ],
  dos: [
    "Use como filho de DropdownMenuItem/CommandItem/SidebarMenuButton para padronizar visual de items.",
    "Use trailing pra ação inline (Badge de contador, chevron de drill-in) que não compete com o clique do container.",
    "Componha com Avatar do DS pra leading — herda os sizes padronizados (size-6/8/10).",
  ],
  donts: [
    "Não use ListItem como container clicável diretamente — ele é layout puro; sempre envolva em button/link/DropdownMenuItem.",
    "Não coloque botões interativos no trailing dentro de um container já clicável — gera clique aninhado confuso. Use ItemRow se precisa de actions complexas.",
  ],
};

export default meta;
