import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "TagList",
  tags: ["composition", "data-display", "interactive"],
  description:
    "Lista de Chips removíveis + botão '+' para adicionar. Composição canônica para multi-seleção dinâmica — não é um componente novo, é apenas Chip (action='remove') repetido + Button (size='icon-2xs' variant='ghost'). O '+' é Button por design: é um disparador externo (abre input/menu de adição), não cabe dentro do Chip.",
  pattern: "function",
  exports: ["TagList"],
  props: [
    {
      name: "items",
      type: "readonly TagListItem[]",
      description:
        "Array de { id, label }. id é usado como key e como argumento de onRemove.",
    },
    {
      name: "onRemove",
      type: "(id: string) => void",
      description:
        "Disparado ao clicar no X de um chip. Se omitido, os chips ficam read-only (action='none').",
    },
    {
      name: "onAdd",
      type: "() => void",
      description:
        "Disparado ao clicar no '+'. Se omitido, o botão '+' não é renderizado.",
    },
    {
      name: "size",
      type: '"xs" | "sm" | "md"',
      default: '"sm"',
      description: "Aplicado tanto aos Chips quanto ao Button. Mantém alinhamento vertical.",
    },
    {
      name: "variant",
      type: '"default" | "outline" | "muted"',
      default: '"default"',
      description: "Paleta dos Chips (não afeta o Button, que é sempre ghost).",
    },
    {
      name: "addLabel",
      type: "string",
      default: '"Adicionar"',
      description: "aria-label do botão '+'.",
    },
  ],
  examples: [
    {
      tab: "Editable list",
      code: `import { TagList } from "@aira/ui/patterns/tag-list";\n\nconst [items, setItems] = useState([\n  { id: "1", label: "Carro (42%)" },\n  { id: "2", label: "Trabalho (28%)" },\n  { id: "3", label: "Casa (12%)" },\n]);\n\n<TagList\n  items={items}\n  onRemove={(id) => setItems(items.filter(i => i.id !== id))}\n  onAdd={() => openAddDialog()}\n/>`,
    },
    {
      tab: "Read-only",
      code: `{/* Sem onRemove → chips action="none" */}\n<TagList\n  items={[\n    { id: "1", label: "Feminino" },\n    { id: "2", label: "Classe B2" },\n  ]}\n/>`,
    },
    {
      tab: "Sizes",
      code: `<TagList size="xs" items={...} onRemove={...} onAdd={...} />\n<TagList size="sm" items={...} onRemove={...} onAdd={...} />\n<TagList size="md" items={...} onRemove={...} onAdd={...} />`,
    },
  ],
  accessibility: [
    "Cada Chip removível tem botão X com aria-label='Remover' (override via prop no Chip se quiser nomear o item).",
    "O botão '+' tem aria-label='Adicionar' por default — sobrescreva via addLabel para contextualizar (ex: 'Adicionar atributo demográfico').",
    "TagList não rouba foco — após onAdd disparar, mova o foco programaticamente para o input/dialog que abriu.",
    "Use role='list' + role='listitem' externos se a semântica de lista for relevante para SR (TagList não impõe isso por default).",
  ],
  dos: [
    "Use TagList sempre que houver chips removíveis + adição de novos itens na mesma linha.",
    "Mantenha size consistente entre Chip e Button — TagList já faz isso, não overrida.",
    "Para read-only (só visualização), omita onRemove e onAdd — TagList vira uma fila de Chips action='none'.",
    "Coloque um dialog/popover/input controlado pelo onAdd para receber o novo valor.",
  ],
  donts: [
    "Não tente caber 'add' dentro do Chip — Chip é unidade atômica de tag, não tem botão de adicionar irmãos.",
    "Não estilize o '+' com a mesma paleta dos Chips (bg-secondary/10) — ele deve ficar visualmente discreto (ghost) para não competir.",
    "Não substitua Button por <button> custom no '+'. Use o Button do DS — ele já tem os tokens corretos.",
    "Não use TagList para coleções > 20 itens sem virtualização — flex-wrap fica pesado em listas longas.",
  ],
};

export default meta;
