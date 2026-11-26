import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Chip",
  tags: ["data-display", "interactive", "cva"],
  description:
    "Pill com ação opcional no sufixo. Diferente do Badge (decorativo, <span>), o Chip pode ser interativo: action='copy' transforma o chip inteiro em <button>; action='remove' adiciona um botão X interno; action='none' (default) renderiza <span>.",
  pattern: "function",
  exports: ["Chip", "chipVariants"],
  props: [
    {
      name: "variant",
      type: '"default" | "outline" | "muted"',
      default: '"default"',
      description:
        "Paleta visual. 'default' usa bg-secondary/10 (mesmo tom do Badge variant='chip'); 'outline' usa border-border + bg transparente; 'muted' usa bg-muted para estados desabilitados/lidos.",
    },
    {
      name: "size",
      type: '"xs" | "sm" | "md"',
      default: '"sm"',
      description:
        "xs=20px (text-tiny, --radius-button-xs=4px), sm=24px (text-caption, --radius-button-sm=6px, default), md=28px (text-small, --radius-button-md=8px). Radius proporcional ao size — diferencia visualmente do Badge (sempre rounded-full).",
    },
    {
      name: "action",
      type: '"none" | "copy" | "remove" | "custom"',
      default: '"none"',
      description:
        "none → <span> decorativo. copy → <button> inteiro, ícone Copy no final, hover dim. remove → <span> + botão X interno (apenas o X é clicável). custom → como remove, com o actionSlot no lugar do X.",
    },
    {
      name: "onAction",
      type: "() => void",
      description:
        "Disparado ao clicar no chip (copy) ou no X (remove). Ignorado quando action='none'.",
    },
    {
      name: "revealAction",
      type: "boolean",
      default: "false",
      description:
        "Só com action='remove': em repouso o chip abraça o texto; no hover do chip inteiro (ou no foco do teclado) ele acende e se expande para a direita revelando o X. Para listas em que remover é raro.",
    },
    {
      name: "actionSlot",
      type: "React.ReactNode",
      description:
        "Só com action='custom': o que ocupa o lugar do X, como o gatilho de um menu quando o item tem mais de uma ação. Monte com ChipActionButton (exportado do mesmo arquivo), que tem a medida do X e aceita ser asChild de um DropdownMenuTrigger; com revealAction, o menu aberto mantém a ação à vista."
    },
    {
      name: "actionLabel",
      type: "string",
      description:
        "Label SR-only do botão de ação. Default: 'Copiar' para copy, 'Remover' para remove.",
    },
    {
      name: "icon",
      type: "React.ReactNode",
      description:
        "Ícone leading renderizado antes do conteúdo. Útil para indicar status/tipo (ex: <Star className='size-3' />, <Circle className='text-success' />).",
    },
    {
      name: "copiedDuration",
      type: "number",
      default: "1500",
      description:
        "Duração (ms) do feedback 'copiado' no action='copy' — durante esse tempo o sufixo mostra Check em vez de Copy.",
    },
  ],
  examples: [
    {
      tab: "All actions",
      code: `{/* Read-only — tag de atributo, contagem */}\n<Chip>Carro (42%)</Chip>\n<Chip variant="outline">5–7 sessões por semana</Chip>\n\n{/* Copy — variável de template */}\n<Chip action="copy" onAction={() => navigator.clipboard.writeText('{{nome_admin}}')}>\n  {'{{nome_admin}}'}\n</Chip>\n\n{/* Remove — email/atributo removível */}\n<Chip action="remove" onAction={() => removeEmail(id)}>\n  email@mjv.com.br\n</Chip>`,
    },
    {
      tab: "Sizes",
      code: `<Chip size="xs">tiny</Chip>\n<Chip size="sm">small</Chip>\n<Chip size="md">medium</Chip>`,
    },
    {
      tab: "Leading icon",
      code: `import { Star, Circle, Sparkles } from "lucide-react";\n\n<Chip icon={<Sparkles />}>IA sugerido</Chip>\n<Chip icon={<Circle className="text-success" />}>online</Chip>\n<Chip variant="outline" icon={<Star />} action="copy"\n  onAction={() => navigator.clipboard.writeText('favorito')}>\n  favorito\n</Chip>`,
    },
    {
      tab: "Add to list",
      code: `{/* O "+" ao lado de chips é Button, NÃO Chip — é disparador externo.\n   Use a composição canônica via pattern TagList, ou compose manualmente: */}\n\nimport { Plus } from "lucide-react";\nimport { Button } from "@aira/ui/components/button";\n\n<div className="flex flex-wrap items-center gap-2">\n  <Chip action="remove" onAction={() => remove('1')}>Carro (42%)</Chip>\n  <Chip action="remove" onAction={() => remove('2')}>Trabalho (28%)</Chip>\n  <Chip action="remove" onAction={() => remove('3')}>Casa (12%)</Chip>\n  <Button variant="ghost" size="icon-2xs" aria-label="Adicionar atributo" onClick={openAdd}>\n    <Plus />\n  </Button>\n</div>\n\n{/* Ou diretamente — TagList encapsula essa composição: */}\nimport { TagList } from "@aira/ui/patterns/tag-list";\n\n<TagList items={items} onRemove={remove} onAdd={openAdd} />`,
    },
  ],
  accessibility: [
    "action='copy' renderiza <button type='button'> — anunciado como botão por screen readers. Label SR-only via aria-label (default 'Copiar').",
    "action='remove' deixa o texto como <span> mas o X é <button type='button'> com aria-label (default 'Remover'). Apenas o X é focável/clicável.",
    "action='none' renderiza <span> simples — não anunciado como interativo.",
    "focus-visible:ring-2 garante indicação clara de foco em ambos os temas.",
  ],
  dos: [
    "Use action='copy' para chips que reproduzem conteúdo no clipboard (variáveis, tokens, IDs).",
    "Use action='remove' dentro de TagInput, lista de convidados, ou qualquer multi-seleção dinâmica.",
    "Use action='none' para tags estáticas de leitura (estatísticas, badges com contagem).",
    "Mantenha o radius proporcional ao size (escala --radius-button-*) — é o que diferencia visualmente do Badge (rounded-full).",
    "Para adicionar novos chips a uma lista, coloque um Button size='icon-2xs' com ícone Plus ao lado — não tente caber 'add' no Chip.",
  ],
  donts: [
    "Não use Chip onde Badge basta (decorativo puro) — Badge é mais semântico e leve.",
    "Não combine action='copy' com onClick custom no chip — onAction já cobre o comportamento. Use onAction.",
    "Não esconda o botão X em action='remove' — ele é a única affordance de remoção.",
    "Não use Chip como link de navegação (rota). Para isso prefira Button variant='ghost' ou Badge asChild com <a>.",
  ],
};

export default meta;
