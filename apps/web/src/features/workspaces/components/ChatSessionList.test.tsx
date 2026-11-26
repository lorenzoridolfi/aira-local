import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { ChatSessionList } from "./ChatSessionList";
import type { ChatSession } from "../hooks/use-chat-sessions";

const sessao = (over: Partial<ChatSession> = {}): ChatSession => ({
  id: "s-1",
  name: "Conversa 1",
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
  ...over,
});

function renderLista(over: Partial<Parameters<typeof ChatSessionList>[0]> = {}) {
  const h = {
    onSelect: vi.fn(),
    onCreate: vi.fn(),
    onRename: vi.fn(),
    onDelete: vi.fn(),
  };
  render(
    <ChatSessionList sessions={[sessao()]} selectedId={null} {...h} {...over} />,
  );
  return h;
}

/** Abre o menu de ações da linha daquele nome. */
async function abrirMenu(user: ReturnType<typeof userEvent.setup>, nome: string) {
  const linha = screen.getByText(nome).closest("div")!;
  await user.click(within(linha).getByRole("button", { name: "" }));
}

describe("ChatSessionList — estado vazio", () => {
  it("convida a iniciar a primeira conversa", () => {
    renderLista({ sessions: [] });

    expect(
      screen.getByText("Inicie uma conversa para explorar o conteúdo deste espaço"),
    ).toBeInTheDocument();
  });

  it("o botão do vazio cria a conversa", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderLista({ sessions: [] });

    await user.click(screen.getByRole("button", { name: /Nova conversa/ }));

    expect(onCreate).toHaveBeenCalledOnce();
  });

  it("no vazio, não há barra superior duplicada", () => {
    renderLista({ sessions: [] });
    // Só o botão do próprio estado vazio.
    expect(screen.getAllByRole("button", { name: /Nova conversa/ })).toHaveLength(1);
  });
});

describe("ChatSessionList — lista", () => {
  it("mostra uma linha por conversa", () => {
    renderLista({
      sessions: [sessao(), sessao({ id: "s-2", name: "Conversa 2" })],
    });

    expect(screen.getByText("Conversa 1")).toBeInTheDocument();
    expect(screen.getByText("Conversa 2")).toBeInTheDocument();
  });

  it("clicar no nome seleciona a conversa", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderLista();

    await user.click(screen.getByRole("button", { name: "Conversa 1" }));

    expect(onSelect).toHaveBeenCalledWith("s-1");
  });

  it("quem recebe o foco é o botão do nome, não a linha", () => {
    renderLista();
    const botao = screen.getByRole("button", { name: "Conversa 1" });

    // A linha contém input e menu; torná-la focável seria ARIA inválido.
    expect(botao.closest("div")).not.toHaveAttribute("tabindex");
    expect(botao.tagName).toBe("BUTTON");
  });

  it("a barra superior também cria conversa", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderLista();

    await user.click(screen.getByRole("button", { name: /Nova conversa/ }));

    expect(onCreate).toHaveBeenCalledOnce();
  });
});

describe("ChatSessionList — renomear", () => {
  async function entrarEmEdicao(user: ReturnType<typeof userEvent.setup>) {
    await abrirMenu(user, "Conversa 1");
    await user.click(screen.getByRole("menuitem", { name: /Renomear/ }));
  }

  it("o menu abre o campo já com o nome atual", async () => {
    const user = userEvent.setup();
    renderLista();

    await entrarEmEdicao(user);

    expect(screen.getByRole("textbox")).toHaveValue("Conversa 1");
  });

  it("Enter confirma o novo nome", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    const campo = screen.getByRole("textbox");
    await user.clear(campo);
    await user.type(campo, "Renomeada{Enter}");

    expect(onRename).toHaveBeenCalledWith("s-1", "Renomeada");
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("perder o foco também confirma", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    const campo = screen.getByRole("textbox");
    await user.clear(campo);
    await user.type(campo, "Por blur");
    await user.tab();

    expect(onRename).toHaveBeenCalledWith("s-1", "Por blur");
  });

  it("Escape descarta a edição sem renomear", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    await user.type(screen.getByRole("textbox"), "descartado{Escape}");

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.getByText("Conversa 1")).toBeInTheDocument();
  });

  it("nome vazio não renomeia, mas fecha a edição", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    await user.clear(screen.getByRole("textbox"));
    await user.keyboard("{Enter}");

    expect(onRename).not.toHaveBeenCalled();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
  });

  it("nome só de espaços é tratado como vazio", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    const campo = screen.getByRole("textbox");
    await user.clear(campo);
    await user.type(campo, "   {Enter}");

    expect(onRename).not.toHaveBeenCalled();
  });

  it("o nome enviado vem sem espaços nas pontas", async () => {
    const user = userEvent.setup();
    const { onRename } = renderLista();
    await entrarEmEdicao(user);

    const campo = screen.getByRole("textbox");
    await user.clear(campo);
    await user.type(campo, "  Espaçada  {Enter}");

    expect(onRename).toHaveBeenCalledWith("s-1", "Espaçada");
  });

  it("clicar no campo não seleciona a conversa atrás", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderLista();
    await entrarEmEdicao(user);

    await user.click(screen.getByRole("textbox"));

    expect(onSelect).not.toHaveBeenCalled();
  });

  it("editar uma conversa não esconde as outras", async () => {
    const user = userEvent.setup();
    renderLista({ sessions: [sessao(), sessao({ id: "s-2", name: "Conversa 2" })] });

    await entrarEmEdicao(user);

    expect(screen.getAllByRole("textbox")).toHaveLength(1);
    expect(screen.getByText("Conversa 2")).toBeInTheDocument();
  });
});

describe("ChatSessionList — excluir", () => {
  async function pedirExclusao(user: ReturnType<typeof userEvent.setup>) {
    await abrirMenu(user, "Conversa 1");
    await user.click(screen.getByRole("menuitem", { name: /Excluir/ }));
  }

  it("pede confirmação antes de excluir", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderLista();

    await pedirExclusao(user);

    expect(screen.getByText("Excluir conversa")).toBeInTheDocument();
    expect(screen.getByText(/removidas permanentemente/)).toBeInTheDocument();
    expect(onDelete).not.toHaveBeenCalled();
  });

  it("confirmar exclui e fecha o aviso", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderLista();
    await pedirExclusao(user);

    const dialogo = screen.getByText("Excluir conversa").closest("div")!;
    await user.click(within(dialogo).getByRole("button", { name: "Excluir" }));

    expect(onDelete).toHaveBeenCalledWith("s-1");
    expect(screen.queryByText("Excluir conversa")).not.toBeInTheDocument();
  });

  it("cancelar não exclui", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderLista();
    await pedirExclusao(user);

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onDelete).not.toHaveBeenCalled();
    expect(screen.queryByText("Excluir conversa")).not.toBeInTheDocument();
  });
});
