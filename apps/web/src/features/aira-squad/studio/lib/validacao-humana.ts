import { seatInPhase } from "../compose/page/phase-module";
import { pausaDaFase, setPausa, type PausaDaFase } from "../compose/phase-run-mode";
import { listarNomes } from "./agentes-e-componentes";
import type {
  PhaseSpec,
  StudioAgent,
  StudioMethod,
  StudioSquadMember,
} from "./studio-types";

/**
 * O método pede o usuário, e a fase ainda não para: a SUGESTÃO de validação
 * humana (23/09).
 *
 * Quatro métodos do corpus dizem em prosa que não fecham sem o usuário
 * (`guiding-criteria`, `target-group`, `actors-map`, `prototype-testing-plan`),
 * e desde 23/09 dizem isso em chave: `validacao-humana: {grau, motivo}` no card,
 * que chega aqui por `StudioMethod.humanValidation`. O que esta conta responde
 * é "nesta fase, alguém pode aplicar um método desses?": o agente senta na
 * fase, tem o método no repertório, e o método serve a um modo que a forma da
 * fase serve. A fase NÃO declara o método (o agente o escolhe em execução), por
 * isso é sugestão, e não preset em fase que já existe: ligar a validação por
 * conta própria pararia sessões onde o autor decidiu não parar.
 *
 * O modo de cada forma é a tabela do motor (`corpus/graph.py::_MODOS_DA_PRIMITIVA`),
 * a mesma que a guarda 3 e o `secoes_derivadas` usam. O modo do vínculo
 * (`## Seus instrumentos` do agente, `StudioMethodBinding.modes`) vence o do
 * método quando o agente o declara: é o recorte que o spawn-protocol aplica.
 */

/** O modo de cada primitiva. Espelho de `_MODOS_DA_PRIMITIVA` (graph.py). */
export const MODOS_DA_PRIMITIVA: Readonly<Record<string, readonly string[]>> = {
  "frame-challenge": ["opening", "inquiry"],
  "parallel-inquiry": ["inquiry"],
  "parallel-diverge": ["divergence"],
  "anonymous-peer-review": ["critique"],
  "converge-cluster": ["synthesis", "convergence"],
  "converge-decision-matrix": ["convergence"],
  synthesis: ["synthesis"],
};

export type GrauDeValidacao = "sugerida" | "obrigatoria";

export interface ValidacaoHumanaDoMetodo {
  grau: GrauDeValidacao;
  /** Uma frase, em terceira pessoa: o que só o usuário pode dar. */
  motivo: string;
}

/** Um par agente × método que pede o usuário NESTA fase. */
export interface SugestaoDeValidacao {
  agente: StudioAgent;
  metodo: StudioMethod;
  grau: GrauDeValidacao;
  motivo: string;
}

/**
 * Os pares agente × método que pedem o usuário nesta fase, na ordem do elenco.
 * Vazio quando ninguém na fase carrega um método que declare a chave, ou quando
 * o modo da forma não é um que o método sirva.
 */
export function sugestoesDeValidacao(
  spec: Pick<PhaseSpec, "primitive" | "participants">,
  members: readonly StudioSquadMember[],
  agents: readonly StudioAgent[],
  methods: readonly StudioMethod[],
): SugestaoDeValidacao[] {
  const modos = MODOS_DA_PRIMITIVA[(spec.primitive || "").trim().toLowerCase()];
  if (!modos) return [];
  const porSlug = new Map(agents.map((a) => [a.slug, a]));
  const metodoPorSlug = new Map(methods.map((m) => [m.slug, m]));
  const out: SugestaoDeValidacao[] = [];
  const vistos = new Set<string>();
  for (const membro of [...members].sort((a, b) => a.ordinal - b.ordinal)) {
    const agente = porSlug.get(membro.agentSlug);
    if (!agente) continue;
    if (!seatInPhase(spec.participants, membro.role, { slug: agente.slug })) continue;
    for (const vinculo of agente.methodBindings) {
      const metodo = metodoPorSlug.get(vinculo.methodSlug);
      const validacao = metodo?.humanValidation;
      if (!metodo || !validacao) continue;
      const modosDoUso = vinculo.modes.length > 0 ? vinculo.modes : metodo.modes;
      if (!modosDoUso.some((m) => modos.includes(m))) continue;
      const chave = `${agente.slug}:${metodo.slug}`;
      if (vistos.has(chave)) continue;
      vistos.add(chave);
      out.push({ agente, metodo, grau: validacao.grau, motivo: validacao.motivo });
    }
  }
  return out;
}

/** O grau mais forte entre as sugestões: uma `obrigatoria` puxa o conjunto. */
export function grauDasSugestoes(sugestoes: readonly SugestaoDeValidacao[]): GrauDeValidacao | null {
  if (sugestoes.length === 0) return null;
  return sugestoes.some((s) => s.grau === "obrigatoria") ? "obrigatoria" : "sugerida";
}

/** A resposta do HITL que a sugestão liga: obrigatória vira "sempre". */
export function pausaSugerida(sugestoes: readonly SugestaoDeValidacao[]): PausaDaFase | null {
  const grau = grauDasSugestoes(sugestoes);
  if (!grau) return null;
  return grau === "obrigatoria" ? "sempre" : "manual";
}

/**
 * A frase do aviso no cartão HITL. Nomeia o primeiro par e conta o resto: o
 * cartão é pequeno, e o motivo inteiro de cada método fica no card do método.
 * "pode usar", e não "usa": a fase não declara o método.
 */
export function textoDaSugestao(sugestoes: readonly SugestaoDeValidacao[]): string {
  const [primeira] = sugestoes;
  if (!primeira) return "";
  const metodos = [...new Set(sugestoes.map((s) => s.metodo.name))];
  const agentes = [...new Set(sugestoes.map((s) => s.agente.name))];
  const quem = agentes.length === 1 ? agentes[0] : listarNomes(agentes);
  const oque =
    metodos.length === 1
      ? `${metodos[0]}, que pede validação do usuário`
      : `${listarNomes(metodos)}, que pedem validação do usuário`;
  const verbo = agentes.length === 1 ? "pode usar" : "podem usar";
  return `${quem} ${verbo} ${oque}. ${primeira.motivo}`.trim();
}

/**
 * O preset de quem nasce: a fase proposta (bloco 1) ou criada com participantes
 * já vem com a validação ligada quando alguém nela pode aplicar um método que
 * pede o usuário. Só quando a fase ainda não para: fase que já declara a sua
 * resposta não é tocada, e na fase existente vale só o aviso.
 */
export function comValidacaoSugerida(
  spec: PhaseSpec,
  members: readonly StudioSquadMember[],
  agents: readonly StudioAgent[],
  methods: readonly StudioMethod[],
): PhaseSpec {
  if (pausaDaFase(spec) !== "nunca") return spec;
  const pausa = pausaSugerida(sugestoesDeValidacao(spec, members, agents, methods));
  return pausa ? setPausa(spec, pausa) : spec;
}
