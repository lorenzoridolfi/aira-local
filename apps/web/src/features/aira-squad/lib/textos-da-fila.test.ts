/**
 * Os textos saem literais da tabela `docs/review/textos-pausa-e-fila.md`: cada caso cita a
 * linha (H1, F3, B10…). COM e SEM os campos opcionais do motor (`created_by_name`,
 * `holds_slot`, `paused_at`).
 */
import { describe, expect, it } from "vitest";
import { lerFila, type SessaoDaFila } from "./fila-do-cliente";
import type { SquadProgress } from "./squad-engine";
import {
  ARQUIVOS_NA_FILA,
  ARQUIVOS_NA_FILA_PARA_RETOMAR,
  CAMPO_NA_FILA,
  CAMPO_NA_FILA_PARA_RETOMAR,
  ENCERRAR,
  avisoDaHome,
  avisoDeEntradaNaFila,
  avisoDeFilaParaRetomar,
  encerrarDaSessao,
  faixaDaBiblioteca,
  faixaDaFila,
  faixaDaPausa,
  segundaLinhaDoGate,
  seloDaSessao,
} from "./textos-da-fila";

const s = (id: string, status: SessaoDaFila["status"], over: Partial<SessaoDaFila> = {}): SessaoDaFila => ({
  id,
  status,
  ...over,
});
const naFila = (id: string, posicao: number, over: Partial<SessaoDaFila> = {}) =>
  s(id, "queued", { queue_position: posicao, ...over });
const fase: SquadProgress = { phase_id: "p1", name: "Análise", index: 1, total: 3, status: "running" };

const EU = "Bia Lima";

describe("item 1 e 2: o aviso da home (H1 a H8)", () => {
  const aviso = (lista: SessaoDaFila[], meuNome: string | null = EU) => avisoDaHome(lerFila(lista), meuNome);

  it("sem sessão em andamento no cliente, não há aviso", () => {
    expect(aviso([])).toBeNull();
    expect(aviso([s("a", "done"), s("b", "interrupted")])).toBeNull();
  });

  it("H1: uma sessão do time em andamento, COM nome", () => {
    expect(aviso([s("r", "running", { created_by_name: "Ana Souza" })])?.texto).toBe(
      "A sessão de Ana está em andamento. Ao enviar um desafio agora, você entra na fila de espera.",
    );
  });

  it("H2: uma sessão do time em andamento, SEM nome (rodando ou no gate)", () => {
    const h2 = "Seu time já tem uma sessão em andamento. Ao enviar um desafio agora, você entra na fila de espera.";
    expect(aviso([s("r", "running")])?.texto).toBe(h2);
    expect(aviso([s("g", "awaiting")])?.texto).toBe(h2);
  });

  it("H3: em andamento e mais sessões na fila", () => {
    expect(aviso([s("r", "running", { created_by_name: "Ana Souza" }), naFila("q1", 1), naFila("q2", 2)])?.texto).toBe(
      "Seu time tem 1 sessão em andamento e 2 na fila. Ao enviar um desafio agora, você entra no fim da fila.",
    );
  });

  it("H4: a sessão em andamento é da própria pessoa", () => {
    const r = aviso([s("r", "running", { created_by_name: EU })]);
    expect(r?.texto).toBe(
      "Você já tem uma sessão em andamento. Ao enviar um novo desafio, ele entra na fila de espera.",
    );
    expect(r?.pausadaPropriaId).toBeNull();
  });

  it("H5: pausada própria que guarda a vez, COM prazo, e o botão abre a pausada (H9)", () => {
    const r = aviso([s("p", "paused", { created_by_name: EU, holds_slot: true })]);
    expect(r?.texto).toBe(
      "Você tem uma sessão pausada. Ao enviar um novo desafio, ele começa em até 10 min.",
    );
    expect(r?.pausadaPropriaId).toBe("p");
  });

  it("H6: pausada própria, SEM holds_slot, não promete prazo", () => {
    const r = aviso([s("p", "paused", { created_by_name: EU })]);
    expect(r?.texto).toBe(
      "Você tem uma sessão pausada. Ao enviar um novo desafio, ele entra na fila de espera.",
    );
    expect(r?.pausadaPropriaId).toBe("p");
  });

  it("H7: pausada do time que guarda a vez, COM prazo", () => {
    const r = aviso([s("p", "paused", { created_by_name: "Ana Souza", holds_slot: true })]);
    expect(r?.texto).toBe(
      "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera e começa em até 10 min.",
    );
    expect(r?.pausadaPropriaId).toBeNull();
  });

  it("H8: pausada do time, SEM holds_slot (e sem nome, não dá para saber se é própria)", () => {
    expect(aviso([s("p", "paused")])?.texto).toBe(
      "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera.",
    );
  });

  it("com mais gente na fila, a pausada não promete os 10 min", () => {
    expect(aviso([s("p", "paused", { holds_slot: true }), naFila("q", 1)])?.texto).toBe(
      "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera.",
    );
  });

  it("a pausada que perdeu a vez não gera aviso sozinha", () => {
    expect(aviso([s("p", "paused", { holds_slot: false, created_by_name: EU })])).toBeNull();
  });
});

