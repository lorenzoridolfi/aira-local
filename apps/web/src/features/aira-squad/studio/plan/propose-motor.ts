import { apiFetch } from "@/lib/api";
import type {
  StudioAgent,
  StudioPhase,
  StudioRecipeRole,
} from "../lib/studio-types";
import { SPEC_BASE, slugDe, unico } from "./propose";
import { corpoDoSquad, modoDaTela, type ModoDaTela, type SquadDaTela } from "./squad-da-tela";
import type {
  EntradaDaProposta,
  PropostaDeAssento,
  ProporSquad,
  SquadProposal,
} from "./proposal";

/**
 * O assistente de composição pelo MOTOR: `POST /squad/studio/propose`
 * (`api-ai-squad/src/routes/studio.py`), que lê o bloco 1 inteiro, monta o
 * pedido com o acervo do corpus e devolve uma proposta já conferida contra
 * ele. Aqui ela vira o `SquadProposal` que o plano aplica — o MESMO contrato
 * do stub (`propose.ts`), com `origem: "motor"`.
 *
 * O motor fala de assentos e fases por id; o plano fala de `roleId` e
 * `phaseId`. A tradução é só nome: o assento vira o assento do processo
 * próprio do squad, a fase vira `StudioPhase` a partir do `SPEC_BASE`, e o
 * agente que o motor declarou como lacuna nasce em rascunho, como no stub
 * (PRD P5: lacuna, nunca plausibilidade).
 *
 * Sempre `tipo: "novo"`: o processo proposto é do squad, mesmo quando o motor
 * partiu de um squad que existe (`baseadoEm`). É o desenho N1 — o processo
 * vive dentro do squad — e poupa a tela de casar os assentos do motor com os
 * de um processo do acervo, que têm outros nomes.
 */

/** O que o motor responde. Espelho de `studio_compose.validar`. */
export interface PropostaDoMotor {
  resumo: string;
  baseadoEm: { squad: string; nome: string; motivo: string } | null;
  assentos: {
    assento: string;
    foco: string;
    arquetipo: string;
    agente: string | null;
    novo: { nome: string; descricao: string } | null;
    motivo: string;
  }[];
  fases: {
    slug: string;
    nome: string;
    primitiva: string;
    participantes: string[];
    tarefa: string;
    motivo: string;
  }[];
  entregavel: { template: string | null; modulos: string[]; motivo: string };
  /** Só quando o pedido levou o squad da tela (AD-49). */
  modo?: ModoDaTela;
}

export interface TransporteDaProposta {
  token: string | null;
  headers?: Record<string, string>;
}

/** O corpo do pedido: os campos do bloco 1, com os nomes que a rota usa, e o squad
    da tela quando há o que preservar (AD-49). Rascunho em branco vai como antes. */
export function corpoDoPedido(entrada: EntradaDaProposta) {
  return {
    decisao: entrada.objectiveChain.decision.trim(),
    objetivo: entrada.objectiveChain.goal.trim(),
    verdade: entrada.objectiveChain.truth.trim(),
    contexto: entrada.context.trim(),
    descricao: entrada.description.trim(),
    ...(entrada.squad ? { squad: corpoDoSquad(entrada.squad) } : {}),
  };
}

/** Um agente que o motor declarou como lacuna nasce em rascunho, como no stub (PRD P5). */
function agenteNovo(
  assento: PropostaDoMotor["assentos"][number],
  usados: Set<string>,
  decisao: string,
): StudioAgent {
  const nome = assento.novo?.nome?.trim() || assento.foco || assento.assento;
  return {
    slug: unico(`especialista-${slugDe(nome)}`, usados),
    name: nome,
    archetype: assento.arquetipo,
    description: assento.novo?.descricao?.trim() || `Proposto para: ${decisao}`,
    model: null,
    persona: "",
    origin: "panel",
    tensions: [],
    methodBindings: [],
    dossierBindings: [],
  };
}

/**
 * O modo `completar` no contrato do plano: só os assentos vagos, cada um com o
 * papel do processo de origem e as fases em que entrava. O motor responde na
 * ordem do pedido, então o assento N da resposta é o assento N da tela; fases e
 * ocupados voltam como foram e não são lidos.
 */
export function completarDoMotor(
  resposta: PropostaDoMotor,
  squad: SquadDaTela,
  agentesDoAcervo: readonly StudioAgent[],
  decisao: string,
): SquadProposal {
  const usados = new Set(agentesDoAcervo.map((a) => a.slug));
  const elenco: PropostaDeAssento[] = [];
  const fases: Record<string, string[]> = {};
  for (const vago of squad.vagos) {
    const assento = resposta.assentos[vago.indice];
    if (!assento) continue;
    const { roleId } = vago.papel;
    elenco.push({
      roleId,
      agente: assento.agente
        ? { tipo: "acervo", slug: assento.agente }
        : { tipo: "novo", draft: agenteNovo(assento, usados, decisao) },
      motivo: assento.motivo,
    });
    for (const phaseId of vago.fases) fases[phaseId] = [...(fases[phaseId] ?? []), roleId];
  }
  const preenchidos = new Set(elenco.map((a) => a.roleId));
  return {
    resumo: resposta.resumo,
    origem: "motor",
    modo: "completar",
    processo: {
      tipo: "completar",
      roles: squad.vagos.map((v) => v.papel).filter((r) => preenchidos.has(r.roleId)),
      fases,
    },
    elenco,
    entregavel: { modulos: [], motivo: resposta.entregavel.motivo },
  };
}

