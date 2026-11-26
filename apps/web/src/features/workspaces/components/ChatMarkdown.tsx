import ReactMarkdown, { type Components } from "react-markdown";
import remarkGfm from "remark-gfm";
import { cn } from "@/lib/utils";

interface ChatMarkdownProps {
    content: string;
    className?: string;
}

// Mapa içado para o escopo do módulo de propósito. Definido inline dentro do
// ChatMarkdown, ele criava 20 funções novas a cada render; o React as enxerga
// como tipos de componente diferentes e desmonta/remonta a árvore inteira do
// markdown. No painel de chat, que re-renderiza a cada chunk do stream, isso
// custa caro e derruba a seleção de texto do usuário. Nenhum override depende
// de props, estado ou contexto — só de `children`/`href`/`className` vindos do
// próprio react-markdown —, então a constante estática basta e não há motivo
// para useMemo.
const MARKDOWN_COMPONENTS: Components = {
    h1: ({ children }) => (
        <h1 className="text-xl font-semibold text-foreground mb-3 mt-4 first:mt-0">
            {children}
        </h1>
    ),
    h2: ({ children }) => (
        <h2 className="text-lg font-semibold text-foreground mb-2 mt-4 first:mt-0">
            {children}
        </h2>
    ),
    h3: ({ children }) => (
        <h3 className="text-base font-semibold text-foreground mb-2 mt-3 first:mt-0">
            {children}
        </h3>
    ),
    h4: ({ children }) => (
        <h4 className="text-sm font-semibold text-foreground mb-1 mt-2 first:mt-0">
            {children}
        </h4>
    ),
    p: ({ children }) => (
        <p className="text-sm leading-relaxed text-foreground mb-3 last:mb-0">
            {children}
        </p>
    ),
    strong: ({ children }) => (
        <strong className="font-semibold text-foreground">{children}</strong>
    ),
    em: ({ children }) => (
        <em className="italic text-foreground/80">{children}</em>
    ),
    ul: ({ children }) => (
        <ul className="list-disc list-outside pl-5 mb-3 space-y-1 text-sm text-foreground">
            {children}
        </ul>
    ),
    ol: ({ children }) => (
        <ol className="list-decimal list-outside pl-5 mb-3 space-y-1 text-sm text-foreground">
            {children}
        </ol>
    ),
    li: ({ children }) => (
        <li className="leading-relaxed">{children}</li>
    ),
    blockquote: ({ children }) => (
        <blockquote className="border-l-2 border-primary/40 pl-4 my-3 text-muted-foreground italic">
            {children}
        </blockquote>
    ),
    code: ({ children, className: codeClass }) => {
        const isBlock = codeClass?.includes("language-");
        if (isBlock) {
            return (
                <code className="block bg-muted rounded-lg px-4 py-3 text-sm font-mono text-foreground overflow-x-auto my-3 whitespace-pre">
                    {children}
                </code>
            );
        }
        return (
            <code className="bg-muted rounded px-1.5 py-0.5 text-[13px] font-mono text-primary">
                {children}
            </code>
        );
    },
    pre: ({ children }) => (
        <pre className="bg-muted rounded-lg overflow-x-auto my-3 text-sm">
            {children}
        </pre>
    ),
    hr: () => <hr className="border-border/40 my-4" />,
    a: ({ href, children }) => (
        <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary underline underline-offset-2 hover:text-primary/80 transition-colors"
        >
            {children}
        </a>
    ),
    table: ({ children }) => (
        <div className="overflow-x-auto my-3">
            <table className="min-w-full text-sm border border-border/50 rounded-lg overflow-hidden">
                {children}
            </table>
        </div>
    ),
    thead: ({ children }) => (
        <thead className="bg-muted/50">{children}</thead>
    ),
    th: ({ children }) => (
        <th className="px-3 py-2 text-left font-semibold text-foreground border-b border-border/50">
            {children}
        </th>
    ),
    td: ({ children }) => (
        <td className="px-3 py-2 text-foreground border-b border-border/30 last:border-b-0">
            {children}
        </td>
    ),
    tr: ({ children }) => (
        <tr className="hover:bg-muted/30 transition-colors">{children}</tr>
    ),
};

// Mesma razão: um literal novo a cada render invalidaria o processor à toa.
const REMARK_PLUGINS = [remarkGfm];

export function ChatMarkdown({ content, className }: ChatMarkdownProps) {
    return (
        <div className={cn("flex flex-col gap-0", className)}>
            <ReactMarkdown
                remarkPlugins={REMARK_PLUGINS}
                components={MARKDOWN_COMPONENTS}
            >
                {content}
            </ReactMarkdown>
        </div>
    );
}
