import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "FilterToolbar",
  tags: ["pattern", "search", "filter", "toolbar"],
  description:
    "Toolbar composta de busca + slot de ações à direita. Encapsula o padrão recorrente em telas de listagem (members, clientes, plans): input de busca com ícone leading, botão limpar contextual e área de actions para filtros adicionais.",
  pattern: "function",
  exports: ["FilterToolbar"],
  props: [
    {
      name: "search",
      type: "string",
      description: "Valor atual do input de busca. Controlled.",
    },
    {
      name: "onSearchChange",
      type: "(v: string) => void",
      description: "Callback chamado a cada mudança do input.",
    },
    {
      name: "searchPlaceholder",
      type: "string",
      default: '"Buscar..."',
      description: "Placeholder do input de busca.",
    },
    {
      name: "actions",
      type: "React.ReactNode",
      description:
        "Slot para botões/controles à direita. Tipicamente Button outline com ícone (filtros, view toggle, sort).",
    },
    {
      name: "className",
      type: "string",
      description: "Classes extras passadas pro wrapper externo.",
    },
  ],
  examples: [
    {
      tab: "Básico",
      code: `const [search, setSearch] = useState("");\n\n<FilterToolbar\n  search={search}\n  onSearchChange={setSearch}\n  searchPlaceholder="Buscar membros..."\n/>`,
    },
    {
      tab: "Com actions",
      code: `<FilterToolbar\n  search={search}\n  onSearchChange={setSearch}\n  actions={\n    <>\n      <Button variant="outline" size="sm"><Filter /> Filtros</Button>\n      <Button size="sm">Convidar</Button>\n    </>\n  }\n/>`,
    },
  ],
  accessibility: [
    "Input nativo carrega aria-label implícito via placeholder; quando necessário passe aria-label explícito via prop.",
    "Botão 'Limpar' aparece apenas com busca ativa — afordância contextual; quando renderiza, é focável e anunciado normalmente.",
    "Slot de actions deve receber elementos com aria-label próprio se forem icon-only.",
  ],
  dos: [
    "Use em headers de listagem para padronizar a UX de busca/filtragem em todas as telas.",
    "Coloque actions secundárias (filtro, sort, export) no slot 'actions' — primárias (CTA) ficam fora do toolbar.",
    "Mantenha o placeholder específico ('Buscar membros...', 'Buscar planos...') para guiar o usuário.",
  ],
  donts: [
    "Não duplique inputs de busca — se há FilterToolbar na tela, ele é a única busca.",
    "Não coloque CTA principal ('Convidar', 'Criar') no slot actions — esse deve estar no header da page.",
    "Não force className override em search/Input — se precisar customizar, use FilterToolbar como composição parcial.",
  ],
};

export default meta;
