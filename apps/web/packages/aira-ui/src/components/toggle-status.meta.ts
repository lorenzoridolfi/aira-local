import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "ToggleStatus",
  tags: ["form", "toggle", "boolean", "status", "button"],
  description:
    "Botão de status binário com dot semântico. Unifica os 2 padrões que viviam dispersos no app: PlansServicesPanel (ativo/inativo) e TenantStatusActions (ativo/pausado). Controle de cor via activeTone/inactiveTone (success/warning/muted). Outline + dot leading + label — usado para alternar status de entidade onde o efeito é imediato e o label comunica o estado atual.",
  pattern: "function",
  exports: ["ToggleStatus", "toggleStatusToneClasses"],
  props: [
    {
      name: "active",
      type: "boolean",
      description:
        "Estado atual. true → cor success + dot success + label 'ativo' (ou activeLabel). false → cor muted-foreground + dot muted + label 'inativo'.",
    },
    {
      name: "onToggle",
      type: "(next: boolean) => void",
      description: "Callback chamado a cada click com o próximo estado.",
    },
    {
      name: "activeLabel",
      type: "string",
      default: '"ativo"',
      description: "Texto exibido quando active=true. Em pt-BR por padrão.",
    },
    {
      name: "inactiveLabel",
      type: "string",
      default: '"inativo"',
      description: "Texto exibido quando active=false. Em pt-BR por padrão.",
    },
    {
      name: "activeAriaLabel",
      type: "string",
      description:
        "aria-label quando active=true. Descreve a AÇÃO (ex: 'Desativar plano P'), não o estado.",
    },
    {
      name: "inactiveAriaLabel",
      type: "string",
      description:
        "aria-label quando active=false. Descreve a AÇÃO (ex: 'Ativar plano P').",
    },
    {
      name: "activeTone",
      type: '"success" | "warning" | "muted"',
      default: '"success"',
      description:
        "Tom de cor quando active=true. success=verde (token --success), warning=âmbar (token --warning), muted=cinza (token --muted-foreground).",
    },
    {
      name: "inactiveTone",
      type: '"success" | "warning" | "muted"',
      default: '"muted"',
      description:
        "Tom de cor quando active=false. Default 'muted' (caso 'ativo/inativo'). Use 'warning' para o padrão 'ativo/pausado' (TenantStatusActions).",
    },
    {
      name: "size",
      type: '"2xs" | "xs" | "sm" | "md" | "lg" | "default"',
      default: '"xs"',
      description:
        "Tamanho do Button subjacente. Default 'xs' (28px) — alinhado ao uso em listas (PlansServicesPanel, TenantStatusActions). Aceita qualquer size válido do Button.",
    },
    {
      name: "disabled",
      type: "boolean",
      default: "false",
      description:
        "Desabilita interação. Mantém a cor do estado atual mas aplica dim padrão do Button.",
    },
  ],
  examples: [
    {
      tab: "Controlled",
      code: `const [active, setActive] = useState(true);\n\n<ToggleStatus\n  active={active}\n  onToggle={setActive}\n  activeAriaLabel="Desativar plano P"\n  inactiveAriaLabel="Ativar plano P"\n/>`,
    },
    {
      tab: "Custom labels",
      code: `<ToggleStatus\n  active={enabled}\n  onToggle={setEnabled}\n  activeLabel="habilitado"\n  inactiveLabel="desabilitado"\n  activeAriaLabel="Desabilitar integração Slack"\n  inactiveAriaLabel="Habilitar integração Slack"\n/>`,
    },
    {
      tab: "Active / paused",
      code: `<ToggleStatus\n  active={!isPaused}\n  onToggle={(next) => next ? handleResume() : handlePause()}\n  inactiveTone="warning"\n  activeLabel="Cliente ativo"\n  inactiveLabel="Conta pausada"\n  activeAriaLabel="Pausar cliente"\n  inactiveAriaLabel="Reativar cliente"\n/>`,
    },
    {
      tab: "In list",
      code: `{plans.map((plan) => (\n  <div key={plan.id} className="flex items-center justify-between">\n    <span>{plan.title}</span>\n    <ToggleStatus\n      active={plan.active}\n      onToggle={(next) => updatePlan(plan.id, { active: next })}\n      activeAriaLabel={\`Desativar \${plan.title}\`}\n      inactiveAriaLabel={\`Ativar \${plan.title}\`}\n    />\n  </div>\n))}`,
    },
  ],
  cssClasses: ["[data-slot='toggle-status']"],
  accessibility: [
    "aria-pressed={active} comunica o estado binário para screen readers — anunciado como 'pressed/not pressed'.",
    "aria-label é diferente entre estados: descreve a AÇÃO (Ativar/Desativar) em vez do estado, porque o label visível já comunica o estado.",
    "Dot leading tem aria-hidden — é decorativo; a cor não é a única affordance (label textual carrega a semântica).",
    "Foco visível herdado do Button (focus-visible:ring-[3px] + border-ring).",
  ],
  dos: [
    "Use para alternar status de entidade onde o efeito é imediato (plano ativo, integração habilitada).",
    "Mantenha o label curto e em letra minúscula ('ativo'/'inativo'), seguindo a convenção AIRA de sentence case.",
    "Forneça aria-labels distintos por estado, descrevendo a AÇÃO ('Desativar plano P') — não o estado atual.",
    "Use size='xs' (default) em listas densas; só suba pra 'sm' ou 'md' em toolbars ou settings de alto destaque.",
    "Use a cor success como token (não emerald-* hardcoded) para respeitar o tema.",
  ],
  donts: [
    "Não use ToggleStatus para preferência on/off em form de configuração — use Switch.",
    "Não use para ação genérica binária (Bold/Italic em editor) — use Toggle.",
    "Não troque o dot por ícone — o dot é a affordance visual canônica do padrão de status.",
    "Não use cor diferente de success/muted no estado ativo — quebra a leitura semântica do componente.",
    "Não confunda aria-label (ação) com texto visível (estado) — eles intencionalmente divergem.",
  ],
};

export default meta;
