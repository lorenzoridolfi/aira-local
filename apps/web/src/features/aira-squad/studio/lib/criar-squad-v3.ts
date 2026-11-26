/**
 * Grava no acervo da v3 — `POST /squad/v1/squads` — o squad que nasceu nesta aba, no
 * primeiro `Sugerir squad` dele (usuário, 07/10; spec
 * `studio-criar-squad-persiste-no-sugerir`). O "Criar squad" não vai mais ao banco: de
 * 06/10 a 07/10 ele gravava aqui um `squad-novo-N` sem nome, e o `Sugerir` o
 * reescrevia por `PUT`. Agora o primeiro registro já leva o nome — e o slug é ele.
 *
 * **Slug livre no BANCO, não só na loja.** O banco pode já ter o slug de outra pessoa
 * ou de outra aba (o acervo é compartilhado). O 409
 * (`slug_taken` / `slug_archived`) faz tentar o próximo candidato — com teto, para um
 * banco cheio de `squad-novo-N` não virar laço sem fim.
 *
 * Função, e não hook: o token entra por parâmetro, como em `salvar-fases-v3.ts`.
 */

import { ApiError, apiFetch } from '@/lib/api';
import { slugify } from '@/lib/slugify';

import { mensagemDoErro, mesaParaFicha, sobreParaFicha } from './salvar-fases-v3';
import type { SquadFichaV3 } from './squad-ficha-v3';
import { slugLivre } from './studio-store';
import type { StudioRecipe, StudioSquad } from './studio-types';
import { V3_SQUADS_PATH } from './use-studio-squads-v3';

/** O corpo do `POST`/`PUT` (`SquadCorpo` de `v3/schemas.py`): a ficha sem os metadados
    da versão. ⚠ `extra="forbid"` — chave a mais é 422. */
export type SquadCorpoV3 = Omit<
  SquadFichaV3,
  'version' | 'status' | 'updated_at' | 'published_at' | 'origin'
>;

/** O nome que vai ao banco quando a loja ainda não tem um: o corpo recusa nome em
    branco, e o squad em branco nasce sem nome de propósito (o autor o dá na Identidade). */
export const NOME_DO_SQUAD_SEM_NOME = 'Novo squad';

/** Quantos slugs tentar antes de desistir (`squad-novo`, `squad-novo-2`, …). */
export const TENTATIVAS_DE_SLUG = 20;

const ouNulo = (texto: string | null | undefined) => {
  const limpo = (texto ?? '').trim();
  return limpo === '' ? null : limpo;
};

/**
 * O squad da loja no corpo da v3. Sobre e mesa saem dos MESMOS mapeadores que o
 * `Continuar` usa (`sobreParaFicha`, `mesaParaFicha`): criar e gravar não podem
 * divergir sobre o que cada campo significa.
 *
 * `phases` vai vazio: este caminho cria squad EM BRANCO, e a fase precisa dos
 * ocupantes da mesa para dizer quem escreve (`faseParaFicha`) — quem tem fase grava
 * pelo `Continuar` do Processo.
 */
export function corpoDoSquadNovo(squad: StudioSquad, recipe: StudioRecipe): SquadCorpoV3 {
  return {
    slug: squad.slug,
    name: ouNulo(squad.name) ?? NOME_DO_SQUAD_SEM_NOME,
    description: ouNulo(squad.description),
    language: squad.language || 'pt-BR',
    orchestrator_title: ouNulo(squad.orchestratorTitle),
    posture: [...(squad.posture ?? [])],
    backbone: ouNulo(recipe.backbone),
    recipe_origin: null,
    // `null` na loja é "não declarada"; o banco só tem ligada ou desligada.
    quality_gate_enabled: squad.qualityGate?.enabled ?? false,
    ...sobreParaFicha(squad),
    ...mesaParaFicha(squad, recipe),
    phases: [],
    quality_gate_rubric: squad.qualityGate?.rubric ?? null,
    readout_template: recipe.readoutTemplate ?? null,
    synthesizer_fallback_agent_slug: squad.synthesizerAgent ?? null,
  };
}

/**
 * Os slugs que o acervo já tem (`GET /squad/v1/squads`), para o primeiro candidato já
 * sair livre (07/10): só com a loja, todo `squad-novo-N` do banco que a aba não viu era
 * um 409 certo no console antes do slug aceito. Melhor esforço — em erro, `[]`, e o
 * laço de 409 do `criarSquadV3` resolve como antes (ele segue sendo a guarda de corrida
 * e cobre o slug ARQUIVADO, que a lista não traz).
 */
