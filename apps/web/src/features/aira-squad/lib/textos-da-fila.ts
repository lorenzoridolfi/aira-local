/**
 * Os textos de pausa e fila da sessão, num lugar só: a home, a sala e a biblioteca leem
 * daqui. A fonte é a tabela `docs/review/textos-pausa-e-fila.md`, e os códigos nos
 * comentários (H1, F3, B10…) são as linhas dela. Mudou um texto, muda lá primeiro.
 *
 * Funções puras sobre a leitura da fila (`fila-do-cliente.ts`). Cada texto tem a versão
 * sem nome e sem prazo, para o motor que ainda não manda `created_by_name`, `holds_slot`
 * e `paused_at`: a tela não promete o que não sabe.
 */

import { ehPropria, primeiroNome, type LeituraDaFila, type SessaoDaFila } from "./fila-do-cliente";
import type { SquadPlan, SquadProgress, SquadRewind } from "./squad-engine";

const sessoes = (n: number): string => (n === 1 ? "1 sessão" : `${n} sessões`);

/* ── 1. Home, antes de enviar ─────────────────────────────────────────────────────── */

export interface AvisoDaHome {
  texto: string;
  /** A pausada da própria pessoa, para o botão "Abrir sessão pausada" (H9). */
  pausadaPropriaId: string | null;
}

/** H9. */
export const ABRIR_SESSAO_PAUSADA = "Abrir sessão pausada";

/** O aviso acima do campo do desafio (H1 a H8), ou `null` sem sessão em andamento. */
export function avisoDaHome(fila: LeituraDaFila, meuNome: string | null | undefined): AvisoDaHome | null {
  const s = fila.emAndamento;
  if (!s) return null;
  const naFila = fila.naFila.length;
  const propria = ehPropria(s, meuNome);

  if (s.status === "paused") {
    // "Até 10 min" só quando a tela sabe que a pausada guarda a vez e ninguém mais espera.
    const comPrazo = s.holds_slot === true && naFila === 0;
    if (propria) {
      return {
        texto: comPrazo
          ? "Você tem uma sessão pausada. Ao enviar um novo desafio, ele começa em até 10 min."
          : "Você tem uma sessão pausada. Ao enviar um novo desafio, ele entra na fila de espera.",
        pausadaPropriaId: s.id,
      };
    }
    return {
      texto: comPrazo
        ? "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera e começa em até 10 min."
        : "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera.",
      pausadaPropriaId: null,
    };
  }

  let texto: string;
  const nome = primeiroNome(s.created_by_name);
  if (naFila > 0) {
    texto = `Seu time tem 1 sessão em andamento e ${naFila} na fila. Ao enviar um desafio agora, você entra no fim da fila.`;
  } else if (propria) {
    texto = "Você já tem uma sessão em andamento. Ao enviar um novo desafio, ele entra na fila de espera.";
  } else if (nome) {
    texto = `A sessão de ${nome} está em andamento. Ao enviar um desafio agora, você entra na fila de espera.`;
  } else {
    texto = "Seu time já tem uma sessão em andamento. Ao enviar um desafio agora, você entra na fila de espera.";
  }
  return { texto, pausadaPropriaId: null };
}

/* ── 2. Sala, na fila ─────────────────────────────────────────────────────────────── */

/** F1 e F2: o aviso do sistema quando a sessão entra na fila. */
export function avisoDeEntradaNaFila(fila: LeituraDaFila): string {
  const nome = primeiroNome(fila.aFrente?.created_by_name);
  const quem = nome ? `a sessão de ${nome}` : "outra sessão do seu time";
  return `Sua sessão entrou na fila: ${quem} está à frente. A sua começa sozinha quando chegar a vez.`;
}

/** F9. */
const FILA_SEM_POSICAO = "Na fila: aguardando a vez.";

/**
 * A faixa da sala na fila (F3 a F9) e, depois de retomar sem a vez, R1 e R2.
 * `posicao` = quantas sessões estão à frente (contando a em andamento), do frame `queue`
 * ou da resposta do retomar; 0 no motor que não manda a posição.
 */
export function faixaDaFila(posicao: number, fila: LeituraDaFila, paraRetomar = false): string {
  const frente = fila.aFrente;
  const nome = primeiroNome(frente?.created_by_name);
  let aFrente = posicao > 0 ? posicao : 0;
  if (aFrente === 0 && frente) aFrente = 1;
  if (aFrente === 0) return FILA_SEM_POSICAO;

  if (paraRetomar) {
    return aFrente === 1 && nome
      ? `Na fila para retomar: a sessão de ${nome} está à frente.`
      : `Na fila para retomar: ${sessoes(aFrente)} do seu time à frente.`;
  }
  if (aFrente === 1 && frente) {
    // O prazo só aparece quando o motor diz que a pausada guarda a vez.
    if (frente.status === "paused" && frente.holds_slot === true) {
      return nome
        ? `Na fila: a sessão de ${nome} está pausada. A sua começa em até 10 min.`
        : "Na fila: começa em até 10 min ou quando a sessão à frente terminar.";
    }
    if (frente.status === "awaiting") {
      return nome
        ? `Na fila: a sessão de ${nome} espera uma validação.`
        : "Na fila: a sessão à frente espera uma validação.";
    }
    if (nome) return `Na fila: a sessão de ${nome} está à frente.`;
  }
  return `Na fila: ${sessoes(aFrente)} do seu time à frente.`;
}

