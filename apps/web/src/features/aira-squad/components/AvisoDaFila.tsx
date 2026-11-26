/**
 * O aviso da fila do cliente: a mesma faixa na home (antes de enviar), no topo da
 * biblioteca e na sala (na fila). O texto vem de `lib/textos-da-fila`; aqui mora só a forma,
 * para os três lugares não divergirem de ícone, tom e ação.
 *
 * A faixa tem a mesma altura com a ação e com o "feito": o conteúdo reserva a altura do
 * botão do `Banner` (`sm`, 36 px), e o "feito" ocupa a caixa onde o botão ficava. Sem isso,
 * trocar o botão pelo "feito" encolhe a faixa e o que está abaixo dela sobe. A faixa que
 * nunca tem ação (o resumo da biblioteca, o aviso da home sem botão) fica na altura do texto.
 *
 * O ícone fica na primeira linha do texto, nunca no meio do bloco: quando o aviso quebra em
 * duas linhas, o `Banner` do DS centra o ícone na altura inteira. Por isso o ícone mora aqui,
 * ao lado do texto e alinhado pela linha de base dele, e não no `icon` do `Banner`. A caixa
 * do ícone tem a altura de uma linha (`1lh`) e, num `::before`, um espaço de largura zero
 * que dá a ela a mesma linha de base do texto sem entrar no texto da faixa.
 */

import type { ReactNode } from "react";
import { Check, Clock } from "lucide-react";
import { Banner } from "@aira/ui/components/banner";
import { cn } from "@/lib/utils";

interface AvisoDaFilaProps {
  texto: string;
  /** O ícone à esquerda. O relógio é o da fila; as outras faixas da sala (pausa, refazer, a
      vez que passou no gate) passam o delas, para o ícone ficar na primeira linha também. */
  icone?: ReactNode;
  tom?: "info" | "warning";
  /** A ação à direita ("Abrir sessão pausada", "Avisar quando começar"). */
  acao?: { label: string; onClick: () => void };
  /** O que fica no lugar da ação depois de feita ("Aviso ativado"). */
  feito?: string;
  className?: string;
}

export function AvisoDaFila({ texto, icone = <Clock />, tom = "info", acao, feito, className }: AvisoDaFilaProps) {
  return (
    <Banner tone={tom} role="status" action={acao} className={cn("text-left", className)}>
      <span className="flex items-baseline gap-3">
        <span
          data-slot="aviso-icone"
          aria-hidden
          className="flex h-[1lh] shrink-0 items-center text-muted-foreground before:content-['\200b']"
        >
          {icone}
        </span>
        <span
          className={cn(
            "flex min-w-0 flex-1 flex-wrap items-center justify-between gap-x-3 gap-y-1",
            (acao || feito) && "min-h-9",
          )}
        >
          {/* `text-pretty`: quando o aviso quebra, a última palavra não fica sozinha na
              segunda linha. */}
          <span className="text-pretty">{texto}</span>
          {feito && !acao && (
            <span className="flex h-9 shrink-0 items-center gap-2 px-3 text-small font-medium text-muted-foreground">
              <Check />
              {feito}
            </span>
          )}
        </span>
      </span>
    </Banner>
  );
}
