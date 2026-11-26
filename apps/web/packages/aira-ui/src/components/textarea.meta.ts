import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Textarea",
    tags: ["form", "text", "multiline"],
    description: "Multiline text input that grows with its content up to 10 lines, then scrolls",
    cssClasses: [".aira-textarea"],
    pattern: "forwardRef",
    exports: ["Textarea"],
    props: [
      { name: "className", type: "string", description: "Additional CSS classes" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<Textarea placeholder="Write something..." />\n<Textarea disabled placeholder="Disabled" />\n<Textarea aria-invalid="true" placeholder="Invalid" />`,
      },
      {
        tab: "All Variants",
        code: `{/* Cresce até 10 linhas e daí em diante rola por dentro. */}\n<Textarea defaultValue={"linha 1\\nlinha 2\\n…\\nlinha 14"} />\n\n{/* Outro teto: sobrescreva max-h — a unidade lh acompanha a tipografia. */}\n<Textarea className="max-h-[calc(20lh+1rem+2px)]" />`,
      },
    ],
    accessibility: [
      "Textarea nativo — segue mesmas regras do Input (Label associado, aria-invalid, aria-describedby para erros).",
      "min-h-16 garante área de toque adequada em mobile (>40px); max-h de 10 linhas evita que a caixa empurre os botões do form para fora da dobra.",
      "Resize desligado por padrão (resize-none) para preservar layout — habilite via className 'resize-y' onde fizer sentido.",
      "Disabled aplica opacity 0.5 + cursor not-allowed; estado anunciado nativamente.",
    ],
    dos: [
      "Sempre associe <Label> via htmlFor + id, mesmo em forms simples.",
      "Para char-count/limit, mostre contador abaixo do textarea com aria-live='polite' (anuncia ao chegar perto do limite).",
      "Use no Field pattern para forms com label/description/error consistentes.",
      "Precisa de outro teto? Sobrescreva max-h em lh (max-h-[calc(20lh+1rem+2px)]), não em px — lh acompanha a tipografia de quem trocar o text-size.",
      "Para Markdown/rich text editor, NÃO estenda Textarea — crie componente separado.",
    ],
    donts: [
      "Não force resize='both' por padrão — quebra layout de forms.",
      "Não escreva hook de auto-resize por fora: o componente já cresce com o conteúdo por field-sizing-content. Para mudar o teto, sobrescreva max-h.",
      "Não desabilite via readonly se o campo deve ser editável — use disabled de fato.",
      "Não substitua por <Input> mesmo para texto curto-mas-multi-linha — semântica errada para screen-reader.",
    ],
};

export default meta;
