/**
 * O PLANO como derivação pura do rascunho (prancha 02).
 *
 * A tela do plano não guarda nada de si: ela lê o mesmo squad e o mesmo
 * processo que o canvas desenha, e responde as cinco perguntas da §6.5 na ordem
 * em que se pensa. Se uma resposta precisa de um campo novo, o campo é do
 * squad — não desta tela.
 *
 * Por que a ordem mudou: até 04/09 o compor mostrava os blocos na ordem em que
 * o ARQUIVO guarda (identidade, elenco, processo, resultado), e o entregável —
 * que é a primeira pergunta da §6.5 — era o último bloco. Aqui decisão e
 * entregável abrem, e a verificação fecha.
 */

import { registraPorParticipante } from "../lib/studio-types";
import type {
  Participation,
  StudioPhase,
  StudioRecipe,
  StudioSquad,
} from "../lib/studio-types";
import {
  PARTICIPATION_LABEL,
  paraComVoce,
  participationOf,
  participationReasons,
} from "../compose/phase-run-mode";
import { templateDoSquad } from "../lib/templates";
import { fraseDeValidacao } from "../lib/roteiro-de-chat";
import { nomeDoArtefato, seatInPhase } from "../compose/page/phase-module";

/** As fases na ordem de exibição — `ordinal`, nunca a posição no array. */
export function fasesEmOrdem(recipe: StudioRecipe): StudioPhase[] {
  return [...recipe.phases].sort((a, b) => a.ordinal - b.ordinal);
}

/**
 * Um bloco do entregável: o que o cliente lê no fim, e de que fase ele veio.
 *
 * Sai de `fields.readout_block` + `fields.per_unit` da fase, que é onde o corpus
 * já declara isto — não de um campo novo. Três formas convivem no corpus e as
 * três são lidas aqui: uma string (um bloco), uma lista (vários) e `(raiz)`, que
 * é a fase que escreve o entregável inteiro — nela cada campo de `per_unit` vira
 * um bloco, porque é assim que ele aparece na página final.
 *
 * Bloco com ponto no nome (`processo.divergencia_por_lente`) é da seção de
 * bastidores do readout: o cliente recebe, mas não é o que ele pediu. Ele é
 * separado na tela, não escondido.
 */
export interface DeliverableItem {
  key: string;
  name: string;
  /** Os campos que o bloco carrega. Vazio quando o bloco É um campo. */
  fields: string[];
  fromPhase: { index: number; name: string };
  /** A fase abre uma linha por AGENTE (família `fanout` com mais de um
      sentado). Conta gente, e não assento: no comitê de crise os três
      painelistas dividem o mesmo assento `panelist`, e contar assentos diria
      "uma linha" onde o motor abre três. */
  perAgent: boolean;
  /** Seção de bastidores do readout, e não o que a sessão foi fazer. */
  backstage: boolean;
}

function textos(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string" && x.trim() !== "") : [];
}

/** O nome do bloco tal como ele aparece: sem o caminho, com hífen e underscore
    virando espaço. Mesma política do `nomeDoArtefato` — o que o corpus escreveu
    sem acento continua sem acento, porque acentuar exigiria uma tabela de nomes,
    que é decisão de quem escreve o processo, não da tela. */
function rotulo(bruto: string): string {
  return nomeDoArtefato(bruto.split(".").pop() ?? bruto);
}

export function deliverableItems(recipe: StudioRecipe, squad: StudioSquad): DeliverableItem[] {
  const itens: DeliverableItem[] = [];
  fasesEmOrdem(recipe).forEach((phase, i) => {
    const spec = phase.spec;
    const cru = spec.fields?.readoutBlock;
    const blocos =
      typeof cru === "string" && cru.trim() !== "" ? [cru.trim()] : textos(cru);
    if (blocos.length === 0) return;

    const campos = textos(spec.fields?.perUnit);
    /* Quantos AGENTES a fase põe para produzir. Era `members.filter(m =>
       assentos.includes(m.role))`, o que só funcionava enquanto `participants`
       era lista de assento; desde 2026-09-10 uma entrada de lá pode ser o slug
       de um agente, e a conta por assento devolvia zero. `seatInPhase` resolve
       as três formas, e a pergunta continua a mesma: este membro entra? */
    const sentados = squad.members.filter((m) =>
      seatInPhase(spec.participants, m.role, { slug: m.agentSlug }),
    ).length;
    const perAgent = registraPorParticipante(spec.primitive) && sentados > 1;
    const fromPhase = { index: i + 1, name: spec.name || phase.phaseId };

    for (const bloco of blocos) {
      /* `(raiz)` é a fase que escreve o entregável inteiro: cada campo dela é
         um bloco da página final, e um item só chamado "raiz" não diria nada. */
      if (bloco === "(raiz)") {
        for (const campo of campos) {
          itens.push({
            key: `${phase.phaseId}:${campo}`,
            name: rotulo(campo),
            fields: [],
            fromPhase,
            perAgent,
            backstage: false,
          });
        }
        continue;
      }
      itens.push({
        key: `${phase.phaseId}:${bloco}`,
        name: rotulo(bloco),
        fields: campos,
        fromPhase,
        perAgent,
        backstage: bloco.includes("."),
      });
    }
  });
  return itens;
}

