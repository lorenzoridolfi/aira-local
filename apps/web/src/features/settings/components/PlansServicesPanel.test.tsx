import { render, screen, within, fireEvent } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, it, expect, vi, beforeEach } from "vitest";
import {
  PlansServicesPanel,
  PlansHomeActions,
  PlanDetailPanel,
  PlanDetailModal,
  CreatePlanModal,
  DeletePlanConfirm,
} from "./PlansServicesPanel";
import type { Plan, BillingSettings } from "../lib/plans-services-storage";
import type { CreatePlanInput, UpdatePlanInput } from "../hooks/use-plans";
import { toast } from "sonner";
import { COPY } from "@/lib/ui/copy";

/* O plano não tem mais ferramentas (spec `ferramentas-so-no-tenant`, FT-06), e
   com elas saiu a confirmação de revogação. O `useConfirm` (que lança fora do
   `ConfirmProvider`) segue dublado na fronteira do hook para os testes provarem
   que o modal NÃO pergunta nada ao salvar.

   `held` é objeto mutável porque `vi.mock` sobe para o topo do arquivo — uma
   variável simples capturada na fábrica daria TDZ. */
const held = {
  confirmResult: true,
  confirmCalls: [] as Array<{ title: string; description?: string; tone?: string }>,
};

vi.mock("@/hooks/use-confirm", () => ({
  useConfirm: () => (opts: { title: string; description?: string; tone?: string }) => {
    held.confirmCalls.push(opts);
    return Promise.resolve(held.confirmResult);
  },
}));

vi.mock("sonner", () => ({ toast: { error: vi.fn(), success: vi.fn(), info: vi.fn() } }));

beforeEach(() => {
  held.confirmResult = true;
  held.confirmCalls = [];
});

// O painel é puro-props: recebe planos, billing e handlers do SettingsView e
// não faz I/O. Nenhum mock de rede é necessário — o que se testa aqui é a
// derivação do card de Trial, a regra de seleção e o mapeamento do formulário.

function makePlan(over: Partial<Plan> = {}): Plan {
  return {
    id: "p",
    title: "P",
    assentos: 10,
    tokens: 100,
    storage: 500,
    monthlyPrice: 1990,
    yearlyPrice: 20292,
    active: true,
    ...over,
  };
}

const billingSemTrial: BillingSettings = {
  trialEnabled: false,
  trialDays: 14,
  trialPlanId: "p",
};
const billingComTrial: BillingSettings = {
  trialEnabled: true,
  trialDays: 14,
  trialPlanId: "p",
};

function renderPanel(over: Partial<Parameters<typeof PlansServicesPanel>[0]> = {}) {
  const handlers = {
    onCreatePlan: vi.fn(),
    onSelectPlan: vi.fn(),
    onEditPlan: vi.fn(),
    onDeletePlan: vi.fn(),
  };
  const plans = [makePlan(), makePlan({ id: "m", title: "M", assentos: 50 })];
  render(
    <PlansServicesPanel
      plans={plans}
      billing={billingSemTrial}
      selectedPlan={null}
      {...handlers}
      {...over}
    />,
  );
  return { ...handlers, plans };
}

/**
 * O card cujo título é `title`.
 *
 * Usa `getAllByText` de propósito: com um plano selecionado, o título aparece
 * DUAS vezes — no card do grid e no painel de detalhe à direita. Só o card tem
 * ancestral `role="button"` (o painel não é clicável), e é esse o filtro.
 */
function cardDe(title: string) {
  const card = screen
    .getAllByText(title)
    .map((el) => el.closest('[role="button"]'))
    .find(Boolean);
  if (!card) throw new Error(`Card "${title}" não encontrado`);
  return card as HTMLElement;
}

