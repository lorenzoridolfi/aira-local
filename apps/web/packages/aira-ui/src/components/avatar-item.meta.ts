import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Avatar Item",
  tags: ["item", "identity", "avatar", "label", "list", "menu"],
  description:
    "Variante de Item focada em identidade: avatar (slot leading) + título + subtítulo. Display-only — pareia com ItemCard (card interativo com checkbox) e ItemList/ItemRow (linhas expansíveis). Use AvatarItem em triggers de menu, headers de dropdown e listas de pessoas/tenants.",
  pattern: "function",
  exports: ["AvatarItem"],
  props: [
    {
      name: "leading",
      type: "ReactNode",
      description: "Slot leading — Avatar, MjvLogo, ícone. Consumer controla tamanho.",
    },
    { name: "title", type: "ReactNode", description: "Linha primária (nome, label)." },
    { name: "subtitle", type: "ReactNode", description: "Linha secundária opcional (email, role, tenant)." },
    {
      name: "size",
      type: '"sm" | "md"',
      description:
        "sm = trigger/menu (subtitle 10px); md = header de dropdown/identidade aberta (subtitle 12px). Default md.",
    },
    {
      name: "truncate",
      type: "boolean",
      description: "Aplica truncate + tooltip nativo (title=...) nos spans. Default true.",
    },
    { name: "className", type: "string", description: "Override no container." },
  ],
  examples: [
    {
      tab: "md (default)",
      code: `<AvatarItem
  leading={<Avatar className="h-8 w-8"><AvatarFallback>JL</AvatarFallback></Avatar>}
  title="João Lima"
  subtitle="joao.lima@aira.com"
/>`,
    },
    {
      tab: "sm (compact)",
      code: `<AvatarItem
  size="sm"
  leading={<Avatar className="h-7 w-7"><AvatarFallback>AS</AvatarFallback></Avatar>}
  title="Ana Souza"
  subtitle="customer-admin"
/>`,
    },
  ],
  accessibility: [
    "Display-only (sem role, sem tabIndex). Não envolva em <button> sem aria-label próprio.",
    "Quando truncate=true, o atributo title= nativo expõe o valor completo no hover do browser.",
    "Para tooltip estilizado, desligue truncate e passe um <Tooltip> do DS no consumer.",
  ],
  dos: [
    "Use em triggers de menu (UserMenu), headers de dropdown, listas de identidade densa.",
    "Mantenha title=string sempre que possível pra o tooltip nativo funcionar.",
    "Use size=sm em sidebars/menus, size=md em headers e contextos abertos.",
  ],
  donts: [
    "Não use quando precisar de seleção/hover/clique no item inteiro — use ItemCard.",
    "Não use pra rows expansíveis com detalhes — use ItemList/ItemRow + ItemRowDetail.",
    "Não force leading sem shrink-0; o componente já aplica internamente.",
    "Não passe ReactNode complexo em title se quiser tooltip — só string vira tooltip.",
  ],
};

export default meta;