describe("item 3: a sala na fila (F1 a F9)", () => {
  const rodando = (over: Partial<SessaoDaFila> = {}) => s("r", "running", over);
  const eu = naFila("eu", 1);
  const ler = (frente: SessaoDaFila) => lerFila([frente, eu], "eu");

  it("F1 e F2: o aviso de entrada, COM e SEM o nome de quem está à frente", () => {
    expect(avisoDeEntradaNaFila(ler(rodando({ created_by_name: "Ana Souza" })))).toBe(
      "Sua sessão entrou na fila: a sessão de Ana está à frente. A sua começa sozinha quando chegar a vez.",
    );
    expect(avisoDeEntradaNaFila(ler(rodando()))).toBe(
      "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez.",
    );
    // Sem a lista, vale a versão do time.
    expect(avisoDeEntradaNaFila(lerFila([]))).toBe(
      "Sua sessão entrou na fila: outra sessão do seu time está à frente. A sua começa sozinha quando chegar a vez.",
    );
  });

  it("F3: uma à frente, COM nome", () => {
    expect(faixaDaFila(1, ler(rodando({ created_by_name: "Ana Souza" })))).toBe(
      "Na fila: a sessão de Ana está à frente.",
    );
  });

  it("F4: uma ou mais à frente, SEM nome", () => {
    expect(faixaDaFila(1, ler(rodando()))).toBe("Na fila: 1 sessão do seu time à frente.");
    expect(faixaDaFila(3, ler(rodando({ created_by_name: "Ana Souza" })))).toBe(
      "Na fila: 3 sessões do seu time à frente.",
    );
    // Sem a lista, só a posição do frame.
    expect(faixaDaFila(2, lerFila([]))).toBe("Na fila: 2 sessões do seu time à frente.");
  });

  it("F5 e F6: à frente uma pausada que guarda a vez, COM e SEM nome", () => {
    expect(faixaDaFila(1, ler(s("p", "paused", { holds_slot: true, created_by_name: "Ana Souza" })))).toBe(
      "Na fila: a sessão de Ana está pausada. A sua começa em até 10 min.",
    );
    expect(faixaDaFila(1, ler(s("p", "paused", { holds_slot: true })))).toBe(
      "Na fila: começa em até 10 min ou quando a sessão à frente terminar.",
    );
  });

  it("SEM holds_slot, F5 e F6 caem em F3 e F4: a tela não promete prazo que não conhece", () => {
    expect(faixaDaFila(1, ler(s("p", "paused", { created_by_name: "Ana Souza" })))).toBe(
      "Na fila: a sessão de Ana está à frente.",
    );
    expect(faixaDaFila(1, ler(s("p", "paused")))).toBe("Na fila: 1 sessão do seu time à frente.");
  });

  it("F7 e F8: à frente uma sessão no gate, COM e SEM nome", () => {
    expect(faixaDaFila(1, ler(s("g", "awaiting", { created_by_name: "Ana Souza" })))).toBe(
      "Na fila: a sessão de Ana espera uma validação.",
    );
    expect(faixaDaFila(1, ler(s("g", "awaiting")))).toBe("Na fila: a sessão à frente espera uma validação.");
  });

  it("F9: motor sem a posição e sem a lista", () => {
    expect(faixaDaFila(0, lerFila([]))).toBe("Na fila: aguardando a vez.");
  });

  it("sem a posição do motor, a lista ainda diz quem está à frente", () => {
    expect(faixaDaFila(0, ler(rodando({ created_by_name: "Ana Souza" })))).toBe(
      "Na fila: a sessão de Ana está à frente.",
    );
  });
});

