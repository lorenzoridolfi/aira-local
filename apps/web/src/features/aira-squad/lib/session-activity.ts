/**
 * O que a sala diz enquanto a sessão ainda não tem arquivo para mostrar.
 *
 * Só texto que o stream sustenta: o roteiro (`plan`) e a fase corrente (`progress`,
 * com o heartbeat `activity: "generating"` e o tempo da fase). Nada de frase de apoio
 * genérica: o motor não diz quem está falando nem o que está lendo, então a tela
 * também não diz.
 *
 * Função pura de propósito: o `SquadFilesView` só a chama com o que recebeu, e cada
 * momento se testa aqui, sem montar a sala.
 */

import type { SquadPlan, SquadProgress } from "./squad-engine";
import { ARQUIVOS_NA_FILA, ARQUIVOS_NA_FILA_PARA_RETOMAR } from "./textos-da-fila";

export interface SessionActivity {
  /** A linha principal: o momento da sessão. Sem reticências: quem mostra o "em
      andamento" é a tela (os pontos animados do `ProcessingText`). */
  title: string;
  /** A linha de apoio, menor: o que acontece dentro do momento, quando se sabe. */
  detail?: string;
  /** Nada roda agora: a tela mostra o momento sem o "em andamento", com o ícone dele
      (pausa ou relógio). */
  parada?: "pausada" | "na-fila";
}

/**
 * A sessão viva que não está trabalhando: pausada pela pessoa, ou esperando a vez. Na fila
 * há dois casos, e a sala fala diferente em cada um: a sessão que ainda não começou
 * (`na-fila`) e a que já tem trabalho feito e espera a vez para continuar
 * (`na-fila-para-retomar`). Quem decide qual é a sala, num lugar só; os demais leem daqui.
 */
export type MomentoParado = "pausada" | "na-fila" | "na-fila-para-retomar";

/** Esperando a vez, para começar ou para retomar. */
export const estaNaFila = (momento: MomentoParado | null | undefined): boolean =>
  momento === "na-fila" || momento === "na-fila-para-retomar";

/** O título e o detalhe da espera (F11, R4): o estado da aba Arquivos e a linha de apoio
    da fase no chat. */
export const esperaNaFila = (momento: MomentoParado | null | undefined): { titulo: string; detalhe: string } =>
  momento === "na-fila-para-retomar" ? ARQUIVOS_NA_FILA_PARA_RETOMAR : ARQUIVOS_NA_FILA;

/** `m:ss`, como o cronômetro do feed de raciocínio. */
export const fmtDuration = (s: number): string =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function sessionActivity(
  plan: SquadPlan | null | undefined,
  progress: SquadProgress | null | undefined,
  momento?: MomentoParado | null,
): SessionActivity {
  /* Parada, a tela não diz "montando" nem "escrevendo": na fila a sessão espera a vez
     (para começar ou para continuar), e a pausa diz onde o squad parou. */
  if (estaNaFila(momento)) {
    const espera = esperaNaFila(momento);
    return { title: espera.titulo, detail: espera.detalhe, parada: "na-fila" };
  }
  if (momento === "pausada") {
    const onde = progress ? `Fase ${progress.index} de ${progress.total} · ${progress.name}` : undefined;
    return { title: "Sessão pausada", detail: onde, parada: "pausada" };
  }
  // Antes do roteiro, o motor ainda está lendo o squad e montando as fases.
  if (!plan) return { title: "Montando o roteiro da sessão" };

  const fases = plan.total === 1 ? "1 fase" : `${plan.total} fases`;
  // Roteiro pronto e nenhuma fase começou: o worker ainda não pegou a sessão.
  if (!progress) return { title: "Roteiro pronto", detail: `${fases} pela frente` };

  const title = `Fase ${progress.index} de ${progress.total} · ${progress.name}`;
  if (progress.status === "done") return { title, detail: "Fase concluída, preparando a próxima" };
  if (progress.activity === "generating") {
    const tempo = progress.elapsed_s ? ` · ${fmtDuration(progress.elapsed_s)}` : "";
    return { title, detail: `Escrevendo${tempo}` };
  }
  return { title, detail: "Em andamento" };
}
