import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Field",
    tags: ["form", "label", "error", "description", "wrapper"],
    description: "Lightweight form field wrapper with label, description, and error slots — no react-hook-form dependency",
    pattern: "function",
    exports: ["Field", "FieldLabel", "FieldDescription", "FieldError"],
    props: [
      { name: "className (Field)", type: "string", description: "Wrapper <div>; default flex-col gap-1.5." },
      { name: "htmlFor (FieldLabel)", type: "string", description: "Associa label ao Input id (HTML nativo)." },
    ],
    accessibility: [
      "FieldLabel renderiza <label> nativo — clique no label foca o input associado.",
      "FieldError tem role='alert' (anunciado imediatamente quando aparece).",
      "Use aria-describedby='<field-id>-description' no Input para conectar FieldDescription.",
      "Para erro, use aria-invalid='true' + aria-describedby='<field-id>-error' no Input.",
    ],
    dos: [
      "Use para forms simples sem react-hook-form (login básico, settings).",
      "Para forms complexos com validação, use o componente Form (zod + RHF).",
      "Sempre forneça FieldLabel — placeholder não substitui.",
    ],
    donts: [
      "Não substitua FieldError por uma cor de borda só — leitor não recebe feedback.",
      "Não use Field DENTRO de FormField (Form) — duplica wrapper.",
    ],
};

export default meta;
