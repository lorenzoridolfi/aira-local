import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { ChangePasswordModal } from "./ChangePasswordModal";

const navigateMock = vi.fn();
vi.mock("react-router", () => ({ useNavigate: () => navigateMock }));

beforeEach(() => navigateMock.mockClear());

function renderModal() {
  const onOpenChange = vi.fn();
  render(<ChangePasswordModal open onOpenChange={onOpenChange} />);
  return { onOpenChange };
}

const campos = () => ({
  atual: screen.getByLabelText("Senha atual"),
  nova: screen.getByLabelText("Nova senha"),
  confirmar: screen.getByLabelText("Confirmar nova senha"),
});

const botaoAlterar = () => screen.getByRole("button", { name: "Alterar senha" });

/** Senha que satisfaz a regra anunciada: 8+ caracteres, 1 maiúscula, 1 número. */
const SENHA_FORTE = "Senha1234";

describe("ChangePasswordModal — habilitação do envio", () => {
  it("começa desabilitado, com os três campos vazios", () => {
    renderModal();
    expect(botaoAlterar()).toBeDisabled();
  });

  it("segue desabilitado sem a senha atual", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, SENHA_FORTE);

    expect(botaoAlterar()).toBeDisabled();
  });

  it("segue desabilitado se a nova senha for fraca", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().atual, "antiga");
    await user.type(campos().nova, "123");
    await user.type(campos().confirmar, "123");

    expect(botaoAlterar()).toBeDisabled();
  });

  it("segue desabilitado se a confirmação não bater", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().atual, "antiga");
    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, "Outra1234");

    expect(botaoAlterar()).toBeDisabled();
  });

  it("habilita com senha atual, senha forte e confirmação idêntica", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().atual, "antiga");
    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, SENHA_FORTE);

    expect(botaoAlterar()).toBeEnabled();
  });
});

describe("ChangePasswordModal — divergência da confirmação", () => {
  it("avisa quando a confirmação diverge", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, "X");

    expect(screen.getByText(/não conferem|não coincidem|iguais/i)).toBeInTheDocument();
  });

  it("não avisa enquanto a confirmação está vazia", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().nova, SENHA_FORTE);

    expect(screen.queryByText(/não conferem|não coincidem|iguais/i)).not.toBeInTheDocument();
  });

  it("o aviso some quando as senhas passam a bater", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, "X");
    expect(screen.getByText(/não conferem|não coincidem|iguais/i)).toBeInTheDocument();

    await user.clear(campos().confirmar);
    await user.type(campos().confirmar, SENHA_FORTE);
    expect(screen.queryByText(/não conferem|não coincidem|iguais/i)).not.toBeInTheDocument();
  });
});

describe("ChangePasswordModal — visibilidade da senha", () => {
  it("cada campo alterna entre oculto e visível de forma independente", async () => {
    const user = userEvent.setup();
    renderModal();

    expect(campos().atual).toHaveAttribute("type", "password");

    const [primeiroOlho] = screen.getAllByRole("button", { name: "Mostrar senha" });
    await user.click(primeiroOlho);

    expect(campos().atual).toHaveAttribute("type", "text");
    // Os outros dois seguem ocultos — o estado é por campo.
    expect(campos().nova).toHaveAttribute("type", "password");
    expect(campos().confirmar).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: "Ocultar senha" }));
    expect(campos().atual).toHaveAttribute("type", "password");
  });
});

describe("ChangePasswordModal — saídas do modal", () => {
  it("enviar fecha o modal", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderModal();

    await user.type(campos().atual, "antiga");
    await user.type(campos().nova, SENHA_FORTE);
    await user.type(campos().confirmar, SENHA_FORTE);
    await user.click(botaoAlterar());

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("cancelar fecha e limpa os campos", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderModal();

    await user.type(campos().atual, "antiga");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    // O reset roda antes do fechamento; o campo volta vazio.
    expect(campos().atual).toHaveValue("");
  });

  it("'Esqueci minha senha' fecha o modal e navega para a recuperação", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderModal();

    await user.click(screen.getByRole("button", { name: "Esqueci minha senha" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(navigateMock).toHaveBeenCalledWith("/forgot-password");
  });
});
