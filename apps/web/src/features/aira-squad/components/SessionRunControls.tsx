/**
 * Os controles da sessão em andamento (spec `api-ai-squad-v4-pausar-sessao`, PAU-01/02/10,
 * CAN-01), com um controle só, no lugar do enviar (`stopAction` do `PromptBar`):
 *
 * - **Rodando**, o Pausar (❚❚): age no clique, sem confirmação, porque é reversível (PAU-02).
 *   Até o motor parar, o mesmo lugar diz "Pausando…".
 * - **Pausada**, a seta do enviar de sempre, mas ativa com o campo vazio: enviar sem texto
 *   retoma o squad. Não há ▶ nem botão de texto Retomar: mandar uma mensagem na pausa já
 *   retoma (o `CanvasView` retoma depois da resposta), e a seta vazia é para quem quer
 *   seguir sem escrever.
 * - A pessoa digita e o lugar volta a ser o enviar do `PromptBar`.
 *
 * Encerrar não mora aqui nem na sala: é um item do menu ⋯ da sessão na biblioteca
 * (`EncerrarSessaoDialog`), só com a sessão parada.
 */

import { ArrowUp, Loader2, Pause } from "lucide-react";
import { Button } from "@aira/ui/components/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@aira/ui/components/tooltip";

export type SessionRunState = "running" | "pausing" | "paused" | "queued" | "gate";

interface ControleNoEnviarProps {
  state: SessionRunState;
  /** O pedido de pausar ou retomar está em voo. */
  busy: boolean;
  /** Um encerramento já saiu e o `ended` ainda não chegou. A sala não encerra (o gesto
      mora na biblioteca); quem tiver o pedido em mãos trava o controle por aqui. */
  stopping?: boolean;
  onPause: () => void;
  onUnpause: () => void;
}

/** O controle no lugar do enviar: ❚❚ rodando, a seta ativa pausada. Na fila e no gate, nada (o enviar). */
export function ControleNoEnviar({ state, busy, stopping = false, onPause, onUnpause }: ControleNoEnviarProps) {
  if (state !== "running" && state !== "pausing" && state !== "paused") return null;
  const pausada = state === "paused";
  const emVoo = state === "pausing" || busy;
  const rotulo = pausada ? (busy ? "Retomando…" : "Retomar o squad") : emVoo ? "Pausando…" : "Pausar o squad";
  const icone = emVoo ? (
    <Loader2 className="size-5 animate-spin" />
  ) : pausada ? (
    <ArrowUp className="w-5 h-5" />
  ) : (
    <Pause className="size-5 fill-current" />
  );
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          size="icon"
          className="rounded-full"
          aria-label={rotulo}
          disabled={emVoo || stopping}
          onClick={pausada ? onUnpause : onPause}
        >
          {icone}
        </Button>
      </TooltipTrigger>
      <TooltipContent side="top">{rotulo}</TooltipContent>
    </Tooltip>
  );
}
