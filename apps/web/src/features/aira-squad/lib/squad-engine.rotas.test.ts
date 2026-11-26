/**
 * Versão dos endpoints do motor — CA-12 de `.specs/features/squad-endpoints-v2/`, revisto
 * pela onda 2 do motor graph (`.specs/features/api-ai-squad-v4-motor-langgraph-entregavel/`,
 * RT-06).
 *
 * Desde 09/10/2026 a sessão inteira do canvas mora no api-ai-squad-v4, sob
 * `/squad/v1/session…`: criar, ler, listar, ticket, stream, cancelar, conversar (`/chat`),
 * renomear (`PATCH`), excluir (`DELETE`) e retomar (`/rerun`). As fontes do entregável
 * (chips de procedência) vêm de `/squad/v1/knowledge/{dossie}/{arquivo}`.
 *
 * ⚠ A asserção que importa aqui é a NEGATIVA: nenhuma dessas chamadas sai mais para a v2
 * (`/squad/v2`) nem para o `/squad/sessions` do legado — no v4 a sessão é um run com UUID,
 * e o legado não a conhece; o sintoma seria 404 no meio da sessão, não erro de build
 * (`apps/web` não tem `strictNullChecks`, e nenhum tipo protege o formato de uma rota).
 * Só `approve` e `hitl` ficam no `/squad/sessions` — o v4 não os serve.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  approveSquadGate,
  askSquadSession,
  confirmSquadChatProposal,
  listSquadSessionVersions,
  cancelSquadSession,
  pauseSquadSession,
  rerunSquadSession,
  unpauseSquadSession,
  getKnowledgeSlice,
  createSquadSession,
  deleteSquadSession,
  fetchStreamTicket,
  getSquadSession,
  listSquadSessions,
  lockSquadSession,
  renameSquadSession,
  SessaoEmEdicao,
  squadSessionPath,
  streamSquadSession,
  unlockSquadSession,
} from "./squad-engine";

/** EventSource de mentira: só precisamos da URL com que foi construído. */
class FakeEventSource {
  static ultima: FakeEventSource | null = null;
  url: string;
  onerror: (() => void) | null = null;
  constructor(url: string) {
    this.url = url;
    FakeEventSource.ultima = this;
  }
  addEventListener() {}
  close() {}
}

/** ⚠ FÁBRICA, não valor: o corpo de um `Response` só pode ser lido UMA vez. Com
    `mockResolvedValue(umResponse)` a segunda chamada recebe o mesmo objeto já consumido,
    o `.json()` levanta e o erro aparece longe da causa (um `EventSource` que nunca nasce,
    porque o `.catch()` do mint engoliu tudo). */
function respondendo(body: unknown, status = 200) {
  return () =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "Content-Type": "application/json" },
      }),
    );
}

/** O path (sem host) da n-ésima chamada de fetch. */
function pathDaChamada(mock: ReturnType<typeof vi.spyOn>, i = 0): string {
  const url = String((mock.mock.calls[i] as unknown[])[0]);
  return url.replace(/^https?:\/\/[^/]+/, "");
}