describe("PlansServicesPanel — grid de planos", () => {
  it("renderiza um card por plano, com assentos e descrição default do id", () => {
    renderPanel();

    expect(cardDe("P")).toHaveTextContent("Entrada com recursos essenciais.");
    expect(cardDe("P")).toHaveTextContent("10");
    expect(cardDe("M")).toHaveTextContent("Equilibrado entre capacidade e custo.");
    expect(cardDe("M")).toHaveTextContent("50");
  });

  it("usa a descrição do plano quando existe, em vez da default do id", () => {
    renderPanel({ plans: [makePlan({ description: "Pitch customizado." })] });
    expect(cardDe("P")).toHaveTextContent("Pitch customizado.");
  });

  it("cai em 'Plano customizado.' quando o id não tem descrição default", () => {
    renderPanel({ plans: [makePlan({ id: "g" as Plan["id"], title: "Z" })] });
    // 'g' TEM default; o caso sem default é um id fora do trio p/m/g.
    renderPanel({ plans: [makePlan({ id: "x" as Plan["id"], title: "X" })] });
    expect(cardDe("X")).toHaveTextContent("Plano customizado.");
  });

  it("exibe o estado vazio do detalhe quando nada está selecionado", () => {
    renderPanel();
    expect(screen.getByText("Selecione um plano para ver detalhes.")).toBeInTheDocument();
  });

  it("exibe o painel de detalhe do plano selecionado", () => {
    const selecionado = makePlan({ title: "M", id: "m" });
    renderPanel({ plans: [selecionado], selectedPlan: selecionado });

    expect(screen.queryByText("Selecione um plano para ver detalhes.")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Editar plano" })).toBeInTheDocument();
  });
});

describe("PlansServicesPanel — seleção", () => {
  it("clicar num card não selecionado pede a seleção dele", async () => {
    const user = userEvent.setup();
    const { onSelectPlan, plans } = renderPanel();

    await user.click(cardDe("M"));

    expect(onSelectPlan).toHaveBeenCalledWith(plans[1]);
  });

  it("clicar no card JÁ selecionado limpa a seleção", async () => {
    const user = userEvent.setup();
    const selecionado = makePlan();
    const { onSelectPlan } = renderPanel({
      plans: [selecionado],
      selectedPlan: selecionado,
    });

    await user.click(cardDe("P"));

    expect(onSelectPlan).toHaveBeenCalledWith(null);
  });

  it("seleciona por teclado — Enter e Espaço no card", async () => {
    const user = userEvent.setup();
    const { onSelectPlan, plans } = renderPanel();

    cardDe("P").focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");

    expect(onSelectPlan).toHaveBeenNthCalledWith(1, plans[0]);
    expect(onSelectPlan).toHaveBeenNthCalledWith(2, plans[0]);
  });

  it("marca aria-pressed apenas no card selecionado", () => {
    const selecionado = makePlan();
    renderPanel({
      plans: [selecionado, makePlan({ id: "m", title: "M" })],
      selectedPlan: selecionado,
    });

    expect(cardDe("P")).toHaveAttribute("aria-pressed", "true");
    expect(cardDe("M")).toHaveAttribute("aria-pressed", "false");
  });
});

describe("PlansServicesPanel — card de Trial", () => {
  it("não renderiza o card de Trial quando o trial está desligado", () => {
    renderPanel({ billing: billingSemTrial });
    expect(screen.queryByText("Trial")).not.toBeInTheDocument();
  });

  it("deriva o card de Trial do plano apontado por trialPlanId, com a duração na descrição", () => {
    renderPanel({ billing: { ...billingComTrial, trialDays: 30 } });

    expect(cardDe("Trial")).toHaveTextContent("Período de teste 30 dias.");
    // Herda a capacidade do plano subjacente ('p', 10 assentos).
    expect(cardDe("Trial")).toHaveTextContent("10");
  });

  it("não renderiza o Trial quando trialPlanId não existe na lista", () => {
    renderPanel({
      billing: { ...billingComTrial, trialPlanId: "zzz" as Plan["id"] },
    });
    expect(screen.queryByText("Trial")).not.toBeInTheDocument();
  });

  it("distingue Trial do plano subjacente, que compartilha o MESMO id", async () => {
    const user = userEvent.setup();
    // Esta é a razão de `isSelected` comparar id E título: o card de Trial é
    // derivado de 'p' e carrega `id: 'p'`. Comparar só por id marcaria os dois
    // como selecionados ao mesmo tempo.
    const planoP = makePlan();
    const { onSelectPlan } = renderPanel({
      plans: [planoP],
      billing: billingComTrial,
      selectedPlan: planoP,
    });

    expect(cardDe("P")).toHaveAttribute("aria-pressed", "true");
    expect(cardDe("Trial")).toHaveAttribute("aria-pressed", "false");

    // E clicar no Trial seleciona o Trial, não deseleciona o P.
    await user.click(cardDe("Trial"));
    expect(onSelectPlan).toHaveBeenCalledWith(expect.objectContaining({ id: "p", title: "Trial" }));
  });
});

describe("PlanDetailPanel", () => {
  const plano = makePlan({
    title: "G",
    assentos: 200,
    tokens: 800,
    storage: 1500,
    monthlyPrice: 4990.5,
    yearlyPrice: 50898,
  });

  function renderDetalhe(over: Partial<Plan> = {}) {
    const onEdit = vi.fn();
    const onDelete = vi.fn();
    const onClose = vi.fn();
    render(
      <PlanDetailPanel
        plan={{ ...plano, ...over }}
        onEdit={onEdit}
        onDelete={onDelete}
        onClose={onClose}
      />,
    );
    return { onEdit, onDelete, onClose };
  }

  it("mostra capacidade com as unidades de cada limite", () => {
    renderDetalhe();
    expect(screen.getByText("200")).toBeInTheDocument();
    expect(screen.getByText("800M")).toBeInTheDocument();
    expect(screen.getByText("1500GB")).toBeInTheDocument();
  });

  it("formata os preços em pt-BR com no máximo 2 casas", () => {
    renderDetalhe();
    expect(screen.getByText("R$ 4.990,5")).toBeInTheDocument();
    expect(screen.getByText("R$ 50.898")).toBeInTheDocument();
  });

  it("mostra a descrição quando existe", () => {
    renderDetalhe({ description: "Plano completo." });
    expect(screen.getByText("Plano completo.")).toBeInTheDocument();
    expect(screen.queryByText("Sem descrição definida.")).not.toBeInTheDocument();
  });

  it("mostra o estado vazio quando não há descrição", () => {
    renderDetalhe({ description: undefined });
    expect(screen.getByText("Sem descrição definida.")).toBeInTheDocument();
  });

  it("aciona editar, excluir e fechar", async () => {
    const user = userEvent.setup();
    const { onEdit, onDelete, onClose } = renderDetalhe();

    await user.click(screen.getByRole("button", { name: "Editar plano" }));
    await user.click(screen.getByRole("button", { name: "Excluir plano" }));
    await user.click(screen.getByRole("button", { name: "Fechar" }));

    expect(onEdit).toHaveBeenCalledOnce();
    expect(onDelete).toHaveBeenCalledOnce();
    expect(onClose).toHaveBeenCalledOnce();
  });

  it("detalhe do plano não lista ferramentas", () => {
    renderDetalhe();
    expect(screen.queryByText("Ferramentas")).not.toBeInTheDocument();
    expect(screen.queryByText("Personas")).not.toBeInTheDocument();
    expect(screen.queryByText("Espaços")).not.toBeInTheDocument();
    expect(screen.queryByText("AI Squads")).not.toBeInTheDocument();
  });
});

describe("PlanDetailModal (deprecado)", () => {
  it("não renderiza nada sem plano", () => {
    const { container } = render(
      <PlanDetailModal
        open
        onOpenChange={vi.fn()}
        plan={null}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  it("renderiza o detalhe do plano no título quando aberto", () => {
    render(
      <PlanDetailModal
        open
        onOpenChange={vi.fn()}
        plan={makePlan({ title: "M" })}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );
    expect(screen.getByRole("heading", { name: "Plano M" })).toBeInTheDocument();
  });

  it("fecha pelo botão do rodapé", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <PlanDetailModal
        open
        onOpenChange={onOpenChange}
        plan={makePlan()}
        onEdit={vi.fn()}
        onDelete={vi.fn()}
      />,
    );

    // "Fechar" existe duas vezes: o IconButton do PlanDetailPanel (só ícone,
    // nomeado por aria-label) e o Button do rodapé do modal (com texto). O do
    // rodapé é o único com conteúdo textual.
    const rodape = screen
      .getAllByRole("button", { name: "Fechar" })
      .find((b) => b.textContent?.trim() === "Fechar");
    await user.click(rodape!);
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("CreatePlanModal — modo criação", () => {
  function renderCriacao() {
    const onSubmit = vi.fn(async () => ({ id: "novo" }));
    const onOpenChange = vi.fn();
    render(<CreatePlanModal open onOpenChange={onOpenChange} onSubmit={onSubmit} />);
    return { onSubmit, onOpenChange };
  }

  it("abre com o título de criação e o botão Criar desabilitado", () => {
    renderCriacao();
    expect(screen.getByRole("heading", { name: "Novo plano" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar" })).toBeDisabled();
  });

  it("mantém Criar desabilitado se o nome for só espaços", async () => {
    const user = userEvent.setup();
    renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "   ");

    expect(screen.getByRole("button", { name: "Criar" })).toBeDisabled();
  });

  it("envia o payload mapeado, com o nome sem espaços das pontas", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "  Premium  ");
    await user.click(screen.getByRole("button", { name: "Criar" }));

    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "Premium",
        seats: 10,
        tokens: 100,
        storageGb: 500,
        trialDays: undefined,
      }),
    );
  });

  it("calcula o preço anual como 12× o mensal com o desconto aplicado", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "100");
    // ⚠️ PriceField mantém um `draft` local e só comita em `onBlur`/Enter —
    // digitar sem sair do campo NÃO atualiza o preço. Sem este tab, o anual
    // segue 0 e o payload iria com monthlyPrice: 0.
    await user.tab();

    // Desconto default 15% → 100 × 12 × 0,85 = 1020.
    expect(screen.getByLabelText("Anual")).toHaveValue("1.020");

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(
      expect.objectContaining({ monthlyPrice: 100, yearlyPrice: 1020 }),
    );
  });

  it("recalcula o anual quando o desconto muda", async () => {
    const user = userEvent.setup();
    renderCriacao();

    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "100");
    await user.tab(); // comita o preço mensal (ver nota sobre o draft acima)
    const desconto = screen.getByLabelText("Desconto anual em porcentagem");
    await user.clear(desconto);
    await user.type(desconto, "50");

    expect(screen.getByLabelText("Anual")).toHaveValue("600");
  });

  it("limita assentos ao máximo configurado", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    const assentos = screen.getByLabelText("Assentos");
    await user.clear(assentos);
    await user.type(assentos, "9999");

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ seats: 500 }));
  });

  it("volta assentos ao mínimo quando o campo é esvaziado", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    await user.clear(screen.getByLabelText("Assentos"));

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ seats: 1 }));
  });

  it("troca para o modo promocional e mostra os campos da promoção", async () => {
    const user = userEvent.setup();
    renderCriacao();

    await user.click(screen.getByRole("tab", { name: "Preço promocional" }));

    expect(screen.getByLabelText("Preço")).toBeInTheDocument();
    expect(screen.getByLabelText("Período promocional em dias")).toHaveValue(30);
    expect(screen.queryByLabelText("Desconto anual em porcentagem")).not.toBeInTheDocument();
  });

  it("abre e fecha o accordion de descrição, com contador de caracteres", async () => {
    const user = userEvent.setup();
    renderCriacao();

    expect(screen.queryByPlaceholderText(/ideal para times pequenos/i)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Descrição/ }));
    await user.type(screen.getByPlaceholderText(/ideal para times pequenos/i), "abc");

    expect(screen.getByText("3/280")).toBeInTheDocument();
  });

  it("cancelar fecha sem enviar", async () => {
    const user = userEvent.setup();
    const { onSubmit, onOpenChange } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onSubmit).not.toHaveBeenCalled();
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  it("fecha o modal após enviar", async () => {
    const user = userEvent.setup();
    const { onOpenChange } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    await user.click(screen.getByRole("button", { name: "Criar" }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("CreatePlanModal — sem ferramentas", () => {
  it("em modo edição o envio vai por onSubmitEdit, nunca por onSubmit", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => ({ id: "novo" }));
    const onSubmitEdit = vi.fn(async () => {});
    render(
      <CreatePlanModal
        open
        onOpenChange={vi.fn()}
        initialPlan={makePlan()}
        onSubmitEdit={onSubmitEdit}
        onSubmit={onSubmit}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onSubmitEdit).toHaveBeenCalledOnce();
    expect(onSubmit).not.toHaveBeenCalled();
  });

  it("criar plano não mostra ferramentas e o POST não leva featureFlags", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async (_input: CreatePlanInput) => ({ id: "novo" }));
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={onSubmit} />);

    expect(screen.queryByText("Ferramentas")).not.toBeInTheDocument();
    expect(screen.queryAllByRole("switch")).toHaveLength(0);

    await user.type(screen.getByLabelText("Nome do plano"), "Novo");
    await user.click(screen.getByRole("button", { name: "Criar" }));

    expect(onSubmit).toHaveBeenCalledOnce();
    expect(onSubmit.mock.calls[0][0]).not.toHaveProperty("featureFlags");
  });
});