/** F10: a linha da fase no chat, sem cronômetro. */
export const LINHA_DA_FASE_NA_FILA = "Na fila · aguardando a vez";

/** F11: a aba Arquivos na fila. */
export const ARQUIVOS_NA_FILA = { titulo: "Na fila", detalhe: "Começa sozinha quando chegar a vez" } as const;

/** F12: o campo do chat na fila. */
export const CAMPO_NA_FILA = "Traga um contexto novo; ele entra desde a fase 1…";

/** R4: a aba Arquivos na fila para retomar. A sessão já começou: ela continua, não começa. */
export const ARQUIVOS_NA_FILA_PARA_RETOMAR = {
  titulo: "Na fila",
  detalhe: "Continua de onde parou quando chegar a vez",
} as const;

/** R5: o campo do chat na fila para retomar. */
export const CAMPO_NA_FILA_PARA_RETOMAR = "Pergunte ou traga um contexto novo…";

/** F13: a ação da faixa, antes e depois de aceita. */
export const AVISAR_QUANDO_COMECAR = { pedir: "Avisar quando começar", ativado: "Aviso ativado" } as const;

/* ── 3. Sala, a sessão começou ────────────────────────────────────────────────────── */

/** C1 a C4. */
export const SESSAO_COMECOU = {
  aviso: "Chegou a vez: o squad começou a trabalhar.",
  toast: "Sua sessão começou",
  tituloDaAba: (nomeDaSessao: string): string => `Começou · ${nomeDaSessao}`,
  notificacao: { titulo: "Sua sessão começou", corpo: "O squad saiu da fila e está trabalhando." },
} as const;

/* ── 4 e 5. Sala, pausa e retomar sem a vez ───────────────────────────────────────── */

/** P7. */
export const AVISO_DA_PAUSA = { pausou: "Sessão pausada.", retomou: "Sessão retomada." } as const;

/** P6: a pausada perdeu a vez. */
export const AVISO_A_VEZ_PASSOU =
  "A sessão ficou pausada por mais de 10 min e a vez passou para a próxima da fila. Ela segue pausada.";

/** P8: o campo do chat na pausa. */
export const CAMPO_NA_PAUSA = "Pergunte ou traga um contexto para retomar…";

/** A faixa da pausa (P1 a P5). `esperando` = quantas sessões do cliente estão na fila. */
export function faixaDaPausa(
  estado: "pausing" | "paused",
  {
    rewind = null,
    plan = null,
    progress = null,
    vezPassou = false,
    esperando = 0,
  }: {
    rewind?: SquadRewind | null;
    plan?: SquadPlan | null;
    progress?: SquadProgress | null;
    vezPassou?: boolean;
    esperando?: number;
  } = {},
): string {
  if (estado === "pausing") return "Pausando. O squad termina o passo atual e para.";
  const onde = progress ? `Pausada na fase ${progress.index} · ${progress.name}.` : "Sessão pausada.";
  // O aviso vem antes do clique: quem retoma sem a vez entra na fila.
  if (vezPassou) return `${onde} A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila.`;
  if (rewind) {
    const nome = plan?.phases.find((f) => f.index === rewind.desde_fase)?.name;
    return `Pausada. Ao retomar, o squad refaz desde a fase ${rewind.desde_fase}${nome ? ` (${nome})` : ""}.`;
  }
  if (esperando === 1) return `${onde} Uma pessoa do seu time espera na fila.`;
  if (esperando > 1) return `${onde} ${esperando} pessoas do seu time esperam na fila.`;
  return `${onde} Ao mandar uma mensagem, o squad retoma.`;
}

/** R3: o aviso do sistema quando o retomar cai na fila. */
export function avisoDeFilaParaRetomar(progress: SquadProgress | null | undefined): string {
  const onde = progress ? ` da fase ${progress.index} · ${progress.name}` : "";
  return `Sessão na fila para retomar. O squad continua${onde} quando chegar a vez.`;
}

/* ── 6. Sala, gate ────────────────────────────────────────────────────────────────── */

/** G1. */
export const VEU_DO_GATE = "O squad precisa da sua validação no chat.";

/** G2 a G4: a segunda linha do véu, quando há sessão do cliente esperando na fila. */
export function segundaLinhaDoGate(fila: LeituraDaFila): string | null {
  const n = fila.esperando.length;
  if (n === 0) return null;
  if (n > 1) return `${n} pessoas do seu time esperam esta validação para começar.`;
  const nome = primeiroNome(fila.esperando[0].created_by_name);
  return nome
    ? `${nome} espera esta validação para começar.`
    : "Uma pessoa do seu time espera esta validação para começar.";
}