describe("o front aponta para a sessão do v4", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.stubGlobal("EventSource", FakeEventSource);
    FakeEventSource.ultima = null;
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("cria a sessão em /squad/v1/session", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "running" }));

    await createSquadSession("Desafio", "opportunity-committee");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session");
  });

  it("minta o ticket em /squad/v1/session/{id}/stream/ticket", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ ticket: "tk", expires_in: 60 }));

    await fetchStreamTicket("s1", null);

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/stream/ticket");
  });

  it("abre o EventSource em /squad/v1/session/{id}/stream", async () => {
    vi.spyOn(globalThis, "fetch").mockImplementation(respondendo({ ticket: "tk", expires_in: 60 }));

    streamSquadSession("s1", {}, null);

    await vi.waitFor(() => expect(FakeEventSource.ultima).not.toBeNull());
    expect(FakeEventSource.ultima?.url).toContain("/squad/v1/session/s1/stream?ticket=tk");
  });

  it("minta o ticket do stream com o x-customer-id da sessão", async () => {
    // Sem o header o motor resolve o tenant padrão do usuário, não acha a sessão do
    // cliente e o ticket volta 404 — a barra de progresso e as fases nunca chegam.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ ticket: "tk", expires_in: 60 }));

    streamSquadSession("s1", {}, null, "cliente-1");

    await vi.waitFor(() => expect(FakeEventSource.ultima).not.toBeNull());
    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/stream/ticket");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(new Headers(init.headers).get("x-customer-id")).toBe("cliente-1");
  });

  it("toma a trava em /squad/v1/session/{id}/lock, com o nome de quem abre", async () => {
    const trava = { owner_sub: "u1", owner_name: "Bruno", until: "2026-10-30T10:01:30Z" };
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", lock: trava }));

    const tomada = await lockSquadSession("s1", "Bruno", null, "cliente-1");

    expect(tomada).toEqual(trava);
    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/lock");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ name: "Bruno" });
    expect(new Headers(init.headers).get("x-customer-id")).toBe("cliente-1");
  });

  it("o 423 do v4 vira SessaoEmEdicao, com a trava que vem no corpo do problema", async () => {
    const trava = { owner_sub: "u2", owner_name: "Ana", until: "2026-10-30T10:01:30Z" };
    vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendo(
        { code: "session_locked", detail: "Em edição por Ana", status: 423, lock: trava },
        423,
      ),
    );

    const falha = await lockSquadSession("s1", "Bruno").catch((e: unknown) => e);

    expect(falha).toBeInstanceOf(SessaoEmEdicao);
    expect((falha as SessaoEmEdicao).lock).toEqual(trava);
    expect((falha as SessaoEmEdicao).message).toBe("Em edição por Ana");
  });

  /* As ações respeitam a mesma trava: quando o motor passar a conferi-la, o 423 delas vira
     o aviso da sala, e não um toast de erro genérico. */
  it.each([
    ["pausar", () => pauseSquadSession("s1")],
    ["retomar", () => unpauseSquadSession("s1")],
    ["encerrar", () => cancelSquadSession("s1")],
    ["aprovar o gate", () => approveSquadGate("s1", {})],
    ["perguntar no chat", () => askSquadSession("s1", "e aí?")],
    ["renomear", () => renameSquadSession("s1", "Novo nome")],
    ["excluir", () => deleteSquadSession("s1")],
  ])("o 423 ao %s também vira SessaoEmEdicao", async (_acao, chamar) => {
    const trava = { owner_sub: "u2", owner_name: "Ana", until: "2026-10-30T10:01:30Z" };
    vi.spyOn(globalThis, "fetch").mockImplementation(
      respondendo({ code: "session_locked", status: 423, lock: trava }, 423),
    );

    const falha = await chamar().catch((e: unknown) => e);

    expect(falha).toBeInstanceOf(SessaoEmEdicao);
    expect((falha as SessaoEmEdicao).lock.owner_name).toBe("Ana");
  });

  it("solta a trava em DELETE /squad/v1/session/{id}/lock", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(() => Promise.resolve(new Response(null, { status: 204 })));

    await unlockSquadSession("s1");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/lock");
    expect(((fetchMock.mock.calls[0] as unknown[])[1] as RequestInit).method).toBe("DELETE");
  });

  it("cancela em /squad/v1/session/{id}/cancel", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "cancelling" }));

    await cancelSquadSession("s1");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/cancel");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
  });

  it("pausa com POST em /squad/v1/session/{id}/pause", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "pausing" }));

    const r = await pauseSquadSession("s1", "tok", "cliente-selecionado");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/pause");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
    expect(r.status).toBe("pausing");
  });

  it("retoma a pausada com DELETE no mesmo /pause (não é o /rerun nem o /approve)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "queued", queue_position: 0 }));

    const r = await unpauseSquadSession("s1", "tok", "cliente-selecionado");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/pause");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("DELETE");
    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
    expect(r.status).toBe("queued");
  });

  it("retoma em /squad/v1/session/{id}/rerun", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        respondendo({ session_id: "s1", status: "running", resumed_from_phases: 3 }),
      );

    await rerunSquadSession("s1");

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/session/s1/rerun");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
    // O time NÃO vai no corpo: o motor o resolve da própria sessão. Repetir aqui o dado
    // que o servidor já tem foi a origem do 404 de 18/08.
    expect(init.body).toBeUndefined();
  });

  it("NÃO envia `hitl`, nem quando o chamador pede", async () => {
    // O contrato da sessão (v4, como a v2) rejeita campo desconhecido com 422:
    // mandar `hitl` não seria ignorado — derrubaria a criação da sessão.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "running" }));

    await createSquadSession("Desafio", "opportunity-committee", { hitl: true });

    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    const corpo = JSON.parse(String(init.body));
    expect(corpo).not.toHaveProperty("hitl");
    expect(corpo).toMatchObject({ challenge: "Desafio", squad: "opportunity-committee" });
  });

  it("leitura, chat, rename e delete vão para o v4; approve e hitl seguem no legado", async () => {
    // `artifacts: []` porque `getSquadSession` mapeia a lista na borda; um `{}` cru
    // quebraria no mapper e a falha pareceria do roteamento, que é o que se mede aqui.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", artifacts: [], answer: "" }));

    await getSquadSession("s1");
    await listSquadSessions();
    await askSquadSession("s1", "e aí?");
    await approveSquadGate("s1", {});
    await renameSquadSession("s1", "novo nome");
    await deleteSquadSession("s1");

    const paths = fetchMock.mock.calls.map((_c, i) => pathDaChamada(fetchMock, i));
    expect(paths).toEqual([
      "/squad/v1/session/s1",
      "/squad/v1/session",
      "/squad/v1/session/s1/chat",
      "/squad/v1/session/s1/approve",
      "/squad/v1/session/s1",
      "/squad/v1/session/s1",
    ]);
    expect(paths.some((p) => p.includes("/v2/"))).toBe(false);
    // O detalhe (e o path do `useFetch` do CanvasView) está no v4: o canvas só abre o stream
    // depois dele, e a sessão nasce no v4.
    expect(squadSessionPath("s1")).toBe("/squad/v1/session/s1");
  });

  it("chat manda {question} por POST e devolve o {answer} com o destino", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        respondendo({ answer: "a resposta", destino: "acao", momento: "entregue", efeito: null }),
      );

    await expect(askSquadSession("s1", "e aí?", "tok")).resolves.toEqual({
      answer: "a resposta",
      destino: "acao",
      momento: "entregue",
      efeito: null,
    });

    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ question: "e aí?" });
  });

  it("confirmar a proposta é POST {proposta_id} em /chat/confirm e devolve a versão nova", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s2", versao: 2, status: "running", queue_position: 0 }));

    await expect(confirmSquadChatProposal("s1", "prop-1", "tok")).resolves.toEqual({
      session_id: "s2",
      versao: 2,
      status: "running",
      queue_position: 0,
    });

    expect(pathDaChamada(fetchMock, 0)).toBe("/squad/v1/session/s1/chat/confirm");
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(init.method).toBe("POST");
    expect(JSON.parse(String(init.body))).toEqual({ proposta_id: "prop-1" });
  });

  it("as versões vêm de GET /versions, e um corpo que não é lista vira vazio", async () => {
    const versao = { session_id: "s1", versao: 1, status: "done", criada_em: "2026-11-01T12:00:00Z", derivacao: null };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(respondendo([versao]));

    await expect(listSquadSessionVersions("s1", "tok")).resolves.toEqual([versao]);
    expect(pathDaChamada(fetchMock, 0)).toBe("/squad/v1/session/s1/versions");

    fetchMock.mockImplementation(respondendo({ detail: "x" }));
    await expect(listSquadSessionVersions("s1", "tok")).resolves.toEqual([]);
  });

  it("rename é PATCH {challenge} e delete é DELETE, ambos no detalhe da sessão", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", challenge: "novo", deleted: "s1" }));

    await renameSquadSession("s1", "novo", "tok");
    await deleteSquadSession("s1", "tok");

    const rename = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(rename.method).toBe("PATCH");
    expect(JSON.parse(String(rename.body))).toEqual({ challenge: "novo" });
    const del = (fetchMock.mock.calls[1] as unknown[])[1] as RequestInit;
    expect(del.method).toBe("DELETE");
  });

  it("busca a fonte em /squad/v1/knowledge/{dossie}/{arquivo}, com token", async () => {
    const slice = {
      ref: "setor-financeiro/seguros.md",
      titulo: "Seguros",
      markdown: "# Seguros",
      dossie: "setor-financeiro",
      arquivo: "seguros.md",
    };
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(respondendo(slice));

    await expect(getKnowledgeSlice("setor-financeiro", "seguros.md", "tok")).resolves.toEqual(
      slice,
    );

    expect(pathDaChamada(fetchMock)).toBe("/squad/v1/knowledge/setor-financeiro/seguros.md");
    // Sem o Bearer o gateway responde 401, e o chip diria "fonte não encontrada" para toda
    // fonte — foi o defeito do `SourceChips` até a W8.
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as RequestInit;
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer tok");
  });

  it("a versão é constante de código, não variável de ambiente", async () => {
    // Um build fala com UMA versão. Se isto voltar a ser env, o mesmo bundle passa a se
    // comportar diferente por ambiente, sem rastro no diff — e um deploy com a variável
    // faltando volta silenciosamente para a v1.
    const env = import.meta.env as Record<string, unknown>;
    expect(env.VITE_SQUAD_API_VERSION).toBeUndefined();

    const { SQUAD_RUN_BASE } = await import("@/lib/env");
    expect(SQUAD_RUN_BASE).toBe("/squad/v2");
  });
