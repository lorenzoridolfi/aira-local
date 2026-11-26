import { useMemo, useState } from "react";
import { CodeBlock } from "@aira/ui/components/code-block";
import type { CorpusFile, CorpusFileId } from "../lib/corpus-files";

/**
 * A aba Code — os arquivos do squad como a estante do git os mostraria: por
 * pasta, um card recolhível por arquivo, numeração de linha e realce.
 *
 * O card é o `CodeBlock` do DS; aqui mora só o que é DESTA tela: o agrupamento
 * por pasta, a decisão de qual arquivo rola e a leitura do texto de volta para
 * o rascunho.
 *
 * A navegação continua sendo a ÁRVORE do compor, não uma segunda árvore de
 * arquivos: as duas abas olham o mesmo squad, e trocar de aba não pode trocar o
 * mapa. Clicar em "Contexto" abre o arquivo onde o contexto mora e acende as
 * linhas dele (`anchors`, montadas em `corpus-files.ts`) — o equivalente ao
 * anchor de linha do GitHub, que é como se aponta um trecho de código.
 *
 * **Não há modo de edição.** O código é editável o tempo todo, como num editor:
 * clicar numa linha põe o cursor nela e pronto.
 */
export function CodeView({
  files,
  selection,
  onApply,
}: {
  files: CorpusFile[];
  /** Nó selecionado na árvore — decide qual arquivo abre e quais linhas acendem. */
  selection: string;
  /** Lê o texto de volta para o rascunho. Devolve o erro, ou `null` se coube. */
  onApply: (id: CorpusFileId, texto: string) => string | null;
}) {
  const [recolhidos, setRecolhidos] = useState<ReadonlySet<CorpusFileId>>(new Set());
  const [erros, setErros] = useState<Readonly<Partial<Record<CorpusFileId, string | null>>>>({});
  /* Enquanto o autor escreve, é ele que manda: reescrever o campo com o YAML
     canônico a cada tecla válida moveria o cursor no meio da digitação — e a
     canonicalização (aspas, dobra em 80 colunas) é justo o que ninguém quer ver
     acontecendo debaixo da mão. Trocar de aba desmonta esta view, e aí o texto
     canônico volta: é o único momento em que reformatar não atrapalha. */
  const [rascunhos, setRascunhos] = useState<Readonly<Partial<Record<CorpusFileId, string>>>>({});

  const pastas = useMemo(() => {
    const porPasta = new Map<string, CorpusFile[]>();
    for (const f of files) porPasta.set(f.dir, [...(porPasta.get(f.dir) ?? []), f]);
    return [...porPasta];
  }, [files]);

  // Só o PRIMEIRO arquivo com o nó rola. `cast:<papel>` existe nos dois (o
  // processo declara o assento, o manifesto o preenche): acender os dois é
  // informação, rolar os dois é uma disputa que o segundo sempre vence.
  const arquivoQueRola = files.find((f) => f.anchors[selection])?.id ?? null;

  return (
    <div className="grid gap-6">
      {pastas.map(([dir, doDiretorio]) => (
        <section key={dir} className="grid gap-3">
          <p className="px-1 font-mono text-tiny text-muted-foreground">{dir}/</p>
          {doDiretorio.map((file) => {
            const texto = rascunhos[file.id] ?? file.text;
            return (
              <CodeBlock
                key={file.id}
                /* Só o NOME: a pasta é o cabeçalho logo acima, e repeti-la aqui
                   dobraria o caminho em toda linha de arquivo. */
                title={file.name}
                badge={file.nota}
                meta={`${texto.split("\n").length} linhas · ${file.alcance}`}
                language="yaml"
                value={texto}
                onChange={(novo) => setRascunhos((atual) => ({ ...atual, [file.id]: novo }))}
                /* Meia palavra é YAML inválido: a leitura espera a mão parar. */
                onCommit={(novo) =>
                  setErros((atual) => ({ ...atual, [file.id]: onApply(file.id, novo) }))
                }
                error={erros[file.id] ?? null}
                highlight={file.anchors[selection] ?? null}
                scrollToHighlight={arquivoQueRola === file.id}
                /* `selection` e não a faixa: duas seções podem cair na MESMA
                   faixa (as cinco chaves da identidade), e sem isso ir de uma
                   para a outra não rolaria. */
                scrollKey={selection}
                collapsible
                open={!recolhidos.has(file.id)}
                onOpenChange={(aberto) =>
                  setRecolhidos((atual) => {
                    const proximo = new Set(atual);
                    if (aberto) proximo.delete(file.id);
                    else proximo.add(file.id);
                    return proximo;
                  })
                }
              />
            );
          })}
        </section>
      ))}
    </div>
  );
}
