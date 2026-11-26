import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Switcher",
  tags: ["navigation", "interactive", "compound", "cva"],
  description:
    "Pill interativo que abre menu pra trocar de contexto (tenant, workspace, idioma, role). Composto Radix-like: Switcher (root) + SwitcherTrigger (chip-styled button com icon, label e chevron animado) + SwitcherContent + SwitcherItem + SwitcherSeparator. Internamente compõe DropdownMenu do DS — herda toda acessibilidade Radix (teclado, foco, escape, click-outside).",
  radix: "@radix-ui/react-dropdown-menu",
  pattern: "compound",
  exports: [
    "Switcher",
    "SwitcherTrigger",
    "SwitcherContent",
    "SwitcherItem",
    "SwitcherSeparator",
    "switcherTriggerVariants",
  ],
  props: [
    {
      name: "SwitcherTrigger.variant",
      type: '"default" | "ghost"',
      default: '"default"',
      description:
        "default: border + bg-background + hover-accent. ghost: sem border, transparent, hover-accent. Use ghost quando o trigger fica sobre um background colorido (header/sidebar).",
    },
    {
      name: "SwitcherTrigger.size",
      type: '"xs" | "sm"',
      default: '"xs"',
      description:
        "xs=20px (h-5, text-tiny) — default, casa com Badge/Chip xs. sm=24px (h-6, text-caption) — quando precisa de mais respiro visual (ex: header principal).",
    },
    {
      name: "SwitcherTrigger.icon",
      type: "React.ReactNode",
      description:
        "Slot leading — tipicamente Avatar do contexto atual. Use size-3 (xs) ou size-3.5 (sm) pra acompanhar o chevron e manter ritmo visual dentro do pill compacto. Renderizado antes do label.",
    },
    {
      name: "SwitcherTrigger.label",
      type: "React.ReactNode",
      description: "Texto principal — o nome do contexto atual selecionado.",
    },
    {
      name: "SwitcherTrigger.hideChevron",
      type: "boolean",
      default: "false",
      description:
        "Esconde o chevron. Raro — use só quando o trigger não abre menu (ex: estado read-only).",
    },
    {
      name: "SwitcherContent.align",
      type: '"start" | "center" | "end"',
      default: '"center"',
      description: "Alinhamento do menu em relação ao trigger. Default center, herdado do DropdownMenu.",
    },
    {
      name: "SwitcherContent.size",
      type: '"default" | "xs" | "sm" | "md"',
      default: '"xs"',
      description:
        "Escala dos itens do menu. Default xs (28px row) — casa com SwitcherTrigger xs. Use sm/md em triggers maiores.",
    },
    {
      name: "SwitcherItem.icon",
      type: "React.ReactNode",
      description:
        "Slot leading — tipicamente Avatar do item. Use size-5 (item em SwitcherContent xs) ou size-6 (em content sm) — items têm mais respiro que o trigger.",
    },
    {
      name: "SwitcherItem.onSelect",
      type: "(event: Event) => void",
      description:
        "Callback ao selecionar o item (click ou Enter). Default fecha o menu — chame event.preventDefault() pra manter aberto.",
    },
  ],
  examples: [
    {
      tab: "Básico",
      code: `<Switcher>
  <SwitcherTrigger
    icon={<Avatar className="size-3"><AvatarFallback>I</AvatarFallback></Avatar>}
    label="Itaú"
  />
  <SwitcherContent>
    <SwitcherItem
      icon={<Avatar className="size-5"><AvatarFallback>B</AvatarFallback></Avatar>}
      onSelect={() => setTenant('bradesco')}
    >
      Bradesco
    </SwitcherItem>
    <SwitcherItem
      icon={<Avatar className="size-5"><AvatarFallback>V</AvatarFallback></Avatar>}
      onSelect={() => setTenant('vibra')}
    >
      Vibra
    </SwitcherItem>
  </SwitcherContent>
</Switcher>`,
    },
    {
      tab: "Com separator + ação especial",
      code: `import { LogOut } from "lucide-react";

<Switcher>
  <SwitcherTrigger icon={<Avatar>...</Avatar>} label="Itaú" />
  <SwitcherContent>
    <SwitcherItem icon={<Avatar>...</Avatar>} onSelect={...}>Bradesco</SwitcherItem>
    <SwitcherItem icon={<Avatar>...</Avatar>} onSelect={...}>Vibra</SwitcherItem>
    <SwitcherSeparator />
    <SwitcherItem icon={<LogOut className="size-4" />} onSelect={handleExit}>
      Sair do Admin
    </SwitcherItem>
  </SwitcherContent>
</Switcher>`,
    },
    {
      tab: "Variants e sizes",
      code: `{/* ghost — sobre fundo colorido (header, sidebar) */}
<Switcher>
  <SwitcherTrigger variant="ghost" label="PT-BR" />
  <SwitcherContent align="end">
    <SwitcherItem onSelect={...}>EN</SwitcherItem>
    <SwitcherItem onSelect={...}>ES</SwitcherItem>
  </SwitcherContent>
</Switcher>

{/* sm — header principal */}
<Switcher>
  <SwitcherTrigger size="sm" icon={<Avatar>...</Avatar>} label="Workspace A" />
  <SwitcherContent size="sm">
    <SwitcherItem onSelect={...}>Workspace B</SwitcherItem>
  </SwitcherContent>
</Switcher>`,
    },
  ],
  accessibility: [
    "Trigger é <button type='button'> — anunciado como botão; abre menu com Enter/Space.",
    "Menu herda toda navegação por teclado do Radix DropdownMenu: ↑/↓ entre itens, Esc fecha, Tab move foco pra fora.",
    "data-state=open dispara rotate-180 no chevron — affordance visual do estado aberto.",
    "focus-visible:ring-2 garante indicação clara de foco em ambos os temas.",
    "Quando label/items são puramente icônicos, sempre passar aria-label explícito no SwitcherTrigger.",
  ],
  dos: [
    "Use Switcher quando o usuário troca entre contextos peer (tenant, workspace, idioma) — não pra ações como 'Criar novo' (use Button).",
    "Mantenha o icon do trigger consistente com os icons dos items — geralmente Avatar do mesmo tamanho.",
    "Use SwitcherSeparator pra agrupar items 'troca de contexto' vs 'ação' (ex: 'Sair do admin' fica isolado embaixo).",
    "Sincronize size do Trigger com size do Content (xs/xs, sm/sm) pra manter proporções visuais.",
    "Em headers escuros/coloridos, prefira variant='ghost' pra não competir visualmente com a barra.",
  ],
  donts: [
    "Não use Switcher como Select de formulário — semântica diferente (Switcher é navegação, Select é dado).",
    "Não esconda o chevron (hideChevron) por estética — affordance de menu desaparece.",
    "Não monte um Switcher sem SwitcherTrigger ou sem SwitcherContent — o compound espera ambos.",
    "Não estilize o SwitcherTrigger sobrescrevendo radius — rounded-full é a assinatura visual do pattern.",
    "Não use o componente Badge nem Chip do DS como trigger de dropdown — agora existe o Switcher canônico.",
  ],
};

export default meta;
