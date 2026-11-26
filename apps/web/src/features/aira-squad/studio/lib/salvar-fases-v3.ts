/**
 * Grava as fases do rascunho no squad da v3 — o `Continuar` do bloco Processo
 * (spec `studio-salvar-fases-v3`, 28/09) — e os campos do bloco Sobre, no
 * `Sugerir squad` (`salvarSobreV3`, 28/09), e a mesa do bloco Agentes, no `Continuar`
 * dele (`salvarMesaV3`, 28/09).
 *
 * **GET fresco → troca `phases` → PUT (D-5).** O `PUT /squad/v1/squads/{slug}`
 * recebe o squad INTEIRO e a loja não tem tudo o que ele exige
 * (`quality_gate_rubric`, `readout_template`, `synthesizer_fallback_agent_slug`,
 * `recipe_origin`…): montar o corpo pela loja apagaria esses campos em
 * silêncio. Então lê a ficha atual, troca só as fases, e tira as chaves de
 * metadado que o `extra="forbid"` do corpo recusaria.
 *
 * **Não publica (D-8, usuário, 28/09).** O PUT da v3 não muda status: squad em
 * rascunho é reescrito no próprio rascunho e continua rascunho; squad publicado
 * ganha versão publicada nova. Até 28/09 o PUT promovia o rascunho, e o
 * `Continuar` publicava o squad sem ninguém ter pedido.
 *
 * Função, e não hook: o token entra por parâmetro, e quem chama já está dentro
 * dos providers (`ComposeView`). O `PlanContent` recebe só o callback — os
 * testes dele montam sem `AuthProvider` (ver `AuthoringBoundary`).
 */

import { ApiError, apiFetch } from '@/lib/api';

import type { LayoutDoEntregavelV3 } from './deliverable-tabs';
import { linhasValidadas } from './roteiro-de-chat';
import type { StudioRecipe, StudioSquad } from './studio-types';
import { v3SquadFichaPath, v3SquadPath, type FaseV3, type LinhaDoRoteiroV3, type SquadFichaV3 } from './squad-ficha-v3';

/** O que a ficha tem e o corpo do PUT não aceita. */
const METADADOS = ['version', 'status', 'updated_at', 'published_at', 'origin'] as const;

export type ResultadoDaGravacao = { ok: true; acao: string } | { ok: false; mensagem: string };

export async function salvarFasesV3(
  slug: string,
  fases: FaseV3[],
  token: string | null,
  /** A mesa do rascunho, gravada JUNTO com as fases: a fase aponta para agente
      (slug) ou assento, e sem a mesa ela poderia ir ao banco apontando para um
      agente que o autor sentou sem passar pelo `Continuar` dos Agentes. */
  mesa?: MesaV3,
): Promise<ResultadoDaGravacao> {
  return gravarNaFicha(slug, { ...mesa, phases: fases }, token, MENSAGENS_DAS_FASES);
}

/** Os quatro campos do bloco Sobre, como a ficha da v3 os chama. */
export type SobreV3 = Pick<
  SquadFichaV3,
  'objective_decision' | 'objective_goal' | 'objective_truth' | 'context' | 'context_strategic'
>;

/** Vazio vira `null`, como a hidratação o trouxe (`ficha.x ?? ''`): mandar `''` no lugar
    de `null` mudaria o hash e criaria versão para um campo que ninguém tocou. */
function ouNulo(texto: string | undefined): string | null {
  const limpo = (texto ?? '').trim();
  return limpo === '' ? null : limpo;
}

/** O que o bloco Sobre edita, no vocabulário da ficha. `context_strategic` vai junto
    porque o `aplicarElo` o reescreve a cada elo digitado (é derivado da cadeia). */
export function sobreParaFicha(squad: StudioSquad): SobreV3 {
  const elo = squad.objectiveChain;
  return {
    objective_decision: ouNulo(elo?.decision),
    objective_goal: ouNulo(elo?.goal),
    objective_truth: ouNulo(elo?.truth),
    context: ouNulo(squad.context),
    context_strategic: ouNulo(squad.contextStrategic),
  };
}

/**
 * Grava os campos do bloco Sobre no squad da v3 — o `Sugerir squad` do bloco 1 de um
 * workflow que já está no banco (usuário, 28/09). Mesmo GET → troca → PUT das fases:
 * o resto do squad (fases, mesa, rubrica…) volta como o banco o tem.
 */
export async function salvarSobreV3(
  slug: string,
  sobre: SobreV3,
  token: string | null,
): Promise<ResultadoDaGravacao> {
  return gravarNaFicha(slug, sobre, token, MENSAGENS_DO_SOBRE);
}

