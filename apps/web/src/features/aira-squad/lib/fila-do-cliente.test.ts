import { describe, expect, it } from "vitest";
import { ehPropria, lerFila, primeiroNome, type SessaoDaFila } from "./fila-do-cliente";

const s = (id: string, status: SessaoDaFila["status"], over: Partial<SessaoDaFila> = {}): SessaoDaFila => ({
  id,
  status,
  ...over,
});

describe("lerFila: quem tem a vez no cliente", () => {
  it("lista vazia ou ausente: ninguém em andamento, ninguém na fila", () => {
    for (const lista of [[], null, undefined]) {
      const fila = lerFila(lista);
      expect(fila.emAndamento).toBeNull();
      expect(fila.naFila).toEqual([]);
      expect(fila.vezPassou).toBe(false);
    }
  });

  it("só sessões terminadas não contam como em andamento", () => {
    const fila = lerFila([s("a", "done"), s("b", "error"), s("c", "interrupted")]);
    expect(fila.emAndamento).toBeNull();
    expect(fila.naFila).toEqual([]);
  });

  it("rodando e no gate contam como em andamento", () => {
    expect(lerFila([s("a", "running")]).emAndamento?.id).toBe("a");
    expect(lerFila([s("a", "awaiting")]).emAndamento?.id).toBe("a");
  });

  it("pausada SEM holds_slot e sem outra em andamento guarda a vez", () => {
    const fila = lerFila([s("p", "paused"), s("q", "queued", { queue_position: 1 })]);
    expect(fila.emAndamento?.id).toBe("p");
    expect(fila.semAVez).toEqual([]);
  });

  it("pausada SEM holds_slot e com OUTRA sessão em andamento: a vez passou", () => {
    const fila = lerFila([s("p", "paused"), s("r", "running")], "p");
    expect(fila.emAndamento?.id).toBe("r");
    expect(fila.semAVez).toEqual(["p"]);
    expect(fila.vezPassou).toBe(true);
    expect(fila.aFrente?.id).toBe("r");
  });

  it("pausada COM holds_slot true guarda a vez mesmo com outra sessão rodando na lista", () => {
    const fila = lerFila([s("p", "paused", { holds_slot: true }), s("r", "running")], "p");
    expect(fila.semAVez).toEqual([]);
    expect(fila.vezPassou).toBe(false);
  });

  it("pausada COM holds_slot false não tem a vez, mesmo sozinha", () => {
    const fila = lerFila([s("p", "paused", { holds_slot: false })], "p");
    expect(fila.emAndamento).toBeNull();
    expect(fila.vezPassou).toBe(true);
  });

  it("no gate com holds_slot false: a vez passou, sem dizer que a sessão está pausada", () => {
    const fila = lerFila([s("g", "awaiting", { holds_slot: false }), s("r", "running")], "g");
    expect(fila.semAVez).toEqual(["g"]);
    expect(fila.vezPassou).toBe(false);
  });

  it("a fila sai na ordem da posição, e as sem posição ficam no fim", () => {
    const fila = lerFila([
      s("q3", "queued"),
      s("q2", "queued", { queue_position: 2 }),
      s("r", "running"),
      s("q1", "queued", { queue_position: 1 }),
    ]);
    expect(fila.naFila.map((x) => x.id)).toEqual(["q1", "q2", "q3"]);
  });
});

describe("lerFila: a sessão aberta na sala", () => {
  const lista = [
    s("r", "running", { created_by_name: "Ana Souza" }),
    s("q1", "queued", { queue_position: 1 }),
    s("q2", "queued", { queue_position: 2 }),
  ];

  it("na fila: quem está à frente é a sessão em andamento, e as outras da fila esperam junto", () => {
    const fila = lerFila(lista, "q1");
    expect(fila.atual?.id).toBe("q1");
    expect(fila.aFrente?.id).toBe("r");
    expect(fila.esperando.map((x) => x.id)).toEqual(["q2"]);
  });

  it("quem tem a vez não tem ninguém à frente, e vê quem espera", () => {
    const fila = lerFila(lista, "r");
    expect(fila.aFrente).toBeNull();
    expect(fila.esperando.map((x) => x.id)).toEqual(["q1", "q2"]);
  });

  it("a sessão que a lista ainda não traz segue lendo quem está em andamento", () => {
    const fila = lerFila(lista, "nova");
    expect(fila.atual).toBeNull();
    expect(fila.aFrente?.id).toBe("r");
  });
});

describe("nomes", () => {
  it("primeiroNome: o primeiro nome, ou null sem o campo", () => {
    expect(primeiroNome("Ana Souza")).toBe("Ana");
    expect(primeiroNome("  Ana  ")).toBe("Ana");
    expect(primeiroNome("")).toBeNull();
    expect(primeiroNome(null)).toBeNull();
    expect(primeiroNome(undefined)).toBeNull();
  });

  it("ehPropria: o created_by_name é o nome de quem está logado", () => {
    expect(ehPropria({ created_by_name: "Ana Souza" }, "ana souza ")).toBe(true);
    expect(ehPropria({ created_by_name: "Ana Souza" }, "Bia Lima")).toBe(false);
  });

  it("ehPropria: sem o campo, ou sem o nome de quem está logado, vale a versão do time", () => {
    expect(ehPropria({}, "Ana Souza")).toBe(false);
    expect(ehPropria({ created_by_name: null }, "Ana Souza")).toBe(false);
    expect(ehPropria({ created_by_name: "Ana Souza" }, undefined)).toBe(false);
    expect(ehPropria({ created_by_name: " " }, " ")).toBe(false);
  });
});