describe("CreatePlanModal — modo edição", () => {
  const planoExistente = makePlan({
    id: "m",
    title: "M",
    assentos: 42,
    tokens: 250,
    storage: 750,
    monthlyPrice: 200,
  });

  function renderEdicao() {
    // Assinatura explícita: sem ela `mock.calls[0]` é a tupla vazia `[]` e o
    // `const [, payload] =` abaixo não compila (TS2493), mesmo passando no
    // vitest — o runtime não conhece tipo de argumento.
    const onSubmitEdit = vi.fn(async (_id: string, _data: UpdatePlanInput) => {});
    const onOpenChange = vi.fn();
    render(
      <CreatePlanModal
        open
        onOpenChange={onOpenChange}
        initialPlan={planoExistente}
        onSubmitEdit={onSubmitEdit}
      />,
    );
    return { onSubmitEdit, onOpenChange };
  }

  it("abre pré-preenchido com o plano e o rótulo de edição", () => {
    renderEdicao();

    expect(screen.getByRole("heading", { name: "Editar plano M" })).toBeInTheDocument();
    expect(screen.getByLabelText("Nome do plano")).toHaveValue("M");
    expect(screen.getByLabelText("Assentos")).toHaveValue(42);
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("envia a edição com o id do plano e os campos mapeados", async () => {
    const user = userEvent.setup();
    const { onSubmitEdit } = renderEdicao();

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(onSubmitEdit).toHaveBeenCalledWith(
      "m",
      expect.objectContaining({
        name: "M",
        seats: 42,
        tokens: 250,
        storageGb: 750,
        monthlyPrice: 200,
      }),
    );
  });

  it("editar não pede confirmação de revogação", async () => {
    const user = userEvent.setup();
    const { onSubmitEdit, onOpenChange } = renderEdicao();

    expect(screen.queryByText("Ferramentas")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(held.confirmCalls).toHaveLength(0);
    expect(onSubmitEdit).toHaveBeenCalledOnce();
    const [, payload] = onSubmitEdit.mock.calls[0];
    expect(payload).not.toHaveProperty("featureFlags");
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});

describe("CreatePlanModal — capacidade (tokens e storage)", () => {
  function renderCriacao() {
    const onSubmit = vi.fn(async () => ({ id: "novo" }));
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={onSubmit} />);
    return { onSubmit };
  }

  it("limita tokens ao máximo da configuração", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    const tokens = screen.getByLabelText("Tokens (valor)");
    await user.clear(tokens);
    await user.type(tokens, "5000");

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ tokens: 1000 }));
  });

  it("volta storage ao mínimo quando o campo é esvaziado", async () => {
    const user = userEvent.setup();
    const { onSubmit } = renderCriacao();

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    await user.clear(screen.getByLabelText("Storage (valor)"));

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ storageGb: 0 }));
  });

  it("o slider ajusta o valor pelo teclado, respeitando o step", async () => {
    const user = userEvent.setup();
    renderCriacao();

    // ⚠️ O `aria-label` do Slider fica no Root do Radix; quem tem
    // `role="slider"` é o THUMB, e ele não herda nome acessível nenhum.
    // Identificamos pelo teto de cada limite: tokens vai a 1000, storage a 2000.
    const slider = screen
      .getAllByRole("slider")
      .find((s) => s.getAttribute("aria-valuemax") === "1000")!;
    // Step de tokens é 10 — uma seta move exatamente um step.
    slider.focus();
    await user.keyboard("{ArrowRight}");

    expect(screen.getByLabelText("Tokens (valor)")).toHaveValue(110);
  });
});

