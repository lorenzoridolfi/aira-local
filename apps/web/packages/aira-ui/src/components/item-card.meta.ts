import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Item Card",
  tags: ["layout", "container", "selection", "list"],
  description:
    "Card representando um item de coleção (persona, user, plan, template). Pareia com ItemList/ItemRow — mesmo conceito em layout de card.",
  pattern: "function",
  exports: ["ItemCard", "itemCardVariants"],
  props: [
    {
      name: "variant",
      type: '"default" | "compact" | "solid"',
      description:
        "default = bordered + checkbox opcional; compact = button-like denso, sem border; solid = bg-card opaco, sem checkbox.",
    },
    {
      name: "media",
      type: "ReactNode",
      description: "Slot leading — Avatar, Icon ou thumbnail. Consumer controla tamanho.",
    },
    { name: "title", type: "ReactNode", description: "Linha primária." },
    { name: "subtitle", type: "ReactNode", description: "Linha secundária opcional." },
    { name: "meta", type: "ReactNode", description: "Linha extra menor opcional." },
    {
      name: "selected",
      type: "boolean",
      description: "Estado visual de seleção. Aplica tinte primary.",
    },
    {
      name: "onCheckedChange",
      type: "(checked: boolean) => void",
      description: "Quando provido (somente variant=default), renderiza Checkbox top-right.",
    },
    { name: "onClick", type: "() => void", description: "Click no card todo." },
    { name: "draggable", type: "boolean", description: "Ativa cursor-grab + onDragStart pass-through." },
    { name: "disabled", type: "boolean", description: "Desabilita interação." },
  ],
  examples: [
    {
      tab: "default",
      code: `<ItemCard
  media={<Avatar className="size-8"><AvatarFallback>JL</AvatarFallback></Avatar>}
  title="João Lima"
  subtitle="Designer"
  meta="42 · Classe B"
  selected={isSelected}
  onCheckedChange={setSelected}
  onClick={() => handleClick(user.id)}
/>`,
    },
    {
      tab: "compact",
      code: `<ItemCard
  variant="compact"
  media={<Avatar className="size-6"><AvatarFallback>JL</AvatarFallback></Avatar>}
  title="João Lima"
  subtitle="Designer · SP"
  selected={activeId === user.id}
  onClick={() => setActive(user.id)}
/>`,
    },
    {
      tab: "solid",
      code: `<ItemCard
  variant="solid"
  media={<Avatar className="size-8"><AvatarFallback>JL</AvatarFallback></Avatar>}
  title="João Lima"
  subtitle="Designer"
/>`,
    },
  ],
  accessibility: [
    "Renderiza como `<div role=\"button\" tabIndex={0}>` — Enter/Space disparam onClick. Mantém aria-pressed quando `selected`.",
    "Checkbox interno usa stopPropagation no click pra não acionar o onClick do card.",
    "Quando `disabled`, aria-disabled + tabIndex=-1 + pointer-events: none.",
    "Consumer deve passar `aria-label` quando o `title` for visual-only (ex: ícone sem texto).",
  ],
  dos: [
    "Use ItemCard em grids/flex layouts de coleção. Use ItemRow pra listas longas densas (table-like).",
    "Passe Avatar/ícone via `media` — consumer escolhe o tamanho.",
    "Use variant=\"compact\" em sidebars verticais com muitos itens.",
    "Use variant=\"solid\" pra grids read-only sem ação de seleção.",
  ],
  donts: [
    "Não envolva ItemCard em <button> ou <a> — já é interativo (role=button).",
    "Não passe Checkbox no slot media — use a prop `onCheckedChange` (renderiza internamente).",
    "Não use variant=\"compact\" com Checkbox — checkbox só renderiza em default.",
  ],
};

export default meta;
