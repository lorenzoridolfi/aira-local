/**
 * A ficha de um agente na v3 (`GET /squad/v1/agents/{slug}`) projetada para os tipos do
 * Estúdio, e de volta. Molde de formato: `squad-ficha-v3.ts`.
 *
 * ⚠ **O `_cru` não é cache — é a rede contra a F-2.** O `PUT` da v3 é substituição TOTAL:
 * omitir um campo é dizer "vazio", não "não mexa". A tela não modela `uses_methods`,
 * `uses_dossiers`, `uses_datasets` nem `default_knowledge`; montar o corpo a partir do que
 * a tela conhece ZERARIA os quatro na primeira gravação, em silêncio e sem erro nenhum.
 * Por isso toda escrita parte da ficha como o servidor a devolveu, e só reescreve por cima
 * o que a ficha edita de fato.
 *
 * ⚠ `dossierBindings` é uma via de MÃO ÚNICA (TD-5). A tela tem `files[] + purpose` (um
 * propósito por dossiê); a API tem `slices[{filename, purpose}]` (um por fatia). Converter
 * de volta perderia o propósito de cada fatia. Por isso quem edita os vínculos de dossiê (o
 * editor completo, desde 23/10) edita a lista CRUA, `DossieDoAgenteV3[]`, com
 * `comDossies`/`semDossie`: vincular acrescenta o dossiê inteiro, desvincular tira a entrada,
 * e as fatias com propósito de quem fica viajam como vieram.
 */

import type {
  AgentCorpoV3,
  AgentFichaV3,
  AgentResumoV3,
  DossieDoAgenteV3,
  MetodoDoAgenteV3,
} from "./agents-api";
import type { StudioAgent, StudioDossierBinding, StudioMethodBinding } from "./studio-types";

/** O agente da tela com a ficha que o gerou pendurada. */
export interface AgenteComCru extends StudioAgent {
  _cru: AgentFichaV3;
}

function vinculosDeMetodo(metodos: MetodoDoAgenteV3[] = []): StudioMethodBinding[] {
  // Só renomeia chave — a forma é a mesma dos dois lados.
  return metodos.map((m) => ({
    methodSlug: m.method_slug,
    purpose: m.purpose ?? "",
    modes: m.modes ?? [],
    ordinal: m.ordinal,
  }));
}

/**
 * Os vínculos de método que o agente já tem + os métodos citados na prosa pelo `/`.
 *
 * O servidor NÃO lê a prosa: o vínculo só existe se viajar em `methods`. Só acrescenta —
 * tirar o token da prosa não desvincula (a tela ainda não tem o gesto de remover). Slug
 * já vinculado não duplica; o novo entra no fim, sem propósito nem modo.
 */
export function vinculosComAProsa(
  atuais: StudioMethodBinding[],
  slugsDaProsa: string[]
): StudioMethodBinding[] {
  const vinculados = new Set(atuais.map((b) => b.methodSlug));
  let proximo = atuais.reduce((max, b) => Math.max(max, b.ordinal + 1), 0);
  const novos: StudioMethodBinding[] = [];
  for (const slug of slugsDaProsa) {
    if (vinculados.has(slug)) continue;
    vinculados.add(slug);
    novos.push({ methodSlug: slug, purpose: "", modes: [], ordinal: proximo++ });
  }
  return [...atuais, ...novos];
}

/**
 * Os dossiês do agente, ACHATADOS para o que a tela desenha.
 *
 * O propósito do vínculo vira o da primeira fatia que tiver um: a tela mostra UM propósito
 * por dossiê, e não há onde pendurar os demais. É a perda que o TD-5 aceita — e a razão de
 * o caminho de volta não existir.
 */
function vinculosDeDossie(ficha: AgentFichaV3): StudioDossierBinding[] {
  return (ficha.dossiers ?? []).map((d, i) => ({
    dossierSlug: d.dossier_slug,
    files: (d.slices ?? []).map((s) => s.filename),
    purpose: (d.slices ?? []).find((s) => s.purpose)?.purpose ?? "",
    ordinal: i,
  }));
}

/** Os vínculos com os dossiês de `slugs` que faltam, cada um como o dossiê INTEIRO
    (`slices: []`); os que já existem ficam como estão, com as fatias e os propósitos. */
export function comDossies(
  atuais: readonly DossieDoAgenteV3[],
  slugs: Iterable<string>,
): DossieDoAgenteV3[] {
  const lista = [...atuais];
  const ja = new Set(lista.map((d) => d.dossier_slug));
  for (const slug of slugs) {
    if (ja.has(slug)) continue;
    ja.add(slug);
    lista.push({ dossier_slug: slug, slices: [] });
  }
  return lista;
}

/** Os vínculos sem o dossiê `slug` (inteiro ou por fatias). */
export function semDossie(
  atuais: readonly DossieDoAgenteV3[],
  slug: string,
): DossieDoAgenteV3[] {
  return atuais.filter((d) => d.dossier_slug !== slug);
}

/** O crachá de um agente: o que a LISTA traz, venha de `/squad/v1/agents` ou de
    `/squad/v1/participants` (que o converte para cá em `participant-to-vitrine.ts`). */