describe("CreatePlanModal — moeda e modo promocional", () => {
  it("troca a moeda e reflete o símbolo no gatilho", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    await user.click(screen.getByRole("button", { name: "Moeda: R$" }));
    await user.click(screen.getByRole("menuitem", { name: /Dólar \(USD\)/ }));

    expect(screen.getByRole("button", { name: "Moeda: US$" })).toBeInTheDocument();
  });

  it("edita o preço e o período da promoção", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    await user.click(screen.getByRole("tab", { name: "Preço promocional" }));

    const preco = screen.getByLabelText("Preço");
    await user.clear(preco);
    await user.type(preco, "49,90");
    await user.tab();
    expect(preco).toHaveValue("49,9");

    // ⚠️ Substituir o conteúdo de um input `type="number"` controlado exige
    // `fireEvent.change`. As duas alternativas falham por motivos diferentes:
    // `user.clear` emite onChange com string vazia e o handler devolve 1, então
    // digitar "7" resulta em **17**; e `{selectall}` é no-op em input numérico
    // no jsdom, então "7" é ANEXADO — resulta em **307**. Ambos medidos.
    const dias = screen.getByLabelText("Período promocional em dias");
    fireEvent.change(dias, { target: { value: "7" } });
    expect(dias).toHaveValue(7);
  });

  it("período promocional vazio volta para 1 dia", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    await user.click(screen.getByRole("tab", { name: "Preço promocional" }));
    await user.clear(screen.getByLabelText("Período promocional em dias"));

    expect(screen.getByLabelText("Período promocional em dias")).toHaveValue(1);
  });
});

