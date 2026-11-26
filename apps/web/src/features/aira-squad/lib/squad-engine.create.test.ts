import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  createSquadSession,
  isAttachmentNotReady,
  isEngineBusy,
  isSquadUnavailable,
} from "./squad-engine";

/* Dedupe de criação de sessão: reload no meio do fluxo (dev/totem) fazia o
   mesmo desafio criar OUTRA sessão a cada "Executar", vazando sessões running
   até saturar o teto de concorrência do motor (429 em cascata). */

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("createSquadSession — dedupe por (squad, desafio)", () => {
  beforeEach(() => {
    sessionStorage.clear();
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("reaproveita a sessão viva em vez de criar outra para o mesmo desafio", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      // 1ª chamada: POST cria a sessão
      .mockResolvedValueOnce(jsonResponse({ session_id: "abc123", status: "running" }))
      // 2ª chamada (repetição pós-reload): GET confirma que ela segue viva
      .mockResolvedValueOnce(jsonResponse({ id: "abc123", status: "running" }));

    const first = await createSquadSession("Desafio X", "comite-de-crise-risco");
    expect(first).toBe("abc123");

    const second = await createSquadSession("Desafio X", "comite-de-crise-risco");
    expect(second).toBe("abc123");

    // Exatamente 1 POST: a repetição virou GET de verificação, não nova sessão.
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
    // E o POST carrega a chave de idempotência do SERVIDOR (2ª camada do
    // dedupe: cobre o reload que cancela o fetch com o POST em processamento).
    const body = JSON.parse(String(posts[0][1]?.body)) as { client_key?: string };
    expect(body.client_key).toBe("comite-de-crise-risco::Desafio X");
  });

  it("cria sessão nova quando a anterior já terminou (done/error)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "old1", status: "running" }))
      // GET: a sessão anterior terminou — não dá para reatachar
      .mockResolvedValueOnce(jsonResponse({ id: "old1", status: "done" }))
      .mockResolvedValueOnce(jsonResponse({ session_id: "new2", status: "running" }));

    await createSquadSession("Desafio Y", "opportunity-committee");
    const second = await createSquadSession("Desafio Y", "opportunity-committee");
    expect(second).toBe("new2");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(2);
  });

  /* FILA-19/20 (quick 040): o envio pela home leva um id próprio. Outro envio do
     MESMO desafio para o MESMO squad cria outra sessão, que entra na fila do
     cliente; o reload repete o id e segue reaproveitando. */
  it("envio novo (outro submissionId) cria outra sessão mesmo com a anterior na fila", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "q1", status: "queued" }))
      .mockResolvedValueOnce(jsonResponse({ session_id: "q2", status: "queued" }));

    const first = await createSquadSession("Desafio F", "opportunity-committee", {
      submissionId: "envio-1",
    });
    const second = await createSquadSession("Desafio F", "opportunity-committee", {
      submissionId: "envio-2",
    });

    expect(first).toBe("q1");
    expect(second).toBe("q2");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(2);
    const keys = posts.map(([, init]) => (JSON.parse(String(init?.body)) as { client_key?: string }).client_key);
    expect(keys).toEqual([
      "opportunity-committee::Desafio F::envio-1",
      "opportunity-committee::Desafio F::envio-2",
    ]);
  });

  it("o mesmo submissionId (reload) reaproveita a sessão na fila", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "q1", status: "queued" }))
      .mockResolvedValueOnce(jsonResponse({ id: "q1", status: "queued" }));

    await createSquadSession("Desafio G", "opportunity-committee", { submissionId: "envio-1" });
    const again = await createSquadSession("Desafio G", "opportunity-committee", {
      submissionId: "envio-1",
    });

    expect(again).toBe("q1");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(1);
  });

  it("desafio ou squad diferente não reaproveita a sessão", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "s1", status: "running" }))
      .mockResolvedValueOnce(jsonResponse({ session_id: "s2", status: "running" }));

    await createSquadSession("Desafio A", "innovation-crew-v3");
    const other = await createSquadSession("Desafio B", "innovation-crew-v3");
    expect(other).toBe("s2");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    expect(posts).toHaveLength(2);
  });

  it("teto de concorrência (429) vira erro identificável por isEngineBusy", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Limite de 4 sessões simultâneas atingido." }, 429),
    );
    const err = await createSquadSession("Desafio Z", "innovation-crew-v3").catch((e) => e);
    expect(err).toBeInstanceOf(Error);
    expect(isEngineBusy(err)).toBe(true);
    expect(isEngineBusy(new Error("squad-engine respondeu 500"))).toBe(false);
  });

  it("squad fora da audiência do cliente (403) vira erro identificável por isSquadUnavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "squad_indisponivel_para_o_cliente" }, 403),
    );
    const err = await createSquadSession("Desafio Z", "so-claro").catch((e) => e);
    expect(isSquadUnavailable(err)).toBe(true);
    expect(isEngineBusy(err)).toBe(false);
    // Outro 403 (papel, atribuição) não é o mesmo aviso.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "Usuário MJV não atribuído a este customer" }, 403),
    );
    const outro = await createSquadSession("Desafio Z", "so-claro").catch((e) => e);
    expect(isSquadUnavailable(outro)).toBe(false);
  });

  /* ANX-06: os anexos já estão no RAG; a criação leva só os ids. */
  it("manda attachment_ids no corpo quando há anexos", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "a1", status: "queued" }));

    await createSquadSession("Desafio H", "opportunity-committee", {
      attachmentIds: ["id-b", "id-a"],
    });

    const [, init] = fetchMock.mock.calls[0];
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    expect(body.attachment_ids).toEqual(["id-b", "id-a"]);
    // A chave leva os ids ORDENADOS: a mesma seleção em outra ordem é o mesmo envio.
    expect(body.client_key).toBe("opportunity-committee::Desafio H::att=id-a,id-b");
  });

  it("sem anexos o corpo é igual ao de antes (sem attachment_ids)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "a2", status: "queued" }));

    await createSquadSession("Desafio I", "opportunity-committee", { attachmentIds: [] });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(String(init?.body))).toEqual({
      challenge: "Desafio I",
      squad: "opportunity-committee",
      client_key: "opportunity-committee::Desafio I",
    });
  });

  it("anexos diferentes geram chaves diferentes e não reaproveitam a sessão", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(jsonResponse({ session_id: "b1", status: "running" }))
      .mockResolvedValueOnce(jsonResponse({ session_id: "b2", status: "running" }));

    await createSquadSession("Desafio J", "opportunity-committee", {
      submissionId: "envio-1",
      attachmentIds: ["id-a"],
    });
    const other = await createSquadSession("Desafio J", "opportunity-committee", {
      submissionId: "envio-1",
      attachmentIds: ["id-c"],
    });

    expect(other).toBe("b2");
    const posts = fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");
    const keys = posts.map(([, init]) => (JSON.parse(String(init?.body)) as { client_key?: string }).client_key);
    expect(keys).toEqual([
      "opportunity-committee::Desafio J::envio-1::att=id-a",
      "opportunity-committee::Desafio J::envio-1::att=id-c",
    ]);
  });

  it("anexo ainda não pronto (409) vira erro identificável por isAttachmentNotReady", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "ATTACHMENT_NOT_READY" }, 409),
    );
    const err = await createSquadSession("Desafio K", "opportunity-committee", {
      attachmentIds: ["id-a"],
    }).catch((e) => e);
    expect(isAttachmentNotReady(err)).toBe(true);
    expect(isEngineBusy(err)).toBe(false);
    // Outro 409 não é o mesmo aviso.
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(
      jsonResponse({ detail: "conflito qualquer" }, 409),
    );
    const outro = await createSquadSession("Desafio L", "opportunity-committee").catch((e) => e);
    expect(isAttachmentNotReady(outro)).toBe(false);
  });
});