/** `completo`: a mesa do processo já está cheia, e não há o que aplicar. */
function nadaACompletar(resposta: PropostaDoMotor): SquadProposal {
  return {
    resumo: resposta.resumo,
    origem: "motor",
    modo: "completo",
    processo: { tipo: "completar", roles: [], fases: {} },
    elenco: [],
    entregavel: { modulos: [], motivo: resposta.entregavel.motivo },
  };
}

/** A resposta do motor no contrato do plano. Pura, para o teste ver a tradução. */
export function propostaDoMotor(
  resposta: PropostaDoMotor,
  agentesDoAcervo: readonly StudioAgent[],
  decisao: string,
): SquadProposal {
  const usados = new Set(agentesDoAcervo.map((a) => a.slug));
  const roles: StudioRecipeRole[] = resposta.assentos.map((a, i) => ({
    roleId: a.assento,
    archetype: a.arquetipo,
    hint: a.foco,
    minCount: 1,
    maxCount: 1,
    ordinal: i,
  }));
  const elenco: PropostaDeAssento[] = resposta.assentos.map((a) => {
    if (a.agente) {
      return { roleId: a.assento, agente: { tipo: "acervo", slug: a.agente }, motivo: a.motivo };
    }
    return {
      roleId: a.assento,
      agente: { tipo: "novo", draft: agenteNovo(a, usados, decisao) },
      motivo: a.motivo,
    };
  });

  const modulos = resposta.entregavel.modulos;
  const phases: StudioPhase[] = resposta.fases.map((f, i) => ({
    phaseId: f.slug,
    ordinal: i,
    spec: {
      ...SPEC_BASE,
      name: f.nome,
      primitive: f.primitiva,
      participants: f.participantes,
      task: f.tarefa,
      rationale: { proposta: f.motivo },
      /* Quem alimenta o entregável é a síntese, como no stub. */
      ...(f.primitiva === "synthesis" && modulos.length > 0
        ? { fields: { notes: {}, example: null, perUnit: null, phaseLevel: [], readoutBlock: modulos } }
        : {}),
    },
  }));

  const resumo = resposta.baseadoEm
    ? `${resposta.resumo} (a partir de ${resposta.baseadoEm.nome})`
    : resposta.resumo;
  return {
    resumo,
    origem: "motor",
    processo: { tipo: "novo", roles, phases },
    elenco,
    entregavel: {
      modulos,
      motivo: resposta.entregavel.motivo,
      template: resposta.entregavel.template,
    },
  };
}

/** O `ProporSquad` que chama o motor. Sem token não há chamada: a rota exige
    identidade, e um 401 certo não vale a ida. */
export function proporDoMotor(transporte: TransporteDaProposta): ProporSquad {
  return async (entrada, acervo) => {
    if (!transporte.token) throw new Error("sem identidade");
    const decisao = entrada.objectiveChain.decision.trim();
    if (!decisao) return [];
    const resposta = await apiFetch<PropostaDoMotor>("/squad/studio/propose", {
      method: "POST",
      token: transporte.token,
      headers: transporte.headers,
      body: JSON.stringify(corpoDoPedido(entrada)),
    });
    if (resposta.modo === "completo") return [nadaACompletar(resposta)];
    if (resposta.modo === "completar" && entrada.squad) {
      return [completarDoMotor(resposta, entrada.squad, acervo.agents, decisao)];
    }
    return [propostaDoMotor(resposta, acervo.agents, decisao)];
  };
}

/** O primeiro que responder com proposta. Quem falha ou volta vazio passa a
    vez: o motor fora do ar cai no stub, e a tela diz que foi exemplo.

    Só quando o motor ia compor (AD-49). Com processo na tela, o stub
    reescreveria o squad inteiro no lugar de completar a mesa: a falha chega a
    quem chamou, e o rascunho fica como está. */
export function comReserva(primeiro: ProporSquad, reserva: ProporSquad): ProporSquad {
  return async (entrada, acervo) => {
    if (modoDaTela(entrada.squad) !== "compor") return primeiro(entrada, acervo);
    try {
      const propostas = await primeiro(entrada, acervo);
      if (propostas.length > 0) return propostas;
    } catch {
      /* segue para a reserva */
    }
    return reserva(entrada, acervo);
  };
}
