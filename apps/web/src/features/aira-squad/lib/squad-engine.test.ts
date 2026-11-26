import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api";
import {
  approveSquadGate,
  createSquadSession,
  getSquadSession,
  isEngineBusy,
  mensagemDeFalhaDaSessao,
  stripDocFence,
} from "./squad-engine";

beforeEach(() => {
  // O dedupe de criação lê/escreve sessionStorage — cada teste parte limpo
  // (senão o registro de um teste vira um GET de verificação no seguinte).
  sessionStorage.clear();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// As chamadas passam pela apiFetch (lib/api.ts), que lê headers/text/json — o
// mock precisa ser um Response real (o mínimo {ok, json} quebra a apiFetch).
function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

/** O POST de criação (o dedupe pode fazer um GET de verificação antes dele). */
function createPostBody(fetchMock: ReturnType<typeof vi.fn>) {
  const post = fetchMock.mock.calls.find(([, init]) => init?.method === "POST");
  if (!post) throw new Error("nenhum POST de criação foi feito");
  return JSON.parse(post[1].body);
}

describe("createSquadSession", () => {
  it("não envia hitl por padrão (sessão autônoma)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ session_id: "s1" }));
    vi.stubGlobal("fetch", fetchMock);

    await createSquadSession("desafio", "innovation-crew-v3");

    const body = createPostBody(fetchMock);
    expect(body.hitl).toBeUndefined();
    expect(body).toMatchObject({ challenge: "desafio", squad: "innovation-crew-v3" });
  });

  it("NÃO envia hitl nem quando pedido — o motor da v2 roda sempre autônomo", async () => {
    // Antes este teste afirmava `hitl: true`, e estava certo: a criação ia para a v1, que
    // aceita o campo. Com o front apontando para a v2 (`/squad/v2/sessions`), o campo não
    // pode mais sair: aquele motor não pausa em gate — o `approve` é rota da v1 e
    // relançaria o motor da v1 na retomada —, e o contrato de lá usa `extra="forbid"`,
    // então mandar `hitl` não seria ignorado: viraria 422 e a sessão não nasceria.
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ session_id: "s1" }));
    vi.stubGlobal("fetch", fetchMock);

    await createSquadSession("desafio", "innovation-crew-v3", { hitl: true });

    expect(createPostBody(fetchMock).hitl).toBeUndefined();
  });
});

describe("isEngineBusy", () => {
  it("reconhece o 429 (teto de sessões) vindo como ApiError da apiFetch", () => {
    expect(isEngineBusy(new ApiError(429, "too many"))).toBe(true);
    expect(isEngineBusy(new ApiError(500, "boom"))).toBe(false);
    expect(isEngineBusy(new Error("outro erro"))).toBe(false);
  });
});

describe("stripDocFence", () => {
  it("remove a cerca que embrulha o documento inteiro (```markdown)", () => {
    const raw = "```markdown\n# Priorização\n\n- **Critério:** viabilidade\n```";
    expect(stripDocFence(raw)).toBe("# Priorização\n\n- **Critério:** viabilidade");
  });

  it("remove cerca sem tag de linguagem e tolera espaço/quebra no fim", () => {
    expect(stripDocFence("```\n# Doc\n```\n")).toBe("# Doc");
  });

  it("preserva cercas internas de trechos de código legítimos", () => {
    const raw = "# Doc\n\n```js\nconst a = 1;\n```\n\nfim";
    expect(stripDocFence(raw)).toBe(raw);
  });

  it("preserva cercas internas mesmo quando o documento inteiro está embrulhado", () => {
    const raw = "```markdown\n# Doc\n\n```js\ncode\n```\n```";
    expect(stripDocFence(raw)).toBe("# Doc\n\n```js\ncode\n```");
  });

  it("passa texto sem cerca intacto", () => {
    expect(stripDocFence("# Título normal\n\ntexto")).toBe("# Título normal\n\ntexto");
    expect(stripDocFence("")).toBe("");
  });
});

describe("getSquadSession", () => {
  it("desembrulha a cerca de documento das fases persistidas (sessões antigas)", async () => {
    const detail = {
      session_id: "s1",
      squad: "Inovação",
      recipe: "ideation",
      challenge: "desafio",
      status: "done",
      error: null,
      artifacts: [
        {
          phase_id: "5",
          name: "Priorização",
          primitive: "converge-decision-matrix",
          text: "```markdown\n# Priorização de Oportunidades\n```",
          contributors: [],
        },
      ],
      readout: "```markdown\n# Readout\n```",
      readout_format: "markdown",
    };
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(detail)));

    const out = await getSquadSession("s1");

    expect(out.artifacts[0].text).toBe("# Priorização de Oportunidades");
    expect(out.readout).toBe("# Readout");
  });
});

describe("approveSquadGate", () => {
  it("faz POST em /approve com o corpo (winner)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ session_id: "s1", status: "running" }));
    vi.stubGlobal("fetch", fetchMock);

    await approveSquadGate("s1", { winner: "Conceito A" });

    expect(fetchMock.mock.calls[0][0]).toContain("/squad/v1/session/s1/approve");
    expect(fetchMock.mock.calls[0][1].method).toBe("POST");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({ winner: "Conceito A" });
  });

  it("lança quando o motor responde erro", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 409 })));
    await expect(approveSquadGate("s1", {})).rejects.toMatchObject({ status: 409 });
  });
});

/* 22/10: a sala mostrava o problem+json cru ("A sessão falhou: {"type":…}"). */
describe("mensagemDeFalhaDaSessao", () => {
  const problema = (o: object) => JSON.stringify(o);

  it("404 vira 'não existe ou não está disponível'", () => {
    expect(mensagemDeFalhaDaSessao(problema({ status: 404, detail: "sessão não encontrada" }))).toBe(
      "esta sessão não existe ou não está disponível para você.",
    );
  });

  it("401 e 403 viram falta de acesso", () => {
    expect(mensagemDeFalhaDaSessao(problema({ status: 403 }))).toBe("você não tem acesso a esta sessão.");
  });

  it("outro problema mostra o detail; sem ele, frase genérica", () => {
    expect(mensagemDeFalhaDaSessao(problema({ status: 409, detail: "sessão em andamento" }))).toBe(
      "sessão em andamento",
    );
    expect(mensagemDeFalhaDaSessao(problema({ status: 500 }))).toMatch(/não conseguiu responder/);
  });

  it("texto que não é JSON passa como veio", () => {
    expect(mensagemDeFalhaDaSessao("o motor caiu")).toBe("o motor caiu");
  });
});
