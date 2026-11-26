import { Fragment, useState, type ReactNode } from "react";
import { Check, Copy } from "lucide-react";
import { Button } from "../components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "../components/card";
import type { CatalogPreview } from "../lib/catalog-meta";

/** Botão pequeno de copy ao lado do label da variante. */
function CopyVariantButton({ jsx }: { jsx: string }) {
  const [copied, setCopied] = useState(false);
  const handleCopy = () => {
    void navigator.clipboard.writeText(jsx);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };
  return (
    <button
      type="button"
      onClick={handleCopy}
      aria-label={`Copiar JSX: ${jsx}`}
      title={jsx}
      className="inline-flex items-center justify-center size-4 rounded text-muted-foreground/60 hover:text-foreground hover:bg-accent/20 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
    >
      {copied ? (
        <Check aria-hidden="true" className="size-3 text-success" />
      ) : (
        <Copy aria-hidden="true" className="size-3" />
      )}
    </button>
  );
}

function Row({
  label,
  jsx,
  children,
  divider,
}: {
  label: string;
  jsx: string;
  children: ReactNode;
  divider?: boolean;
}) {
  return (
    <Fragment>
      <span className="flex items-center gap-1.5 justify-self-end self-start pt-2 text-tiny font-mono text-muted-foreground pr-2">
        {label}
        <CopyVariantButton jsx={jsx} />
      </span>
      <div
        className={`flex gap-3 items-start flex-wrap ${
          divider ? "border-b border-border/60 pb-4" : ""
        }`}
      >
        {children}
      </div>
    </Fragment>
  );
}

const preview: CatalogPreview = () => {
  return (
    <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-4 items-start w-full max-w-3xl">
      <Row
        label="default"
        jsx={`<Card><CardHeader><CardTitle>título</CardTitle></CardHeader><CardContent>conteúdo</CardContent></Card>`}
        divider
      >
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>título do card</CardTitle>
            <CardDescription>descrição curta opcional</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              conteúdo principal do card.
            </p>
          </CardContent>
          <CardFooter>
            <Button>salvar</Button>
          </CardFooter>
        </Card>
      </Row>
      <Row
        label='size="sm"'
        jsx={`<Card><CardHeader><CardTitle size="sm">título</CardTitle></CardHeader></Card>`}
        divider
      >
        <Card className="w-full max-w-sm">
          <CardHeader>
            <CardTitle size="sm">título compacto</CardTitle>
            <CardDescription>uso em grid de cards uniformes</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">conteúdo</p>
          </CardContent>
        </Card>
      </Row>
      <Row
        label='variant="ghost"'
        jsx={`<Card variant="ghost"><CardContent>content</CardContent></Card>`}
        divider
      >
        <Card variant="ghost" className="w-full max-w-sm">
          <CardHeader>
            <CardTitle>tela de login</CardTitle>
            <CardDescription>sem border/bg — só estrutura.</CardDescription>
          </CardHeader>
          <CardContent>
            <p className="text-sm text-muted-foreground">
              page background já tematiza a superfície.
            </p>
          </CardContent>
        </Card>
      </Row>
      <Row
        label="asChild"
        jsx={`<Card asChild><section>content</section></Card>`}
      >
        <Card asChild className="w-full max-w-sm">
          <section aria-labelledby="card-as-section">
            <CardHeader>
              <CardTitle id="card-as-section">section preservada</CardTitle>
              <CardDescription>
                preserva &lt;section&gt; pra manter landmark ARIA.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <p className="text-sm text-muted-foreground">
                ou &lt;li&gt;, &lt;article&gt; etc.
              </p>
            </CardContent>
          </section>
        </Card>
      </Row>
    </div>
  );
};

export default preview;
