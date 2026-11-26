/**
 * A cópia do cliente (spec `2026-10-22-copia-do-cliente-design.md`): o squad que um
 * cliente personalizou, sem mexer no squad do acervo.
 *
 * Nasce na PRIMEIRA gravação feita no contexto do cliente, e não ao associar: enquanto o
 * cliente não mexe, o squad dele é o do acervo e recebe as melhorias da MJV. A cópia
 * guarda de onde veio (`originSlug`) e a assinatura do original naquele momento
 * (`originRevision`), e é por ela que a ficha avisa quando o original mudou.
 *
 * No banco o slug da cópia é o da origem, com o `tenant_id` do cliente (o `scoping` dá a
 * vez à linha do tenant). Na loja do estúdio ela precisa de slug próprio, porque a loja, as
 * URLs e a receita própria (`<slug>-receita`) chaveiam por slug: `slugDaCopia`.
 */

import { receitaDoSquad } from "./squad-ficha-v3";
import { copiarProcesso, type StudioState } from "./studio-store";
import type { StudioAgent, StudioRecipe, StudioSquad } from "./studio-types";

/** O slug da cópia na loja: `<origem>--<tenant>`. */
export function slugDaCopia(origem: string, tenantId: string): string {
  return `${origem}--${tenantId}`;
}

/** A cópia que o cliente já tem deste squad do acervo, se tiver. */
export function copiaDoCliente(
  squads: readonly StudioSquad[],
  origem: string,
  tenantId: string,
): StudioSquad | null {
  return squads.find((s) => s.doCliente === tenantId && s.originSlug === origem) ?? null;
}

/**
 * A assinatura do que o cliente herda de um squad: identidade, mesa, regras, verificação,
 * entregável e o processo inteiro. Não é segurança, é detecção de mudança: um FNV-1a de 32
 * bits sobre o JSON. Fica de fora o que muda sem mudar o squad (`origin`, `lifecycle`,
 * audiência, linhagem).
 */
