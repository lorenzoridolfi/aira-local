import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Input Group",
    tags: ["form", "input", "prefix", "suffix", "addon"],
    description: "Input with prefix and suffix addons for icons, labels, or action buttons",
    cssClasses: [".aira-input-group", ".aira-input-group-prefix", ".aira-input-group-suffix"],
    pattern: "function",
    exports: ["InputGroup", "InputGroupPrefix", "InputGroupSuffix"],
    props: [
      { name: "className", type: "string", description: "Forwarded to root <div>." },
      { name: "children", type: "ReactNode", description: "Use compound API: <InputGroupPrefix> + <Input> + <InputGroupSuffix>." },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<InputGroup prefix={<SearchIcon />}>\n  <Input placeholder="Search..." />\n</InputGroup>\n\n<InputGroup suffix=".com">\n  <Input placeholder="yoursite" />\n</InputGroup>`,
      },
    ],
    accessibility: [
      "Container envolve Input nativo — Input mantém todas as a11y nativas (Label associada, focus-ring).",
      "focus-within:ring-2 ring-ring/50 mostra foco no grupo inteiro quando o Input recebe foco — feedback claro.",
      "Prefix/Suffix decorativos (ícone, '.com') não precisam aria; se contiverem ação (botão dentro), aplicam suas próprias a11y.",
    ],
    dos: [
      "Use prefix para ícone de search, calendário, ou identificador de domínio fixo (https://).",
      "Use suffix para unidade ('.com', 'kg', '%') ou botão de ação (Clear, Submit inline).",
      "Quando suffix é interativo (clear button), use Button size='icon-xs' variant='ghost' dentro.",
      "InputGroup pode envolver Combobox/Select trigger também (pesquisa com filtro).",
    ],
    donts: [
      "Não force prefix/suffix de tamanho diferente do Input (h-9) — quebra alinhamento vertical.",
      "Não use múltiplos prefixes/suffixes empilhados — visualmente confuso, quebra layout.",
      "Não substitua Label por prefix textual — Label semântica é separada do prefix visual.",
      "Não estile prefix com bg colorido — quebra o flat design do DS.",
    ],
};

export default meta;
