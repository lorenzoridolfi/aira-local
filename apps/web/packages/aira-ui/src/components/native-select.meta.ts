import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Native Select",
    tags: ["form", "select", "native", "dropdown"],
    description: "Styled native HTML select element — lightweight alternative to the Radix Select",
    cssClasses: [".aira-native-select"],
    pattern: "function",
    exports: ["NativeSelect"],
    props: [
      { name: "className", type: "string", description: "Forwarded to <select>; mantém h-9 e estilos do DS." },
      { name: "value / onChange", type: "form props", description: "Comportamento nativo HTML; integra com react-hook-form sem wrapper." },
      { name: "disabled", type: "boolean", default: "false", description: "Estado desabilitado nativo." },
    ],
    accessibility: [
      "Usa <select> nativo — todas as a11y features do browser preservadas (foco, teclado, voiceover).",
      "Mobile: nativo abre selector do OS — UX consistente com expectativa do usuário.",
      "Sempre associe <Label htmlFor> ao select id.",
      "Para validação, use aria-invalid + aria-describedby.",
    ],
    dos: [
      "Use quando opções fixas <8 e UX nativa é desejada (mobile-friendly por padrão).",
      "Combine com Field do DS para label/error consistentes.",
      "Use em forms simples; Select (Radix) é melhor para integração com Combobox/scroll virtualizado.",
    ],
    donts: [
      "Não estilize <option> além do default — browser ignora a maioria dos estilos.",
      "Não use NativeSelect em desktop apps que precisem visual customizado — use Select do DS.",
      "Não desabilite scroll do dropdown nativo — quebra UX em listas longas.",
    ],
};

export default meta;
