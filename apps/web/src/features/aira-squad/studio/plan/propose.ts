import { termos } from "../create/create-squad-ranking";
import { afinidadeComAssento, pontuar } from "../lib/agentes-e-componentes";
import { fasesQueAlimentam, modulosDisponiveis } from "../lib/modulos";
import type {
  PhaseSpec,
  StudioAgent,
  StudioPhase,
  StudioRecipe,
  StudioRecipeRole,
  StudioSquad,
} from "../lib/studio-types";
import type {
  EntradaDaProposta,
  PropostaDeAssento,
  ProporSquad,
  SquadProposal,
} from "./proposal";
import { rankRecipes } from "./rank-recipes";

/**
 * O stub do assistente de composição: determinístico, sobre o acervo, e
 * DECLARADO como exemplo na tela. Existe para a UI fechar antes do motor
 * (acordo de 02/09), com o mesmo contrato que o endpoint terá.
 *
 * Regras que já valem aqui e não mudam quando o motor chegar:
 *  - a síntese é sempre a última fase (forma obrigatória do pipeline);
 *  - assento sem lente no acervo vira agente NOVO em rascunho, nunca um
 *    agente "parecido" (lacuna, não plausibilidade: PRD P5);
 *  - o entregável só declara o que o elenco traz e uma fase alimenta (a
 *    chain método gera → elenco traz → squad escolhe → fase alimenta).
 *
 * O casamento é por palavras em comum, como o `rankSquads` de /new, e não
 * finge ser mais que isso.
 */

/** O ponto de partida de toda fase proposta — o stub e o motor
    (`propose-motor.ts`) partem do mesmo, para a fase nascer igual à criada à mão. */
export const SPEC_BASE: Omit<PhaseSpec, "name" | "primitive" | "participants" | "rationale"> = {
  variant: null,
  tasks: {},
  rounds: [],
  slots: {},
  gate: null,
  hitl: false,
  artifact: null,
  fields: null,
  /* Mesmo ponto de partida da fase criada à mão (`SPEC_NOVA_FASE`): um dossiê
     por agente. O teto de 200 palavras que morava aqui saiu em 2026-09-15,
     junto do `SPEC_NOVA_FASE` — motivo lá. */
  inject: { dossier: 1, methods: null, record: null, direct: null, prior: [], lens: null },
  budget: null,
  units: null,
  unit: null,
  unitsFrom: null,
  consolidate: null,
  // Não por padrão (desde 14/09): a fase nova nasce sem parar com você. Era
  // `observe` até 23/09, quando os graus saíram da tela e `observe` ficou dormente.
  participation: "none",
};

/** Tudo o que o bloco 1 diz, num texto só. O contexto entra desde 23/09: o
    parágrafo sobre "BCB, Open Finance, fintech" é o que mais diz de que mesa
    se trata, e até então só a decisão, o objetivo e a verdade pesavam. */
function textoDaEntrada(entrada: EntradaDaProposta): string {
  const { goal, decision, truth } = entrada.objectiveChain;
  return [decision, goal, truth, entrada.description, entrada.context].join(" ");
}

function rankAgentes(alvo: Set<string>, agents: readonly StudioAgent[]) {
  return agents
    .map((agent) => ({
      agent,
      score: pontuar(alvo, [agent.name, agent.archetype, agent.description, ...agent.tensions]),
    }))
    .sort((a, b) => b.score - a.score || a.agent.name.localeCompare(b.agent.name, "pt-BR"));
}

