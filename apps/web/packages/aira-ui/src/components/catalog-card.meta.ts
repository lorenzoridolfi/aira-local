import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Catalog Card",
  tags: ["layout", "container", "grid", "list"],
  description:
    "O card das grades de catálogo (templates, componentes, dossiês, modos de método): ícone da seção, nome, descrição de duas linhas e rodapé de contagens, num <button>. Vem com a grade (CatalogGrid), o fantasma de criar (CatalogCreateCard) e as contagens (CatalogCount). Difere do ItemCard (densidade de lista, role=button num div) e do Card (moldura livre, raio xl): aqui o raio é lg e a medida é a da grade.",
  pattern: "function",
  exports: ["CatalogGrid", "CatalogCard", "CatalogCreateCard", "CatalogCount", "CatalogCountSeparator"],
  props: [
    { name: "icon", type: "ReactNode", description: "O ícone da seção, 16px, à esquerda do nome." },
    { name: "name", type: "string", description: "O nome do item; é também o nome acessível do botão." },
    {
      name: "label",
      type: "string",
      description: "O nome acessível, quando diz mais que o nome (\"Mapa de impactos, em uso\").",
    },
    { name: "aside", type: "ReactNode", description: "À direita do nome: um Chip xs (\"em uso\")." },
    { name: "description", type: "ReactNode", description: "Até duas linhas (line-clamp-2), alinhada ao nome." },
    {
      name: "footer",
      type: "ReactNode",
      description:
        "Contagens em text-tiny: CatalogCount separadas por CatalogCountSeparator. Opcional: sem ele o card não tem rodapé nem altura mínima.",
    },
    {
      name: "onClick",
      type: "() => void",
      description:
        "Abre o item: o card inteiro é o botão. Opcional: sem ele o card é um bloco só de leitura, sem hover nem foco (a ficha do squad).",
    },
  ],
  examples: [
    {
      tab: "grid",
      code: `import { Blocks, LayoutTemplate } from "lucide-react";

<CatalogGrid className="p-6">
  <CatalogCreateCard onClick={criar}>Criar template</CatalogCreateCard>
  {templates.map((t) => (
    <CatalogCard
      key={t.path}
      icon={<LayoutTemplate />}
      name={t.nome}
      description={t.descricao}
      footer={<CatalogCount icon={Blocks} n={t.componentes} singular="componente" plural="componentes" />}
      onClick={() => abrir(t.path)}
    />
  ))}
</CatalogGrid>`,
    },
    {
      tab: "aside",
      code: `<CatalogCard
  icon={<LayoutTemplate />}
  name={t.nome}
  label={\`\${t.nome}, em uso\`}
  aside={<Chip variant="outline" size="xs">em uso</Chip>}
  description={t.descricao}
  footer={<ContagemDoTemplate path={t.path} corpus={corpus} />}
  onClick={() => abrir(t.path)}
/>`,
    },
  ],
  accessibility: [
    "O card é um <button type='button'> com aria-label = label ?? name: a descrição e as contagens não entram no nome acessível.",
    "CatalogCount põe a palavra (singular/plural) em sr-only: o leitor ouve \"12 componentes\", a tela mostra o ícone e o número.",
    "CatalogCountSeparator é aria-hidden.",
    "focus-visible:ring-2 no card inteiro.",
  ],
  dos: [
    "Use CatalogGrid para a grade (auto-fill, mínimo 240px) e some auto-rows-fr quando as linhas precisarem da mesma altura.",
    "Use CatalogCreateCard como primeiro card da grade quando criar for a ação da tela.",
    "Use o ícone da seção em `icon` (o mesmo da navegação) e o ícone do que é contado em cada CatalogCount.",
  ],
  donts: [
    "Não escreva a palavra da contagem no rodapé: o ícone diz o que é, e a palavra fica no sr-only do CatalogCount.",
    "Não use ItemCard para grade de catálogo nem CatalogCard para lista densa ou picker com seleção.",
  ],
};

export default meta;
