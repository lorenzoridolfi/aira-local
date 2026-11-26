import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Typography",
  tags: ["typography", "text", "body", "prose"],
  description:
    "Primitivos de texto body — Paragraph, Lead, Blockquote, InlineCode, List e Muted. Complementam o Heading com tipografia inline padronizada e tokens AIRA aplicados.",
  pattern: "function",
  exports: ["Paragraph", "Lead", "Blockquote", "InlineCode", "List", "Muted"],
  props: [
    {
      name: "className",
      type: "string",
      description:
        "Todos os componentes aceitam className. As props nativas do elemento HTML correspondente também são passadas (p, blockquote, code, ul/ol).",
    },
    {
      name: "List.ordered",
      type: "boolean",
      default: "false",
      description:
        "Quando true, List renderiza <ol> com list-decimal. Default é <ul> com list-disc.",
    },
  ],
  examples: [
    {
      tab: "Body copy",
      code: `<Lead>Introdução em fonte maior pra abrir um bloco.</Lead>\n<Paragraph>Texto corrido principal com leading relaxado.</Paragraph>\n<Muted>Texto auxiliar com menor ênfase visual.</Muted>`,
    },
    {
      tab: "Inline + listas",
      code: `<Paragraph>\n  Use <InlineCode>npm</InlineCode> ou <InlineCode>pnpm</InlineCode>:\n</Paragraph>\n<List>\n  <li>Item A</li>\n  <li>Item B</li>\n</List>`,
    },
    {
      tab: "Quote",
      code: `<Blockquote>\n  "Design is how it works." — Steve Jobs\n</Blockquote>`,
    },
  ],
  accessibility: [
    "Cada primitivo renderiza o elemento HTML semântico correto (p, blockquote, code, ul/ol) — leitores de tela anunciam o tipo apropriado.",
    "Blockquote preserva semântica de citação — combine com <cite> ou aria-label para indicar autoria.",
    "List.ordered=true renderiza <ol> — escolha conforme a semântica (sequência vs grupo).",
  ],
  dos: [
    "Use Paragraph para texto corrido — herda leading-relaxed e spacing entre parágrafos automático.",
    "Use Lead para abrir uma section/page — sinaliza visualmente a hierarquia do bloco.",
    "Use InlineCode pra comandos, paths, valores literais inline — bg-muted destaca sem competir com o texto.",
  ],
  donts: [
    "Não use Paragraph para títulos — use Heading com a variant semântica correta (h1-h6).",
    "Não force fontFamily inline — primitivos já usam Inter por padrão (DM Sans é exclusivo de Heading).",
    "Não aninhe Blockquote dentro de Blockquote — semanticamente confuso e visualmente ruidoso.",
  ],
};

export default meta;
