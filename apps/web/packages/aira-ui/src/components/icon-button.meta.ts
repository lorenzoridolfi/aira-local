import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Icon Button",
  tags: ["button", "icon", "action", "toolbar", "header"],
  description:
    "Botão só com ícone, com aria-label e tooltip baked-in. Wrapper sobre Button (size icon-*) que força acessibilidade e padroniza a animação scale-110 no hover do ícone — mesma assinatura visual do sidebar.",
  pattern: "function",
  exports: ["IconButton"],
  props: [
    {
      name: "label",
      type: "string",
      description: "Texto acessível. Vira aria-label e (quando tooltip=true) o conteúdo do Tooltip — uma fonte da verdade.",
    },
    {
      name: "size",
      type: '"xs" | "sm" | "md"',
      description: "xs=28×28 (toolbar densa); sm=32×32 (default, igual SidebarMenuButton colapsado); md=40×40 (action principal).",
    },
    {
      name: "variant",
      type: '"ghost" | "secondary" | "outline"',
      description: "Subset do Button. ghost (default) pra inline em topbars/sidebars.",
    },
    {
      name: "isActive",
      type: "boolean",
      description: "Shortcut pra estado ativo — renderiza com variant=secondary e aria-pressed=true.",
    },
    {
      name: "tooltip",
      type: "boolean",
      description: "Envolve em Tooltip. Default true. Use false só quando o contexto já tiver tooltip externo.",
    },
    {
      name: "tooltipSide",
      type: '"top" | "right" | "bottom" | "left"',
      description: "Lado do Tooltip. Default top.",
    },
    {
      name: "animate",
      type: "boolean",
      description: "Aplica scale-110 no ícone ao hover. Default true. Desligue em contextos densos onde o movimento gera ruído.",
    },
    { name: "asChild", type: "boolean", description: "Passa props pro filho (útil pra <Link>)." },
  ],
  examples: [
    {
      tab: "ghost (default)",
      code: `<IconButton label="Configurações" onClick={onOpen}>
  <SlidersHorizontal />
</IconButton>`,
    },
    {
      tab: "isActive",
      code: `<IconButton
  label="Base de conhecimento"
  isActive={isPanelOpen}
  onClick={togglePanel}
>
  <Layers />
</IconButton>`,
    },
    {
      tab: "size + sem animação",
      code: `<IconButton label="Fechar" size="xs" animate={false} onClick={onClose}>
  <X />
</IconButton>`,
    },
  ],
  accessibility: [
    "label é obrigatório e vira aria-label — impossível esquecer acessibilidade.",
    "isActive aplica aria-pressed=true (estado toggle).",
    "Tooltip usa Radix por baixo — segue regras de focus visible e keyboard nav.",
    "disabled herda do Button (pointer-events: none + opacity reduzida).",
  ],
  dos: [
    "Use em topbars, headers de workspace, toolbars e qualquer ação compacta sem texto.",
    "Mantenha label curto (≤3 palavras) — é tooltip e SR ao mesmo tempo.",
    "Use isActive pra toggles (chat panel, knowledge base, etc.) — semântica correta com aria-pressed.",
  ],
  donts: [
    "Não use em sidebar — lá o componente certo é SidebarMenuButton (suporta label visível em modo expandido).",
    "Não esconda o tooltip pra economizar render — sem tooltip o usuário perde a affordance do ícone.",
    "Não passe variant=destructive aqui — pra ação destrutiva em modal use Button com texto.",
  ],
};

export default meta;