/**
 * Cada fase e o grau de interação humana nela, na ordem do processo.
 *
 * Era o bloco 4 do plano ("Onde você entra"), removido em 2026-09-10: a
 * sessão inteira numa leitura só passou a ser o ícone de checkpoint na fila
 * do bloco 3, mais a contagem no resumo dele. Sobrou o galho do Processo no
 * sumário (`ComposeView`), que lê daqui quais fases param com você.
 *
 * Uma parada em três fases é uma leitura; um interruptor por fase é um detalhe.
 * Por isso o bloco lista TODAS as fases, inclusive as automáticas: o que se lê
 * aqui é o ritmo da sessão, e uma lista só com as paradas esconderia o silêncio
 * entre elas.
 */
export interface EntryPoint {
  phaseId: string;
  index: number;
  name: string;
  mode: Participation;
  modeLabel: string;
  /** O que o grau faz NESTA fase. Vazio quando não há interação humana. */
  reason: string;
}

export function entryPoints(recipe: StudioRecipe): EntryPoint[] {
  return fasesEmOrdem(recipe).map((phase, i) => {
    const mode = participationOf(phase.spec);
    const temParticipante = phase.spec.participants.length > 0;
    /* A conta das frases virou função própria em 2026-09-09: o formulário da
       fase mostra as MESMAS, e duas cópias divergiriam. Daqui sai só a do
       grau ATUAL: as outras são do seletor, que vive na fase. */
    const reasons = participationReasons(phase.spec.primitive, temParticipante);
    return {
      phaseId: phase.phaseId,
      index: i + 1,
      name: phase.spec.name || phase.phaseId,
      mode,
      modeLabel: PARTICIPATION_LABEL[mode],
      // Todo grau com gente tem frase, inclusive os dormentes de uma fase antiga:
      // a fila do plano diz o que aquela fase declara, não o que a tela oferece.
      reason: mode === "none" ? "" : reasons[mode],
    };
  });
}

/** Quantas fases param com você: a segunda metade do resumo do bloco 3
    desde 2026-09-10 ("3 fases · 1 para com você"). Conta os três graus que
    pausam; quem só acompanha (`observe`) não para a fase. */
export function pausasDe(recipe: StudioRecipe): number {
  return entryPoints(recipe).filter((e) => paraComVoce(e.mode)).length;
}

/** Como um bloco do plano está: o resumo curto e se falta decisão nele. */
export interface PlanBlockState {
  /** O id do bloco em `PLAN_NAV` — o mesmo que ancora a rolagem. */
  id: string;
  /** Resumo do bloco fechado ("3 agentes", "sem critério"). */
  status?: string;
  /** Falta uma decisão aqui. Desenha em tom de aviso, e o sumário não dá check. */
  pendente: boolean;
  /** O bloco já tem resposta. Diferente de `!pendente`: Entregável e
      Verificação nunca são pendentes, mas só estão respondidos quando há
      fases. */
  respondido: boolean;
  /** O bloco pode ser visto e respondido: já tem resposta, ou todos os
      anteriores têm. Falso esconde o bloco do plano e apaga a etapa no
      índice (ver `disponiveis`). */
  disponivel: boolean;
}

/**
 * O estado dos CINCO blocos, na ordem de `PLAN_NAV`.
 *
 * Fonte única de propósito: o `status`/`pendente` de cada bloco era calculado
 * inline no JSX do `PlanContent`, e o sumário da lateral (`PlanOutline`)
 * precisa do MESMO dado para dizer o que já está respondido. Duas contas
 * divergiriam na primeira mudança de regra — é a mesma razão de `PLAN_NAV`
 * existir para os rótulos.
 *
 * Entregável e Verificação nunca são pendentes: sem forma o entregável sai em
 * markdown, e `null` na verificação é desligada. Os dois são respostas
 * válidas, e o resumo diz qual está valendo.
 *
 * `disponivel` é a ordem de preenchimento (2026-09-08, pedido do usuário para
 * o montar do zero): um bloco VAZIO só se responde depois dos anteriores. O
 * que já tem resposta nunca some — os squads do corpus não declaram decisão,
 * e esconder a mesa deles por isso seria punir quem já respondeu. Num squad
 * em branco o plano cresce conforme se responde, como o /new faz com a
 * primeira pergunta.
 */