describe("item 5: pausa e retomar sem a vez (P1 a P5, R1 a R3)", () => {
  it("P1: pausando", () => {
    expect(faixaDaPausa("pausing")).toBe("Pausando. O squad termina o passo atual e para.");
  });

  it("P2: pausada, guardando a vez", () => {
    expect(faixaDaPausa("paused", { progress: fase })).toBe(
      "Pausada na fase 1 · Análise. Ao mandar uma mensagem, o squad retoma.",
    );
    expect(faixaDaPausa("paused")).toBe("Sessão pausada. Ao mandar uma mensagem, o squad retoma.");
  });

  it("P3: pausada, guardando a vez, com alguém na fila", () => {
    expect(faixaDaPausa("paused", { progress: fase, esperando: 1 })).toBe(
      "Pausada na fase 1 · Análise. Uma pessoa do seu time espera na fila.",
    );
    expect(faixaDaPausa("paused", { progress: fase, esperando: 3 })).toBe(
      "Pausada na fase 1 · Análise. 3 pessoas do seu time esperam na fila.",
    );
  });

  it("P4: pausada com refazer pedido", () => {
    const plan = { session_id: "x", total: 3, phases: [{ phase_id: "p1", name: "Análise", index: 1, status: "done" as const }] };
    expect(faixaDaPausa("paused", { rewind: { desde_fase: 1, fase: "p1" }, plan, progress: fase })).toBe(
      "Pausada. Ao retomar, o squad refaz desde a fase 1 (Análise).",
    );
  });

  it("P5: a vez passou, e o aviso vem antes do clique (vence o refazer e a fila)", () => {
    const p5 =
      "Pausada na fase 1 · Análise. A vez passou para outra sessão do seu time. Ao retomar, esta entra na fila.";
    expect(faixaDaPausa("paused", { progress: fase, vezPassou: true })).toBe(p5);
    expect(
      faixaDaPausa("paused", { progress: fase, vezPassou: true, esperando: 2, rewind: { desde_fase: 1, fase: "p1" } }),
    ).toBe(p5);
  });

  it("R1 e R2: retomou e entrou na fila, SEM e COM nome", () => {
    const eu = naFila("eu", 1);
    expect(faixaDaFila(1, lerFila([s("r", "running"), eu], "eu"), true)).toBe(
      "Na fila para retomar: 1 sessão do seu time à frente.",
    );
    expect(faixaDaFila(1, lerFila([s("r", "running", { created_by_name: "Ana Souza" }), eu], "eu"), true)).toBe(
      "Na fila para retomar: a sessão de Ana está à frente.",
    );
    expect(faixaDaFila(2, lerFila([]), true)).toBe("Na fila para retomar: 2 sessões do seu time à frente.");
  });

  it("R4 e R5: na fila para retomar, Arquivos e o campo não falam de começar", () => {
    expect(ARQUIVOS_NA_FILA_PARA_RETOMAR).toEqual({
      titulo: "Na fila",
      detalhe: "Continua de onde parou quando chegar a vez",
    });
    expect(CAMPO_NA_FILA_PARA_RETOMAR).toBe("Pergunte ou traga um contexto novo…");
    // F11 e F12, da sessão que ainda não começou, seguem como estavam.
    expect(ARQUIVOS_NA_FILA.detalhe).toBe("Começa sozinha quando chegar a vez");
    expect(CAMPO_NA_FILA).toBe("Traga um contexto novo; ele entra desde a fase 1…");
  });

  it("R3: o aviso do sistema ao retomar sem a vez", () => {
    expect(avisoDeFilaParaRetomar(fase)).toBe(
      "Sessão na fila para retomar. O squad continua da fase 1 · Análise quando chegar a vez.",
    );
    expect(avisoDeFilaParaRetomar(null)).toBe(
      "Sessão na fila para retomar. O squad continua quando chegar a vez.",
    );
  });
});

