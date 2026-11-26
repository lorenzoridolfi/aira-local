/**
 * Atualização automática enquanto o usuário está na página (quick 042), com a contagem
 * regressiva que o botão mostra (quick 043: "Atualizar (10)", "(9)", …) e o
 * "Atualizando" ao zerar (quick 044).
 *
 * Um relógio de 1 s desconta `secondsLeft`. Ao chegar a zero, a contagem para,
 * `refreshing` liga e `tick` é chamado. `refreshing` dura no mínimo
 * `REFRESHING_MIN_MS` e, se a leitura demorar mais, até ela responder (dando certo ou
 * não). Depois a contagem recomeça do início. Como a contagem fica parada durante a
 * leitura, duas leituras nunca se sobrepõem.
 *
 * Só anda com a página montada, `enabled` e a aba do navegador visível; fora disso
 * `secondsLeft` é `null`. Ao voltar para a aba, atualiza na hora (também passando por
 * `refreshing`), porque o que estava na tela pode estar velho. `reset` (clique
 * manual) recomeça a contagem sem chamar `tick`.
 *
 * O `tick` mais recente é guardado em ref, então trocar a identidade dele a cada
 * render (token renovado, cliente trocado) não rearma o relógio.
 *
 * Quem usa o hook re-renderiza a cada segundo: ponha-o num componente pequeno (o
 * botão), não na página inteira.
 */
import { useCallback, useEffect, useRef, useState } from "react";

const SEGUNDO_MS = 1_000;
/** Quanto o "Atualizando" fica na tela, no mínimo, para ser percebido. */
export const REFRESHING_MIN_MS = 1_500;

export interface AutoRefresh {
  /** Segundos até a próxima atualização; `null` quando a contagem está parada. */
  secondsLeft: number | null;
  /** A atualização automática está acontecendo ("Atualizando"). */
  refreshing: boolean;
  /** Recomeça a contagem (o usuário acabou de atualizar à mão). */
  reset: () => void;
}

export function useAutoRefresh(
  tick: () => Promise<void> | void,
  { intervalMs, enabled }: { intervalMs: number; enabled: boolean },
): AutoRefresh {
  const total = Math.max(1, Math.round(intervalMs / SEGUNDO_MS));
  const tickRef = useRef(tick);
  tickRef.current = tick;
  const restanteRef = useRef(total);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    if (!enabled) {
      setSecondsLeft(null);
      setRefreshing(false);
      return;
    }

    let vivo = true;
    let emVoo = false;
    let timer: ReturnType<typeof setInterval> | null = null;
    const visivel = () => document.visibilityState === "visible";

    const desarmar = () => {
      if (timer !== null) clearInterval(timer);
      timer = null;
    };
    const contar = () => {
      restanteRef.current = total;
      setSecondsLeft(total);
      if (timer === null) timer = setInterval(passo, SEGUNDO_MS);
    };
    const atualizar = () => {
      if (emVoo) return;
      emVoo = true;
      desarmar();
      setSecondsLeft(null);
      setRefreshing(true);
      const leitura = Promise.resolve()
        .then(() => tickRef.current())
        .catch(() => {
          // Quem chama decide o que fazer com a falha; aqui só não trava o botão.
        });
      const minimo = new Promise<void>((resolve) => setTimeout(resolve, REFRESHING_MIN_MS));
      void Promise.all([leitura, minimo]).then(() => {
        emVoo = false;
        if (!vivo) return;
        setRefreshing(false);
        if (visivel()) contar();
      });
    };
    function passo() {
      restanteRef.current -= 1;
      if (restanteRef.current <= 0) {
        atualizar();
        return;
      }
      setSecondsLeft(restanteRef.current);
    }
    const aoMudarVisibilidade = () => {
      if (visivel()) {
        atualizar();
      } else {
        desarmar();
        setSecondsLeft(null);
      }
    };

    if (visivel()) contar();
    else setSecondsLeft(null);
    document.addEventListener("visibilitychange", aoMudarVisibilidade);
    return () => {
      vivo = false;
      document.removeEventListener("visibilitychange", aoMudarVisibilidade);
      desarmar();
    };
  }, [enabled, total]);

  const reset = useCallback(() => {
    restanteRef.current = total;
    setSecondsLeft((atual) => (atual === null ? null : total));
  }, [total]);

  return { secondsLeft, refreshing, reset };
}