/** G5: a vez passou com a sessão parada no gate. */
export const GATE_SEM_A_VEZ = "A vez passou para outra sessão do seu time. Depois da validação, esta entra na fila.";

/* ── 7. Biblioteca ────────────────────────────────────────────────────────────────── */

/** A faixa no topo da biblioteca (B1 a B4), ou `null` sem nada em andamento nem na fila (B5). */
export function faixaDaBiblioteca(fila: LeituraDaFila): string | null {
  const partes: string[] = [];
  const s = fila.emAndamento;
  if (s?.status === "paused") {
    partes.push("1 pausada");
  } else if (s) {
    const nome = primeiroNome(s.created_by_name);
    partes.push(nome ? `sessão de ${nome} em andamento` : "1 em andamento");
  }
  if (fila.naFila.length > 0) partes.push(`${fila.naFila.length} na fila`);
  return partes.length > 0 ? `Agora: ${partes.join(" · ")}` : null;
}

const MINUTO_MS = 60_000;

/** B8 e B9: "Pausada há 12 min" quando o motor manda o horário. */
function seloDaPausada(pausedAt: string | null | undefined, agora: number): string {
  const desde = pausedAt ? new Date(pausedAt).getTime() : Number.NaN;
  const minutos = Math.floor((agora - desde) / MINUTO_MS);
  if (!Number.isFinite(minutos) || minutos < 1) return "Pausada";
  return minutos < 60 ? `Pausada há ${minutos} min` : `Pausada há ${Math.floor(minutos / 60)} h`;
}

/** B11 a B16: o motivo da espera de quem está na fila. */
function seloDaFila(s: SessaoDaFila, fila: LeituraDaFila): string {
  const aFrente = s.queue_position ?? 0;
  if (aFrente > 1) return `Na fila · ${aFrente} à frente`;
  const frente = fila.emAndamento;
  if (frente?.status === "awaiting") return "Na fila · espera uma validação";
  if (frente?.status === "paused") return "Na fila · espera uma sessão pausada";
  if (frente) {
    const nome = primeiroNome(frente.created_by_name);
    return nome ? `Na fila · atrás da sessão de ${nome}` : "Na fila · espera a sessão em andamento";
  }
  // Uma à frente é, por definição, a que está em andamento, mesmo fora da lista lida.
  return aFrente === 1 ? "Na fila · espera a sessão em andamento" : "Na fila";
}

/**
 * O selo da sessão na biblioteca (B6 a B18), ou `null` para a concluída, que não leva selo.
 * A lista é do time inteiro: o selo não diz "você".
 */
export function seloDaSessao(
  s: SessaoDaFila,
  fila: LeituraDaFila,
  { saindo = false, agora = Date.now() }: { saindo?: boolean; agora?: number } = {},
): string | null {
  if (saindo && s.status === "queued") return "Saindo da fila…";
  if (saindo && (s.status === "paused" || s.status === "awaiting")) return "Encerrando…";
  switch (s.status) {
    case "running":
      return "Em andamento";
    case "awaiting":
      return "Em andamento · aguardando resposta";
    case "paused":
      return fila.semAVez.includes(s.id) ? "Pausada · volta pela fila" : seloDaPausada(s.paused_at, agora);
    case "queued":
      return seloDaFila(s, fila);
    case "interrupted":
      return "Encerrada";
    case "error":
      return "Erro na execução";
    default:
      return null;
  }
}

/* ── 8. Menu ⋯ da sessão na biblioteca ────────────────────────────────────────────── */

export interface TextosDeEncerrar {
  /** O item do menu e o botão que confirma. */
  acao: string;
  titulo: string;
  descricao: string;
  /** O toast quando o motor recusa. */
  falha: string;
}

/** M1 e M2 (o item), M5 e M6 (o diálogo), M7 e M8 (a falha). */
export const ENCERRAR: Record<"sessao" | "fila", TextosDeEncerrar> = {
  sessao: {
    acao: "Encerrar sessão",
    titulo: "Encerrar esta sessão?",
    descricao:
      "O que o squad já produziu fica salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada.",
    falha: "Não foi possível encerrar a sessão. Tente novamente.",
  },
  fila: {
    acao: "Sair da fila",
    titulo: "Sair da fila?",
    descricao:
      "A sessão ainda não começou e não volta para a fila depois. Para rodar o desafio, comece uma sessão nova.",
    falha: "Não foi possível sair da fila. Tente novamente.",
  },
};

/** Qual encerrar a sessão oferece no menu (M1 a M4): pausada ou no gate, encerrar; na fila,
    sair da fila; rodando, nenhum (pausa primeiro, na sala); terminada, nenhum. */
export function encerrarDaSessao(status: SessaoDaFila["status"]): "sessao" | "fila" | null {
  if (status === "queued") return "fila";
  if (status === "paused" || status === "awaiting") return "sessao";
  return null;
}
