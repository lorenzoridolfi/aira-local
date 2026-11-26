import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { SendByEmailModal } from "./SendByEmailModal";

const criarLead = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
const toastError = vi.hoisted(() => vi.fn());

vi.mock("@/lib/leads-api", () => ({ criarLead }));
vi.mock("sonner", () => ({ toast: { success: toastSuccess, error: toastError } }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "token-123" }),
}));

const SESSION_ID = "fc2f76f7-be12-4489-85b8-f77eaec1c6df";

function montar(over: Partial<Parameters<typeof SendByEmailModal>[0]> = {}) {
  const onOpenChange = vi.fn();
  const utils = render(
    <SendByEmailModal open onOpenChange={onOpenChange} sessionId={SESSION_ID} {...over} />,
  );
  return { onOpenChange, ...utils };
}

const campoNome = () => screen.getByLabelText("Nome");
const campoEmail = () => screen.getByLabelText("Email");
const botaoEnviar = () => screen.getByRole("button", { name: /^Enviar/ });

async function preencher(user: ReturnType<typeof userEvent.setup>, nome: string, email: string) {
  await user.type(campoNome(), nome);
  await user.type(campoEmail(), email);
}

describe("SendByEmailModal", () => {
  beforeEach(() => {
    criarLead.mockReset();
    criarLead.mockResolvedValue({ id: "lead-1" });
    toastSuccess.mockReset();
    toastError.mockReset();
  });

  it("abre com os campos nome e email", () => {
    montar();
    expect(screen.getByText("Enviar por email")).toBeInTheDocument();
    expect(campoNome()).toBeInTheDocument();
    expect(campoEmail()).toBeInTheDocument();
  });

  it("usa a descrição informada pela tela, com um default", () => {
    const { unmount } = montar();
    expect(screen.getByText(/receber uma cópia por email/)).toBeInTheDocument();
    unmount();

    montar({ description: "Texto da tela de research." });
    expect(screen.getByText("Texto da tela de research.")).toBeInTheDocument();
  });

  it("mostra erro inline e não chama a API quando falta o nome", async () => {
    const user = userEvent.setup();
    montar();

    await user.type(campoEmail(), "ana@exemplo.com");
    await user.click(botaoEnviar());

    expect(screen.getByText("Digite seu nome.")).toBeInTheDocument();
    expect(criarLead).not.toHaveBeenCalled();
  });

  it("mostra erro inline e não chama a API com email inválido", async () => {
    const user = userEvent.setup();
    montar();
    await user.type(campoNome(), "Ana");

    for (const invalido of ["sem-arroba", "ana@", "ana@empresa"]) {
      await user.clear(campoEmail());
      await user.type(campoEmail(), invalido);
      await user.click(botaoEnviar());
      expect(
        screen.getByText("Digite um email válido, como nome@empresa.com."),
      ).toBeInTheDocument();
    }
    expect(criarLead).not.toHaveBeenCalled();
  });

  it("envia o sessionId recebido, com nome e email normalizados", async () => {
    const user = userEvent.setup();
    montar();

    await preencher(user, "  Ana Souza  ", "ana@exemplo.com.br");
    await user.click(botaoEnviar());

    await waitFor(() =>
      expect(criarLead).toHaveBeenCalledWith(
        {
          name: "Ana Souza",
          email: "ana@exemplo.com.br",
          sessionId: SESSION_ID,
          sourceType: undefined,
        },
        "token-123",
      ),
    );
  });

  it("repassa o sourceType do AI Squad quando informado", async () => {
    const user = userEvent.setup();
    montar({ sourceType: "ai-squad-session" });

    await preencher(user, "Ana", "ana@exemplo.com");
    await user.click(botaoEnviar());

    await waitFor(() =>
      expect(criarLead).toHaveBeenCalledWith(
        expect.objectContaining({ sourceType: "ai-squad-session" }),
        "token-123",
      ),
    );
  });

  it("Enter no campo de email dispara o envio", async () => {
    const user = userEvent.setup();
    montar();

    await preencher(user, "Ana", "ana@exemplo.com");
    await user.keyboard("{Enter}");

    await waitFor(() => expect(criarLead).toHaveBeenCalled());
  });

  it("fecha, limpa os campos e avisa em caso de sucesso", async () => {
    const user = userEvent.setup();
    const { onOpenChange, rerender } = montar();

    await preencher(user, "Ana", "ana@exemplo.com");
    await user.click(botaoEnviar());

    await waitFor(() => expect(onOpenChange).toHaveBeenCalledWith(false));
    expect(toastSuccess).toHaveBeenCalled();
    expect(toastError).not.toHaveBeenCalled();

    rerender(
      <SendByEmailModal open onOpenChange={onOpenChange} sessionId={SESSION_ID} />,
    );
    expect(campoNome()).toHaveValue("");
    expect(campoEmail()).toHaveValue("");
  });

  it("mantém o modal aberto e preenchido em caso de erro", async () => {
    const user = userEvent.setup();
    criarLead.mockRejectedValue(new Error("500"));
    const { onOpenChange } = montar();

    await preencher(user, "Ana", "ana@exemplo.com");
    await user.click(botaoEnviar());

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(onOpenChange).not.toHaveBeenCalledWith(false);
    expect(campoNome()).toHaveValue("Ana");
    expect(campoEmail()).toHaveValue("ana@exemplo.com");
  });

  it("cancelar fecha sem chamar a API", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = montar();

    await user.click(screen.getByRole("button", { name: /Cancelar/ }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    expect(criarLead).not.toHaveBeenCalled();
  });
});