describe("CreatePlanModal — parsing de preço", () => {
  it("aceita vírgula como separador decimal e comita com Enter", async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn(async () => ({ id: "novo" }));
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={onSubmit} />);

    await user.type(screen.getByLabelText("Nome do plano"), "Premium");
    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "19,90{Enter}");

    await user.click(screen.getByRole("button", { name: "Criar" }));
    expect(onSubmit).toHaveBeenCalledWith(expect.objectContaining({ monthlyPrice: 19.9 }));
  });

  it("entrada inválida é rejeitada e o campo volta ao valor anterior", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "abc");
    await user.tab();

    // PRICE_PARSER devolve null para não-número; o campo restaura o display.
    expect(mensal).toHaveValue("0");
  });

  it("preço negativo é rejeitado", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "50");
    await user.tab();
    expect(mensal).toHaveValue("50");

    await user.clear(mensal);
    await user.type(mensal, "-10");
    await user.tab();

    // Rejeitado: volta a exibir o último valor válido.
    expect(mensal).toHaveValue("50");
  });

  it("campo de preço vazio equivale a zero", async () => {
    const user = userEvent.setup();
    render(<CreatePlanModal open onOpenChange={vi.fn()} onSubmit={vi.fn()} />);

    const mensal = screen.getByLabelText("Mensal");
    await user.clear(mensal);
    await user.type(mensal, "50");
    await user.tab();
    await user.clear(mensal);
    await user.tab();

    expect(mensal).toHaveValue("0");
  });
});

