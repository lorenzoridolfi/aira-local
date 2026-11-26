import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Typography",
    tags: ["text", "prose", "lead", "blockquote", "code", "muted", "display"],
    description: "Utility typography components — lead, blockquote, inline code, muted text",
    cssClasses: [".aira-lead", ".aira-blockquote", ".aira-inline-code", ".aira-muted"],
    pattern: "function",
    exports: ["Typography"],
    props: [
      { name: "variant", type: '"lead" | "muted" | "blockquote" | "inline-code"', description: "Tipo de texto utilitário; cada variant aplica classe .aira-* correspondente." },
      { name: "as", type: "ElementType", description: "Override do elemento HTML (default depende do variant: lead=p, blockquote=blockquote etc.)" },
      { name: "className", type: "string", description: "Forwarded para o elemento renderizado." },
    ],
    accessibility: [
      "blockquote variant renderiza <blockquote> — semântico para citações longas.",
      "inline-code renderiza <code> — leitor anuncia como 'código'.",
      "lead/muted são utilitários visuais sem semântica especial — use <p> (default).",
      "Para hierarquia de heading, use o componente Heading do DS, não Typography variant.",
    ],
    dos: [
      "Use 'lead' para a primeira frase/parágrafo de uma seção (introdução).",
      "Use 'muted' para texto secundário (helper, descrição, metadata).",
      "Use 'blockquote' para citação real, com <cite> dentro se aplicável.",
      "Use 'inline-code' apenas para snippets curtos (1-3 palavras); blocos maiores → CodeBlock.",
    ],
    donts: [
      "Não use Typography para substituir headings (h1-h4) — perde hierarquia semântica.",
      "Não anin Typography variant=blockquote dentro de outro blockquote.",
      "Não use 'inline-code' para destacar palavras-chave que não são código — confunde semântica.",
    ],
};

export default meta;
