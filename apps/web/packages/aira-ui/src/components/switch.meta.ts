import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Switch",
  tags: ["form", "toggle", "boolean", "checkbox"],
  description:
    "Toggle binário com role='switch' para preferências on/off de efeito imediato. Variantes de tamanho (xs/sm/md) alinhadas ao CardItemToggle e ao restante do DS — track e thumb seguem a relação 4×7 (xs: 16×28, sm: 20×36, md: 24×44).",
  radix: "@radix-ui/react-switch",
  pattern: "function",
  exports: ["Switch", "switchTrackVariants"],
  props: [
    {
      name: "size",
      type: '"xs" | "sm" | "md"',
      default: '"sm"',
      description:
        "Tamanho do par track+thumb. xs=16px (compacto em listas densas), sm=20px (default, paridade com Checkbox/Radio), md=24px (toolbars e settings). Math: border 2px de cada lado; thumb translate = inner width − thumb width.",
    },
    {
      name: "checked",
      type: "boolean",
      description:
        "Estado controlado. Combine com onCheckedChange. Para uncontrolled, use defaultChecked.",
    },
    {
      name: "defaultChecked",
      type: "boolean",
      default: "false",
      description: "Estado inicial em modo uncontrolled.",
    },
    {
      name: "onCheckedChange",
      type: "(checked: boolean) => void",
      description: "Callback disparado a cada troca de estado.",
    },
    {
      name: "disabled",
      type: "boolean",
      default: "false",
      description:
        "Desabilita interação. Estado visual fica VAZIO (sem fill no track e sem fill no thumb), apenas com bordas externas em border-input — comportamento espelhado em light e dark, válido tanto para checked quanto unchecked.",
    },
  ],
  examples: [
    {
      tab: "Sizes",
      code: `<Switch size="xs" defaultChecked />\n<Switch size="sm" defaultChecked />\n<Switch size="md" defaultChecked />`,
    },
    {
      tab: "Controlled",
      code: `const [enabled, setEnabled] = useState(false);\n\n<div className="flex items-center gap-2">\n  <Switch\n    id="notifications"\n    checked={enabled}\n    onCheckedChange={setEnabled}\n  />\n  <label htmlFor="notifications">Receber notificações</label>\n</div>`,
    },
    {
      tab: "Disabled",
      code: `<Switch disabled />\n<Switch disabled defaultChecked />`,
    },
  ],
  // Componente é tipado por data-slot (Radix), não por classes utilitárias.
  // Para targeting CSS use [data-slot='switch'] e [data-slot='switch-thumb'].
  cssClasses: ["[data-slot='switch']", "[data-slot='switch-thumb']"],
  accessibility: [
    "Radix aplica role='switch' + aria-checked; ativação por Space (Enter é exclusivo do Checkbox/Button).",
    "Sempre associe Label via htmlFor + id; Switch sem label é inacessível (axe falha em 'button-name').",
    "Estado anunciado por leitores de tela: 'switch, on' / 'switch, off'.",
    "Foco visível via focus-visible:ring-[3px] + focus-visible:border-ring — auditado em light e dark.",
  ],
  dos: [
    "Use para toggles de configuração com efeito imediato (notifications on/off, dark mode, autosave).",
    "Coloque o label à direita do Switch; estado 'on' fica à direita também (convenção iOS/Material).",
    "Se a ação tem custo (salvar pref no servidor), considere debounce ou prefira Form + Submit com Checkbox.",
    "Use size 'xs' apenas em listas densas (CardItemToggle); 'sm' é o default seguro.",
  ],
  donts: [
    "Não use Switch para escolha em form que precisa Submit — use Checkbox ou Radio.",
    "Não troque Switch por <input type='checkbox'> custom — perde a11y do Radix.",
    "Não escale o thumb manualmente (style transform) — quebra a animação interna do Radix.",
    "Não combine size diferente do label (ex: Switch size='xs' + label text-base) — visual fica desalinhado.",
  ],
};

export default meta;
