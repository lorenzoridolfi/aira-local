import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Card Item Toggle",
  tags: ["form", "toggle", "card", "selection"],
  description:
    "Row em formato card com título, descrição opcional, ícone opcional e Switch à direita. Quando disabled, o Switch é ocultado — o card vira informativo.",
  pattern: "function",
  exports: ["CardItemToggle", "cardItemToggleVariants"],
  props: [
    { name: "title", type: "ReactNode", description: "Título principal — sempre visível." },
    { name: "description", type: "ReactNode", description: "Texto descritivo opcional abaixo do título." },
    {
      name: "icon",
      type: "ReactNode",
      description: "Ícone leading antes do título (ex: <Bell />). Aceita qualquer ReactNode.",
    },
    { name: "checked", type: "boolean", description: "Estado controlado do toggle." },
    {
      name: "onCheckedChange",
      type: "(checked: boolean) => void",
      description: "Handler de mudança do toggle.",
    },
    {
      name: "size",
      type: '"xs" | "sm" | "md"',
      description: "xs = denso (listas longas); sm = default; md = hero em forms.",
    },
    {
      name: "disabled",
      type: "boolean",
      description:
        "Quando true, desabilita o card inteiro e oculta o Switch (vira informativo).",
    },
    {
      name: "action",
      type: "ReactNode",
      description:
        "Ação à esquerda do Switch, na mesma linha (ex.: Button ghost xs \"Editar diretrizes\"). Quem monta decide quando aparece; o clique nela não alterna o toggle.",
    },
  ],
  examples: [
    {
      tab: "Básico",
      code: `<CardItemToggle
  title="Receber notificações"
  description="Atualizações e alertas por email."
  icon={<Bell />}
  checked={enabled}
  onCheckedChange={setEnabled}
/>`,
    },
    {
      tab: "Grid de features",
      code: `<LayoutGrid cols={2} gap="sm">
  {TOOL_META.map(({ key, label, icon }) => (
    <CardItemToggle
      key={key}
      size="xs"
      title={label}
      icon={icon}
      checked={tools[key]}
      onCheckedChange={(next) => setTools({ ...tools, [key]: next })}
    />
  ))}
</LayoutGrid>`,
    },
    {
      tab: "Disabled (informativo)",
      code: `<CardItemToggle
  title="Feature bloqueada"
  description="Plano superior necessário."
  icon={<Lock />}
  checked={false}
  onCheckedChange={() => {}}
  disabled
/>`,
    },
  ],
  accessibility: [
    "Renderiza como <label htmlFor={switchId}> — click em qualquer área do card aciona o Switch.",
    "Switch interno recebe id auto-gerado (React.useId) se não passado via prop.",
    "Quando disabled: pointer-events:none + opacity 50 + Switch oculto (não há ação possível, então não há foco preso).",
  ],
  dos: [
    "Use em listas de configuração (notificações, features, permissões) onde cada linha é um toggle independente.",
    "Use `size=\"xs\"` em grids longos de features (4+ items lado a lado).",
    "Passe ícone leading pra reforçar identidade da feature (Bell, Shield, Lock, etc).",
    "Use `disabled` pra comunicar features bloqueadas por plano — o card permanece visível mas sem ação.",
  ],
  donts: [
    "Não use pra ações single-shot (botão) — é toggle, espera estado persistente.",
    "Não use Checkbox no slot icon — o componente já tem Switch. Pra cards com checkbox, use OptionCard ou ItemCard.",
    "Não force `description` quando o title já é claro — adiciona ruído sem ganho.",
  ],
};

export default meta;