export function slugDe(texto: string): string {
  return texto
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

export function unico(base: string, usados: Set<string>): string {
  let slug = base;
  for (let n = 2; usados.has(slug); n++) slug = `${base}-${n}`;
  usados.add(slug);
  return slug;
}

/** O rascunho de um especialista que o acervo não tem. Persona vazia de
    propósito: é a pessoa quem escreve a lente. */
function agenteNovo(role: StudioRecipeRole, decisao: string, usados: Set<string>): StudioAgent {
  const termo = termos(role.hint || role.archetype || role.roleId)[0] ?? role.roleId;
  return {
    slug: unico(`especialista-${slugDe(termo)}`, usados),
    name: role.hint ? role.hint.split(/[.:]/)[0].trim() : role.archetype || role.roleId,
    archetype: role.archetype || role.roleId,
    description: `Proposto para: ${decisao}`,
    model: null,
    persona: "",
    origin: "panel",
    tensions: [],
    methodBindings: [],
    dossierBindings: [],
  };
}

/**
 * Quem senta em cada assento: `minCount` (ou 1) agentes por assento, casando
 * arquétipo e `hint` do assento primeiro, depois a pontuação geral pela
 * decisão. Ninguém senta duas vezes. Sem candidato que pontue, agente novo.
 */
function elencoPara(
  roles: readonly StudioRecipeRole[],
  alvo: Set<string>,
  agents: readonly StudioAgent[],
  decisao: string,
): PropostaDeAssento[] {
  const ranking = rankAgentes(alvo, agents);
  const usados = new Set<string>();
  const slugsNovos = new Set(agents.map((a) => a.slug));
  const out: PropostaDeAssento[] = [];
  for (const role of roles) {
    const candidatos = ranking
      .map((r) => ({ ...r, afinidade: afinidadeComAssento(role, r.agent) }))
      .sort((a, b) => b.afinidade - a.afinidade || b.score - a.score);
    const vagas = Math.max(role.minCount ?? 1, 1);
    for (let i = 0; i < vagas; i++) {
      const escolhido = candidatos.find(
        (c) => !usados.has(c.agent.slug) && (c.afinidade > 0 || c.score > 0),
      );
      if (escolhido) {
        usados.add(escolhido.agent.slug);
        const por =
          escolhido.score > 0 ? "o repertório fala da decisão" : "a lente casa com o assento";
        out.push({
          roleId: role.roleId,
          agente: { tipo: "acervo", slug: escolhido.agent.slug },
          motivo: `${escolhido.agent.name}: ${por}.`,
        });
      } else {
        out.push({
          roleId: role.roleId,
          agente: { tipo: "novo", draft: agenteNovo(role, decisao, slugsNovos) },
          motivo: "Nenhuma lente do acervo cobre este assento; nasce em rascunho para você escrever.",
        });
      }
    }
  }
  return out;
}

/** Três fases na forma obrigatória: leitura por lente → confronto → síntese. */
function processoNovo(alvo: Set<string>, agents: readonly StudioAgent[], decisao: string) {
  const topo = rankAgentes(alvo, agents).slice(0, 3);
  const ids = new Set<string>();
  const roles: StudioRecipeRole[] =
    topo.length === 3
      ? topo.map((r, i) => ({
          roleId: unico(slugDe(r.agent.archetype || r.agent.slug) || `assento-${i + 1}`, ids),
          archetype: r.agent.archetype,
          hint: r.agent.description.split(/[.:]/)[0].trim(),
          minCount: 1,
          maxCount: 1,
          ordinal: i,
        }))
      : [0, 1, 2].map((i) => ({
          roleId: unico(`assento-${i + 1}`, ids),
          archetype: "",
          hint: `Lente ${i + 1} sobre: ${decisao}`,
          minCount: 1,
          maxCount: 1,
          ordinal: i,
        }));
  const todos = roles.map((r) => r.roleId);
  const fase = (
    phaseId: string,
    ordinal: number,
    name: string,
    primitive: string,
    participants: string[],
    task: string,
    motivo: string,
  ): StudioPhase => ({
    phaseId,
    ordinal,
    spec: { ...SPEC_BASE, name, primitive, participants, task, rationale: { proposta: motivo } },
  });
  return {
    roles,
    phases: [
      fase(
        "leitura",
        0,
        "Leitura por lente",
        "parallel-inquiry",
        todos,
        `Cada lente lê, sozinha: ${decisao}`,
        "Cada assento olha a decisão pela própria lente antes de ouvir os outros.",
      ),
      fase(
        "confronto",
        1,
        "Confronto",
        "round-robin",
        todos,
        `Onde as leituras se tensionam sobre: ${decisao}`,
        "As lentes precisam se tensionar antes de fechar.",
      ),
      fase(
        "sintese",
        2,
        "Síntese",
        "synthesis",
        [],
        `Fechar a decisão: ${decisao}`,
        "A síntese fecha por último; é a forma obrigatória do processo.",
      ),
    ],
  };
}

export const proporDoAcervo: ProporSquad = async (entrada, acervo) => {
  const decisao = entrada.objectiveChain.decision.trim();
  if (!decisao) return [];
  const texto = textoDaEntrada(entrada);
  const alvo = new Set(termos(texto));

  const [melhor] = rankRecipes(acervo.recipes, acervo.squads, texto).filter(
    (r) => r.recipe.phases.length > 0,
  );

  let processo: SquadProposal["processo"];
  let roles: readonly StudioRecipeRole[];
  let receita: StudioRecipe | null;
  if (melhor && melhor.score > 0) {
    const nome = melhor.recipe.name || melhor.recipe.slug;
    const uso =
      melhor.usedBy === 1 ? "1 squad roda nele" : `${melhor.usedBy} squads rodam nele`;
    processo = {
      tipo: "existente",
      recipeSlug: melhor.recipe.slug,
      motivo: `${nome} já trabalha perto disso, e ${uso}.`,
    };
    roles = melhor.recipe.roles;
    receita = melhor.recipe;
  } else {
    const novo = processoNovo(alvo, acervo.agents, decisao);
    processo = { tipo: "novo", roles: novo.roles, phases: novo.phases };
    roles = novo.roles;
    receita = null;
  }

  const elenco = elencoPara(roles, alvo, acervo.agents, decisao);

  /* O entregável pela chain: o método gera, o elenco traz, a fase alimenta.
     Agente novo não traz nada (sem repertório). */
  const squadFicticio = {
    members: elenco.flatMap((a) =>
      a.agente.tipo === "acervo"
        ? [{ role: a.roleId, agentSlug: a.agente.slug, dossierSlug: null, ordinal: 0 }]
        : [],
    ),
    synthesizerAgent: null,
  } as unknown as StudioSquad;
  const trazidos = modulosDisponiveis(
    squadFicticio,
    receita?.readoutTemplate ?? null,
    acervo.agents,
    acervo.modulos,
  ).filter((d) => d.trazidoPor.length > 0);
  const modulos = (
    receita
      ? trazidos.filter((d) => fasesQueAlimentam(receita, d.modulo.slug).length > 0)
      : trazidos
  ).map((d) => d.modulo.slug);
  if (processo.tipo === "novo" && modulos.length > 0) {
    /* No processo novo é a síntese quem alimenta o que o elenco traz. */
    const sintese = processo.phases[processo.phases.length - 1];
    sintese.spec = {
      ...sintese.spec,
      fields: { notes: {}, example: null, perUnit: null, phaseLevel: [], readoutBlock: modulos },
    };
  }

  const novos = elenco.filter((a) => a.agente.tipo === "novo").length;
  const doAcervo = elenco.length - novos;
  const fases = processo.tipo === "novo" ? processo.phases.length : receita!.phases.length;
  return [
    {
      resumo: `${doAcervo} ${doAcervo === 1 ? "especialista" : "especialistas"} do acervo, ${novos} ${novos === 1 ? "novo" : "novos"}, processo de ${fases} fases`,
      origem: "exemplo",
      processo,
      elenco,
      entregavel: {
        modulos,
        motivo:
          modulos.length > 0
            ? "O que os métodos do elenco geram e uma fase alimenta."
            : "Nenhum método do elenco gera componente.",
      },
    },
  ];
};
