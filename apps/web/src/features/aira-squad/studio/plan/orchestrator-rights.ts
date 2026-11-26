import type { OrchestratorRightId, OrchestratorRights, StudioSquad } from "../lib/studio-types";

/* Reexportados daqui: o tipo mora no contrato de dados (`studio-types`, o
   espelho do `entities.py`), mas quem consome é esta camada — e um consumidor
   que importa o id de um arquivo e as regras de outro se desencontra na
   primeira renomeada. */
export type { OrchestratorRightId, OrchestratorRights };

/**
 * O que o orquestrador pode fazer SOZINHO — os desvios que ele toma sem te
 * perguntar (prancha 02, bloco 5).
 *
 * É o preço de o processo ter deixado de ser um trilho. O desenho escolhido em
 * 04/09 foi "híbrido com direitos declarados": a sequência de fases é o plano,
 * e o orquestrador pode sair dele — mas só pelos desvios que alguém ligou, com
 * teto por sessão, e cada desvio vai para o registro com o motivo. Um
 * orquestrador que desvia sem que ninguém tenha ligado o desvio não é uma
 * feature, é imprevisibilidade.
 *
 * ⚠️ RASCUNHO LOCAL, como `objectiveChain` e `orchestratorType`: não sai no
 * YAML e o motor não lê nada disto. O manifesto recusa chave desconhecida
 * (`corpus/entities.py`, `extra="forbid"`), e os quatro desvios pedem coisas
 * que o runner ainda não sabe fazer — o registro do que falta está em
 * `docs/superpowers/specs/2026-09-04-plano-do-squad-o-que-o-motor-precisa.md`.
 *
 * ⚠️ SEM TELA desde 2026-09-10 (fim do dia). O bloco do plano
 * (`OrchestratorRightsBlock`) e a faixa da `WorkflowBand` foram removidos na
 * auditoria de campos: cinco controles e duas frases de promessa para um campo
 * sem chave (`orquestrador:` só aceita `titulo`, `squad_parser.py:304`) e sem
 * leitor. Este módulo FICA, com os testes, porque é o contrato que a tela vai
 * consumir de volta: quando o parser aceitar `orquestrador.desvios` e
 * `orquestrador.teto_de_desvios` (§2 da spec), o bloco monta sobre `rightsOf`,
 * `toggleRight` e `setCeiling` como montava, e `corpus-files.ts` passa a
 * emitir as duas chaves. Até lá, `orchestratorRights` que chegue num rascunho
 * antigo atravessa a loja intacto e não aparece em lugar nenhum.
 *
 * NÃO DECLARADO É NENHUM, e não "os dois de sempre": squad sem o campo é squad
 * cujo orquestrador segue o plano à risca. Um default que liga desvio por conta
 * própria seria exatamente a imprevisibilidade que o bloco existe para conter —
 * é a mesma lição do tri-estado do `qualityGate`, onde achatar "não declarada"
 * em "desligada" fazia o export inventar um bloco que ninguém escreveu.
 */

export interface OrchestratorRightDef {
  id: OrchestratorRightId;
  /** O rótulo é o VERBO do desvio — é o que ele faz, não o nome dele. */
  label: string;
  /** Quando ele cabe. Uma frase, visível: é regra, não ajuda de hover. */
  hint: string;
}

/**
 * Os quatro desvios, na ordem em que se decide: os dois que ficam dentro do
 * plano primeiro, os dois que mexem no plano depois.
 *
 * "Refazer uma fase" só existe porque o contrato de saída da fase é conferível.
 * Sem contrato mecânico, refazer seria a opinião do orquestrador sobre o próprio
 * trabalho — que é o que o §7.3 do PRD proíbe.
 */
export const ORCHESTRATOR_RIGHTS: OrchestratorRightDef[] = [
  {
    id: "deepen",
    label: "Aprofundar um ponto",
    hint: "Chamar um agente da mesa para detalhar algo que apareceu.",
  },
  {
    id: "redo",
    label: "Refazer uma fase",
    hint: "Quando ela não cumpriu o próprio contrato de saída.",
  },
  {
    id: "reorder",
    label: "Mudar a ordem das fases",
    hint: "O plano deixa de valer como sequência.",
  },
  {
    id: "add-phase",
    label: "Acrescentar uma fase",
    hint: "Uma fase que você não desenhou entra no meio da sessão.",
  },
];

/** O teto que o primeiro desvio ligado traz junto. Um número, não "sem
    limite": desvio sem teto é o trilho de volta pelo avesso. */
export const TETO_PADRAO = 3;

export const SEM_DIREITOS: OrchestratorRights = { allowed: [], ceiling: 0 };

/** Os direitos deste squad. Ausente = nenhum (ver a nota do módulo). */
export function rightsOf(squad: Pick<StudioSquad, "orchestratorRights">): OrchestratorRights {
  return squad.orchestratorRights ?? SEM_DIREITOS;
}

export function isAllowed(
  squad: Pick<StudioSquad, "orchestratorRights">,
  id: OrchestratorRightId,
): boolean {
  return rightsOf(squad).allowed.includes(id);
}

/**
 * Liga ou desliga um desvio, mantendo a ordem de `ORCHESTRATOR_RIGHTS` — a lista
 * é lida na tela e no canvas, e duas ordens dariam duas leituras do mesmo dado.
 *
 * O teto anda junto porque não é campo independente: ele só significa alguma
 * coisa quando existe desvio para contar. Ligar o primeiro traz o teto padrão;
 * desligar o último devolve o teto a zero, senão o squad guardaria um "teto de
 * 3" de desvio nenhum.
 */
export function toggleRight(
  squad: StudioSquad,
  id: OrchestratorRightId,
  ligado: boolean,
): StudioSquad {
  const atual = rightsOf(squad);
  const jaEsta = atual.allowed.includes(id);
  if (jaEsta === ligado) return squad;
  const allowed = ORCHESTRATOR_RIGHTS.map((d) => d.id).filter((d) =>
    d === id ? ligado : atual.allowed.includes(d),
  );
  const ceiling =
    allowed.length === 0 ? 0 : atual.ceiling > 0 ? atual.ceiling : TETO_PADRAO;
  return { ...squad, orchestratorRights: { allowed, ceiling } };
}

/** Escreve o teto. Nunca abaixo de 1 enquanto houver desvio ligado: teto zero
    com desvio ligado é o mesmo que desvio nenhum, dito de um jeito que a tela
    não consegue explicar. */
export function setCeiling(squad: StudioSquad, teto: number): StudioSquad {
  const atual = rightsOf(squad);
  if (atual.allowed.length === 0) return squad;
  const ceiling = Math.max(1, Math.round(teto));
  if (ceiling === atual.ceiling) return squad;
  return { ...squad, orchestratorRights: { ...atual, ceiling } };
}

/**
 * A frase dos desvios no canvas (prancha 03, faixa "desvios permitidos").
 *
 * Faixa e não fio: "pode aprofundar entre quaisquer duas fases" desenhado como
 * fio seria um fio de todos para todos — verdade e ilegível. A faixa diz a
 * mesma coisa em uma linha.
 */
export function deviationSummary(squad: Pick<StudioSquad, "orchestratorRights">): string {
  const { allowed, ceiling } = rightsOf(squad);
  if (allowed.length === 0) return "O orquestrador segue o plano à risca.";
  const verbos = ORCHESTRATOR_RIGHTS.filter((d) => allowed.includes(d.id)).map((d) => d.label);
  return `${verbos.join(" · ")} · teto de ${ceiling} por sessão`;
}
