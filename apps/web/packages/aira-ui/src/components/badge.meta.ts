import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Badge",
  tags: ["display", "status", "tag", "cva"],
  description:
    "Pill decorativo (sempre <span>, rounded-full obrigatório). 3 sizes (2xs/xs/sm) e 8 variants: neutral (default, outline) + semantic (secondary é a mãe; success/warning/info/error são variações alinhadas ao Alert) + custom com paleta Tailwind livre via prop tone. Variant primary FOI REMOVIDA — Badge é decorativo, primary belongs to Button.",
  cssClasses: [
    ".aira-badge",
    ".aira-badge-outline",
  ],
  radix: "@radix-ui/react-slot",
  pattern: "function",
  exports: ["Badge", "badgeVariants", "TONES"],
  props: [
    {
      name: "variant",
      type: '"default" | "secondary" | "outline" | "success" | "warning" | "info" | "error" | "custom"',
      default: '"default"',
      description:
        "Neutral: default (muted), outline (border). Semantic: secondary é a mãe (Indigo soft); success/warning/info/error herdam o mesmo pattern dos Alerts (border-{x}/20 bg-{x}/5 text-{x}; dark /30 /10). Custom: usa prop tone para paleta Tailwind livre.",
    },
    {
      name: "size",
      type: '"2xs" | "xs" | "sm"',
      default: '"xs"',
      description:
        "2xs (h-4, 10px) para status inline e contagens. xs (h-5, text-tiny) default — tag genérica. sm (h-6, text-caption) para destaque em card header.",
    },
    {
      name: "tone",
      type: "BadgeTone",
      description:
        'Aplicado SOMENTE quando variant="custom". Aceita qualquer paleta Tailwind: "slate"|"gray"|"zinc"|"neutral"|"stone"|"red"|"orange"|"amber"|"yellow"|"lime"|"green"|"emerald"|"teal"|"cyan"|"sky"|"blue"|"indigo"|"violet"|"purple"|"fuchsia"|"pink"|"rose". Aplica bg-{tone}-50 border-{tone}-200 text-{tone}-700 (light) e .../950/40 .../800/40 .../300 (dark).',
    },
    {
      name: "asChild",
      type: "boolean",
      default: "false",
      description: "Quando true, usa Radix Slot — herda props para o filho (útil para <a> com Badge).",
    },
  ],
  examples: [
    {
      tab: "Neutral",
      code: `<Badge>Default</Badge>\n<Badge variant="outline">Outline</Badge>`,
    },
    {
      tab: "Semantic",
      code: `{/* secondary é a base; success/warning/info/error herdam o pattern */}\n<Badge variant="secondary">Secondary</Badge>\n<Badge variant="success">Success</Badge>\n<Badge variant="warning">Warning</Badge>\n<Badge variant="info">Info</Badge>\n<Badge variant="error">Error</Badge>`,
    },
    {
      tab: "Custom tones",
      code: `<Badge variant="custom" tone="violet">Violet</Badge>\n<Badge variant="custom" tone="pink">Pink</Badge>\n<Badge variant="custom" tone="emerald">Emerald</Badge>\n<Badge variant="custom" tone="cyan">Cyan</Badge>`,
    },
    {
      tab: "Sizes",
      code: `<Badge size="2xs">2xs</Badge>\n<Badge size="xs">xs (default)</Badge>\n<Badge size="sm">sm</Badge>`,
    },
  ],
  accessibility: [
    "Renderiza <span> por padrão — sem semântica ARIA implícita; o badge é decorativo a menos que comunique status crítico.",
    "Quando o badge representa contagem ou status que muda dinamicamente (notificações, alertas), envolva em aria-live='polite' ou role='status'.",
    "Para badge 'clicável' (filtro, link), prefira Button variant='outline' size='sm' rounded-full — Badge é decorativo por design.",
    "Contraste auditado nas 9 variants em ambos os temas. Warning usa --warning-foreground (Amber-700) em light para legibilidade sobre bg amarelo claro.",
  ],
  dos: [
    "Use 'default' (muted) para tags sem hierarquia semântica — atributos demográficos, classificações, contagens.",
    "Use 'secondary' como a base semantic genérica (chip colorido sem hierarquia de ação).",
    "Use 'success', 'warning', 'info', 'error' apenas quando o significado é genuinamente semântico (status real, não decorativo).",
    "Use 'custom' + tone APENAS quando nenhuma variant semantic cobre o caso (ex: pílulas categóricas em uma taxonomia customizada).",
    "Use size='2xs' para badges inline em texto/labels; 'xs' para tags em listas; 'sm' em card headers ou destaques.",
    "Mantenha sempre rounded-full (default) — é o que diferencia visualmente Badge de pills retangulares.",
  ],
  donts: [
    "Não use Badge para chips interativos (copy/remove) — use o componente Chip, que renderiza <button> com action apropriada.",
    "Não tente reintroduzir variant='primary' — Badge é decorativo; ações primárias são responsabilidade do Button.",
    "Não override o radius (rounded-md, rounded-lg) — se precisa de outra forma, é outro componente.",
    "Não use 'success'/'warning'/'info'/'error' como decoração — eles devem comunicar significado real (senão use 'default').",
    "Não use variant='custom' como atalho para evitar criar uma semantic real — se a cor é parte do produto, mereça uma variant CVA.",
    "Não passe tone sem variant='custom' — a prop é ignorada e gera ruído de leitura.",
    "Não substitua TagInput (input com chips removíveis) por Badge — semântica e interação diferentes; veja TagInput e Chip.",
  ],
};

export default meta;
