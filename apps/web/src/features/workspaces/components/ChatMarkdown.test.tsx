import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import { ChatMarkdown } from "./ChatMarkdown";

/**
 * Golden master do ChatMarkdown.
 *
 * O componente é uma casca fina sobre o react-markdown: todo o valor está no
 * mapa `components`, que sobrescreve 20 tags. O snapshot abaixo foi gerado
 * contra a versão ORIGINAL (mapa inline) e NÃO deve ser atualizado: qualquer
 * diferença significa que a saída renderizada mudou.
 *
 * O markdown de entrada aciona os 20 overrides de propósito.
 */
const MARKDOWN = [
    "# Titulo 1",
    "",
    "## Titulo 2",
    "",
    "### Titulo 3",
    "",
    "#### Titulo 4",
    "",
    "Paragrafo com **negrito**, *italico*, `code inline` e",
    "[um link](https://exemplo.test/rota).",
    "",
    "- item um",
    "- item dois",
    "",
    "1. primeiro",
    "2. segundo",
    "",
    "> uma citacao",
    "",
    "```ts",
    "const x: number = 1;",
    "```",
    "",
    "---",
    "",
    "| Coluna A | Coluna B |",
    "| -------- | -------- |",
    "| a1       | b1       |",
    "| a2       | b2       |",
    "",
].join("\n");

describe("ChatMarkdown", () => {
    it("renderiza todos os overrides de markdown (golden master)", () => {
        const { container } = render(<ChatMarkdown content={MARKDOWN} />);

        expect(container.innerHTML).toMatchInlineSnapshot(`
          "<div class="flex flex-col gap-0"><h1 class="text-xl font-semibold text-foreground mb-3 mt-4 first:mt-0">Titulo 1</h1>
          <h2 class="text-lg font-semibold text-foreground mb-2 mt-4 first:mt-0">Titulo 2</h2>
          <h3 class="text-base font-semibold text-foreground mb-2 mt-3 first:mt-0">Titulo 3</h3>
          <h4 class="text-sm font-semibold text-foreground mb-1 mt-2 first:mt-0">Titulo 4</h4>
          <p class="text-sm leading-relaxed text-foreground mb-3 last:mb-0">Paragrafo com <strong class="font-semibold text-foreground">negrito</strong>, <em class="italic text-foreground/80">italico</em>, <code class="bg-muted rounded px-1.5 py-0.5 text-[13px] font-mono text-primary">code inline</code> e
          <a href="https://exemplo.test/rota" target="_blank" rel="noopener noreferrer" class="text-primary underline underline-offset-2 hover:text-primary/80 transition-colors">um link</a>.</p>
          <ul class="list-disc list-outside pl-5 mb-3 space-y-1 text-sm text-foreground">
          <li class="leading-relaxed">item um</li>
          <li class="leading-relaxed">item dois</li>
          </ul>
          <ol class="list-decimal list-outside pl-5 mb-3 space-y-1 text-sm text-foreground">
          <li class="leading-relaxed">primeiro</li>
          <li class="leading-relaxed">segundo</li>
          </ol>
          <blockquote class="border-l-2 border-primary/40 pl-4 my-3 text-muted-foreground italic">
          <p class="text-sm leading-relaxed text-foreground mb-3 last:mb-0">uma citacao</p>
          </blockquote>
          <pre class="bg-muted rounded-lg overflow-x-auto my-3 text-sm"><code class="block bg-muted rounded-lg px-4 py-3 text-sm font-mono text-foreground overflow-x-auto my-3 whitespace-pre">const x: number = 1;
          </code></pre>
          <hr class="border-border/40 my-4">
          <div class="overflow-x-auto my-3"><table class="min-w-full text-sm border border-border/50 rounded-lg overflow-hidden"><thead class="bg-muted/50"><tr class="hover:bg-muted/30 transition-colors"><th class="px-3 py-2 text-left font-semibold text-foreground border-b border-border/50">Coluna A</th><th class="px-3 py-2 text-left font-semibold text-foreground border-b border-border/50">Coluna B</th></tr></thead><tbody><tr class="hover:bg-muted/30 transition-colors"><td class="px-3 py-2 text-foreground border-b border-border/30 last:border-b-0">a1</td><td class="px-3 py-2 text-foreground border-b border-border/30 last:border-b-0">b1</td></tr><tr class="hover:bg-muted/30 transition-colors"><td class="px-3 py-2 text-foreground border-b border-border/30 last:border-b-0">a2</td><td class="px-3 py-2 text-foreground border-b border-border/30 last:border-b-0">b2</td></tr></tbody></table></div></div>"
        `);
    });

    it("aplica a className do wrapper sem perder as classes base", () => {
        const { container } = render(
            <ChatMarkdown content="texto" className="minha-classe" />,
        );

        const wrapper = container.firstElementChild;
        expect(wrapper?.className).toBe("flex flex-col gap-0 minha-classe");
    });

    it("renderiza code inline e code block com estilos distintos", () => {
        const { container } = render(
            <ChatMarkdown content={"`inline`\n\n```js\nbloco()\n```\n"} />,
        );

        const codes = Array.from(container.querySelectorAll("code"));
        expect(codes).toHaveLength(2);

        const inline = codes.find((c) => c.textContent === "inline");
        const block = codes.find((c) => c.textContent?.includes("bloco()"));

        expect(inline?.className).toContain("text-primary");
        expect(inline?.className).not.toContain("block");
        expect(block?.className).toContain("block");
        expect(block?.className).toContain("whitespace-pre");
        // o bloco fica dentro do <pre> sobrescrito
        expect(block?.parentElement?.tagName).toBe("PRE");
        expect(block?.parentElement?.className).toContain("bg-muted");
    });

    it("abre links externos em nova aba com rel seguro", () => {
        render(<ChatMarkdown content="[abrir](https://exemplo.test/x)" />);

        const link = screen.getByRole("link", { name: "abrir" });
        expect(link).toHaveAttribute("href", "https://exemplo.test/x");
        expect(link).toHaveAttribute("target", "_blank");
        expect(link).toHaveAttribute("rel", "noopener noreferrer");
    });

    it("renderiza tabela GFM com thead/th/td/tr sobrescritos", () => {
        render(
            <ChatMarkdown
                content={"| A | B |\n| - | - |\n| a1 | b1 |\n"}
            />,
        );

        const table = screen.getByRole("table");
        expect(table.className).toContain("min-w-full");
        expect(table.parentElement?.className).toContain("overflow-x-auto");
        expect(table.querySelector("thead")?.className).toContain("bg-muted/50");
        expect(table.querySelector("th")?.className).toContain("font-semibold");
        expect(table.querySelector("tbody tr")?.className).toContain(
            "hover:bg-muted/30",
        );
        expect(table.querySelector("td")?.className).toContain("px-3");
    });

    it("mantem a identidade dos nos do DOM entre re-renders", () => {
        // Regressao do motivo do refactor: com o mapa `components` recriado a
        // cada render, o React troca o tipo do componente e remonta a arvore
        // inteira do markdown — o que zera selecao de texto no chat em stream.
        const { container, rerender } = render(
            <ChatMarkdown content="# Titulo\n\ntexto" />,
        );

        const h1Antes = container.querySelector("h1");
        const pAntes = container.querySelector("p");

        rerender(<ChatMarkdown content="# Titulo\n\ntexto" />);

        expect(container.querySelector("h1")).toBe(h1Antes);
        expect(container.querySelector("p")).toBe(pAntes);
    });
});
