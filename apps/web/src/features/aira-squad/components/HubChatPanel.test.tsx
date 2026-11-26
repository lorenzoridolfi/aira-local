import { describe, it, expect, vi } from "vitest";
import { render, screen, fireEvent } from "@testing-library/react";
import type { HubChatItem } from "../types";
import { HubChatPanel } from "./HubChatPanel";

// PromptBar é pesado pro jsdom (editor com slash menu) e irrelevante aqui.
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({ placeholder }: { placeholder?: string }) => (
    <div data-testid="promptbar">{placeholder}</div>
  ),
}));

function msg(id: string, role: "user" | "assistant" | "system", content: string): HubChatItem {
  return {
    kind: "message",
    message: { id, role, content, sources_used: [], created_at: "2026-07-17T12:00:00Z" },
  };
}

describe("HubChatPanel — timeline de itens", () => {
  it("renderiza mensagem + gate pendente e responde pelo onAnswerGate", () => {
    const onAnswerGate = vi.fn();
    const items: HubChatItem[] = [
      msg("m1", "assistant", "O squad começou a trabalhar."),
      { kind: "gate", id: "g1", gate: { kind: "framing", phase_id: "p2" }, status: "pending" },
    ];
    render(
      <HubChatPanel items={items} streaming={false} onSend={() => {}} onAnswerGate={onAnswerGate} />,
    );
    expect(screen.getByText("O squad começou a trabalhar.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Aprovar e continuar/ }));
    expect(onAnswerGate).toHaveBeenCalledWith([]);
  });

  it("gate aprovado vira registro com a nota", () => {
    const items: HubChatItem[] = [
      {
        kind: "gate",
        id: "g1",
        gate: { kind: "framing", phase_id: "p2" },
        status: "approved",
        note: "peso 5",
      },
    ];
    render(<HubChatPanel items={items} streaming={false} onSend={() => {}} />);
    expect(screen.getByText(/Aprovado · “peso 5”/)).toBeInTheDocument();
  });

  it("proposta de refazer: o Confirmar chama onConfirmProposal com o id; confirmada vira registro", () => {
    const onConfirmProposal = vi.fn();
    const proposta = { id: "prop-1", tipo: "sintese" as const, desde_fase: 5, instrucao: "mais curto", resumo: "" };
    const items: HubChatItem[] = [
      { kind: "proposal", id: "prop-1", proposta, status: "pending" },
      { kind: "proposal", id: "prop-0", proposta: { ...proposta, id: "prop-0" }, status: "confirmed", versao: 2 },
    ];
    render(
      <HubChatPanel items={items} streaming={false} onSend={() => {}} onConfirmProposal={onConfirmProposal} />,
    );

    fireEvent.click(screen.getByRole("button", { name: "Confirmar e começar a versão nova" }));

    expect(onConfirmProposal).toHaveBeenCalledWith("prop-1");
    expect(screen.getByText(/Versão 2 começou/)).toBeInTheDocument();
  });

  it("só o card que está sendo confirmado diz Começando…; os outros seguem com o Confirmar", () => {
    // Ajuste da revisão: o "Começando…" acendia em todos os cards de proposta.
    const proposta = { id: "prop-1", tipo: "sintese" as const, desde_fase: 5, instrucao: "x", resumo: "" };
    const items: HubChatItem[] = [
      { kind: "proposal", id: "prop-1", proposta, status: "pending" },
      { kind: "proposal", id: "prop-2", proposta: { ...proposta, id: "prop-2" }, status: "pending" },
    ];
    render(
      <HubChatPanel
        items={items}
        streaming={false}
        onSend={() => {}}
        onConfirmProposal={() => {}}
        confirmingProposalId="prop-1"
      />,
    );

    expect(screen.getAllByRole("button", { name: "Começando…" })).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Confirmar e começar a versão nova" })).toBeEnabled();
  });

  it("card de contexto novo: Aplicar chama onChooseContext com o id; o nome da fase seguinte vem do plano", () => {
    const onChooseContext = vi.fn();
    const items: HubChatItem[] = [
      {
        kind: "context-choice",
        id: "ctx-1",
        contexto: {
          id: "ctx-1",
          resumo: "O público mudou.",
          fase_atual: { n: 1, chave: "p1", nome: "Enquadramento" },
          sugerida: null,
          fases_anteriores: [],
          total_fases: 2,
          estado: "pendente",
          escolha: null,
        },
      },
    ];
    render(
      <HubChatPanel
        items={items}
        streaming={false}
        onSend={() => {}}
        reasoning={{
          steps: [],
          running: true,
          plan: {
            session_id: "s1",
            total: 2,
            phases: [
              { phase_id: "p1", name: "Enquadramento", index: 1, status: "running" },
              { phase_id: "p2", name: "Ideação", index: 2, status: "pending" },
            ],
          },
        }}
        onChooseContext={onChooseContext}
      />,
    );

    expect(screen.getByText("Entra a partir da fase 2 (Ideação); a fase 1 fica como está.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Aplicar" }));
    expect(onChooseContext).toHaveBeenCalledWith("ctx-1", { opcao: "adiante" });
  });

  it("recibo da entrega abre as abas pelo onOpenTab", () => {
    const onOpenTab = vi.fn();
    const items: HubChatItem[] = [{ kind: "delivery", id: "d1", title: "Workshop de retornáveis" }];
    render(
      <HubChatPanel
        items={items}
        streaming={false}
        onSend={() => {}}
        onOpenTab={onOpenTab}
        phasesCount={6}
      />,
    );
    fireEvent.click(screen.getByText("Workshop de retornáveis"));
    expect(onOpenTab).toHaveBeenCalledWith("deliverable");
    fireEvent.click(screen.getByText("Arquivos da sessão (6 fases)"));
    expect(onOpenTab).toHaveBeenCalledWith("files");
  });

  it("contexto dos anexos vem recolhido e abre mostrando o markdown (SDC-03/05)", () => {
    const items: HubChatItem[] = [
      msg("m1", "user", "Reduzir filas no caixa"),
      { kind: "context", content: "## Resumo\n\n- **Fila média**: 12 minutos" },
    ];
    render(<HubChatPanel items={items} streaming={false} onSend={() => {}} />);
    const trigger = screen.getByRole("button", { name: /Contexto dos documentos anexados/ });
    expect(trigger).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByText("Resumo")).not.toBeInTheDocument();

    fireEvent.click(trigger);

    expect(trigger).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("heading", { name: "Resumo" })).toBeInTheDocument();
    expect(screen.getByText("Fila média").tagName).toBe("STRONG");
    expect(screen.queryByText(/modelo|LLM/i)).not.toBeInTheDocument();
  });

  /* Três vozes com três desenhos (29/10): a pessoa no balão, a Flint na resposta com o
     Copiar, e o sistema numa linha de aviso. "Sessão interrompida" é estado, não fala. */
  it("aviso do sistema é uma linha de status, sem o Copiar da resposta", () => {
    const items: HubChatItem[] = [
      msg("m1", "assistant", "Na fase 3 a análise concluiu que o canal digital lidera."),
      msg("m2", "system", "Sessão interrompida. As fases concluídas ficam na aba Arquivos."),
    ];
    render(<HubChatPanel items={items} streaming={false} onSend={() => {}} />);
    const aviso = screen.getByRole("status");
    expect(aviso).toHaveTextContent("Sessão interrompida.");
    // A resposta da Flint tem o Copiar (o único botão da tela); o aviso, nenhum.
    expect(screen.getAllByRole("button")).toHaveLength(1);
    expect(aviso.querySelector("button")).toBeNull();
  });

  it("sem item de contexto, o bloco não aparece (SDC-04)", () => {
    render(
      <HubChatPanel items={[msg("m1", "user", "Reduzir filas")]} streaming={false} onSend={() => {}} />,
    );
    expect(screen.queryByText(/Contexto dos documentos anexados/)).not.toBeInTheDocument();
  });
});