describe("item 4: a segunda linha do véu do gate (G2 a G4)", () => {
  const noGate = s("g", "awaiting");

  it("ninguém na fila: sem segunda linha", () => {
    expect(segundaLinhaDoGate(lerFila([noGate], "g"))).toBeNull();
    expect(segundaLinhaDoGate(lerFila([]))).toBeNull();
  });

  it("G2: uma pessoa na fila, SEM nome", () => {
    expect(segundaLinhaDoGate(lerFila([noGate, naFila("q", 1)], "g"))).toBe(
      "Uma pessoa do seu time espera esta validação para começar.",
    );
  });

  it("G3: uma pessoa na fila, COM nome", () => {
    expect(segundaLinhaDoGate(lerFila([noGate, naFila("q", 1, { created_by_name: "Ana Souza" })], "g"))).toBe(
      "Ana espera esta validação para começar.",
    );
  });

  it("G4: mais de uma na fila", () => {
    expect(
      segundaLinhaDoGate(lerFila([noGate, naFila("q1", 1, { created_by_name: "Ana Souza" }), naFila("q2", 2)], "g")),
    ).toBe("2 pessoas do seu time esperam esta validação para começar.");
  });
});

describe("item 7: a biblioteca (B1 a B18)", () => {
  it("B1 a B5: a faixa no topo", () => {
    expect(faixaDaBiblioteca(lerFila([s("r", "running"), naFila("q1", 1), naFila("q2", 2)]))).toBe(
      "Agora: 1 em andamento · 2 na fila",
    );
    expect(
      faixaDaBiblioteca(lerFila([s("r", "running", { created_by_name: "Ana Souza" }), naFila("q1", 1), naFila("q2", 2)])),
    ).toBe("Agora: sessão de Ana em andamento · 2 na fila");
    expect(faixaDaBiblioteca(lerFila([s("g", "awaiting")]))).toBe("Agora: 1 em andamento");
    expect(faixaDaBiblioteca(lerFila([s("p", "paused", { holds_slot: true }), naFila("q", 1)]))).toBe(
      "Agora: 1 pausada · 1 na fila",
    );
    expect(faixaDaBiblioteca(lerFila([s("d", "done")]))).toBeNull();
    expect(faixaDaBiblioteca(lerFila([]))).toBeNull();
  });

  it("B6, B7, B18: rodando, no gate e encerrada", () => {
    const fila = lerFila([]);
    expect(seloDaSessao(s("a", "running"), fila)).toBe("Em andamento");
    expect(seloDaSessao(s("a", "awaiting"), fila)).toBe("Em andamento · aguardando resposta");
    expect(seloDaSessao(s("a", "interrupted"), fila)).toBe("Encerrada");
    expect(seloDaSessao(s("a", "error"), fila)).toBe("Erro na execução");
    expect(seloDaSessao(s("a", "done"), fila)).toBeNull();
  });

  it("B8 e B9: pausada, SEM e COM o horário", () => {
    const agora = Date.parse("2026-11-19T12:00:00Z");
    const p = (over: Partial<SessaoDaFila> = {}) => s("p", "paused", over);
    expect(seloDaSessao(p(), lerFila([p()]), { agora })).toBe("Pausada");
    const ha12 = p({ paused_at: "2026-11-19T11:48:00Z" });
    expect(seloDaSessao(ha12, lerFila([ha12]), { agora })).toBe("Pausada há 12 min");
    const agoraMesmo = p({ paused_at: "2026-11-19T11:59:40Z" });
    expect(seloDaSessao(agoraMesmo, lerFila([agoraMesmo]), { agora })).toBe("Pausada");
    const ilegivel = p({ paused_at: "nao-e-data" });
    expect(seloDaSessao(ilegivel, lerFila([ilegivel]), { agora })).toBe("Pausada");
  });

  it("B10: pausada, a vez passou (pelo campo, ou pela lista sem o campo)", () => {
    const pelaFlag = s("p", "paused", { holds_slot: false, paused_at: "2026-11-19T11:48:00Z" });
    expect(seloDaSessao(pelaFlag, lerFila([pelaFlag]))).toBe("Pausada · volta pela fila");
    const semCampo = s("p", "paused");
    expect(seloDaSessao(semCampo, lerFila([semCampo, s("r", "running")]))).toBe("Pausada · volta pela fila");
  });

  it("B11 a B16: na fila, com o motivo", () => {
    const q = naFila("q", 1);
    expect(seloDaSessao(q, lerFila([s("r", "running", { created_by_name: "Ana Souza" }), q]))).toBe(
      "Na fila · atrás da sessão de Ana",
    );
    expect(seloDaSessao(q, lerFila([s("r", "running"), q]))).toBe("Na fila · espera a sessão em andamento");
    expect(seloDaSessao(q, lerFila([s("g", "awaiting"), q]))).toBe("Na fila · espera uma validação");
    expect(seloDaSessao(q, lerFila([s("p", "paused"), q]))).toBe("Na fila · espera uma sessão pausada");
    const q3 = naFila("q3", 3);
    expect(seloDaSessao(q3, lerFila([s("r", "running"), q3]))).toBe("Na fila · 3 à frente");
    const semPosicao = s("q", "queued");
    expect(seloDaSessao(semPosicao, lerFila([semPosicao]))).toBe("Na fila");
  });

  it("B17: saindo da fila e encerrando", () => {
    const fila = lerFila([]);
    expect(seloDaSessao(naFila("q", 1), fila, { saindo: true })).toBe("Saindo da fila…");
    expect(seloDaSessao(s("p", "paused"), fila, { saindo: true })).toBe("Encerrando…");
    expect(seloDaSessao(s("g", "awaiting"), fila, { saindo: true })).toBe("Encerrando…");
  });
});

