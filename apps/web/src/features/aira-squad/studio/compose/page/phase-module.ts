/**
 * O que o MÓDULO da fase mostra — derivação pura do `PhaseSpec` + elenco
 * (wireframe de 02/09, pin 5): a forma, quem entra (rostos, não fios) e o
 * estado no pé. É o padrão ComfyUI sem canvas de fios: 50 das 53 fases do
 * corpus não declaram `inject.prior`, então a seta entre módulos é sequência,
 * e tudo o que importa mora DENTRO do módulo.
 */

import type { FillState } from "@/components/shared/tree-icons";
import { expertAvatarSrc } from "../../../lib/expert-avatar";
import { studioAgentToExpert } from "../../lib/studio-to-vitrine";
import { execucaoDaFase } from "../phase-execution";
import type {
  StudioAgent,
  StudioPhase,
  StudioRecipeRole,
  StudioSquad,
} from "../../lib/studio-types";

export interface ModuleFace {
  /** Slug do agente na biblioteca — é por ele que a raia abre a ficha de quem
      a corre (2026-09-04). Fica no ROSTO e não na raia porque o rosto É a
      pessoa: quem tem nome e avatar tem endereço. */
  slug: string;
  name: string;
  avatarSrc?: string;
}

/**
 * Uma RAIA da fase — um caminho que corre ao mesmo tempo que os outros. Numa
 * fase da família `fanout` ("Em paralelo, sem se ver") cada agente sentado é
 * uma raia própria: é o que o motor faz de verdade, e é o que o trilho
 * desenha em cards empilhados que convergem na fase seguinte.
 */
export interface ModuleLane {
  /** Chave estável da raia — assento + posição do agente nele. */
  key: string;
  /** O assento desta raia. Vazio quando a raia é a do orquestrador. */
  roleId: string;
  /** Quem corre a raia: o nome do agente, do assento vago ou do orquestrador. */
  name: string;
  face?: ModuleFace;
  /** A raia é a condução, não um assento. */
  orchestrator?: boolean;
  /** Assento declarado sem ninguém sentado. */
  vacant?: boolean;
}

export interface ModuleChip {
  label: string;
  /** on = decisão sua/estado ligado · muted = fato · off = falta algo. */
  tone: "on" | "muted" | "off";
}

/**
 * O nome legível do documento que a fase produz. O corpus guarda um ID —
 * `01-deliberacao`, `00-briefing`, `readout`: número de ordem, hífens, e sem
 * acento. Aqui ele vira frase: o prefixo sai, hífen vira espaço, primeira
 * maiúscula.
 *
 * O que o corpus não tem, esta função não inventa: id escrito sem acento
 * continua sem acento na tela ("Deliberacao"). Dar acento exigiria uma tabela
 * de nomes, que é decisão de quem escreve a receita, não da tela.
 */
export function nomeDoArtefato(artifact: string | null | undefined): string {
  const cru = (artifact ?? "").trim();
  if (!cru) return "";
  const legivel = cru.replace(/^\d+[-_]/, "").replace(/[-_]+/g, " ").trim();
  return legivel ? legivel[0].toUpperCase() + legivel.slice(1) : "";
}

export interface PhaseModuleInfo {
  phaseId: string;
  /** Posição de exibição (1-based) — ordinal, nunca o id. */
  index: number;
  title: string;
  primitive: string;
  /** Rostos de quem entra — os agentes sentados nos assentos citados. */
  faces: ModuleFace[];
  /** O orquestrador fala nesta fase (tarefa dele, ou fase sem assento). */
  orchestrator: boolean;
  /** Frase curta ao lado dos rostos. */
  whoLabel: string;
  /** Assentos que a fase cita, e quantos deles estão sem ninguém. As mesmas
      contagens que o `whoLabel` junta em texto, cruas: a fila do plano desenha
      essa linha em ícones e precisa dos números, não da frase. O `whoLabel`
      continua sendo o que o canvas mostra e o que vira nome acessível. */
  seats: number;
  vacant: number;
  /** Os caminhos que correm nesta fase. Uma raia só = a fase é um card. */
  lanes: ModuleLane[];
  /** Fase da família `fanout` com mais de uma raia — vira pilha no trilho. */
  parallel: boolean;
  /** A fase desenha as raias como cartões dentro dela. Vale para o `fanout` com
      mais de um caminho e para a TRIAGEM, onde o orquestrador é a raia única —
      ele ganhou cartão em 2026-09-04, o mesmo das outras fases. */
  stack: boolean;
  chips: ModuleChip[];
  fill: FillState;
}

