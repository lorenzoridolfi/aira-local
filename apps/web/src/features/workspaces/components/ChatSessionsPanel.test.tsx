import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ChatSessionsPanel } from "./ChatSessionsPanel";
import type { ChatSession } from "../hooks/use-chat-sessions";

// A animação de entrada do painel só atrapalha em teste.
vi.mock("motion/react", () => ({
  motion: new Proxy(
    {},
    { get: () => (p: Record<string, unknown>) => <div>{p.children as React.ReactNode}</div> },
  ),
}));

/** Data local — os formatadores usam getDate/getHours, não UTC. */
const emLocal = (ano: number, mes: number, dia: number, hora: number, min: number) =>
  new Date(ano, mes - 1, dia, hora, min).toISOString();

const sessao = (over: Partial<ChatSession> = {}): ChatSession => ({
  id: "s-1",
  name: "Conversa 1",
  createdAt: emLocal(2026, 3, 15, 14, 30),
  updatedAt: emLocal(2026, 3, 16, 9, 5),
  ...over,
});

function montar(over: Partial<Parameters<typeof ChatSessionsPanel>[0]> = {}) {
  const h = {
    onSelectSession: vi.fn(),
    onCreateSession: vi.fn(),
    onRenameSession: vi.fn(),
    onDeleteSession: vi.fn(),
    onClose: vi.fn(),
  };
  render(
    <ChatSessionsPanel sessions={[sessao()]} selectedSessionId={null} {...h} {...over} />,
  );
  return h;
}

// ⚠️ `closest` devolve `Element`, não `HTMLElement` — sem o cast, `focus()` e
// `within()` não compilam (TS2345). O vitest não reclama.
const linha = (texto: string) =>
  screen.getByText(texto).closest('[role="button"]') as HTMLElement;

describe("ChatSessionsPanel — cabeçalho", () => {
  it("mostra o título do painel", () => {
    montar();
    expect(screen.getByRole("heading", { name: "Conversas" })).toBeInTheDocument();
  });

  it("o X fecha o painel", async () => {
    const user = userEvent.setup();
    const { onClose } = montar();

    const fechar = screen.getAllByRole("button").find((b) => b.querySelector("svg.lucide-x"))!;
    await user.click(fechar);

    expect(onClose).toHaveBeenCalledOnce();
  });

  it("o botão cria uma conversa", async () => {
    const user = userEvent.setup();
    const { onCreateSession } = montar();

    await user.click(screen.getByRole("button", { name: /Nova conversa/ }));

    expect(onCreateSession).toHaveBeenCalledOnce();
  });
});

describe("ChatSessionsPanel — estado vazio", () => {
  it("convida a começar quando não há conversa", () => {
    montar({ sessions: [] });
    expect(screen.getByText("Nenhuma conversa ainda")).toBeInTheDocument();
  });

  it("o botão de criar continua disponível no vazio", () => {
    montar({ sessions: [] });
    expect(screen.getAllByRole("button", { name: /Nova conversa/ }).length).toBeGreaterThan(0);
  });
});

describe("ChatSessionsPanel — nome exibido", () => {
  it("usa o nome dado pelo usuário", () => {
    montar({ sessions: [sessao({ name: "Pesquisa de mercado" })] });
    expect(screen.getByText("Pesquisa de mercado")).toBeInTheDocument();
  });

  it("nome padrão vira um rótulo com data e hora da criação", () => {
    // "Nova conversa" é o placeholder do backend; mostrar isso em lista de 10
    // conversas não distinguiria nada.
    montar({ sessions: [sessao({ name: "Nova conversa" })] });

    expect(screen.getByText("Sessão 15/03/2026 - 14:30")).toBeInTheDocument();
  });

  it("nome vazio também cai no rótulo com data", () => {
    montar({ sessions: [sessao({ name: "" })] });
    expect(screen.getByText("Sessão 15/03/2026 - 14:30")).toBeInTheDocument();
  });

  it("dia e mês de um dígito ganham zero à esquerda", () => {
    montar({
      sessions: [sessao({ name: "", createdAt: emLocal(2026, 1, 5, 9, 7) })],
    });

    expect(screen.getByText("Sessão 05/01/2026 - 09:07")).toBeInTheDocument();
  });

  it("mostra a última atividade sem o ano", () => {
    montar();
    expect(screen.getByText("Última atividade: 16/03 09:05")).toBeInTheDocument();
  });
});

describe("ChatSessionsPanel — seleção", () => {
  it("clicar na linha seleciona a conversa", async () => {
    const user = userEvent.setup();
    const { onSelectSession } = montar();

    await user.click(linha("Conversa 1"));

    expect(onSelectSession).toHaveBeenCalledWith("s-1");
  });

  it("Enter e Espaço também selecionam", async () => {
    const user = userEvent.setup();
    const { onSelectSession } = montar();

    linha("Conversa 1").focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onSelectSession).toHaveBeenCalledTimes(2);
  });

  it("outras teclas não selecionam", async () => {
    const user = userEvent.setup();
    const { onSelectSession } = montar();

    linha("Conversa 1").focus();
    await user.keyboard("{ArrowDown}");

    expect(onSelectSession).not.toHaveBeenCalled();
  });

  it("a linha é focável — é ela que responde ao teclado", () => {
    // O `role="button"` + `tabIndex` é deliberado: transformar a linha num
    // <button> nativo aninharia botão dentro de botão (as ações têm os seus).
    montar();
    expect(linha("Conversa 1")).toHaveAttribute("tabindex", "0");
  });

  it("destaca só a conversa selecionada", () => {
    montar({
      sessions: [sessao(), sessao({ id: "s-2", name: "Conversa 2" })],
      selectedSessionId: "s-1",
    });

    expect(linha("Conversa 1").className).toContain("bg-accent/10");
    expect(linha("Conversa 2").className).not.toContain("bg-accent/10");
  });
});

describe("ChatSessionsPanel — ações da linha", () => {
  it("renomear entrega id e nome atual", async () => {
    const user = userEvent.setup();
    const { onRenameSession } = montar();

    await user.click(
      within(linha("Conversa 1")).getByRole("button", { name: "Editar conversa" }),
    );

    expect(onRenameSession).toHaveBeenCalledWith("s-1", "Conversa 1");
  });

  it("renomear NÃO seleciona a conversa atrás", async () => {
    const user = userEvent.setup();
    const { onSelectSession } = montar();

    await user.click(
      within(linha("Conversa 1")).getByRole("button", { name: "Editar conversa" }),
    );

    // `stopPropagation` na ação é o que evita a seleção acidental.
    expect(onSelectSession).not.toHaveBeenCalled();
  });

  it("excluir entrega o id", async () => {
    const user = userEvent.setup();
    const { onDeleteSession } = montar();

    await user.click(
      within(linha("Conversa 1")).getByRole("button", { name: "Excluir conversa" }),
    );

    expect(onDeleteSession).toHaveBeenCalledWith("s-1");
  });

  it("excluir também não seleciona", async () => {
    const user = userEvent.setup();
    const { onSelectSession } = montar();

    await user.click(
      within(linha("Conversa 1")).getByRole("button", { name: "Excluir conversa" }),
    );

    expect(onSelectSession).not.toHaveBeenCalled();
  });

  it("cada conversa tem as próprias ações", () => {
    montar({ sessions: [sessao(), sessao({ id: "s-2", name: "Conversa 2" })] });

    expect(screen.getAllByRole("button", { name: "Editar conversa" })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: "Excluir conversa" })).toHaveLength(2);
  });
});
