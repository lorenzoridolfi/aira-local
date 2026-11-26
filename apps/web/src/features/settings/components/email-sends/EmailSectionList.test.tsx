import { render, screen, act, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { EmailSectionList } from "./EmailSectionList";
import type { EmailScenarioRef } from "../../lib/email-scenarios";
import type { EmailProfile } from "../../types/email-template";

const hook = vi.hoisted(() => ({
  togglePause: vi.fn(),
  remove: vi.fn(),
  create: vi.fn(),
  isPaused: vi.fn(),
  isCustom: vi.fn(),
  scenariosBySection: {} as Record<string, unknown[]>,
}));

vi.mock("../../hooks/use-email-scenarios", () => ({
  useEmailScenarios: () => hook,
}));

const toastMock = vi.hoisted(() => ({
  info: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}));
vi.mock("sonner", () => ({ toast: toastMock }));

// Editor real é pesado (Tiptap) e tem teste próprio; aqui só interessa QUAL
// cenário chega até ele.
vi.mock("./EmailScenarioEditor", () => ({
  EmailScenarioEditor: ({ scenario, locale }: { scenario: { id: string }; locale: string }) => (
    <div data-testid="editor">{`${scenario.id}|${locale}`}</div>
  ),
}));

// Os dois diálogos viram sondas: assim os handlers de confirmação e criação
// podem ser disparados direto, sem atravessar o Radix.
const dialogos = vi.hoisted(() => ({
  del: null as Record<string, unknown> | null,
  create: null as Record<string, unknown> | null,
}));
vi.mock("./DeleteScenarioDialog", () => ({
  DeleteScenarioDialog: (p: Record<string, unknown>) => {
    dialogos.del = p;
    return p.open ? <div data-testid="dialog-delete" /> : null;
  },
}));
vi.mock("./CreateScenarioDialog", () => ({
  CreateScenarioDialog: (p: Record<string, unknown>) => {
    dialogos.create = p;
    return p.open ? <div data-testid="dialog-create" /> : null;
  },
}));

const AMBOS: readonly EmailProfile[] = ["customer-admin", "customer-member"];
const SO_ADMIN: readonly EmailProfile[] = ["customer-admin"];
const SO_MJV: readonly EmailProfile[] = ["mjv-member"];

const cenario = (id: string, profiles: readonly EmailProfile[]): EmailScenarioRef => ({
  id,
  label: `Rótulo ${id}`,
  trigger: `trigger.${id}`,
  applicableProfiles: profiles,
});

function catalogo(over: Partial<Record<string, EmailScenarioRef[]>> = {}) {
  return {
    template: [],
    notifications: [cenario("notif-1", AMBOS), cenario("notif-admin", SO_ADMIN)],
    security: [cenario("sec-1", AMBOS)],
    billing: [cenario("bill-mjv", SO_MJV)],
    ...over,
  };
}

beforeEach(() => {
  dialogos.del = null;
  dialogos.create = null;
  toastMock.info.mockClear();
  toastMock.success.mockClear();
  toastMock.error.mockClear();
  hook.togglePause.mockReset().mockResolvedValue(true);
  hook.remove.mockReset().mockResolvedValue(undefined);
  hook.create.mockReset().mockResolvedValue(undefined);
  hook.isPaused.mockReset().mockReturnValue(false);
  hook.isCustom.mockReset().mockReturnValue(false);
  hook.scenariosBySection = catalogo();
});

function renderLista(over: Partial<Parameters<typeof EmailSectionList>[0]> = {}) {
  const onSelectScenario = vi.fn();
  render(
    <EmailSectionList
      locale="pt-BR"
      role="customer-admin"
      selectedScenarioId={null}
      onSelectScenario={onSelectScenario}
      {...over}
    />,
  );
  return { onSelectScenario };
}

describe("EmailSectionList — filtro por role", () => {
  it("mostra só os cenários aplicáveis à role atual", () => {
    renderLista({ role: "customer-admin", selectedScenarioId: "notif-1" });

    expect(screen.getByText("Rótulo notif-1")).toBeInTheDocument();
    expect(screen.getByText("Rótulo notif-admin")).toBeInTheDocument();
  });

  it("esconde o cenário que não se aplica à role", () => {
    renderLista({ role: "customer-member", selectedScenarioId: "notif-1" });

    expect(screen.getByText("Rótulo notif-1")).toBeInTheDocument();
    // 'notif-admin' é só de customer-admin.
    expect(screen.queryByText("Rótulo notif-admin")).not.toBeInTheDocument();
  });

  it("categoria sem nenhum cenário aplicável some da lista", () => {
    renderLista({ role: "customer-admin", selectedScenarioId: "notif-1" });
    // 'billing' só tem cenário de mjv-member.
    expect(screen.queryByRole("button", { name: /Cobrança/ })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Notificações/ })).toBeInTheDocument();
  });

  it("conta os cenários visíveis no cabeçalho da categoria", () => {
    renderLista({ role: "customer-admin", selectedScenarioId: "notif-1" });
    const cabecalho = screen.getByRole("button", { name: /Notificações/ });
    expect(within(cabecalho).getByText("2")).toBeInTheDocument();
  });
});

