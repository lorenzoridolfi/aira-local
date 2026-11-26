/**
 * Carrega a fixture do corpus (`src/mocks/studio-corpus.json`) para os tipos do
 * Estúdio — a fonte de dados das ondas 0–3, até a rota autenticada do painel
 * existir (Trava 1). O JSON é GERADO do corpus real pelo parser real
 * (`apps/api-ai-squad/scripts/gera_fixture_estudio.py`); nada aqui inventa dado.
 *
 * ⚠ **`dossiers` continua sendo validado aqui e NÃO é mais consumido.** Desde o
 * CRUD de dossiês o acervo da tela vem de `GET /squad/v1/dossiers`, e o
 * `seed()` do store nasce com a lista vazia. A validação fica porque ela é um
 * contrato com o GERADOR (`gera_fixture_estudio.py`), não com a tela: uma
 * fixture sem `dossiers` é uma fixture gerada errado, e o erro tem de aparecer
 * aqui — tirá-lo mudaria o contrato do script por um motivo que não é dele.
 *
 * Sem zod (apps/web não tem — decisão registrada no delta pós-N1): a checagem de
 * sanidade abaixo é estrutural e mínima, com mensagem que aponta o comando de
 * regeneração. Ela existe para o erro aparecer AQUI, nomeado, e não como
 * `undefined is not a function` dentro de um componente.
 */

import studioCorpusJson from "@/mocks/studio-corpus.json";

import { loadModulosCorpus } from "./modulos";
import type { StudioCorpus } from "./studio-types";

const REGENERAR =
  "regenerar com: python scripts/gera_fixture_estudio.py (em apps/api-ai-squad)";

/** Falha nomeada de fixture — inclui o caminho do problema e como regenerar. */
export class StudioFixtureError extends Error {
  constructor(problema: string) {
    super(`studio-corpus.json inválido: ${problema} — ${REGENERAR}`);
  }
}

function exigeArray(valor: unknown, nome: string): void {
  if (!Array.isArray(valor)) throw new StudioFixtureError(`"${nome}" não é uma lista`);
}

/**
 * Valida a forma grossa e devolve o corpus tipado.
 *
 * Exportada (e não inline no módulo) para o teste exercitar os caminhos de erro
 * com objetos sintéticos — o import do JSON real só cobre o caminho feliz.
 */
export function parseStudioCorpus(raw: unknown): StudioCorpus {
  if (typeof raw !== "object" || raw === null) {
    throw new StudioFixtureError("raiz não é um objeto");
  }
  const corpus = raw as Record<string, unknown>;
  for (const nome of ["squads", "recipes", "agents", "methods", "dossiers"]) {
    exigeArray(corpus[nome], nome);
  }
  const gen = corpus._generated as Record<string, unknown> | undefined;
  if (!gen || typeof gen.corpusHash !== "string") {
    throw new StudioFixtureError("cabeçalho _generated ausente ou sem corpusHash");
  }
  const squads = corpus.squads as StudioCorpus["squads"];
  for (const squad of squads) {
    if (!squad.slug || !squad.recipeSlug) {
      throw new StudioFixtureError(`squad sem slug ou recipeSlug (${JSON.stringify(squad.slug)})`);
    }
    // O tri-estado do gate é contrato (§3.4 do plano): `enabled` precisa EXISTIR
    // como chave — undefined aqui significa fixture gerada por um script antigo.
    if (squad.qualityGate === undefined || squad.qualityGate.enabled === undefined) {
      throw new StudioFixtureError(`squad "${squad.slug}" sem qualityGate.enabled (tri-estado)`);
    }
  }
  const recipes = corpus.recipes as StudioCorpus["recipes"];
  for (const recipe of recipes) {
    for (const phase of recipe.phases) {
      if (!phase.phaseId) {
        throw new StudioFixtureError(`fase sem phaseId na receita "${recipe.slug}"`);
      }
    }
  }
  return corpus as unknown as StudioCorpus;
}

/** A fixture parseada uma única vez por sessão de módulo. */
let cache: StudioCorpus | null = null;

export function loadStudioCorpus(): StudioCorpus {
  cache ??= comGera(parseStudioCorpus(studioCorpusJson));
  return cache;
}

/** O `gera:` dos métodos vive em `modulos-corpus.json` (gerado por outro
    script, do mesmo parser): junta-se aqui para todo consumidor de
    `StudioMethod` ver `generates` sem carregar a segunda fixture. */
function comGera(corpus: StudioCorpus): StudioCorpus {
  const { gera, validacaoHumana = {} } = loadModulosCorpus();
  return {
    ...corpus,
    methods: corpus.methods.map((m) => ({
      ...m,
      ...(gera[m.slug] ? { generates: gera[m.slug] } : {}),
      /* A `validacao-humana:` do card (23/09) chega pela mesma fixture. */
      ...(validacaoHumana[m.slug] ? { humanValidation: validacaoHumana[m.slug] } : {}),
    })),
  };
}
