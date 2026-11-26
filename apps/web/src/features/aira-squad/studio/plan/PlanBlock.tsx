import { Badge } from "@aira/ui/components/badge";
import { Card, CardAction, CardContent, CardHeader, CardTitle } from "@aira/ui/components/card";
import { cn } from "@/lib/utils";

/**
 * Um dos cinco blocos do plano — o número, o que ele pergunta e como ele está.
 *
 * É o `Card` do DS, e não um `div` com borda (2026-09-04): o card já traz o
 * raio, o fundo, o cabeçalho com a ação à direita e o ritmo entre título e
 * conteúdo — cada bloco montado à mão divergia deles no primeiro ajuste.
 *
 * O número não é enfeite: os blocos são uma ORDEM de pensamento (§6.5), e é a
 * ordem que o plano existe para propor. Numerar o que não é sequência seria
 * decoração; aqui a sequência é o conteúdo.
 *
 * O `status` é o resumo do bloco fechado — "3 agentes", "1 fase para com você",
 * "sem critério". `pendente` o desenha em tom de aviso: falta uma decisão, e a
 * pessoa precisa ver isso sem abrir o bloco.
 *
 * O CANTO DIREITO do cabeçalho é do `acao` desde 2026-09-17 (usuário, com
 * print dos quatro blocos): é onde mora o CTA do bloco — `Sugerir squad` no 1,
 * `Continuar` nos outros, e o `Editar` do entregável ao lado dele no 4. Antes
 * o CTA ficava no pé do slide, abaixo do card, e o canto era do `status`; o
 * status passou a ficar ao lado do título, que é onde sobra espaço e onde ele
 * continua se lendo de relance.
 */
export function PlanBlock({
  id,
  numero,
  titulo,
  status,
  pendente,
  acao,
  children,
}: {
  /** Âncora do bloco no DOM — para onde o índice do cabeçalho rola. Vem de
      `plan-nav.ts`, que é quem casa rótulo e destino. */
  id?: string;
  numero: number;
  titulo: string;
  status?: string;
  pendente?: boolean;
  /** O CTA do bloco, no canto direito do cabeçalho. O bloco 5 não tem: é o fim
      do plano. */
  acao?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <Card asChild className="gap-4">
      <section
        id={id}
        /* `scroll-mt`: o cabeçalho do compor é fixo, e sem a margem o bloco
           ancora ATRÁS dele. */
        style={{ scrollMarginTop: "1rem" }}
        aria-label={`${numero} · ${titulo}`}
      >
        <CardHeader className="items-center">
          <CardTitle size="sm" className="flex flex-wrap items-center gap-2">
            <Badge size="xs" className="font-mono tabular-nums" aria-hidden>
              {numero}
            </Badge>
            {titulo}
            {status && (
              <span
                className={cn(
                  "text-caption font-normal",
                  pendente ? "text-warning" : "text-muted-foreground",
                )}
              >
                {status}
              </span>
            )}
          </CardTitle>
          {acao && (
            <CardAction className="flex items-center gap-2">{acao}</CardAction>
          )}
        </CardHeader>
        <CardContent>{children}</CardContent>
      </section>
    </Card>
  );
}