describe("HubChatPanel — composer oculto (sessão cancelada)", () => {
  it("sem composer, a conversa continua visível só para leitura", () => {
    render(
      <HubChatPanel
        items={[msg("m1", "system", "Sessão cancelada.")]}
        streaming={false}
        onSend={() => {}}
        composerHidden
      />,
    );
    expect(screen.getByText("Sessão cancelada.")).toBeInTheDocument();
    expect(screen.queryByTestId("promptbar")).not.toBeInTheDocument();
  });

  it("por padrão o composer aparece", () => {
    render(<HubChatPanel items={[]} streaming={false} onSend={() => {}} />);
    expect(screen.getByTestId("promptbar")).toBeInTheDocument();
  });
});

describe("HubChatPanel — opções ocultas (cancelamento)", () => {
  const contexto = (estado: "pendente" | "escolhido") => ({
    kind: "context-choice" as const,
    id: `ctx-${estado}`,
    contexto: {
      id: `ctx-${estado}`,
      resumo: `Contexto ${estado}.`,
      fase_atual: { n: 1, chave: "p1", nome: "Enquadramento" },
      sugerida: null,
      fases_anteriores: [],
      total_fases: 2,
      estado,
      escolha: estado === "escolhido" ? { opcao: "adiante" as const, desde_fase: 2 } : null,
    },
  });
  const items: HubChatItem[] = [
    { kind: "gate", id: "g0", gate: { kind: "framing", phase_id: "p1" }, status: "approved", note: "ok" },
    contexto("escolhido"),
    contexto("pendente"),
    { kind: "gate", id: "g1", gate: { kind: "framing", phase_id: "p2" }, status: "pending" },
  ];

  it("esconde o gate pendente e o card de contexto pendente; os registros decididos ficam", () => {
    render(<HubChatPanel items={items} streaming={false} onSend={() => {}} optionsHidden />);

    expect(screen.queryByRole("button", { name: /Aprovar e continuar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aplicar" })).not.toBeInTheDocument();
    expect(screen.queryByText("“Contexto pendente.”")).not.toBeInTheDocument();
    expect(screen.getByText(/Aprovado · “ok”/)).toBeInTheDocument();
    expect(screen.getByText(/“Contexto escolhido\.”/)).toBeInTheDocument();
  });

  it("sem a flag, as opções aparecem", () => {
    // Com a sessão em curso: fora dela o card de contexto fecha sozinho (emCurso).
    render(
      <HubChatPanel items={items} streaming={false} onSend={() => {}} reasoning={{ steps: [], running: true }} />,
    );

    expect(screen.getByRole("button", { name: /Aprovar e continuar/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aplicar" })).toBeInTheDocument();
  });
});