/** A mesa do bloco Agentes: quem senta e os papéis em que senta. */
export type MesaV3 = Pick<SquadFichaV3, 'roles' | 'members'>;

/** Os arquétipos que o `PUT` aceita (`Arquetipo` de `v3/schemas.py`); fora deles, `null`. */
const ARQUETIPOS = new Set(['expert', 'thinking-lens', 'stakeholder', 'evaluator', 'synthesizer']);

/** A mesa do rascunho no vocabulário da ficha. Os PAPÉIS vão junto porque o bloco Agentes
    também os cria (`comAssento` do `CastSection`), e a v3 recusa assento em papel que não
    está em `roles` (INV-05, FK `fk_squad_expert_papel`). */
export function mesaParaFicha(squad: StudioSquad, recipe: StudioRecipe): MesaV3 {
  return {
    roles: (recipe.roles ?? []).map((r) => ({
      role_id: r.roleId,
      archetype: ARQUETIPOS.has(r.archetype) ? r.archetype : null,
      hint: ouNulo(r.hint),
      min_count: r.minCount ?? null,
      max_count: r.maxCount ?? null,
      ordinal: r.ordinal,
    })),
    members: (squad.members ?? []).map((m) => ({
      agent_slug: m.agentSlug,
      role_id: m.role,
      dossier_slug: m.dossierSlug ?? null,
      ordinal: m.ordinal,
    })),
  };
}

/**
 * Grava a mesa do bloco Agentes no squad da v3 — o `Continuar` do bloco 2 (usuário,
 * 28/09). Mesmo GET → troca → PUT: fases, Sobre e o resto voltam como o banco os tem.
 */
export async function salvarMesaV3(
  slug: string,
  mesa: MesaV3,
  token: string | null,
): Promise<ResultadoDaGravacao> {
  return gravarNaFicha(slug, mesa, token, MENSAGENS_DA_MESA);
}

/**
 * Grava o template e a estrutura do entregável no squad da v3: o `Continuar` do bloco 4
 * (22/10) e o Salvar estrutura da aba Entregável (29/10). Mesmo GET → troca → PUT: o resto
 * volta como o banco o tem. `null` tira o template (o squad volta a entregar o readout da
 * síntese). O PUT valida a estrutura (formato, e cada componente publicado) e o template;
 * o 422 volta com o motivo do motor na frase.
 */
export async function salvarEntregavelV3(
  slug: string,
  template: string | null,
  token: string | null,
  /** As abas e os componentes escolhidos (`layoutParaOBanco`); `null` = os do template. */
  layout: LayoutDoEntregavelV3 | null = null,
): Promise<ResultadoDaGravacao> {
  return gravarNaFicha(
    slug,
    { readout_template: template, deliverable_layout: layout },
    token,
    MENSAGENS_DO_ENTREGAVEL,
  );
}

/** O roteiro de chat do rascunho como o banco o guarda (29/10): a mesma regra do ensaio
    (`linhasValidadas`), só as linhas que o autor validou. A proposta pendente fica na tela. */
export function roteiroParaFicha(squad: StudioSquad): LinhaDoRoteiroV3[] {
  return linhasValidadas(squad);
}

/**
 * O squad INTEIRO como a tela o tem (22/10): identidade, Sobre, mesa, fases, template,
 * verificação e sintetizador. É o que o `Publicar` grava antes de publicar — até aqui ele
 * publicava o rascunho do banco, e o que só estava na tela (nome editado pela ficha,
 * verificação, sintetizador) ficava de fora. As fases chegam prontas (`faseParaFicha`),
 * porque "quem escreve" depende dos rostos da mesa, que moram no compor.
 */
export function fichaDaTela(
  squad: StudioSquad,
  recipe: StudioRecipe,
  fases: FaseV3[],
  template: string | null,
  layout: LayoutDoEntregavelV3 | null = null,
): Partial<SquadFichaV3> {
  const gate = squad.qualityGate;
  return {
    name: ouNulo(squad.name) ?? undefined,
    description: ouNulo(squad.description),
    orchestrator_title: ouNulo(squad.orchestratorTitle),
    posture: [...(squad.posture ?? [])],
    ...sobreParaFicha(squad),
    ...mesaParaFicha(squad, recipe),
    phases: fases,
    readout_template: template,
    deliverable_layout: layout,
    chat_script: roteiroParaFicha(squad),
    // `null` na loja é "não declarada"; o banco só tem ligada ou desligada.
    quality_gate_enabled: gate?.enabled ?? false,
    quality_gate_rubric: gate?.enabled ? (gate.rubric ?? null) : null,
    synthesizer_fallback_agent_slug: squad.synthesizerAgent ?? null,
  };
}

