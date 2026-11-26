import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi } from "vitest";
import { CreateScenarioDialog } from "./CreateScenarioDialog";

function renderDialogo(over: Partial<Parameters<typeof CreateScenarioDialog>[0]> = {}) {
  const onCreate = vi.fn();
  const onOpenChange = vi.fn();
  const utils = render(
    <CreateScenarioDialog
      open
      onOpenChange={onOpenChange}
      section="billing"
      sectionLabel="Cobrança"
      existingIds={new Set<string>()}
      onCreate={onCreate}
      {...over}
    />,
  );
  return { onCreate, onOpenChange, ...utils };
}

const campos = () => ({
  nome: screen.getByLabelText("Nome"),
  gatilho: screen.getByLabelText("Quando dispara"),
});
const botaoCriar = () => screen.getByRole("button", { name: "Criar cenário" });

async function preencher(user: ReturnType<typeof userEvent.setup>, nome: string, gatilho = "Ao vencer a fatura") {
  await user.type(campos().nome, nome);
  await user.type(campos().gatilho, gatilho);
}

describe("CreateScenarioDialog — validação", () => {
  it("nomeia a categoria no título", () => {
    renderDialogo();
    expect(screen.getByText("Criar cenário em Cobrança")).toBeInTheDocument();
  });

  it("começa com o botão desabilitado", () => {
    renderDialogo();
    expect(botaoCriar()).toBeDisabled();
  });

  it("só o nome não basta", async () => {
    const user = userEvent.setup();
    renderDialogo();
    await user.type(campos().nome, "Aviso");
    expect(botaoCriar()).toBeDisabled();
  });

  it("só o gatilho não basta", async () => {
    const user = userEvent.setup();
    renderDialogo();
    await user.type(campos().gatilho, "Ao vencer");
    expect(botaoCriar()).toBeDisabled();
  });

  it("espaços em branco não contam como preenchimento", async () => {
    const user = userEvent.setup();
    renderDialogo();
    await preencher(user, "   ", "   ");
    expect(botaoCriar()).toBeDisabled();
  });

  it("sem categoria definida, não habilita nem com tudo preenchido", async () => {
    const user = userEvent.setup();
    renderDialogo({ section: null });
    await preencher(user, "Aviso");
    expect(botaoCriar()).toBeDisabled();
  });

  it("desmarcar todos os perfis invalida e avisa", async () => {
    const user = userEvent.setup();
    renderDialogo();
    await preencher(user, "Aviso");
    expect(botaoCriar()).toBeEnabled();

    // 'Admin do cliente' vem marcado por default; desmarcá-lo zera a seleção.
    await user.click(screen.getByLabelText("Admin do cliente"));

    expect(screen.getByText("Selecione pelo menos um perfil.")).toBeInTheDocument();
    expect(botaoCriar()).toBeDisabled();
  });
});

describe("CreateScenarioDialog — geração do id", () => {
  it("deriva o id do nome, sem acento e em minúsculas", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    await preencher(user, "Aviso de Fatura Atrasada");
    await user.click(botaoCriar());

    expect(onCreate).toHaveBeenCalledWith(
      "billing",
      expect.objectContaining({ id: "aviso-de-fatura-atrasada" }),
    );
  });

  it("remove diacríticos e pontuação do slug", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    await preencher(user, "Notificação: Cobrança!");
    await user.click(botaoCriar());

    const [, cenario] = onCreate.mock.calls[0];
    expect(cenario.id).toBe("notificacao-cobranca");
  });

  it("acrescenta sufixo numérico quando o id já existe", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo({ existingIds: new Set(["aviso"]) });

    await preencher(user, "Aviso");
    await user.click(botaoCriar());

    expect(onCreate).toHaveBeenCalledWith("billing", expect.objectContaining({ id: "aviso-2" }));
  });

  it("avança o sufixo até achar um livre", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo({
      existingIds: new Set(["aviso", "aviso-2", "aviso-3"]),
    });

    await preencher(user, "Aviso");
    await user.click(botaoCriar());

    expect(onCreate).toHaveBeenCalledWith("billing", expect.objectContaining({ id: "aviso-4" }));
  });

  it("nome só de pontuação cai no id de reserva", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    // O slug fica vazio depois de limpar tudo; sem o fallback o id seria "".
    await preencher(user, "!!!");
    await user.click(botaoCriar());

    expect(onCreate).toHaveBeenCalledWith("billing", expect.objectContaining({ id: "cenario" }));
  });

  it("limita o tamanho do id", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    await preencher(user, "a".repeat(80));
    await user.click(botaoCriar());

    const [, cenario] = onCreate.mock.calls[0];
    expect(cenario.id.length).toBeLessThanOrEqual(32);
  });
});

describe("CreateScenarioDialog — envio", () => {
  it("entrega nome e gatilho sem espaços das pontas", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    await preencher(user, "  Aviso  ", "  Ao vencer  ");
    await user.click(botaoCriar());

    expect(onCreate).toHaveBeenCalledWith(
      "billing",
      expect.objectContaining({ label: "Aviso", trigger: "Ao vencer" }),
    );
  });

  it("envia só os perfis marcados", async () => {
    const user = userEvent.setup();
    const { onCreate } = renderDialogo();

    await preencher(user, "Aviso");
    await user.click(screen.getByLabelText("Membro MJV"));
    await user.click(botaoCriar());

    const [, cenario] = onCreate.mock.calls[0];
    expect(cenario.applicableProfiles).toEqual(
      expect.arrayContaining(["customer-admin", "mjv-member"]),
    );
    expect(cenario.applicableProfiles).not.toContain("customer-member");
  });

  it("fecha o diálogo após criar", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderDialogo();

    await preencher(user, "Aviso");
    await user.click(botaoCriar());

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("cancelar fecha sem criar", async () => {
    const user = userEvent.setup();
    const { onCreate, onOpenChange } = renderDialogo();

    await preencher(user, "Aviso");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onCreate).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("CreateScenarioDialog — reset ao fechar", () => {
  it("reabrir traz o formulário limpo", async () => {
    const user = userEvent.setup();
    const { rerender } = renderDialogo();

    await user.type(campos().nome, "Rascunho");
    expect(campos().nome).toHaveValue("Rascunho");

    rerender(
      <CreateScenarioDialog
        open={false}
        onOpenChange={vi.fn()}
        section="billing"
        sectionLabel="Cobrança"
        existingIds={new Set<string>()}
        onCreate={vi.fn()}
      />,
    );
    rerender(
      <CreateScenarioDialog
        open
        onOpenChange={vi.fn()}
        section="billing"
        sectionLabel="Cobrança"
        existingIds={new Set<string>()}
        onCreate={vi.fn()}
      />,
    );

    expect(campos().nome).toHaveValue("");
    expect(screen.getByLabelText("Admin do cliente")).toBeChecked();
  });
});