describe("EmailSectionList — seleção automática", () => {
  it("sem seleção, escolhe o primeiro cenário da categoria inicial", () => {
    const { onSelectScenario } = renderLista({ selectedScenarioId: null });
    expect(onSelectScenario).toHaveBeenCalledWith("notif-1");
  });

  it("respeita a categoria inicial informada", () => {
    const { onSelectScenario } = renderLista({
      selectedScenarioId: null,
      initialSection: "security",
    });
    expect(onSelectScenario).toHaveBeenCalledWith("sec-1");
  });

  it("cai em qualquer categoria quando a inicial está vazia para a role", () => {
    // Para mjv-member só 'billing' tem cenário; a inicial ('notifications') está vazia.
    const { onSelectScenario } = renderLista({ role: "mjv-member", selectedScenarioId: null });
    expect(onSelectScenario).toHaveBeenCalledWith("bill-mjv");
  });

  it("catálogo sem nada aplicável não seleciona e mostra o vazio", () => {
    hook.scenariosBySection = catalogo({ notifications: [], security: [], billing: [] });
    const { onSelectScenario } = renderLista({ selectedScenarioId: null });

    expect(onSelectScenario).not.toHaveBeenCalled();
    expect(screen.getByText(/Nenhum cenário aplicável a Admin do cliente/)).toBeInTheDocument();
  });

  it("com seleção vinda da URL, não sobrescreve", () => {
    const { onSelectScenario } = renderLista({ selectedScenarioId: "sec-1" });
    expect(onSelectScenario).not.toHaveBeenCalled();
  });
});

describe("EmailSectionList — troca de role", () => {
  it("seleção que deixa de se aplicar cai no primeiro aplicável", () => {
    // 'notif-admin' só vale para customer-admin; a role é customer-member.
    const { onSelectScenario } = renderLista({
      role: "customer-member",
      selectedScenarioId: "notif-admin",
    });

    expect(onSelectScenario).toHaveBeenCalledWith("notif-1");
  });

  it("seleção que continua válida é preservada", () => {
    const { onSelectScenario } = renderLista({
      role: "customer-member",
      selectedScenarioId: "notif-1",
    });
    expect(onSelectScenario).not.toHaveBeenCalled();
  });

  it("sem nenhum aplicável na nova role, limpa a seleção", () => {
    hook.scenariosBySection = catalogo({
      notifications: [cenario("notif-admin", SO_ADMIN)],
      security: [],
      billing: [],
    });
    const { onSelectScenario } = renderLista({
      role: "customer-member",
      selectedScenarioId: "notif-admin",
    });

    expect(onSelectScenario).toHaveBeenCalledWith(null);
  });
});