export async function slugsDoAcervo(token: string | null): Promise<string[]> {
  try {
    const resumos = await apiFetch<{ slug: string }[]>(V3_SQUADS_PATH, { token });
    return Array.isArray(resumos) ? resumos.map((r) => r.slug) : [];
  } catch {
    return [];
  }
}

export type ResultadoDaCriacao =
  | { ok: true; slug: string; versao: number }
  | { ok: false; mensagem: string };

const MENSAGENS_DA_CRIACAO = { oQue: 'o squad', invalido: 'O squad tem um campo inválido' };

/**
 * Tenta criar com o slug que `proximoSlug` propõe; no 409, pede o próximo passando os
 * já recusados. Devolve o slug que o banco aceitou — é ESTE que a loja e a URL usam.
 */
export async function criarSquadV3(
  proximoSlug: (recusados: readonly string[]) => string,
  corpoPara: (slug: string) => SquadCorpoV3,
  token: string | null,
  tentativas: number = TENTATIVAS_DE_SLUG,
): Promise<ResultadoDaCriacao> {
  const recusados: string[] = [];
  for (let i = 0; i < tentativas; i += 1) {
    const slug = proximoSlug(recusados);
    try {
      const r = await apiFetch<{ slug: string; version?: number }>(V3_SQUADS_PATH, {
        method: 'POST',
        token,
        body: JSON.stringify(corpoPara(slug)),
      });
      return { ok: true, slug, versao: r?.version ?? 1 };
    } catch (err) {
      if (err instanceof ApiError && err.status === 409) {
        recusados.push(slug);
        continue;
      }
      return { ok: false, mensagem: mensagemDoErro(err, MENSAGENS_DA_CRIACAO) };
    }
  }
  return {
    ok: false,
    mensagem: `Os identificadores de ${recusados[0]} a ${recusados[recusados.length - 1]} já existem no banco. Renomeie ou arquive algum e tente de novo.`,
  };
}

/** O slug que vai ao banco é o NOME do squad (usuário, 07/10): `Comitê 2027` →
    `comite-2027`. Sem acento e só `[a-z0-9-]`, que é o `_SLUG` da v3. */
export function slugDoNome(nome: string): string {
  return slugify(nome) || 'squad';
}

/** O par com o slug do banco. A receita só acompanha quando é a PRÓPRIA do squad
    (`<slug>-receita`, a que "Montar do zero" cria): um processo escolhido da lista é de
    outros squads também, e não muda de nome. */
export function comOSlugDoBanco(
  squad: StudioSquad,
  recipe: StudioRecipe,
  slug: string,
): { squad: StudioSquad; recipe: StudioRecipe } {
  const propria = recipe.slug === `${squad.slug}-receita`;
  const recipeNova = propria ? { ...recipe, slug: `${slug}-receita` } : recipe;
  return { squad: { ...squad, slug, recipeSlug: recipeNova.slug }, recipe: recipeNova };
}

export type ResultadoDaPersistencia =
  | { ok: true; squad: StudioSquad; recipe: StudioRecipe; versao: string }
  | { ok: false; mensagem: string };

/**
 * Grava no banco o squad que nasceu nesta aba — o `Sugerir squad` dele (spec
 * `studio-criar-squad-persiste-no-sugerir`, 07/10). É um `POST`, nunca um `PUT`: até
 * aqui o banco não sabe do squad. O slug sai do nome (`slugDoNome`); tomado, tenta
 * `-2`, `-3`… como o `criarSquadV3` sempre fez. Devolve o par já com o slug aceito —
 * é com ele que a tela segue.
 */
export async function persistirSquadNovo(
  squad: StudioSquad,
  recipe: StudioRecipe,
  token: string | null,
): Promise<ResultadoDaPersistencia> {
  const base = slugDoNome(squad.name);
  const emUso = await slugsDoAcervo(token);
  const resultado = await criarSquadV3(
    (recusados) => slugLivre([...emUso, ...recusados], base),
    (slug) => {
      const par = comOSlugDoBanco(squad, recipe, slug);
      return corpoDoSquadNovo(par.squad, par.recipe);
    },
    token,
  );
  if ('mensagem' in resultado) return resultado;
  return {
    ok: true,
    ...comOSlugDoBanco(squad, recipe, resultado.slug),
    versao: `${resultado.versao}@criado`,
  };
}
