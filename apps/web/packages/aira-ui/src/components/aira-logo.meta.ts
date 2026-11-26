import type { CatalogMeta } from "../lib/catalog-meta";

const meta: CatalogMeta = {
  name: "Aira Logo",
    tags: ["brand", "logo", "svg", "aira"],
    description: "Marca do produto Aira — variant 'icon' (asterisco), 'full' ('aira' + asterisco) ou 'short' ('a' + asterisco). Asterisco fixo em #ED6BFF; texto em currentColor.",
    pattern: "function",
    exports: ["AiraLogo"],
    props: [
      { name: "variant", type: '"icon" | "full" | "short"', default: '"icon"', description: "icon = só asterisco (24×26); full = aira + asterisco (63.85×24); short = a + asterisco (29.5×24)" },
      { name: "onClick", type: "MouseEventHandler", description: "Quando fornecido, aplica hover/active opacity + cursor pointer" },
      { name: "className", type: "string", description: "Default: h-6 w-6 (icon) ou h-8 w-auto (full e short)" },
    ],
    examples: [
      {
        tab: "All Variants",
        code: `<AiraLogo variant="icon" />\n<AiraLogo variant="full" />\n<AiraLogo variant="short" />\n<AiraLogo variant="icon" onClick={() => navigate("/")} />`,
      },
    ],
    accessibility: [
      "Renderiza SVG inline sem <title> automático — quando usado como logo de marca, envolva em <a aria-label='Aira'> ou adicione role='img' aria-label.",
      "Quando onClick é fornecido, vira <button> implícito — mantenha o aria-label se o ícone é a única affordance.",
      "Asterisco (#ED6BFF) e texto (currentColor) têm contraste auditado em ambos os temas; texto adapta automaticamente.",
    ],
    dos: [
      "Use variant='icon' em sidebars, favicons, app shell collapsado.",
      "Use variant='full' em headers, splash, login, footer.",
      "Use variant='short' onde o wordmark inteiro não cabe mas o asterisco sozinho perde a marca — o header da sidebar aberta.",
      "Em links de marca (sempre), envolva em <Link to='/'> com aria-label='Aira home'.",
    ],
    donts: [
      "Não troque o asterisco rosa por outra cor — é fixo de marca, não muda com tema.",
      "Não recolora o texto via CSS direto (color: red) — o currentColor já adapta; se precisa cor diferente, mude via className text-*.",
      "Não escale abaixo de 24px (icon) ou 32px de altura (full) — perde legibilidade do glyph.",
    ],
};

export default meta;
