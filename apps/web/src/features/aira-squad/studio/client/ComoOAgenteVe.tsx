/**
 * "Como o agente vê" (spec 2026-10-19 §5.4): sob o editor de diretrizes, um bloco
 * recolhível, fechado por padrão, com o texto exato que o motor monta para ESTE
 * leitor (`client_layer.bloco_de_diretrizes`, pela rota `preview`) e a lista do que
 * entra no catálogo como `cliente/*.md`. É a resposta à desconfiança de 19/10 ("só
 * esse texto personaliza os agentes?"): o efeito deixa de ser invisível.
 *
 * Reflete o SALVO: com rascunho no editor, o bloco pede para salvar em vez de
 * mostrar um texto que o agente não vai receber. Carregando e falha têm frase própria:
 * nenhum dos dois pode parecer "sem diretrizes".
 *
 * O desenho é `BlocoComoOAgenteVe`, que o complemento de um documento do acervo também
 * usa (spec 2026-10-20 §5.3), com o bloco que a rota do acervo já devolve pronto.
 */

import { CodeBlock, CodeSurface } from "@aira/ui/components/code-block";
import { useClientLayerPreview, type ClientLayerCamada } from "../../lib/use-client-layer";

export function BlocoComoOAgenteVe({
  rotulo,
  texto,
  vazio,
  itens,
  mudou,
  aviso,
}: {
  /** Quem é o leitor: "O que o Diretor Financeiro (CFO) recebe nas sessões de Autocompara". */
  rotulo: string;
  /** O texto do motor, já sem as bordas em branco. */
  texto: string;
  /** O que dizer quando o motor não manda nada. */
  vazio: string;
  /** O que entra no catálogo do agente (ref e "para que serve"). */
  itens?: { ref: string; purpose: string }[];
  mudou: boolean;
  /** No lugar do texto: a prévia ainda não chegou, ou falhou. */
  aviso?: string;
}) {
  return (
    <CodeBlock
      title="Como o agente vê"
      meta={rotulo}
      collapsible
      defaultOpen={false}
      copyable={false}
      value={texto}
      readOnly
    >
      {mudou ? (
        <p className="px-4 py-3 text-caption text-muted-foreground">Salve para ver como fica.</p>
      ) : aviso ? (
        <p className="px-4 py-3 text-caption text-muted-foreground">{aviso}</p>
      ) : (
        <div className="flex flex-col">
          <CodeSurface
            value={texto || vazio}
            language="markdown"
            size="sm"
            readOnly
            aria-label="O bloco que o agente recebe"
          />
          {itens && itens.length > 0 && (
            <ul className="flex flex-col gap-1 border-t border-border px-4 py-3 text-caption text-muted-foreground">
              {itens.map((item) => (
                <li key={item.ref} className="flex min-w-0 gap-2">
                  <span className="shrink-0 font-mono text-foreground">{item.ref}</span>
                  <span className="min-w-0 truncate">{item.purpose}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </CodeBlock>
  );
}

export function ComoOAgenteVe({
  tenantId,
  camada,
  rotulo,
  nonce,
  mudou,
}: {
  tenantId: string;
  camada: ClientLayerCamada;
  /** Quem é o leitor: "O que o Diretor Financeiro (CFO) recebe nas sessões de Autocompara". */
  rotulo: string;
  /** Muda a cada salvar: o preview é do que está gravado. */
  nonce: number;
  mudou: boolean;
}) {
  const preview = useClientLayerPreview(tenantId, camada, nonce);
  const aviso = preview.error
    ? "Não foi possível montar a prévia. Recarregue a página."
    : preview.loading && !preview.data
      ? "Carregando…"
      : undefined;
  return (
    <BlocoComoOAgenteVe
      rotulo={rotulo}
      texto={preview.data?.system.trim() ?? ""}
      vazio="Sem diretrizes ainda: o agente recebe o perfil dele e o catálogo de documentos, sem bloco do cliente."
      itens={preview.data?.catalogo}
      mudou={mudou}
      aviso={aviso}
    />
  );
}
