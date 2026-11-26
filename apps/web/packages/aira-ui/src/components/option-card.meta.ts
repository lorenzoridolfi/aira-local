import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Option Card",
  tags: ["form", "selection", "radio", "card"],
  description:
    "Radio-card pra seleção em forms — pareia com OptionCardGroup. Usa Radix RadioGroup por baixo (keyboard nav + ARIA grátis).",
  pattern: "function",
  exports: [
    "OptionCard",
    "OptionCardGroup",
    "optionCardVariants",
    "optionCardGroupVariants",
  ],
  props: [
    {
      name: "value",
      type: "string",
      description: "OptionCard: valor único dentro do grupo. OptionCardGroup: valor controlado do select.",
    },
    {
      name: "onValueChange",
      type: "(value: string) => void",
      description: "OptionCardGroup: callback ao selecionar uma opção.",
    },
    { name: "title", type: "ReactNode", description: "Linha primária (OptionCard)." },
    { name: "subtitle", type: "ReactNode", description: "Descrição compacta opcional (OptionCard)." },
    {
      name: "meta",
      type: "ReactNode",
      description: "Linha extra (preço, duração) — tabular-nums recomendado (OptionCard).",
    },
    { name: "icon", type: "ReactNode", description: "Ícone à direita do título (OptionCard)." },
    {
      name: "cols",
      type: "1 | 2 | 3 | 4",
      description: "Colunas no grid (OptionCardGroup). Default = 2.",
    },
    {
      name: "gap",
      type: '"sm" | "md"',
      description: "Espaçamento entre cards. Default = sm (gap-2).",
    },
    {
      name: "disabled",
      type: "boolean",
      description: "Desabilita um OptionCard individual (passa pro Radix Item).",
    },
  ],
  examples: [
    {
      tab: "Básico",
      code: `<OptionCardGroup value={plan} onValueChange={setPlan} aria-label="Plano">
  <OptionCard value="p" title="P" subtitle="20 assentos · 100M tokens" meta="R$ 49/mês" />
  <OptionCard value="m" title="M" subtitle="50 assentos · 500M tokens" meta="R$ 149/mês" />
  <OptionCard value="g" title="G" subtitle="200 assentos · 2B tokens" meta="R$ 499/mês" />
</OptionCardGroup>`,
    },
    {
      tab: "Com ícone (trial)",
      code: `<OptionCard
  value="trial"
  title="Trial"
  subtitle="14 dias no plano P"
  icon={<CalendarClock className="size-4" />}
/>`,
    },
    {
      tab: "Layout 3 colunas",
      code: `<OptionCardGroup cols={3} gap="md" value={tier} onValueChange={setTier} aria-label="Tier">
  ...
</OptionCardGroup>`,
    },
  ],
  accessibility: [
    "Group renderiza `role=radiogroup` (Radix RadioGroup.Root). Sempre passe `aria-label` ou `aria-labelledby`.",
    "Cada OptionCard renderiza `<button role=radio>` (Radix RadioGroup.Item). Keyboard nav (arrows) entre opções é nativa.",
    "Estado selected vira `data-state=checked` — usado pelo styling (border-primary + bg-primary/5).",
    "Quando `disabled`, pointer-events: none + opacity 50% + Radix marca como aria-disabled.",
  ],
  dos: [
    "Use OptionCardGroup como `value`/`onValueChange` controlled — combina com qualquer state lib.",
    "Use ícone à direita pra distinguir opções especiais (ex: trial vs planos pagos).",
    "Use `meta` pra preço/duração — fica visualmente ancorado no canto inferior do card.",
    "Use `cols={3}` quando tiver 3-6 opções; `cols={4}` em telas grandes.",
  ],
  donts: [
    "Não use pra multi-select — radio é single-select. Pra múltipla escolha, combine Card + Checkbox.",
    "Não passe Avatar pelo `icon` — slot é decorativo (size-4 recomendado). Pra cards com pessoa, use ItemCard.",
    "Não force `selected` via className — use `value` do Group e deixe o Radix marcar via data-state.",
  ],
};

export default meta;
