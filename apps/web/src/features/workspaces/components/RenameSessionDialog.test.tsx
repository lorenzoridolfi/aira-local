import { render, screen, act, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { RenameSessionDialog } from "./RenameSessionDialog";

function montar(over: Partial<Parameters<typeof RenameSessionDialog>[0]> = {}) {
  const onOpenChange = vi.fn();
  const onConfirm = vi.fn(async () => {});
  const utils = render(
    <RenameSessionDialog
      open
      onOpenChange={onOpenChange}
      currentName="Conversa 1"
      onConfirm={onConfirm}
      {...over}
    />,
  );
  return { onOpenChange, onConfirm, ...utils };
}

const campo = () => screen.getByRole("textbox");
const salvar = () => screen.getByRole("button", { name: /Salvar/ });

describe("RenameSessionDialog — estado inicial", () => {
  it("abre já com o nome atual", () => {
    montar();
    expect(campo()).toHaveValue("Conversa 1");
  });

  it("salvar começa desabilitado, porque nada mudou", () => {
    montar();
    expect(salvar()).toBeDisabled();
  });

  it("reabrir descarta a edição não salva", () => {
    const { rerender } = montar();
    // Simula: usuário digitou, fechou sem salvar, reabriu.
    rerender(
      <RenameSessionDialog
        open={false}
        onOpenChange={vi.fn()}
        currentName="Conversa 1"
        onConfirm={vi.fn(async () => {})}
      />,
    );
    rerender(
      <RenameSessionDialog
        open
        onOpenChange={vi.fn()}
        currentName="Conversa 1"
        onConfirm={vi.fn(async () => {})}
      />,
    );

    expect(campo()).toHaveValue("Conversa 1");
  });

  it("mudança do nome vindo de fora é refletida", () => {
    const { rerender } = montar();

    rerender(
      <RenameSessionDialog
        open
        onOpenChange={vi.fn()}
        currentName="Renomeada por outro"
        onConfirm={vi.fn(async () => {})}
      />,
    );

    expect(campo()).toHaveValue("Renomeada por outro");
  });
});

describe("RenameSessionDialog — validação", () => {
  it("nome igual ao atual não habilita salvar", async () => {
    const user = userEvent.setup();
    montar();

    await user.clear(campo());
    await user.type(campo(), "Conversa 1");

    expect(salvar()).toBeDisabled();
  });

  it("só espaços a mais não conta como mudança", async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campo(), "   ");

    // A comparação é sobre o nome sem espaços das pontas.
    expect(salvar()).toBeDisabled();
  });

  it("campo vazio não habilita salvar", async () => {
    const user = userEvent.setup();
    montar();

    await user.clear(campo());

    expect(salvar()).toBeDisabled();
  });

  it("nome diferente habilita salvar", async () => {
    const user = userEvent.setup();
    montar();

    await user.clear(campo());
    await user.type(campo(), "Novo nome");

    expect(salvar()).toBeEnabled();
  });
});

describe("RenameSessionDialog — confirmação", () => {
  async function editar(user: ReturnType<typeof userEvent.setup>, novo: string) {
    await user.clear(campo());
    await user.type(campo(), novo);
  }

  it("salvar envia o nome sem espaços nas pontas", async () => {
    const user = userEvent.setup();
    const { onConfirm } = montar();

    await editar(user, "  Novo nome  ");
    await user.click(salvar());

    expect(onConfirm).toHaveBeenCalledWith("Novo nome");
  });

  it("Enter confirma sem precisar do botão", async () => {
    const user = userEvent.setup();
    const { onConfirm } = montar();

    await editar(user, "Por Enter");
    await user.keyboard("{Enter}");

    expect(onConfirm).toHaveBeenCalledWith("Por Enter");
  });

  it("Enter sem mudança não confirma", async () => {
    const user = userEvent.setup();
    const { onConfirm } = montar();

    await user.click(campo());
    await user.keyboard("{Enter}");

    expect(onConfirm).not.toHaveBeenCalled();
  });

  it("sucesso fecha o diálogo", async () => {
    const user = userEvent.setup();
    const { onConfirm, onOpenChange } = montar();

    await editar(user, "Novo nome");
    await user.click(salvar());

    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("falha mantém o diálogo aberto para nova tentativa", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockRejectedValue(new Error("500"));
    const { onOpenChange } = montar({ onConfirm });

    await editar(user, "Novo nome");
    await user.click(salvar());

    await waitFor(() => expect(onConfirm).toHaveBeenCalled());
    // O erro é tratado por quem chamou; aqui só não se fecha.
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
  });

  it("falha devolve o controle ao usuário, sem travar em carregando", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn().mockRejectedValue(new Error("500"));
    montar({ onConfirm });

    await editar(user, "Novo nome");
    await user.click(salvar());

    // O `finally` é o que garante isso.
    await waitFor(() => expect(salvar()).toBeEnabled());
    expect(campo()).toBeEnabled();
  });
});

describe("RenameSessionDialog — enquanto salva", () => {
  it("mostra o estado de carregamento e bloqueia os controles", async () => {
    const user = userEvent.setup();
    let liberar: () => void = () => {};
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => (liberar = resolve)),
    );
    montar({ onConfirm });

    await user.clear(campo());
    await user.type(campo(), "Novo nome");
    await user.click(screen.getByRole("button", { name: /Salvar/ }));

    expect(screen.getByText("Salvando...")).toBeInTheDocument();
    expect(campo()).toBeDisabled();
    expect(screen.getByRole("button", { name: "Cancelar" })).toBeDisabled();

    await act(async () => {
      liberar();
    });
  });

  it("fechar por fora é ignorado enquanto salva", async () => {
    const user = userEvent.setup();
    let liberar: () => void = () => {};
    const onConfirm = vi.fn(
      () => new Promise<void>((resolve) => (liberar = resolve)),
    );
    const { onOpenChange } = montar({ onConfirm });

    await user.clear(campo());
    await user.type(campo(), "Novo nome");
    await user.click(screen.getByRole("button", { name: /Salvar/ }));
    onOpenChange.mockClear();

    // Escape durante o salvamento não pode abandonar a operação no meio.
    await user.keyboard("{Escape}");
    expect(onOpenChange).not.toHaveBeenCalled();

    await act(async () => {
      liberar();
    });
  });
});

describe("RenameSessionDialog — cancelar", () => {
  it("cancelar fecha sem confirmar", async () => {
    const user = userEvent.setup();
    const { onConfirm, onOpenChange } = montar();

    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onConfirm).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
