import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Form",
    tags: ["form", "validation", "react-hook-form", "label", "error"],
    description: "react-hook-form integration with accessible field, label, control, description, and error primitives",
    radix: "@radix-ui/react-label, @radix-ui/react-slot",
    pattern: "mixed",
    exports: ["Form", "FormField", "FormItem", "FormLabel", "FormControl", "FormDescription", "FormMessage", "useFormField"],
    props: [
      { name: "control (FormField)", type: "Control<TFieldValues>", description: "react-hook-form control object." },
      { name: "name (FormField)", type: "FieldPath<TFieldValues>", description: "Nome do campo no form." },
      { name: "render (FormField)", type: "(field) => ReactNode", description: "Render-prop com field/fieldState/formState." },
    ],
    accessibility: [
      "FormLabel htmlFor + FormControl id linkam automaticamente (via context useFormField).",
      "FormDescription tem id que é referenciado em aria-describedby do Control.",
      "FormMessage tem id em aria-describedby; aparece com aria-invalid=true no Control quando há erro.",
      "Toda a estrutura ARIA é setup por useFormField — não precisa fazer manual.",
    ],
    dos: [
      "Use para forms com validação (zod schema + zodResolver) — stack canônico Aira.",
      "Use FormField + render-prop para integração; evite manipular form state fora desse fluxo.",
      "FormMessage substitui FieldError — usa o erro do RHF automaticamente.",
    ],
    donts: [
      "Não combine Form com Field — escolha um (Form para complex, Field para simple).",
      "Não usar register() manualmente dentro de FormField — usar field do render prop.",
      "Não esquecer FormMessage — sem ele, erros do zod não aparecem.",
    ],
};

export default meta;