describe("EmailSectionList — editor à direita", () => {
  it("entrega o cenário selecionado e o locale ao editor", () => {
    renderLista({ selectedScenarioId: "sec-1", locale: "en" });
    expect(screen.getByTestId("editor")).toHaveTextContent("sec-1|en");
  });

  it("sem seleção, mostra o vazio nomeando o perfil", () => {
    hook.scenariosBySection = catalogo({ notifications: [], security: [], billing: [] });
    renderLista({ role: "mjv-member", selectedScenarioId: null });

    expect(screen.getByText(/Nenhum cenário aplicável a Membro MJV/)).toBeInTheDocument();
    expect(screen.queryByTestId("editor")).not.toBeInTheDocument();
  });
});

describe("EmailSectionList — botão de cenário", () => {
  it("seleciona ao clicar", async () => {
    const user = userEvent.setup();
    const { onSelectScenario } = renderLista({ selectedScenarioId: "notif-1" });

    await user.click(screen.getByText("Rótulo notif-admin"));

    expect(onSelectScenario).toHaveBeenCalledWith("notif-admin");
  });

  it("cenário pausado não pode ser aberto para edição", () => {
    hook.isPaused.mockImplementation((id: string) => id === "notif-admin");
    renderLista({ selectedScenarioId: "notif-1" });

    expect(screen.getByText("Rótulo notif-admin").closest("button")).toBeDisabled();
  });

  it("o botão de pausa anuncia a ação inversa e o estado atual", () => {
    hook.isPaused.mockImplementation((id: string) => id === "notif-admin");
    renderLista({ selectedScenarioId: "notif-1" });

    const reativar = screen.getByRole("button", { name: "Reativar Rótulo notif-admin" });
    expect(reativar).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Pausar Rótulo notif-1" })).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("cenário custom recebe o selo", () => {
    hook.isCustom.mockImplementation((id: string) => id === "notif-1");
    renderLista({ selectedScenarioId: "notif-1" });

    expect(screen.getAllByText("custom")).toHaveLength(1);
  });

  it("marca aria-current só no selecionado", () => {
    renderLista({ selectedScenarioId: "notif-1" });

    expect(screen.getByText("Rótulo notif-1").closest("button")).toHaveAttribute(
      "aria-current",
      "true",
    );
    expect(screen.getByText("Rótulo notif-admin").closest("button")).not.toHaveAttribute(
      "aria-current",
    );
  });
});

describe("EmailSectionList — pausar e reativar", () => {
  it("pausar avisa que o cenário não será disparado", async () => {
    const user = userEvent.setup();
    hook.togglePause.mockResolvedValue(true);
    renderLista({ selectedScenarioId: "notif-1" });

    await user.click(screen.getByRole("button", { name: "Pausar Rótulo notif-1" }));

    await waitFor(() =>
      expect(toastMock.info).toHaveBeenCalledWith("Cenário pausado", {
        description: "Rótulo notif-1 não será disparado até ser reativado.",
      }),
    );
  });

  it("reativar confirma com o rótulo", async () => {
    const user = userEvent.setup();
    hook.togglePause.mockResolvedValue(false);
    renderLista({ selectedScenarioId: "notif-1" });

    await user.click(screen.getByRole("button", { name: "Pausar Rótulo notif-1" }));

    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Cenário reativado", {
        description: "Rótulo notif-1",
      }),
    );
  });

  it("falha ao alternar mostra erro", async () => {
    const user = userEvent.setup();
    hook.togglePause.mockRejectedValue(new Error("500"));
    renderLista({ selectedScenarioId: "notif-1" });

    await user.click(screen.getByRole("button", { name: "Pausar Rótulo notif-1" }));

    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith("Erro ao alterar estado do cenário"),
    );
  });
});