describe("item 6: o menu ⋯ (M1 a M8)", () => {
  it("M1 a M4: qual gesto cada estado oferece", () => {
    expect(encerrarDaSessao("paused")).toBe("sessao");
    expect(encerrarDaSessao("awaiting")).toBe("sessao");
    expect(encerrarDaSessao("queued")).toBe("fila");
    expect(encerrarDaSessao("running")).toBeNull();
    for (const terminada of ["done", "error", "interrupted"] as const) {
      expect(encerrarDaSessao(terminada)).toBeNull();
    }
  });

  it("M5 a M8: os textos do diálogo e da falha", () => {
    expect(ENCERRAR.sessao).toEqual({
      acao: "Encerrar sessão",
      titulo: "Encerrar esta sessão?",
      descricao:
        "O que o squad já produziu fica salvo em Arquivos. Depois de encerrada, a sessão não pode ser retomada.",
      falha: "Não foi possível encerrar a sessão. Tente novamente.",
    });
    expect(ENCERRAR.fila).toEqual({
      acao: "Sair da fila",
      titulo: "Sair da fila?",
      descricao:
        "A sessão ainda não começou e não volta para a fila depois. Para rodar o desafio, comece uma sessão nova.",
      falha: "Não foi possível sair da fila. Tente novamente.",
    });
  });
});
