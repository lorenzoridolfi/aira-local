import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Button",
  tags: ["cta", "primary", "secondary", "ghost", "destructive", "success"],
  description:
    "Botão padrão. 9 variants, 6 sizes, suporte a isLoading + disabled.",
  exports: ["Button", "buttonVariants"],
  props: [
    {
      name: "variant",
      type: '"default" | "secondary" | "outline" | "ghost" | "destructive" | "success" | "link" | "dashed" | "nav"',
      default: '"default"',
    },
    {
      name: "size",
      type: '"default" | "md" | "sm" | "xs" | "lg" | "icon" | "icon-xs"',
      default: '"default"',
      description: "md é alias canônico de default (40px)",
    },
    {
      name: "isLoading",
      type: "boolean",
      default: "false",
      description:
        "Reusa styles de disabled e adiciona spinner. aria-busy='true' anuncia ao SR.",
    },
    {
      name: "asChild",
      type: "boolean",
      default: "false",
      description:
        "Renderiza como Slot pra compor com Link, Tooltip etc.",
    },
  ],
  examples: [
    {
      tab: "default",
      code: `<Button>Save</Button>`,
    },
    {
      tab: "isLoading",
      code: `<Button isLoading>Saving…</Button>`,
    },
    {
      tab: "asChild",
      code: `<Button asChild><Link to="/dash">Open</Link></Button>`,
    },
  ],
  accessibility: [
    "isLoading aplica aria-busy='true' e disabled HTML attr — leitor anuncia 'busy', clique fica bloqueado.",
    "Spinner é decorativo (aria-hidden='true'); o texto sr-only 'Loading' garante anúncio audível.",
    "variant='link' não vira <a>; pra link real use asChild + <Link>.",
  ],
  dos: [
    "Use variant='default' (primary) só pra CTA principal da tela.",
    "Use variant='success' pra ação cujo trabalho JÁ está feito e o botão só reabre (ex.: 'Detalhado') — o verde é estado, não convite.",
    "Use isLoading em ações async — feedback visual imediato + bloqueio de double-click.",
    "Pra ícone-only, sempre passe aria-label.",
  ],
  donts: [
    "Não use 2+ buttons primary na mesma view — perde hierarquia.",
    "Não use variant='success' pra confirmar (Salvar, Concluir): confirmação é CTA e CTA é 'default'.",
    "Não troque cores via className quando uma variant existente já cobre o caso.",
    "Não combine isLoading + disabled manualmente — isLoading já força disabled.",
  ],
};

export default meta;