const escrito = (v: unknown): boolean =>
  typeof v === "string" ? v.trim() !== "" : v !== null && v !== undefined;

/** Rostos por assento — quem senta em cada `roleId` deste squad. */
export function facesByRole(
  squad: StudioSquad,
  agentsBySlug: Map<string, StudioAgent>,
): Record<string, ModuleFace[]> {
  const porAssento: Record<string, ModuleFace[]> = {};
  for (const m of [...squad.members].sort((a, b) => a.ordinal - b.ordinal)) {
    const agente = agentsBySlug.get(m.agentSlug);
    (porAssento[m.role] ??= []).push({
      slug: m.agentSlug,
      name: agente?.name ?? m.agentSlug,
      avatarSrc: agente ? expertAvatarSrc(studioAgentToExpert(agente)) : undefined,
    });
  }
  return porAssento;
}

/** O mínimo que identifica quem senta: quem tem só o slug à mão (o membro do
    manifesto, por exemplo) não precisa montar um `ModuleFace` inteiro. */
export type SeatFace = Pick<ModuleFace, "slug">;

/**
 * Com que chave a fase endereça UMA linha da mesa: o slug de quem senta, e o
 * assento só enquanto ninguém senta nele.
 *
 * Até 2026-09-10 a chave era sempre o assento, e `participants`/`tasks` eram
 * listas de `roleId`. Isso fazia dos três painelistas do comitê de crise uma
 * coisa só: marcar um marcava os três, e o texto de um era o texto dos três,
 * porque os três dividem o `panelist`. Quem compõe não vê assento na lista, vê
 * gente — e esperava mexer numa pessoa de cada vez.
 *
 * O motor já está aqui: `corpus/graph.py` valida `participantes` contra o
 * ELENCO do squad ("`'{quem}' não é agente do elenco`") e `tarefa_por_especialista`
 * pela mesma allowlist. Escrever slug de agente é escrever o que ele lê hoje;
 * o `roleId` é que virou a forma antiga.
 */
export function seatAddress(roleId: string, face?: SeatFace): string {
  return face ? face.slug : roleId;
}

/**
 * A fase fala com esta linha? Lê as TRÊS formas que `participants` pode ter,
 * porque as três estão no corpus de hoje:
 *
 * · `all` — todo o elenco, e nenhuma linha fica de fora;
 * · o slug do agente — a forma nova, que a tela escreve desde 10/09;
 * · o `roleId` — a forma antiga, e ela vale para TODOS os que dividem o
 *   assento. É o que faz `participants: [panelist]` abrir os três painelistas
 *   marcados na primeira vez que a fase se abre.
 *
 * Ler as três é o que permite migrar sem tocar no corpus: o arquivo só muda de
 * forma quando alguém mexe naquela fase.
 */
export function seatInPhase(
  participants: readonly string[],
  roleId: string,
  face?: SeatFace,
): boolean {
  if (participants.includes("all")) return true;
  if (face && participants.includes(face.slug)) return true;
  return participants.includes(roleId);
}

/** O texto que vale para esta linha: o do agente, e o do assento enquanto o do
    agente não existir. A herança serve à migração — assento com texto antigo
    continua dizendo o que dizia até alguém editar aquela linha. */
export function seatTask(
  tasks: Record<string, string>,
  roleId: string,
  face?: SeatFace,
): string {
  const proprio = face ? tasks[face.slug] : undefined;
  return proprio ?? tasks[roleId] ?? "";
}

