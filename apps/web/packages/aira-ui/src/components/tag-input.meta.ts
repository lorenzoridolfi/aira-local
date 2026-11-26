import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Tag Input",
    tags: ["form", "tag", "chip", "pill", "multi-value", "input"],
    description: "Chip-style input — Enter commits, Backspace remove last, Paste split por separadores. Suporta validação por tag (Miro/Slack pattern).",
    pattern: "function",
    exports: ["TagInput"],
    props: [
      { name: "value", type: "string[]", description: "Array controlado de tags" },
      { name: "onChange", type: "(tags: string[]) => void", description: "Callback de mudança" },
      { name: "placeholder", type: "string", description: "Placeholder quando vazio" },
      { name: "validate", type: "(tag: string) => boolean", description: "Validador por tag — inválidas ganham styling de erro" },
      { name: "maxTags", type: "number", description: "Limite máximo (input some quando atingido)" },
      { name: "allowDuplicates", type: "boolean", default: "false", description: "Permitir duplicatas" },
      { name: "commitOnBlur", type: "boolean", default: "true", description: "Commitar draft no blur" },
      { name: "pasteSplit", type: "RegExp", default: "/[\\s,;]+/", description: "Regex de separadores (apenas em paste)" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<TagInput\n  value={tags}\n  onChange={setTags}\n  placeholder="Digite e pressione Enter"\n/>`,
      },
    ],
    accessibility: [
      "Cada tag é anunciada como 'tag, X, button — remove'; foco move por Tab.",
      "Backspace no input vazio remove última tag; Enter commita o draft.",
      "Tags inválidas (validate falhou) recebem aria-invalid e estilo de erro.",
      "Paste de texto com separadores cria múltiplas tags simultaneamente.",
    ],
    dos: [
      "Use para emails, hashtags, técnologias, qualquer lista de strings curtas.",
      "Combine com validate (regex de email, etc.) para feedback imediato.",
      "Defina maxTags em forms onde excesso causa problema.",
      "Use pasteSplit custom para separadores domain-specific (vírgula apenas, etc).",
    ],
    donts: [
      "Não use TagInput para texto livre longo — use Textarea.",
      "Não permita duplicatas sem motivo (allowDuplicates default=false é certo).",
      "Não esconda visualmente tag removida — feedback de remoção é importante.",
    ],
};

export default meta;