export function assinaturaDoSquad(squad: StudioSquad, recipe: StudioRecipe | null): string {
  const conteudo = JSON.stringify({
    name: squad.name,
    description: squad.description,
    context: squad.context,
    contextStrategic: squad.contextStrategic,
    objectiveChain: squad.objectiveChain ?? null,
    orchestratorTitle: squad.orchestratorTitle,
    members: squad.members,
    posture: squad.posture,
    qualityGate: squad.qualityGate,
    deliverableModules: squad.deliverableModules ?? null,
    /* A estrutura do entregável é do squad (29/10): template, cabeçalho, abas e nome. */
    deliverableTemplate: squad.deliverableTemplate ?? null,
    deliverableCabecalho: squad.deliverableCabecalho ?? null,
    deliverableNome: squad.deliverableNome ?? null,
    deliverableTabs: squad.deliverableTabs ?? null,
    roles: recipe?.roles ?? [],
    phases: recipe?.phases ?? [],
  });
  let h = 0x811c9dc5;
  for (let i = 0; i < conteudo.length; i += 1) {
    h ^= conteudo.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/**
 * Monta a cópia do cliente a partir do RASCUNHO (o que a pessoa editou antes de gravar) e
 * do original do acervo, de quem ela leva a assinatura. A audiência é só do cliente: é o
 * que a põe na aba dele (`useSquadsDoCliente`) e a deixa fora da de qualquer outro.
 */
export function montarCopiaDoCliente(
  rascunho: StudioSquad,
  processo: StudioRecipe,
  original: { squad: StudioSquad; recipe: StudioRecipe | null },
  tenantId: string,
): { squad: StudioSquad; recipe: StudioRecipe } {
  const slug = slugDaCopia(original.squad.slug, tenantId);
  const recipe = copiarProcesso(processo, receitaDoSquad(slug));
  return {
    squad: {
      ...rascunho,
      slug,
      recipeSlug: recipe.slug,
      doCliente: tenantId,
      originSlug: original.squad.slug,
      originRevision: assinaturaDoSquad(original.squad, original.recipe),
      origin: "panel",
      audience: { tenantIds: [tenantId], allClients: false },
    },
    recipe,
  };
}

/** O original desta cópia mudou desde que ela nasceu (ou desde o último Atualizar)? */
export function originalMudou(state: StudioState, copia: StudioSquad): boolean {
  if (!copia.doCliente || !copia.originSlug) return false;
  const original = state.squads.find((s) => s.slug === copia.originSlug);
  if (!original) return false;
  const receita = state.recipes.find((r) => r.slug === original.recipeSlug) ?? null;
  return assinaturaDoSquad(original, receita) !== copia.originRevision;
}

/** A cópia refeita do original atual: mesmo slug, mesmo cliente, assinatura nova. É o
    Atualizar do original, que substitui as edições do cliente. */
export function copiaAtualizada(
  state: StudioState,
  copia: StudioSquad,
): { squad: StudioSquad; recipe: StudioRecipe } | null {
  if (!copia.doCliente || !copia.originSlug) return null;
  const original = state.squads.find((s) => s.slug === copia.originSlug);
  if (!original) return null;
  const receita = state.recipes.find((r) => r.slug === original.recipeSlug) ?? null;
  const vazia: StudioRecipe = {
    slug: original.recipeSlug,
    name: "",
    backbone: "",
    readoutTemplate: null,
    roles: [],
    phases: [],
  };
  return montarCopiaDoCliente(original, receita ?? vazia, { squad: original, recipe: receita }, copia.doCliente);
}

/** Na aba do cliente, a cópia ocupa o lugar do original: o squad do acervo que o cliente
    personalizou sai da lista, e a cópia fica na posição dele. */
export function comCopiasNoLugar(squads: readonly StudioSquad[], tenantId: string): StudioSquad[] {
  const personalizados = new Set(
    squads.filter((s) => s.doCliente === tenantId && s.originSlug).map((s) => s.originSlug!),
  );
  const copias = new Map(
    squads.filter((s) => s.doCliente === tenantId && s.originSlug).map((s) => [s.originSlug!, s]),
  );
  const vistos = new Set<string>();
  const saida: StudioSquad[] = [];
  for (const s of squads) {
    // A cópia deste cliente entra pelo original; a de outro cliente nunca entra.
    if (s.doCliente) continue;
    if (personalizados.has(s.slug)) {
      const copia = copias.get(s.slug)!;
      saida.push(copia);
      vistos.add(copia.slug);
    } else {
      saida.push(s);
    }
  }
  // A cópia cujo original saiu da lista (desassociado ou arquivado) continua do cliente.
  for (const s of squads) if (s.doCliente === tenantId && !vistos.has(s.slug)) saida.push(s);
  return saida;
}

/** As listas do acervo (Squad Studio global) não mostram cópias de cliente. */
export function soDoAcervo<T extends { doCliente?: string | null }>(squads: readonly T[]): T[] {
  return squads.filter((s) => !s.doCliente);
}

/* ── O agente do cliente (23/10) ─────────────────────────────────────────────────── */

/** O slug da cópia do agente na loja: `<origem>--<tenant>`, como o do squad. */
export function slugDaCopiaDoAgente(origem: string, tenantId: string): string {
  return `${origem}--${tenantId}`;
}

/** A cópia que o cliente já tem deste agente do acervo, se tiver. */
export function copiaDoAgente(
  agentes: readonly StudioAgent[],
  origem: string,
  tenantId: string,
): StudioAgent | null {
  return agentes.find((a) => a.doCliente === tenantId && a.originSlug === origem) ?? null;
}

/**
 * Os agentes como o cliente os vê: a cópia dele no lugar do agente do acervo, COM O SLUG
 * DA ORIGEM, e sem as cópias de outros clientes. O slug fica o da origem porque é por ele
 * que o squad aponta para o agente (o assento, as fases, a tarefa e a busca do cliente em
 * cada célula), e é assim que o banco guarda a cópia: mesmo slug, com o `tenant_id` do
 * cliente (o cabeçalho deste arquivo). Trocar o assento para o slug da cópia exigiria
 * reescrever o processo inteiro, que endereça quem participa pelo slug.
 */
export function agentesNaVisaoDoCliente(agentes: readonly StudioAgent[], tenantId: string): StudioAgent[] {
  const copias = new Map(
    agentes.filter((a) => a.doCliente === tenantId && a.originSlug).map((a) => [a.originSlug!, a]),
  );
  return agentes
    .filter((a) => !a.doCliente)
    .map((a) => {
      const copia = copias.get(a.slug);
      return copia ? { ...copia, slug: a.slug } : a;
    });
}

/** As listas do acervo não mostram as cópias de agente dos clientes. */
export function agentesDoAcervo(agentes: readonly StudioAgent[]): StudioAgent[] {
  return agentes.filter((a) => !a.doCliente);
}

/**
 * O que o Salvar de um agente grava na aba do cliente: a cópia, nunca o acervo. Na
 * primeira gravação ela nasce (`criar`), com o slug de cópia, o dono e a origem; depois,
 * a mesma cópia se atualiza. `editado` é o agente já com o rascunho, com o slug da origem,
 * como a vista do cliente (`agentesNaVisaoDoCliente`) o mostra.
 */
export function gravacaoDoAgenteDoCliente(
  editado: StudioAgent,
  tenantId: string,
): { agente: StudioAgent; criar: boolean } {
  /* Na vista do cliente a cópia já traz o dono e a origem; o agente do acervo, não. */
  const origem = editado.doCliente === tenantId && editado.originSlug ? editado.originSlug : editado.slug;
  return {
    agente: {
      ...editado,
      slug: slugDaCopiaDoAgente(origem, tenantId),
      doCliente: tenantId,
      originSlug: origem,
      origin: "panel",
    },
    criar: editado.doCliente !== tenantId,
  };
}