describe("PlansServicesPanel — menu de ações do card", () => {
  it("aciona edição pelo menu do card", async () => {
    const user = userEvent.setup();
    const { onEditPlan, plans } = renderPanel();

    const menus = screen.getAllByRole("button", { name: "Mais ações" });
    await user.click(menus[0]);
    await user.click(screen.getByRole("menuitem", { name: /Editar plano/ }));

    expect(onEditPlan).toHaveBeenCalledWith(plans[0]);
  });

  it("aciona exclusão pelo menu do card", async () => {
    const user = userEvent.setup();
    const { onDeletePlan, plans } = renderPanel();

    const menus = screen.getAllByRole("button", { name: "Mais ações" });
    await user.click(menus[1]);
    await user.click(screen.getByRole("menuitem", { name: /Excluir/ }));

    expect(onDeletePlan).toHaveBeenCalledWith(plans[1]);
  });

  it("abrir o menu não seleciona o card atrás dele", async () => {
    const user = userEvent.setup();
    const { onSelectPlan } = renderPanel();

    // É isto que o `stopPropagation` do gatilho protege: o Card inteiro é
    // clicável, e sem ele abrir o menu selecionaria o plano de tabela.
    await user.click(screen.getAllByRole("button", { name: "Mais ações" })[0]);

    expect(screen.getByRole("menu")).toBeInTheDocument();
    expect(onSelectPlan).not.toHaveBeenCalled();
  });

  it("o menu do card de Trial opera sobre o plano derivado", async () => {
    const user = userEvent.setup();
    const { onEditPlan } = renderPanel({ billing: billingComTrial });

    // O Trial é o primeiro card do grid.
    await user.click(screen.getAllByRole("button", { name: "Mais ações" })[0]);
    await user.click(screen.getByRole("menuitem", { name: /Editar plano/ }));

    expect(onEditPlan).toHaveBeenCalledWith(expect.objectContaining({ title: "Trial" }));
  });
});

