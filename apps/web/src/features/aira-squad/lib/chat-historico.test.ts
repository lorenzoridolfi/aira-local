import { describe, expect, it } from "vitest";

import type { Message } from "@/features/workspaces/types";

import { itensDoHistorico } from "./chat-historico";
import type { SquadChatMessage } from "./squad-engine";

let n = 0;
const construir = (role: Message["role"], content: string): Message =>
  ({ id: `m${++n}`, role, content }) as unknown as Message;

const proposta = {
  id: "prop-1",
  tipo: "sintese" as const,
  desde_fase: 5,
  instrucao: "Deixe mais curto.",
  resumo: "Pediu mais curto.",
};

describe("itensDoHistorico", () => {
  it("cada fala vira mensagem; uma proposta sem versão depois fica pendente", () => {
    const mensagens: SquadChatMessage[] = [
      { role: "user", text: "Deixe mais curto." },
      {
        role: "assistant",
        text: "Posso refazer só a síntese…",
        momento: "entregue",
        destino: "ajuste_forma",
        efeito: { proposta },
      },
    ];

    const itens = itensDoHistorico(mensagens, construir);

    expect(itens.map((i) => i.kind)).toEqual(["message", "message", "proposal"]);
    expect(itens[2]).toEqual({ kind: "proposal", id: "prop-1", proposta, status: "pending" });
  });

  it("a fala que diz que a versão começou confirma a proposta com a versão", () => {
    const mensagens: SquadChatMessage[] = [
      { role: "assistant", text: "Posso refazer…", efeito: { proposta } },
      { role: "user", text: "Qual venceu?" },
      {
        role: "assistant",
        text: "Versão 2 começou",
        momento: "entregue",
        efeito: { run_derivado: { session_id: "s2", versao: 2, proposta_id: "prop-1" } },
      },
    ];

    const itens = itensDoHistorico(mensagens, construir);

    expect(itens[1]).toEqual({ kind: "proposal", id: "prop-1", proposta, status: "confirmed", versao: 2 });
    expect(itens).toHaveLength(4);
  });

  it("efeitos sem proposta (gate, contexto) ficam só no texto", () => {
    const mensagens: SquadChatMessage[] = [
      { role: "assistant", text: "Ajuste registrado na fase 1.", efeito: { gate: { fase: "p1", retomada: true } } },
      { role: "assistant", text: "Anotado. Entra a partir da fase 4.", efeito: { contexto: { id: "c", desde_fase: 4 } } },
    ];

    expect(itensDoHistorico(mensagens, construir).map((i) => i.kind)).toEqual(["message", "message"]);
  });

  describe("card de contexto novo (pausar-sessao, CTX-07)", () => {
    const card = (estado: string, escolha: unknown = null) => ({
      escolha_contexto: {
        id: "ctx-1",
        resumo: "O público mudou para PMEs.",
        fase_atual: { n: 3, chave: "f3", nome: "Priorização" },
        sugerida: { n: 2, chave: "f2", nome: "Concorrentes", motivo: "olha o público antigo" },
        fases_anteriores: [
          { n: 1, chave: "f1", nome: "Enquadramento" },
          { n: 2, chave: "f2", nome: "Concorrentes" },
        ],
        total_fases: 5,
        estado,
        escolha,
      },
    });

    it.each([
      ["pendente", null],
      ["escolhido", { opcao: "refazer", desde_fase: 2 }],
      ["expirado", null],
    ])("o card %s volta logo depois da resposta, com o estado e a escolha", (estado, escolha) => {
      const mensagens: SquadChatMessage[] = [
        { role: "user", text: "O público mudou para PMEs." },
        {
          role: "assistant",
          text: "Recebi um contexto novo. Até onde ele vale?",
          destino: "contexto_novo",
          efeito: card(estado, escolha),
        },
      ];

      const itens = itensDoHistorico(mensagens, construir);

      expect(itens.map((i) => i.kind)).toEqual(["message", "message", "context-choice"]);
      const item = itens[2];
      if (item.kind !== "context-choice") throw new Error("esperava o card");
      expect(item.id).toBe("ctx-1");
      expect(item.contexto.estado).toBe(estado);
      expect(item.contexto.escolha).toEqual(escolha);
      expect(item.contexto.sugerida).toMatchObject({ n: 2, motivo: "olha o público antigo" });
    });

    it("efeito malformado (sem fase atual) fica só no texto", () => {
      const mensagens: SquadChatMessage[] = [
        { role: "assistant", text: "Recebi…", efeito: { escolha_contexto: { id: "ctx-1", resumo: "x" } } },
      ];

      expect(itensDoHistorico(mensagens, construir).map((i) => i.kind)).toEqual(["message"]);
    });
  });
});
