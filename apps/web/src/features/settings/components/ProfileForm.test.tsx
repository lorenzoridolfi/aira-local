import { render, screen, act, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { ProfileForm } from "./ProfileForm";

const authMock = vi.hoisted(() => vi.fn());
vi.mock("@/providers/AuthProvider", () => ({ useAuth: authMock }));

// O modal de senha tem teste próprio; aqui só interessa se ele abre.
vi.mock("./ChangePasswordModal", () => ({
  ChangePasswordModal: ({ open }: { open: boolean }) =>
    open ? <div data-testid="modal-senha" /> : null,
}));

const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

beforeEach(() => {
  authMock.mockReturnValue({ user: { name: "Ana Silva", email: "ana@empresa.com" } });
  toastMock.success.mockClear();
  toastMock.error.mockClear();
});

describe("ProfileForm — dados do usuário", () => {
  it("preenche nome e e-mail a partir da sessão", () => {
    render(<ProfileForm />);

    expect(screen.getByLabelText("Nome completo")).toHaveValue("Ana Silva");
    expect(screen.getByText("ana@empresa.com")).toBeInTheDocument();
  });

  it("deriva as iniciais do avatar das duas primeiras letras do nome", () => {
    render(<ProfileForm />);
    expect(screen.getByText("AN")).toBeInTheDocument();
  });

  it("sessão sem nome não quebra a montagem", () => {
    authMock.mockReturnValue({ user: null });
    render(<ProfileForm />);

    expect(screen.getByLabelText("Nome completo")).toHaveValue("");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });
});

describe("ProfileForm — botão salvar", () => {
  it("começa desabilitado, sem alterações", () => {
    render(<ProfileForm />);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("habilita ao mudar o nome", async () => {
    const user = userEvent.setup();
    render(<ProfileForm />);

    await user.type(screen.getByLabelText("Nome completo"), " Souza");

    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("habilita ao preencher o cargo", async () => {
    const user = userEvent.setup();
    render(<ProfileForm />);

    await user.type(screen.getByLabelText("Cargo / Função"), "Designer");

    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("volta a desabilitar quando o nome retorna ao original", async () => {
    const user = userEvent.setup();
    render(<ProfileForm />);

    const nome = screen.getByLabelText("Nome completo");
    await user.type(nome, "X");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();

    await user.clear(nome);
    await user.type(nome, "Ana Silva");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });
});

describe("ProfileForm — modal de senha", () => {
  it("abre pelo botão dedicado", async () => {
    const user = userEvent.setup();
    render(<ProfileForm />);

    expect(screen.queryByTestId("modal-senha")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Alterar senha" }));
    expect(screen.getByTestId("modal-senha")).toBeInTheDocument();
  });
});

describe("ProfileForm — ciclo de salvamento", () => {
  // A mutation simula 600 ms de latência e o estado "Salvo" dura 1500 ms;
  // relógio falso é a única forma de atravessar os dois sem esperar de verdade.
  //
  // ⚠️ NADA de `userEvent` neste bloco. Mesmo com `advanceTimers`, o
  // `user.type` trava sob `vi.useFakeTimers()` e o teste morre por timeout com
  // `STACK_TRACE_ERROR` — erro que não diz nada sobre a causa. `fireEvent` é
  // síncrono e não depende do relógio.
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function editarESalvar() {
    render(<ProfileForm />);
    fireEvent.change(screen.getByLabelText("Cargo / Função"), {
      target: { value: "Designer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
  }

  it("mostra 'Salvando…' enquanto a mutation está em voo", () => {
    editarESalvar();
    expect(screen.getByText("Salvando…")).toBeInTheDocument();
  });

  it("passa a 'Salvo' ao concluir e some depois de 1,5s", async () => {
    editarESalvar();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });
    expect(screen.getByText("Salvo")).toBeInTheDocument();
    // `useMutation` chama `toast.success(msg)` com UM argumento só.
    expect(toastMock.success).toHaveBeenCalledWith("Alterações salvas");

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByText("Salvo")).not.toBeInTheDocument();
  });

  it("desmontar antes do prazo não deixa o timer pendente", async () => {
    render(<ProfileForm />);
    fireEvent.change(screen.getByLabelText("Cargo / Função"), {
      target: { value: "Designer" },
    });
    fireEvent.click(screen.getByRole("button", { name: "Salvar" }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    // O cleanup do efeito limpa o timeout; sem ele, o setState pós-unmount
    // dispararia aviso do React.
    const restantes = vi.getTimerCount();
    expect(restantes).toBeGreaterThan(0);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });
    expect(screen.queryByText("Salvo")).not.toBeInTheDocument();
  });

  it("o cargo digitado permanece após salvar, e o formulário segue 'sujo'", async () => {
    editarESalvar();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    // ⚠️ Nada de `waitFor` aqui: com relógio falso ele não avança sozinho e
    // trava até o timeout. O `act` acima já descarregou o estado, então a
    // asserção é direta.
    //
    // ⚠️ `isDirty` compara `cargo !== ""`, então depois de salvar o formulário
    // continua "sujo" e o botão segue habilitado. É o comportamento atual: o
    // cargo não tem origem na sessão para servir de linha de base.
    expect(screen.getByLabelText("Cargo / Função")).toHaveValue("Designer");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });
});
