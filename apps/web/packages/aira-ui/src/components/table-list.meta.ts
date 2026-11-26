import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Table List",
  tags: ["table", "list", "accordion", "expandable", "members"],
  description:
    "Tabela com colunas + row accordion. Combina grade colunar do <Table> com expansão por linha (chevron + detail row). Use quando cada row é uma entidade auto-contida com drill-in (members, audit, plans).",
  pattern: "function",
  exports: ["TableList", "TableListRow"],
  props: [
    {
      name: "columnCount",
      type: "number",
      description:
        "Número de colunas do consumer (excluindo a coluna automática de chevron). Usado pra calcular o colSpan do detail row.",
    },
    {
      name: "defaultValue",
      type: "string | null",
      description:
        "Row inicialmente expandida (uncontrolled). Default null.",
    },
    {
      name: "value",
      type: "string | null",
      description:
        "Controlled — quando passado, ignora estado interno e usa este valor.",
    },
    {
      name: "onValueChange",
      type: "(value: string | null) => void",
      description: "Callback chamado a cada expansão/colapso de row.",
    },
    {
      name: "expandable",
      type: "boolean",
      description:
        "Quando false, a tabela inteira fica informativa: rows não expandem, coluna do chevron some, role/tabIndex/aria-expanded não são aplicados. Use pra read-only views. Default true.",
    },
    {
      name: "TableListRow.value",
      type: "string",
      description: "Identificador único da linha — controla expansão.",
    },
    {
      name: "TableListRow.detail",
      type: "React.ReactNode",
      description:
        "Conteúdo do bloco expandido. Renderizado em <tr> com colSpan total. Omita pra row não-expansível.",
    },
    {
      name: "TableListRow.disabled",
      type: "boolean",
      description:
        "Quando true, row não expande (toggle bloqueado, aria-disabled, cursor-not-allowed). Elementos interativos internos seguem funcionando — consumidor decide o que oferecer no estado terminal (ex: ação 'Reativar' pra row inativo).",
    },
  ],
  examples: [
    {
      tab: "Básico",
      code: `<TableList columnCount={2}>\n  <TableHeader>\n    <TableRow>\n      <TableHead /><TableHead>Name</TableHead><TableHead>Status</TableHead>\n    </TableRow>\n  </TableHeader>\n  <TableBody>\n    {rows.map((r) => (\n      <TableListRow key={r.id} value={r.id} detail={<DetailView row={r} />}>\n        <TableCell>{r.name}</TableCell>\n        <TableCell>{r.status}</TableCell>\n      </TableListRow>\n    ))}\n  </TableBody>\n</TableList>`,
    },
    {
      tab: "Controlled",
      code: `const [openId, setOpenId] = useState<string | null>(null);\n\n<TableList columnCount={3} value={openId} onValueChange={setOpenId}>\n  {/* ... */}\n</TableList>`,
    },
    {
      tab: "Disabled",
      code: `<TableListRow value={r.id} disabled detail={...}>\n  <TableCell>{r.name}</TableCell>\n  <TableCell>inativo</TableCell>\n</TableListRow>`,
    },
    {
      tab: "Informativa",
      code: `<TableList columnCount={2} expandable={false}>\n  {/* sem chevron, sem expand — apenas leitura */}\n</TableList>`,
    },
  ],
  accessibility: [
    "TableListRow tem role='button' + tabIndex={0} + aria-expanded — anunciado como botão expansível pelo SR.",
    "aria-controls aponta pro id do detail row quando há conteúdo expandido — leitor sabe qual região muda.",
    "Cliques em elementos interativos internos (button, link, input, [data-no-row-toggle]) NÃO disparam expansão — preserva interações filhas.",
    "Enter/Space na row focada disparam toggle; quando um child está focado, ele recebe o evento exclusivamente.",
  ],
  dos: [
    "Use quando cada row é uma entidade autossuficiente que admite drill-in (members, audit logs, plans).",
    "Forneça columnCount correto — usado pra colSpan do detail row; errado quebra o layout.",
    "Use controlled (value + onValueChange) quando precisar coordenar com URL/state externo; uncontrolled (defaultValue) basta pra interação puramente local.",
  ],
  donts: [
    "Não use TableList quando todas as rows precisam mostrar detail simultaneamente — só 1 row aberta por vez (single).",
    "Não esconda chevron — é a única affordance visual de que a row expande.",
    "Não coloque inputs interativos no detail sem garantir foco/SR — eles aparecem dinamicamente e podem confundir o screen reader sem aria-live.",
  ],
};

export default meta;