export function describePhase({
  phase,
  index,
  roles,
  squad,
  agentsBySlug,
}: {
  phase: StudioPhase;
  index: number;
  roles: StudioRecipeRole[];
  squad: StudioSquad;
  agentsBySlug: Map<string, StudioAgent>;
}): PhaseModuleInfo {
  const spec = phase.spec;
  const porAssento = facesByRole(squad, agentsBySlug);

  /* Quem está na fase, na ordem da RECEITA — que é `ordinal`, e não a posição
     no array. É a mesma leitura do serializador (`corpus-files` escreve os
     papéis ordenados por ele) e do `process-graph`. Ler o array cru dava a
     mesma coisa enquanto ninguém reordenava; desde que a raia se arrasta, não
     dá mais.

     A conta é por AGENTE desde 2026-09-10: `seatInPhase` resolve as três
     formas de `participants` (`all`, slug do agente, `roleId` legado) e o
     assento entra no desenho quando ao menos um de quem senta nele entra.
     Antes, um assento partilhado entrava inteiro ou não entrava. */
  const ordenados = [...roles].sort((a, b) => a.ordinal - b.ordinal);
  const naFase = ordenados.flatMap((role) => {
    const rostos = porAssento[role.roleId] ?? [];
    if (rostos.length === 0) {
      return seatInPhase(spec.participants, role.roleId)
        ? [{ roleId: role.roleId, faces: [] as ModuleFace[] }]
        : [];
    }
    const dentro = rostos.filter((f) => seatInPhase(spec.participants, role.roleId, f));
    return dentro.length > 0 ? [{ roleId: role.roleId, faces: dentro }] : [];
  });

  /* Símbolos do motor (`sintetizador` é o caso vivo, em 2 dos 7 squads): entram
     em `participants` sem serem assento da receita nem agente da mesa. Não têm
     rosto, então desenham como assento vago — que é o que faziam antes de a
     conta virar por agente. Some-los seria apagar um participante do desenho. */
  const daReceita = new Set(ordenados.map((r) => r.roleId));
  const daMesa = new Set(Object.values(porAssento).flat().map((f) => f.slug));
  const simbolos = spec.participants.filter(
    (p) => p !== "all" && !daReceita.has(p) && !daMesa.has(p),
  );

  const assentos = [...naFase.map((s) => s.roleId), ...simbolos];
  const faces = naFase.flatMap((s) => s.faces);
  const vagos = [...naFase.filter((s) => s.faces.length === 0).map((s) => s.roleId), ...simbolos];

  const orchestrator = escrito(spec.tasks.orchestrator) || assentos.length === 0;

  let whoLabel: string;
  if (assentos.length === 0) {
    whoLabel = "orquestrador";
  } else {
    const partes = [
      `${assentos.length} ${assentos.length === 1 ? "assento" : "assentos"}`,
      `${faces.length} ${faces.length === 1 ? "agente" : "agentes"}`,
    ];
    if (vagos.length > 0) {
      partes.push(`${vagos.length} ${vagos.length === 1 ? "vago" : "vagos"}`);
    }
    whoLabel = partes.join(" · ");
  }

  /* As raias: um caminho por agente sentado. Assento sem ninguém vira raia
     vazia — some do desenho seria esconder o buraco. Fase sem assento nenhum
     é a do orquestrador, e aí ele é a raia única.

     O orquestrador NÃO vira raia quando há assentos: numa fase `fanout` a
     tarefa dele é consolidar o que as raias produziram (o `consolidate` da
     fase), não correr ao lado delas. Ele continua dito no cabeçalho da pilha,
     pela marca de condução.

     A pilha só aparece quando a fase RODA em paralelo (`execucaoDaFase`,
     2026-09-15), e não mais pela família `fanout`. A família é a intenção: a
     triagem é `fanout` e roda só com o orquestrador, e a matriz de decisão é
     `converge` e roda uma lente por agente. Assento vago não roda, então não
     conta para a pilha, embora continue desenhado como raia. */
  const lanes: ModuleLane[] = [];
  if (assentos.length === 0) {
    lanes.push({ key: "orchestrator", roleId: "", name: "orquestrador", orchestrator: true });
  }
  for (const { roleId, faces: rostos } of naFase) {
    if (rostos.length === 0) {
      lanes.push({ key: `${roleId}#vago`, roleId, name: "sem agente", vacant: true });
    } else {
      rostos.forEach((face, i) => lanes.push({ key: `${roleId}#${i}`, roleId, name: face.name, face }));
    }
  }
  for (const simbolo of simbolos) {
    lanes.push({ key: `${simbolo}#vago`, roleId: simbolo, name: "sem agente", vacant: true });
  }
  const parallel = execucaoDaFase(spec.primitive, faces.length) === "paralelo";
  /* A triagem também empilha: ela roda sem assento, e quem corre é o
     orquestrador. Antes ele era uma linha de texto com uma marca ao lado, e a
     fase parecia não ter ninguém — o cartão diz que tem. */
  const stack = parallel || (assentos.length === 0 && lanes.length > 0);

  const chips: ModuleChip[] = [];
  /* O "você decide" saiu daqui em 2026-09-04: quem diz se a fase para com você
     é o switch Manual/Auto do card, que além de dizer, muda. Chip e switch lado
     a lado seriam a mesma informação duas vezes — e só uma delas obedece. */
  /* O `gate framing` também saiu: era o NOME interno do checkpoint em inglês,
     no pé de um card em português, ao lado de um switch que já diz que a fase
     para e para quê. O nome continua no dado (`spec.gate`) e na aba Code. */
  chips.push(
    spec.budget != null
      ? { label: `${spec.budget} palavras`, tone: "muted" }
      : { label: "sem teto", tone: "off" },
  );
  if (spec.consolidate && spec.consolidate !== "none") {
    chips.push({ label: `consolida ${spec.consolidate}`, tone: "muted" });
  }

  /* Escrita quando cada um que fala nela tem a tarefa dele — a mesma regra da
     árvore: "cada um" inclui o orquestrador (`tasks.orchestrator`), senão as
     fases de enquadramento e síntese contariam como vazias. */
  /* "Cada um" são os ENDEREÇOS da fase — o slug de quem senta, o assento
     quando está vago —, mais as chaves que `tasks` já traz (o orquestrador
     mora lá, e as fases de enquadramento e síntese não têm outro participante).

     Quem herda conta como escrito: enquanto o assento tiver texto e o agente
     não tiver o dele, o que vai ao motor é o texto do assento. Marcar essa
     linha como vazia diria que falta algo que não falta. */
  const roleDoEndereco = new Map<string, string>();
  for (const s of naFase) {
    for (const f of s.faces) roleDoEndereco.set(f.slug, s.roleId);
  }
  const enderecos = [
    ...naFase.flatMap((s) => (s.faces.length > 0 ? s.faces.map((f) => f.slug) : [s.roleId])),
    ...simbolos,
  ];
  const quem = new Set([...enderecos, ...Object.keys(spec.tasks)]);
  const semTarefa = [...quem].filter((r) => {
    const assento = roleDoEndereco.get(r);
    return !escrito(spec.tasks[r]) && !(assento && escrito(spec.tasks[assento]));
  });
  if (semTarefa.length > 0) {
    chips.push({
      label: `${semTarefa.length} ${semTarefa.length === 1 ? "tarefa vazia" : "tarefas vazias"}`,
      tone: "off",
    });
  }
  const fill: FillState =
    quem.size === 0 || semTarefa.length === quem.size
      ? "vazio"
      : semTarefa.length === 0
        ? "cheio"
        : "parcial";

  return {
    phaseId: phase.phaseId,
    index,
    title: spec.name || spec.primitive || phase.phaseId,
    primitive: spec.primitive,
    faces,
    orchestrator,
    whoLabel,
    seats: assentos.length,
    vacant: vagos.length,
    lanes,
    parallel,
    stack,
    chips,
    fill,
  };
}
