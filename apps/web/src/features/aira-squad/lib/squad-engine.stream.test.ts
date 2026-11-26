/**
 * Contrato do stream de sessão — UI-03.
 *
 * O que mudou: o backend parou de publicar `token` (um evento por fragmento de texto do
 * LLM) e passou a publicar `plan` (roteiro, uma vez) + `progress` (transição de fase). O
 * texto continua chegando inteiro no `phase`, quando a fase conclui.
 *
 * Este arquivo não existia — o `streamSquadSession` nunca teve teste. Ele é justamente
 * onde a mudança de contrato pode passar despercebida: `apps/web` não tem
 * `strictNullChecks`, então remover um tipo não produz erro de compilação em lugar
 * nenhum.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { streamSquadSession } from "./squad-engine";

/** EventSource de mentira: guarda os listeners e deixa o teste disparar eventos. */
class FakeEventSource {
  static ultima: FakeEventSource | null = null;
  url: string;
  onerror: (() => void) | null = null;
  fechado = false;
  private listeners = new Map<string, ((ev: MessageEvent) => void)[]>();

  constructor(url: string) {
    this.url = url;
    FakeEventSource.ultima = this;
  }

  addEventListener(nome: string, fn: (ev: MessageEvent) => void) {
    this.listeners.set(nome, [...(this.listeners.get(nome) ?? []), fn]);
  }

  close() {
    this.fechado = true;
  }

  /** Dispara um evento nomeado; devolve quantos listeners havia. */
  emitir(nome: string, dados: unknown): number {
    const fns = this.listeners.get(nome) ?? [];
    for (const fn of fns) fn({ data: JSON.stringify(dados) } as MessageEvent);
    return fns.length;
  }
}

const PLANO = {
  session_id: "s1",
  total: 3,
  phases: [
    { phase_id: "1", name: "Enquadramento", index: 1, status: "done" },
    { phase_id: "2", name: "Debate", index: 2, status: "running" },
    { phase_id: "__deliverable__", name: "Entregável", index: 3, status: "pending" },
  ],
};
const ANDAMENTO = {
  phase_id: "2",
  name: "Debate",
  index: 2,
  total: 3,
  status: "running",
  elapsed_s: 42,
};

beforeEach(() => {
  FakeEventSource.ultima = null;
  vi.stubGlobal("EventSource", FakeEventSource);
  // O mint do ticket é um POST autenticado antes de abrir o stream.
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ ticket: "tk-1", expires_in: 30 }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    ),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

/** Abre o stream e espera o ticket resolver (o ES nasce dentro de uma promise). */
async function abrir(handlers: Parameters<typeof streamSquadSession>[1]) {
  const handle = streamSquadSession("s1", handlers);
  await vi.waitFor(() => expect(FakeEventSource.ultima).not.toBeNull());
  return { handle, es: FakeEventSource.ultima! };
}

describe("streamSquadSession — progresso", () => {
  it("entrega o roteiro da sessão ao onPlan", async () => {
    const onPlan = vi.fn();
    const { es } = await abrir({ onPlan });

    es.emitir("plan", PLANO);

    expect(onPlan).toHaveBeenCalledTimes(1);
    expect(onPlan.mock.calls[0][0]).toEqual(PLANO);
  });

  it("entrega cada transição de fase ao onProgress", async () => {
    const onProgress = vi.fn();
    const { es } = await abrir({ onProgress });

    es.emitir("progress", ANDAMENTO);
    es.emitir("progress", { ...ANDAMENTO, status: "done" });

    expect(onProgress).toHaveBeenCalledTimes(2);
    expect(onProgress.mock.calls[0][0].index).toBe(2);
    expect(onProgress.mock.calls[1][0].status).toBe("done");
  });

  it("continua entregando o texto completo da fase no onPhase", async () => {
    const onPhase = vi.fn();
    const { es } = await abrir({ onPhase });

    es.emitir("phase", {
      phase_id: "2",
      name: "Debate",
      primitive: "round-robin",
      text: "## Debate\n\ntexto completo da fase",
      contributors: ["Ana"],
    });

    expect(onPhase).toHaveBeenCalledTimes(1);
    expect(onPhase.mock.calls[0][0].text).toContain("texto completo da fase");
  });
});

describe("streamSquadSession — pausa (PAU-05/11)", () => {
  it("entrega cada mudança de pausa ao onPause sem fechar o stream", async () => {
    const onPause = vi.fn();
    const onEnded = vi.fn();
    const { es } = await abrir({ onPause, onEnded });

    es.emitir("pause", { status: "pausing" });
    es.emitir("pause", { status: "paused" });
    es.emitir("pause", { status: "running" });

    expect(onPause.mock.calls.map((c) => c[0].status)).toEqual(["pausing", "paused", "running"]);
    expect(onEnded).not.toHaveBeenCalled();
    expect(es.fechado).toBe(false);
  });
});

describe("streamSquadSession — rewind (pausar-sessao, AD-21)", () => {
  it("entrega o frame rewind ao onRewind sem fechar o stream", async () => {
    const onRewind = vi.fn();
    const { es } = await abrir({ onRewind });

    expect(es.emitir("rewind", { desde_fase: 2, fase: "2" })).toBe(1);

    expect(onRewind).toHaveBeenCalledWith({ desde_fase: 2, fase: "2" });
    expect(es.fechado).toBe(false);
  });
});

describe("streamSquadSession — o evento token saiu do contrato", () => {
  it("não registra listener de token", async () => {
    const { es } = await abrir({ onPhase: vi.fn() });

    // Zero listeners para `token`: um backend antigo que ainda publicasse o evento
    // seria simplesmente ignorado pelo EventSource, sem quebrar nada.
    expect(es.emitir("token", { phase_id: "1", kind: "content", delta: "picado" })).toBe(0);
  });

  it("evento desconhecido não derruba o stream", async () => {
    const onError = vi.fn();
    const { es } = await abrir({ onPhase: vi.fn(), onError });

    es.emitir("token", { delta: "x" });
    es.emitir("qualquer-coisa-nova", {});

    expect(onError).not.toHaveBeenCalled();
    expect(es.fechado).toBe(false);
  });
});
