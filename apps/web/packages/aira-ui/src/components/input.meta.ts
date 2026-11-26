import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Input",
    tags: ["form", "text", "field"],
    description: "Text input with file variant, validation states, placeholder styling",
    cssClasses: [".aira-input"],
    pattern: "forwardRef",
    exports: ["Input"],
    props: [
      { name: "type", type: "string", default: '"text"', description: "HTML input type" },
      { name: "className", type: "string", description: "Additional CSS classes" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Input placeholder="Default input" />\n<Input type="email" placeholder="Email" />\n<Input disabled placeholder="Disabled" />\n<Input aria-invalid="true" placeholder="Invalid" />\n<Input type="file" />`,
      },
    ],
    accessibility: [
      "Input nativo — recebe foco via Tab; placeholder não substitui label, sempre associe via <Label htmlFor> ou aria-label.",
      "aria-invalid='true' aciona estilo destructivo (border + ring) — combine com aria-describedby apontando para a mensagem de erro.",
      "Disabled aplica opacity 0.5 e pointer-events:none; estado é anunciado por screen-reader via atributo nativo.",
      "Focus-ring de 3px (--ring) com offset; auditado em ambos os temas.",
    ],
    dos: [
      "Sempre associe <Label> ao Input via htmlFor + id (ou use Field para o pattern completo).",
      "Use aria-invalid + AlertDescription para erros de validação; não dependa só de cor.",
      "Para variantes com prefix/suffix (ícone, kbd, unidade), use InputGroup em vez de absolute-positioning.",
      "Em formulários, use react-hook-form + zod conforme stack do DS.",
    ],
    donts: [
      "Não use placeholder como label — desaparece no foco e tem contraste insuficiente para WCAG.",
      "Não force borda/altura via className inline (h-12, border-2) — quebra ritmo do form. Estenda via .aira-input se precisa de variante.",
      "Não desabilite via readonly + opacity manual — use disabled (semântica + a11y corretos).",
      "Não use type='number' para CPF/telefone — perde mascaramento; use type='text' + inputMode='numeric'.",
    ],
};

export default meta;