describe("EmailSectionList — remoção", () => {
  async function abrirRemocao(id = "notif-admin") {
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: `Remover Rótulo ${id}` }));
  }

  it("o X abre o diálogo com o rótulo do alvo", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao();

    expect(screen.getByTestId("dialog-delete")).toBeInTheDocument();
    expect(dialogos.del).toMatchObject({ scenarioLabel: "Rótulo notif-admin" });
  });

  it("confirmar remove e avisa", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao();

    await act(async () => {
      (dialogos.del!.onConfirm as () => void)();
    });

    expect(hook.remove).toHaveBeenCalledWith("notif-admin");
    await waitFor(() =>
      expect(toastMock.success).toHaveBeenCalledWith("Cenário removido", {
        description: "Rótulo notif-admin",
      }),
    );
  });

  it("remover o cenário SELECIONADO limpa a seleção", async () => {
    const { onSelectScenario } = renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao("notif-1");

    await act(async () => {
      (dialogos.del!.onConfirm as () => void)();
    });

    await waitFor(() => expect(onSelectScenario).toHaveBeenCalledWith(null));
  });

  it("remover outro cenário NÃO mexe na seleção", async () => {
    const { onSelectScenario } = renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao("notif-admin");

    await act(async () => {
      (dialogos.del!.onConfirm as () => void)();
    });

    await waitFor(() => expect(hook.remove).toHaveBeenCalled());
    expect(onSelectScenario).not.toHaveBeenCalledWith(null);
  });

  it("falha na remoção mostra erro", async () => {
    hook.remove.mockRejectedValue(new Error("500"));
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao();

    await act(async () => {
      (dialogos.del!.onConfirm as () => void)();
    });

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Erro ao remover cenário"));
  });

  it("fechar o diálogo sem confirmar não remove", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirRemocao();

    await act(async () => {
      (dialogos.del!.onOpenChange as (o: boolean) => void)(false);
    });

    expect(hook.remove).not.toHaveBeenCalled();
    expect(screen.queryByTestId("dialog-delete")).not.toBeInTheDocument();
  });
});

describe("EmailSectionList — criação", () => {
  async function abrirCriacao() {
    const user = userEvent.setup();
    await user.click(screen.getAllByRole("button", { name: /Criar novo/ })[0]);
  }

  it("'Criar novo' abre o diálogo já com a categoria e o rótulo dela", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirCriacao();

    expect(screen.getByTestId("dialog-create")).toBeInTheDocument();
    expect(dialogos.create).toMatchObject({
      section: "notifications",
      sectionLabel: "Notificações",
    });
  });

  it("entrega ao diálogo os ids já usados, para impedir colisão", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirCriacao();

    const ids = dialogos.create!.existingIds as Set<string>;
    // O índice é do catálogo INTEIRO, não do filtrado por role — senão um id
    // escondido pela role atual passaria como disponível.
    expect(ids.has("notif-1")).toBe(true);
    expect(ids.has("bill-mjv")).toBe(true);
  });

  it("criar seleciona o novo cenário e avisa", async () => {
    const { onSelectScenario } = renderLista({ selectedScenarioId: "notif-1" });
    await abrirCriacao();

    const novo = cenario("novo-1", AMBOS);
    await act(async () => {
      (dialogos.create!.onCreate as (s: string, c: EmailScenarioRef) => void)(
        "notifications",
        novo,
      );
    });

    expect(hook.create).toHaveBeenCalledWith("notifications", novo);
    await waitFor(() => expect(onSelectScenario).toHaveBeenCalledWith("novo-1"));
    expect(toastMock.success).toHaveBeenCalledWith("Cenário criado", {
      description: "Rótulo novo-1",
    });
  });

  it("fechar o diálogo sem criar não chama o hook", async () => {
    renderLista({ selectedScenarioId: "notif-1" });
    await abrirCriacao();

    await act(async () => {
      (dialogos.create!.onOpenChange as (o: boolean) => void)(false);
    });

    expect(hook.create).not.toHaveBeenCalled();
    expect(screen.queryByTestId("dialog-create")).not.toBeInTheDocument();
  });

  it("falha na criação mostra erro e não seleciona nada", async () => {
    hook.create.mockRejectedValue(new Error("500"));
    const { onSelectScenario } = renderLista({ selectedScenarioId: "notif-1" });
    await abrirCriacao();

    await act(async () => {
      (dialogos.create!.onCreate as (s: string, c: EmailScenarioRef) => void)(
        "notifications",
        cenario("novo-1", AMBOS),
      );
    });

    await waitFor(() => expect(toastMock.error).toHaveBeenCalledWith("Erro ao criar cenário"));
    expect(onSelectScenario).not.toHaveBeenCalledWith("novo-1");
  });
});