export function planBlockStates(squad: StudioSquad, recipe: StudioRecipe): PlanBlockState[] {
  const decisao = (squad.objectiveChain?.decision ?? "").trim();
  const fases = fasesEmOrdem(recipe);
  const paradas = pausasDe(recipe);
  const gate = squad.qualityGate;
  const regras = squad.posture?.length ?? 0;
  const modulos = squad.deliverableModules?.length ?? 0;

  const temFases = fases.length > 0;
  const temMesa = squad.members.length > 0;
  return disponiveis([
    {
      id: "sobre",
      status: decisao ? undefined : "sem decisão",
      pendente: !decisao,
      respondido: Boolean(decisao),
    },
    /* As REGRAS DA MESA entram no resumo da Mesa desde 2026-09-11, quando a
       postura veio do bloco Orquestrador para cá. Só quando há alguma: "sem
       regras" ao lado de "0 agentes" seria dizer o vazio duas vezes. */
    {
      id: "mesa",
      status: [
        `${squad.members.length} ${squad.members.length === 1 ? "agente" : "agentes"}`,
        regras > 0 ? `${regras} ${regras === 1 ? "regra" : "regras"}` : null,
      ]
        .filter((x): x is string => x !== null)
        .join(" · "),
      pendente: !temMesa,
      respondido: temMesa,
    },
    {
      id: "processo",
      /* A contagem de pausas entrou aqui em 2026-09-10, quando o bloco 4 saiu:
         o resumo do processo passa a dizer as duas coisas que se decidem nele,
         quantas fases são e quantas param com você. Sem fases não há o que
         pausar, e o resumo fica só com a contagem. */
      status: !temFases
        ? "0 fases"
        : `${fases.length} ${fases.length === 1 ? "fase" : "fases"} · ${
            paradas === 0
              ? "sem pausas"
              : `${paradas} para com você`
          }`,
      pendente: !temFases,
      respondido: temFases,
    },
    /* O Entregável nunca é pendente: sem template o motor entrega os
       artefatos das fases em markdown (`Squad.deliverable_template = None`),
       e com template sem escolha vale a lista do layout. Os dois são resposta
       válida, e o resumo diz qual das três vai acontecer. `respondido:
       temFases` porque sem fases não há de onde vir entregável. O template é
       o do SQUAD, com a receita como fallback (`templateDoSquad`, 10/09). */
    {
      id: "entregavel",
      status: !templateDoSquad(squad, recipe)
        ? "markdown"
        : modulos > 0
          ? `${modulos} ${modulos === 1 ? "componente" : "componentes"}`
          : "pela estrutura",
      pendente: false,
      respondido: temFases,
    },
    /* O bloco Orquestrador morou aqui de 10/09 a 11/09, entre o Entregável e
       a Verificação: a postura foi para o resumo da Mesa (acima) e o roteiro
       por fase deixou de ser contado, porque é uma linha do mapa de tarefas
       da fase, como a de qualquer assento. Os direitos de desvio, que ele
       trouxe de antes, continuam sem chave e sem leitor
       (`orchestrator-rights.ts` guarda o contrato). */

    /* O resumo diz o que a sessão VAI fazer, como os campos do bloco: ligada
       ou não, e com ela ligada, contra o quê. */
    {
      id: "verificacao",
      /* `null` e `false` dizem a MESMA palavra, "desligada" (2026-09-10, fim
         do dia): as duas levam a nenhuma verificação na sessão, e o
         interruptor da tela mostra desligado nas duas.

         NUNCA pendente, como o Entregável (usuário, 10/09, noite). Até aqui
         `enabled !== null` respondia o bloco, e ligada sem rubrica já contava
         como resposta (é modo suportado: `verification.py:160`). O segmento
         Desligada · Ligada tinha o gesto de confirmar o desligado; o Switch
         que o substituiu não tem, e cobrar a resposta obrigaria a ligar e
         desligar só para calar o sumário. `respondido: temFases` pelo mesmo
         motivo do Entregável: sem processo não há entregável a conferir, e o
         bloco espera o plano chegar até ele. */
      status: [
        gate.enabled !== true
          ? "desligada"
          : gate.rubric?.trim()
            ? `ligada · ${gate.rubric.trim()}`
            : "ligada · dimensões padrão",
        /* O roteiro de chat mora no mesmo bloco (29/10): enquanto a proposta da Flint
           espera o autor, o resumo diz quantas mensagens faltam validar. */
        fraseDeValidacao(squad),
      ]
        .filter(Boolean)
        .join(" · "),
      pendente: false,
      respondido: temFases,
    },
  ]);
}

/**
 * Quem pode ser visto: o que já tem resposta, sempre; o que está vazio, só
 * quando todos os anteriores têm resposta. A exceção é o par Mesa · Processo,
 * que abre junto: o processo é quem declara os assentos da mesa, "usar um
 * processo que já existe" preenche a mesa a partir dele e "Sugerir squad"
 * escreve os dois de uma vez. Exigir a mesa antes do processo obrigaria a
 * inventar assentos à mão para só depois poder reaproveitar um processo que
 * já os traz.
 */
function disponiveis(blocos: Omit<PlanBlockState, "disponivel">[]): PlanBlockState[] {
  return blocos.map((bloco, i) => {
    const anteriores = blocos
      .slice(0, i)
      .filter((b) => !(bloco.id === "processo" && b.id === "mesa"));
    return { ...bloco, disponivel: bloco.respondido || anteriores.every((b) => b.respondido) };
  });
}