describe("PlansServicesPanel — ações do painel de detalhe", () => {
  it("editar, excluir e fechar operam sobre o plano selecionado", async () => {
    const user = userEvent.setup();
    const selecionado = makePlan({ id: "m", title: "M" });
    const { onEditPlan, onDeletePlan, onSelectPlan } = renderPanel({
      plans: [selecionado],
      selectedPlan: selecionado,
    });

    await user.click(screen.getByRole("button", { name: "Editar plano" }));
    expect(onEditPlan).toHaveBeenCalledWith(selecionado);

    await user.click(screen.getByRole("button", { name: "Excluir plano" }));
    expect(onDeletePlan).toHaveBeenCalledWith(selecionado);

    await user.click(screen.getByRole("button", { name: "Fechar" }));
    expect(onSelectPlan).toHaveBeenCalledWith(null);
  });
});

describe("DeletePlanConfirm", () => {
  it("nomeia o plano no título e confirma a exclusão", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <DeletePlanConfirm
        open
        onOpenChange={vi.fn()}
        planTitle="Premium"
        onConfirm={onConfirm}
      />,
    );

    expect(screen.getByRole("alertdialog")).toHaveTextContent("Premium");

    await user.click(within(screen.getByRole("alertdialog")).getByRole("button", { name: /Excluir/i }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it("cancelar não confirma", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <DeletePlanConfirm open onOpenChange={vi.fn()} planTitle="Premium" onConfirm={onConfirm} />,
    );

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe("PlansHomeActions", () => {
  it("aciona a criação de plano", async () => {
    const user = userEvent.setup();
    const onCreatePlan = vi.fn();
    render(<PlansHomeActions onCreatePlan={onCreatePlan} />);

    await user.click(screen.getByRole("button", { name: /Novo plano/i }));
    expect(onCreatePlan).toHaveBeenCalledOnce();
  });

  it("o painel expõe o CTA de criação na faixa mobile", async () => {
    const user = userEvent.setup();
    const { onCreatePlan } = renderPanel();

    await user.click(screen.getByRole("button", { name: /Novo plano/i }));
    expect(onCreatePlan).toHaveBeenCalledOnce();
  });
});

describe("CreatePlanModal — o PATCH que falha", () => {
  const plano = makePlan({ id: "m", title: "Essencial" });

  // O servidor pode recusar a edição. Fechar o diálogo aqui afirmaria um
  // salvamento que não aconteceu.
  it("mostra o erro do servidor e NÃO fecha o diálogo", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    const onSubmitEdit = vi.fn(async () => {
      throw new Error("Plano com clientes ativos não pode ser alterado");
    });
    render(
      <CreatePlanModal
        open
        onOpenChange={onOpenChange}
        initialPlan={plano}
        onSubmitEdit={onSubmitEdit}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(toast.error).toHaveBeenCalledWith("Plano com clientes ativos não pode ser alterado");
    expect(onOpenChange).not.toHaveBeenCalled();
  });

  it("erro sem mensagem cai na copy padrão de falha ao salvar", async () => {
    const user = userEvent.setup();
    const onSubmitEdit = vi.fn(async () => {
      throw "quebrou";
    });
    render(
      <CreatePlanModal
        open
        onOpenChange={vi.fn()}
        initialPlan={plano}
        onSubmitEdit={onSubmitEdit}
      />,
    );

    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(toast.error).toHaveBeenCalledWith(COPY.errors.save);
  });
});
