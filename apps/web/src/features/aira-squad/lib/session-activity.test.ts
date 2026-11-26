import { describe, expect, it } from "vitest";
import { estaNaFila, fmtDuration, sessionActivity } from "./session-activity";
import type { SquadPlan, SquadProgress } from "./squad-engine";

const plan: SquadPlan = { session_id: "s1", total: 5, phases: [] };
const fase = (over: Partial<SquadProgress> = {}): SquadProgress => ({
  phase_id: "p2",
  name: "Debate",
  index: 2,
  total: 5,
  status: "running",
  ...over,
});

describe("sessionActivity: o que a sala diz antes do primeiro arquivo", () => {
  it("sem roteiro, o motor ainda está montando as fases", () => {
    expect(sessionActivity(null, null)).toEqual({ title: "Montando o roteiro da sessão" });
  });

  it("com roteiro e nenhuma fase começada, diz quantas vêm", () => {
    expect(sessionActivity(plan, null)).toEqual({
      title: "Roteiro pronto",
      detail: "5 fases pela frente",
    });
    expect(sessionActivity({ ...plan, total: 1 }, null).detail).toBe("1 fase pela frente");
  });

  it("com a fase rodando, o contador e o nome dela", () => {
    expect(sessionActivity(plan, fase())).toEqual({
      title: "Fase 2 de 5 · Debate",
      detail: "Em andamento",
    });
  });

  it("no heartbeat do modelo, diz que está escrevendo e há quanto tempo", () => {
    expect(sessionActivity(plan, fase({ activity: "generating", elapsed_s: 42 })).detail).toBe(
      "Escrevendo · 0:42",
    );
    expect(sessionActivity(plan, fase({ activity: "generating" })).detail).toBe("Escrevendo");
  });

  it("fase fechada, avisa que a próxima está vindo", () => {
    expect(sessionActivity(plan, fase({ status: "done" })).detail).toBe(
      "Fase concluída, preparando a próxima",
    );
  });

  it("pausada: diz o momento e onde o squad parou, sem o em andamento", () => {
    expect(sessionActivity(plan, fase(), "pausada")).toEqual({
      title: "Sessão pausada",
      detail: "Fase 2 de 5 · Debate",
      parada: "pausada",
    });
    expect(sessionActivity(null, null, "pausada").title).toBe("Sessão pausada");
  });

  it("na fila: não diz que está montando o roteiro", () => {
    expect(sessionActivity(null, null, "na-fila")).toEqual({
      title: "Na fila",
      detail: "Começa sozinha quando chegar a vez",
      parada: "na-fila",
    });
  });

  it("na fila para retomar: continua de onde parou, e não começa", () => {
    expect(sessionActivity(null, null, "na-fila-para-retomar")).toEqual({
      title: "Na fila",
      detail: "Continua de onde parou quando chegar a vez",
      parada: "na-fila",
    });
  });

  it("estaNaFila vale para quem espera começar e para quem espera retomar", () => {
    expect(estaNaFila("na-fila")).toBe(true);
    expect(estaNaFila("na-fila-para-retomar")).toBe(true);
    expect(estaNaFila("pausada")).toBe(false);
    expect(estaNaFila(null)).toBe(false);
  });

  it("fmtDuration formata m:ss", () => {
    expect(fmtDuration(5)).toBe("0:05");
    expect(fmtDuration(125)).toBe("2:05");
  });
});