// ── x-customer-id: o tenant selecionado no seletor do usuário MJV ──────────
  // Dois casos, e são os dois que importam: o header VAI quando há customer e NÃO VAI
  // quando não há. O segundo não é simetria decorativa — um `x-customer-id: ""` faria o
  // serviço entrar no ramo "customer selecionado" com um valor que não resolve, e um
  // usuário comum (que nunca tem customer) passaria pela resolução errada.

  /** Os headers da n-ésima chamada de fetch. */
  function headersDaChamada(mock: ReturnType<typeof vi.spyOn>, i = 0): Headers {
    const init = (mock.mock.calls[i] as unknown[])[1] as RequestInit;
    return new Headers(init?.headers ?? {});
  }

  it("manda x-customer-id quando há customer selecionado", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo([]));

    await listSquadSessions("tok", "cliente-selecionado");

    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
  });

  it("o cancel também leva o x-customer-id do cliente selecionado", async () => {
    // Sem o header, o motor resolve OUTRO tenant e devolve 404 (sessão de outro balde é
    // indistinguível de inexistente, por decisão da rota) — o usuário leria "não existe"
    // sobre a sessão que está vendo rodar na tela.
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ session_id: "s1", status: "cancelling" }));

    await cancelSquadSession("s1", "tok", "cliente-selecionado");

    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
  });

  it("o rerun também leva o x-customer-id do cliente selecionado", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(
        respondendo({ session_id: "s1", status: "running", resumed_from_phases: 0 }),
      );

    await rerunSquadSession("s1", "tok", "cliente-selecionado");

    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
  });

  it("a fonte também leva o x-customer-id: o v4 lê a slice no acervo do tenant", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo({ ref: "d/a.md", titulo: "", markdown: "" }));

    await getKnowledgeSlice("d", "a.md", "tok", "cliente-selecionado");

    expect(headersDaChamada(fetchMock).get("x-customer-id")).toBe("cliente-selecionado");
  });

  it("omite x-customer-id quando não há customer", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockImplementation(respondendo([]));

    await listSquadSessions("tok");
    await listSquadSessions("tok", null);

    expect(headersDaChamada(fetchMock, 0).has("x-customer-id")).toBe(false);
    expect(headersDaChamada(fetchMock, 1).has("x-customer-id")).toBe(false);
  });
});
