import { useEffect, useRef } from "react";
import { Button } from "@aira/ui/components/button";
import { Spinner } from "@aira/ui/components/spinner";

interface CarregarMaisAoRolarProps {
  /** Há próxima página. */
  hasMore: boolean;
  /** A 1ª página está a caminho: não é hora de pedir a seguinte. */
  loading: boolean;
  /** A página seguinte está a caminho. */
  loadingMore: boolean;
  /** A falha da última página seguinte. Enquanto existir, a rolagem não tenta sozinha (seria
      um laço de pedidos falhando); o botão "Tentar de novo" tenta. */
  error?: string | null;
  onLoadMore: () => void;
}

/**
 * A sentinela da rolagem infinita: um bloco no fim da lista que, ao entrar na tela, pede a
 * próxima página. Modelo: as seções de auditoria de `tenants/OperationsPanel.tsx`.
 *
 * Duas diferenças de propósito em relação ao modelo:
 * - o observer vive com a SENTINELA (este componente monta junto com ela), e não com quem
 *   tem a lista. Lá, o efeito lia uma ref que só existia depois de o acordeão abrir, e sem
 *   mudar as deps ele nunca se prendia (caracterizado em `OperationsPanel.sections.test.tsx`).
 * - `ocupado` está nas deps: o observer sai enquanto uma página chega e volta depois, e o
 *   `observe()` novo avisa de cara se a sentinela AINDA está à vista. É o que enche a tela
 *   quando 30 cards não bastam para rolar.
 */
export function CarregarMaisAoRolar({
  hasMore,
  loading,
  loadingMore,
  error,
  onLoadMore,
}: CarregarMaisAoRolarProps) {
  const sentinelaRef = useRef<HTMLDivElement | null>(null);
  /* A última `onLoadMore` numa ref: a identidade dela muda a cada página, e reconectar o
     observer por isso dispararia um pedido a mais. */
  const onLoadMoreRef = useRef(onLoadMore);
  onLoadMoreRef.current = onLoadMore;
  const ativo = hasMore && !loading && !loadingMore && !error;

  useEffect(() => {
    const el = sentinelaRef.current;
    if (!el || !ativo) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) onLoadMoreRef.current();
      },
      { rootMargin: "200px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [ativo]);

  if (!hasMore && !loadingMore) return null;
  return (
    <div
      ref={sentinelaRef}
      data-testid="carregar-mais"
      className="flex min-h-10 items-center justify-center gap-2 py-2 text-sm text-muted-foreground"
    >
      {loadingMore ? (
        <span role="status" className="inline-flex items-center gap-2">
          <Spinner size="sm" aria-hidden="true" />
          Carregando mais…
        </span>
      ) : error ? (
        <span role="alert" className="inline-flex items-center gap-2 text-destructive">
          Não foi possível carregar mais.
          <Button variant="ghost" size="xs" onClick={onLoadMore}>
            Tentar de novo
          </Button>
        </span>
      ) : null}
    </div>
  );
}