/** Grava o squad inteiro da tela (`fichaDaTela`) — o passo do `Publicar` antes do publish. */
export async function salvarSquadDaTelaV3(
  slug: string,
  ficha: Partial<SquadFichaV3>,
  token: string | null,
): Promise<ResultadoDaGravacao> {
  const troca = Object.fromEntries(
    Object.entries(ficha).filter(([, v]) => v !== undefined),
  ) as Partial<SquadFichaV3>;
  return gravarNaFicha(slug, troca, token, MENSAGENS_DO_SQUAD);
}

/**
 * A fase que a tela manda, com o que o banco tem e a tela não edita (22/10): o `PUT` recebe
 * o squad INTEIRO e chave omitida grava nulo, então todo `Continuar` do Processo zerava o
 * `completion_criteria` (e qualquer campo só do v4) das fases. Casadas pelo `phase_id`; a
 * fase nova não tem o que herdar.
 */
export function comOQueATelaNaoEdita(fases: FaseV3[], doBanco: FaseV3[]): FaseV3[] {
  const porId = new Map(doBanco.map((f) => [f.phase_id, f]));
  return fases.map((f) => {
    const atual = porId.get(f.phase_id);
    return atual ? ({ ...atual, ...f } as FaseV3) : f;
  });
}

async function gravarNaFicha(
  slug: string,
  troca: Partial<SquadFichaV3>,
  token: string | null,
  mensagens: Mensagens,
): Promise<ResultadoDaGravacao> {
  try {
    const ficha = await apiFetch<SquadFichaV3>(v3SquadFichaPath(slug), { token });
    const corpo: Record<string, unknown> = { ...ficha, ...troca };
    if (troca.phases) corpo.phases = comOQueATelaNaoEdita(troca.phases, ficha.phases ?? []);
    for (const chave of METADADOS) delete corpo[chave];
    const r = await apiFetch<{ acao: string }>(v3SquadPath(slug), {
      method: 'PUT',
      token,
      body: JSON.stringify(corpo),
    });
    return { ok: true, acao: r.acao };
  } catch (err) {
    return { ok: false, mensagem: mensagemDoErro(err, mensagens) };
  }
}

/** O `detail` do FastAPI: texto (404/409/403) ou a lista do pydantic (422). */
function detalhe(corpo: string): string | null {
  try {
    const { detail } = JSON.parse(corpo) as { detail?: unknown };
    if (typeof detail === 'string') return detail;
    if (Array.isArray(detail) && detail.length > 0) {
      const primeiro = detail[0] as { msg?: unknown };
      if (typeof primeiro?.msg === 'string') return primeiro.msg;
    }
  } catch {
    /* corpo que não é JSON: cai na mensagem genérica */
  }
  return null;
}

interface Mensagens {
  /** O que não se salvou, para a frase genérica ("as fases", "o Sobre"). */
  oQue: string;
  /** Início da frase do 422. */
  invalido: string;
}

const MENSAGENS_DAS_FASES: Mensagens = { oQue: 'as fases', invalido: 'Alguma fase tem um campo inválido' };
const MENSAGENS_DO_SOBRE: Mensagens = { oQue: 'o Sobre', invalido: 'Algum campo do Sobre é inválido' };
const MENSAGENS_DA_MESA: Mensagens = { oQue: 'os agentes', invalido: 'A mesa tem um assento inválido' };
const MENSAGENS_DO_SQUAD: Mensagens = { oQue: 'o squad', invalido: 'O squad tem um campo inválido' };
/* 29/10: o que se grava é a estrutura (template, cabeçalho, abas e nome), e o 422 pode
   vir de qualquer parte dela: a frase genérica deixa o motivo do motor dizer qual. */
const MENSAGENS_DO_ENTREGAVEL: Mensagens = {
  oQue: 'a estrutura',
  invalido: 'A estrutura do entregável é inválida',
};

export function mensagemDoErro(err: unknown, m: Mensagens = MENSAGENS_DAS_FASES): string {
  if (!(err instanceof ApiError)) return `Não foi possível salvar ${m.oQue}. Verifique a conexão e tente de novo.`;
  if (err.status === 403) return 'Só administradores MJV podem salvar o squad.';
  if (err.status === 404) return 'Este squad não está mais no banco.';
  const d = detalhe(err.message);
  if (err.status === 422) return d ? `${m.invalido}: ${d}` : `${m.invalido}.`;
  if (err.status === 409 && d) return d;
  return `Não foi possível salvar ${m.oQue}. Tente de novo.`;
}
