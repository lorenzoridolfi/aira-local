import { Chip } from "@aira/ui/components/chip";
import { modulosGeradosPor, type ModulosCorpus } from "../lib/modulos";
import { ModuloPreview } from "./ModuloPreview";

/**
 * A aba "Componentes" do método (`/canvas/library/methods/:slug`): os
 * componentes do entregável que este método sabe preencher (`gera:` do card),
 * cada um com nome, o que carrega, os modos em que o dado nasce e o preview
 * real do bloco sobre o exemplo do contrato. "Este método sabe preencher:
 * matriz de priorização, ranking" — é a ponta da chain de herança que o
 * squad enxerga em Entregável como "disponíveis".
 */
export function ComponentesDoMetodo({
  methodSlug,
  corpus,
}: {
  methodSlug: string;
  corpus: ModulosCorpus;
}) {
  const modulos = modulosGeradosPor(methodSlug, corpus);
  if (modulos.length === 0) {
    return (
      <div className="grid gap-1 p-4">
        <p className="text-sm">Este método não preenche nenhum componente do entregável.</p>
        <p className="text-caption text-muted-foreground">
          O card não declara componentes. Métodos de abertura e de leitura alimentam a conversa, não
          um bloco do entregável.
        </p>
      </div>
    );
  }
  return (
    <ul className="grid gap-4 p-4" aria-label="Componentes que este método preenche">
      {modulos.map((m) => (
        <li key={m.slug} className="grid gap-3 rounded-lg border border-border bg-card p-4">
          <div className="grid gap-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-medium">{m.nome}</span>
              {m.modes.map((mode) => (
                <Chip key={mode} variant="muted" size="xs">
                  {mode}
                </Chip>
              ))}
            </div>
            {m.descricao && <p className="text-caption text-muted-foreground">{m.descricao}</p>}
            {m.requer.length > 0 && (
              <p className="text-caption text-muted-foreground">
                Precisa de {m.requer.map((r) => corpus.modulos[r]?.nome ?? r).join(", ")}.
              </p>
            )}
          </div>
          <div className="overflow-x-auto rounded-md border border-border bg-background p-3">
            <ModuloPreview slug={m.slug} corpus={corpus} />
          </div>
        </li>
      ))}
    </ul>
  );
}
