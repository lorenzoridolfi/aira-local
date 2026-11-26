/**
 * Cliente das seis rotas de agente — contrato com `/squad/v1/agents`.
 *
 * `fetch` é stubado e o `apiFetch` REAL fica no caminho: é ele que anexa o Bearer e faz o
 * retry de 401, e trocá-lo por um dublê apagaria justamente o que importa verificar.
 * Molde: `dossiers-api.test.ts`.
 *
 * O coração deste arquivo é a prova da **F-4**: o 409 de uso da v3 chega num envelope
 * DIFERENTE do dos dossiês, e os dois testes de corpo literal são o que impede alguém de
 * "simplificar" reusando o parser da família vizinha.
 */

import { afterEach, describe, expect, it, vi } from "vitest";

import { ApiError } from "@/lib/api";

import fonte from "./agents-api.ts?raw";
import {
  arquivarAgente,
  bloqueadoresDe,
  criarAgente,
  erroDoAgente,
  lerAgente,
  listarAgentes,
  restaurarAgente,
  salvarAgente,
  type AgentCorpoV3,
} from "./agents-api";

function mockFetch(body: unknown, status = 200) {
  const spy = vi.fn().mockResolvedValue(
    new Response(status === 204 ? null : JSON.stringify(body), {
      status,
      headers: { "Content-Type": "application/json" },
    }),
  );
  vi.stubGlobal("fetch", spy);
  return spy;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

const RESUMO = {
  slug: "ana-costa",
  name: "Ana Costa",
  description: "Pesquisadora",
  version: 3,
  status: "published",
  updated_at: "2026-09-20T10:00:00",
  archetype: "expert",
  avatar_url: "/assets/experts-aira-squad/webp/avatars/ana-avatar.webp",
  group: "Inovação",
  traits: ["curiosa", "direta"],
};

const CORPO: AgentCorpoV3 = {
  slug: "ana-costa",
  name: "Ana Costa",
  archetype: "expert",
};

/* ── As duas leituras ─────────────────────────────────────────────────────── */

describe("as duas leituras", () => {
  it("listarAgentes recebe o array NU, sem envelope, e leva o token", async () => {
    // A v3 responde `list[AgentResumo]` direto — desembrulhar uma chave aqui, como faz o
    // cliente dos dossiês com `dossiers`, devolveria lista vazia sempre.
    const spy = mockFetch([RESUMO]);

    const r = await listarAgentes("tok-123");

    expect(r).toHaveLength(1);
    expect(r[0].group).toBe("Inovação");
    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/v1/agents");
    expect(init.headers.Authorization).toBe("Bearer tok-123");
  });

  it("corpo vazio vira lista vazia, não undefined", async () => {
    // A tela itera sobre isto sem guarda; um `undefined` aqui derrubaria a árvore.
    mockFetch(null);
    await expect(listarAgentes()).resolves.toEqual([]);
  });

  it("lerAgente endereça o slug escapado", async () => {
    const spy = mockFetch({ ...RESUMO, version: 3 });

    await lerAgente("ana costa/1");

    expect(String(spy.mock.calls[0][0])).toContain("/squad/v1/agents/ana%20costa%2F1");
  });
});

/* ── As quatro escritas ───────────────────────────────────────────────────── */

describe("as quatro escritas", () => {
  it("criarAgente faz POST na coleção", async () => {
    const spy = mockFetch({ slug: "ana-costa", version: 1, status: "published", acao: "criar_identidade" });

    const r = await criarAgente(CORPO, "tok");

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toMatch(/\/squad\/v1\/agents$/);
    expect(init.method).toBe("POST");
    expect(JSON.parse(init.body)).toEqual(CORPO);
    expect(r.acao).toBe("criar_identidade");
  });

  it("salvarAgente faz PUT no item e manda o corpo inteiro", async () => {
    // `PUT` é substituição TOTAL (F-2): o corpo que sai daqui é o que o banco passa a ter.
    const spy = mockFetch({ slug: "ana-costa", version: 4, status: "published", acao: "nova_versao" });

    await salvarAgente("ana-costa", { ...CORPO, traits: ["curiosa"] }, "tok");

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/v1/agents/ana-costa");
    expect(init.method).toBe("PUT");
    expect(JSON.parse(init.body).traits).toEqual(["curiosa"]);
  });

  it("arquivarAgente faz DELETE e atravessa o 204 sem corpo", async () => {
    const spy = mockFetch(null, 204);

    await expect(arquivarAgente("ana-costa", "tok")).resolves.toBeUndefined();

    expect(spy.mock.calls[0][1].method).toBe("DELETE");
  });

  it("restaurarAgente faz POST em /restore e devolve a ficha", async () => {
    const spy = mockFetch({ ...RESUMO, published_at: "2026-09-20T10:00:00" });

    const r = await restaurarAgente("ana-costa", "tok");

    const [url, init] = spy.mock.calls[0];
    expect(String(url)).toContain("/squad/v1/agents/ana-costa/restore");
    expect(init.method).toBe("POST");
    expect(r.slug).toBe("ana-costa");
  });
});

/* ── F-4: o envelope do 409 ───────────────────────────────────────────────── */

/** O corpo LITERAL de `RespostaEmUso` (`v3/schemas.py`), com a frase que `escrita.EmUso`
    escreve. Copiado do servidor, não inventado — é o ponto todo do teste. */
const CONFLITO_DE_USO_DA_V3 = {
  detail:
    "expert 'ana-costa' está em uso e não pode ser arquivado; tire-o de quem o referencia primeiro",
  referenciado_por: [
    { entidade: "squad", slug: "discovery", name: "Discovery" },
    { entidade: "squad", slug: "growth", name: "Growth" },
  ],
};

function conflito(corpo: unknown): ApiError {
  return new ApiError(409, JSON.stringify(corpo));
}

describe("bloqueadoresDe — o parser único do 409 de uso da v1", () => {
  it("lê `referenciado_por` e normaliza `entidade` para `tipo`", () => {
    expect(bloqueadoresDe(conflito(CONFLITO_DE_USO_DA_V3))).toEqual([
      { tipo: "squad", slug: "discovery", name: "Discovery" },
      { tipo: "squad", slug: "growth", name: "Growth" },
    ]);
  });

  it("o envelope da rota antiga do Estúdio (`bloqueadores`) não é lido", () => {
    /* `/squad/v1/dossiers` mandava `bloqueadores[].tipo`; a v1 manda
       `referenciado_por`. Este teste fixa que a chave antiga não vale mais. */
    const daFamiliaErrada = { bloqueadores: [{ tipo: "squad", slug: "d", name: "D" }] };
    expect(bloqueadoresDe(conflito(daFamiliaErrada))).toEqual([]);
  });

  it("lista vazia quando não é 409, quando não é ApiError e quando o corpo não é JSON", () => {
    expect(bloqueadoresDe(new ApiError(404, "sumiu"))).toEqual([]);
    expect(bloqueadoresDe(new Error("rede"))).toEqual([]);
    expect(bloqueadoresDe(conflito("nem json"))).toEqual([]);
  });
});

/* ── Falha → frase ────────────────────────────────────────────────────────── */

describe("erroDoAgente", () => {
  it("409 de uso nomeia quem bloqueia", () => {
    expect(erroDoAgente(conflito(CONFLITO_DE_USO_DA_V3))).toBe(
      "Está em uso por Discovery e Growth. Desfaça o vínculo antes de apagar.",
    );
  });

  it("409 de uso com mais de dois encurta a lista", () => {
    const muitos = {
      ...CONFLITO_DE_USO_DA_V3,
      referenciado_por: ["A", "B", "C", "D"].map((n) => ({
        entidade: "squad",
        slug: n.toLowerCase(),
        name: n,
      })),
    };
    expect(erroDoAgente(conflito(muitos))).toContain("por A, B e mais 2");
  });

  it("409 de slug ARQUIVADO manda restaurar, não renomear", () => {
    /* A ordem do teste importa: esta frase também contém "já existe", e se o ramo de slug
       tomado viesse antes, a pessoa seria mandada a escolher outro nome quando a saída
       real é restaurar o que está arquivado. */
    const e = new ApiError(
      409,
      JSON.stringify({
        detail: "já existe expert 'ana-costa' ARQUIVADO; restaure-o em vez de criar outro",
      }),
    );
    expect(erroDoAgente(e)).toContain("Restaure-o");
  });

  it("409 de corrida perdida manda recarregar", () => {
    const e = new ApiError(
      409,
      JSON.stringify({ detail: "outra gravação deste item terminou antes; recarregue e tente de novo" }),
    );
    expect(erroDoAgente(e)).toContain("Recarregue");
  });

  it("409 sem corpo reconhecível é identificador tomado", () => {
    const e = new ApiError(
      409,
      JSON.stringify({ detail: "já existe expert 'ana-costa' no acervo compartilhado" }),
    );
    expect(erroDoAgente(e)).toContain("Escolha outro nome");
  });

  it("os demais status têm frase própria", () => {
    expect(erroDoAgente(new ApiError(422, "{}"))).toContain("incompleto");
    expect(erroDoAgente(new ApiError(404, "{}"))).toContain("não existe mais");
    expect(erroDoAgente(new ApiError(401, "{}"))).toContain("permissão");
    expect(erroDoAgente(new ApiError(403, "{}"))).toContain("permissão");
    expect(erroDoAgente(new ApiError(500, "{}"))).toContain("indisponível");
    expect(erroDoAgente(new ApiError(503, "{}"))).toContain("indisponível");
  });

  it("o que não é ApiError cai na frase genérica", () => {
    expect(erroDoAgente(new Error("rede caiu"))).toBe("Não foi possível salvar o agente.");
  });
});

/* ── Transporte, e só ─────────────────────────────────────────────────────── */

describe("o módulo é transporte puro", () => {
  it("não importa React nem o store", () => {
    /* A leitura da própria fonte é o único jeito de afirmar uma AUSÊNCIA: nenhum teste de
       comportamento pega um `useState` que alguém acrescente aqui um dia. */
    expect(fonte).not.toMatch(/from\s+["']react["']/);
    expect(fonte).not.toMatch(/studio-store/);
  });

  it("nenhuma chamada usa `fetch` cru — todas passam pelo apiFetch", () => {
    // `fetch` cru perderia base URL, Bearer, CSRF e o retry de 401.
    expect(fonte).not.toMatch(/\bawait fetch\(/);
    expect(fonte).toMatch(/apiFetch/);
  });
});