export type CrachaDoAgenteV3 = Pick<
  AgentResumoV3,
  "slug" | "name" | "archetype" | "description" | "avatar_url" | "group" | "traits"
>;

/**
 * O crachá → o agente da tela, como a lista o conhece.
 *
 * ⚠ O resumo NÃO traz persona, métodos nem dossiês (P-3: o crachá é público, o system
 * prompt não). Eles nascem vazios aqui e chegam por `carregarFicha`, sob demanda. O que a
 * lista desenha (nome, arquétipo, avatar, grupo, traços) vem inteiro no crachá, e é por isso
 * que a aba não precisa de uma chamada por agente.
 *
 * Um só lugar para as duas listas: é o que garante que o card de um agente saia igual pelas
 * duas rotas (R-6).
 */
export function agenteDoCracha(r: CrachaDoAgenteV3): StudioAgent {
  return {
    slug: r.slug,
    name: r.name,
    archetype: r.archetype,
    description: r.description ?? "",
    // `model` nunca sai do servidor; a tela desenha `null` como "definido pelo operador".
    model: null,
    persona: "",
    origin: "panel",
    tensions: [],
    methodBindings: [],
    dossierBindings: [],
    avatarUrl: r.avatar_url ?? undefined,
    group: r.group ?? undefined,
    traits: r.traits,
  };
}

/** A ficha do servidor → o agente da tela, com a ficha crua junto. */
export function agenteDaFicha(ficha: AgentFichaV3): AgenteComCru {
  return {
    slug: ficha.slug,
    name: ficha.name,
    archetype: ficha.archetype,
    description: ficha.description ?? "",
    /* `model` NUNCA sai do servidor: a superfície aberta não lista provider nem modelo, e
       a versão anterior o herda no `escrita._herdados`. `null` é o que a tela desenha como
       "definido pelo operador". */
    model: null,
    persona: ficha.persona ?? "",
    /* O contrato da v3 não tem procedência de agente — só o squad tem `origin`. Tudo que
       vem do acervo compartilhado é editável pelo painel, então `panel` é o que descreve
       o que a tela pode fazer. Se um dia a procedência importar, ela precisa de coluna. */
    origin: "panel",
    tensions: ficha.tensions ?? [],
    methodBindings: vinculosDeMetodo(ficha.methods),
    dossierBindings: vinculosDeDossie(ficha),
    avatarUrl: ficha.avatar_url ?? undefined,
    group: ficha.group ?? undefined,
    traits: ficha.traits ?? [],
    _cru: ficha,
  };
}

/**
 * O agente da tela → o corpo que o `PUT` aceita, partindo SEMPRE do cru.
 *
 * Os quatro metadados da versão (`version`, `status`, `updated_at`, `published_at`) saem:
 * eles descrevem a versão lida, não o que se quer gravar, e o corpo é `extra="forbid"` —
 * mandá-los é 422.
 *
 * O `slug` vem do cru e não das edições: renomear NÃO é atualizar, e a rota responde 422
 * quando o slug do corpo diverge do caminho.
 *
 * `dossiers` viaja intacto (TD-5), e com ele `uses_*` e `default_knowledge` — a menos que
 * `vinculos.dossiers` traga a lista crua editada (`comDossies`/`semDossie`). A exceção é
 * `uses_methods`, que liga quando as edições trazem métodos.
 *
 * ⚠ **Não há como APAGAR avatar ou grupo por aqui.** `Partial<StudioAgent>` não distingue
 * "não editei" de "limpei para vazio" — os dois chegam `undefined`, e o `??` cai no cru.
 * A ficha de hoje não oferece o gesto de limpar; quando oferecer, o caminho é mandar `null`
 * explícito (que o contrato aceita) em vez de omitir.
 */
export function corpoDoAgente(
  cru: AgentFichaV3,
  edicoes: Partial<StudioAgent> = {},
  vinculos: { dossiers?: DossieDoAgenteV3[] } = {},
): AgentCorpoV3 {
  const { version: _v, status: _s, updated_at: _u, published_at: _p, ...corpo } = cru;

  return {
    ...corpo,
    name: edicoes.name ?? corpo.name,
    archetype: edicoes.archetype ? (edicoes.archetype as AgentCorpoV3["archetype"]) : corpo.archetype,
    description: edicoes.description ?? corpo.description,
    persona: edicoes.persona ?? corpo.persona,
    tensions: edicoes.tensions ?? corpo.tensions,
    avatar_url: edicoes.avatarUrl ?? corpo.avatar_url,
    group: edicoes.group ?? corpo.group,
    traits: edicoes.traits ?? corpo.traits,
    methods: edicoes.methodBindings
      ? edicoes.methodBindings.map((b) => ({
          method_slug: b.methodSlug,
          purpose: b.purpose,
          modes: b.modes,
          ordinal: b.ordinal,
        }))
      : corpo.methods,
    dossiers: vinculos.dossiers ?? corpo.dossiers,
    /* Sem `uses_methods` a sessão ignora os métodos do agente (`session_catalog`): quem
       vincula um método quer que ele seja usado. Só liga — desligar não é gesto da tela. */
    uses_methods: edicoes.methodBindings?.length ? true : corpo.uses_methods,
  };
}
