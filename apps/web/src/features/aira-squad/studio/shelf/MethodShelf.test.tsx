/**
 * A estante de métodos navega nos dois níveis de Agentes (18/09): a coluna da
 * esquerda lista os MODOS e não se expande; o modo aberto desdobra os métodos
 * dele na coluna ao lado. Até então o modo abria no lugar, em acordeão.
 *
 * Desde 01/10 a lista vem do banco: o `acervo` (`useEstanteDeMetodos`) chega por
 * PROP e o hook despacha `methods/loaded` no store. Aqui o despacho é feito à mão
 * por `ComMetodos`, com métodos declarados neste arquivo — `abstraction-laddering`
 * em Abertura e em Investigação. O transporte e o hook têm suíte própria
 * (`methods-api.test.ts`, `use-studio-methods.test.ts`).
 */

import { useEffect, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { StudioProvider, useStudioStore } from "../lib/studio-store";
import type { StudioMethod } from "../lib/studio-types";
import { MethodShelf } from "./MethodShelf";

const METODOS: StudioMethod[] = [
  {
    slug: "abstraction-laddering",
    name: "abstraction-laddering",
    kind: "technique",
    modes: ["opening", "inquiry"],
    description: "Escada de abstração.",
  },
  {
    slug: "affinity-diagram",
    name: "affinity-diagram",
    kind: "technique",
    modes: ["synthesis"],
    description: "Agrupa por afinidade.",
  },
];

const acervo = {
  loading: false,
  error: null as string | null,
  salvando: false,
  criarMetodo: vi.fn(),
  salvarMetodo: vi.fn(),
  consultarUso: vi.fn(),
  apagarMetodo: vi.fn(),
  baixarMetodo: vi.fn(),
};

beforeEach(() => {
  vi.clearAllMocks();
  acervo.loading = false;
  acervo.error = null;
  acervo.salvando = false;
  acervo.criarMetodo.mockResolvedValue({
    slug: "mapa-de-tensoes", version: 1, status: "published", acao: "criar_identidade",
  });
  acervo.salvarMetodo.mockResolvedValue(true);
  acervo.consultarUso.mockResolvedValue([]);
  acervo.apagarMetodo.mockResolvedValue([]);
  acervo.baixarMetodo.mockResolvedValue(undefined);
});

/** O despacho que o `useEstanteDeMetodos` faria quando a rota responde. */
function ComMetodos({ metodos, children }: { metodos: StudioMethod[]; children: ReactNode }) {
  const { dispatch } = useStudioStore();
  useEffect(() => {
    dispatch({ type: "methods/loaded", methods: metodos });
  }, [dispatch, metodos]);
  return <>{children}</>;
}

function monta(props: Partial<Parameters<typeof MethodShelf>[0]> = {}, metodos = METODOS) {
  return render(
    <StudioProvider>
      <ComMetodos metodos={metodos}>
        <MethodShelf acervo={acervo} {...props} />
      </ComMetodos>
    </StudioProvider>,
  );
}

/** A coluna entra fechada (16/09), e estes testes navegam por ela: abre já. */
function renderShelf() {
  monta();
  fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
  return within(screen.getByRole("complementary", { name: "Modos dos métodos" }));
}

const colunaDoModo = (nome: string) => within(screen.getByRole("complementary", { name: nome }));
const trilha = () => screen.getByRole("navigation", { name: "breadcrumb" });

describe("MethodShelf — o modo abre ao lado, como o agente", () => {
  it("os métodos do modo vão para a coluna ao lado, e a dos modos não se expande", async () => {
    const user = userEvent.setup();
    const modos = renderShelf();
    expect(screen.queryByRole("complementary", { name: "Abertura" })).not.toBeInTheDocument();

    await user.click(modos.getByText("Abertura"));

    expect(colunaDoModo("Abertura").getByText("abstraction-laddering")).toBeInTheDocument();
    expect(modos.queryByText("abstraction-laddering")).not.toBeInTheDocument();
    expect(modos.getByText("Investigação")).toBeInTheDocument();
    expect(trilha()).toHaveTextContent(/métodos\/Abertura$/);
  });

  it("o método abre o detalhe, e clicar no modo aberto devolve a pilha dele", async () => {
    const user = userEvent.setup();
    const modos = renderShelf();
    await user.click(modos.getByText("Abertura"));

    await user.click(colunaDoModo("Abertura").getByText("abstraction-laddering"));
    expect(trilha()).toHaveTextContent(/métodos\/Abertura\/abstraction-laddering$/);

    // Clicar de novo no modo não o fecha (era o acordeão): volta à pilha.
    await user.click(modos.getByText("Abertura"));
    expect(trilha()).toHaveTextContent(/métodos\/Abertura$/);
    expect(colunaDoModo("Abertura").getByText("abstraction-laddering")).toBeInTheDocument();
  });

  it("a trilha volta à grade de modos, e a coluna ao lado sai junto", async () => {
    const user = userEvent.setup();
    const modos = renderShelf();
    await user.click(modos.getByText("Abertura"));

    await user.click(within(trilha()).getByRole("button", { name: /métodos$/ }));

    expect(screen.queryByRole("complementary", { name: "Abertura" })).not.toBeInTheDocument();
    expect(trilha()).toHaveTextContent(/^2 métodos$/);
  });
});

/* O "Editar em Métodos" do repertório do agente chega aqui como um PEDIDO: a
   estante abre o card sozinha, e no código, que é onde se escreve (18/09).
   Sem isso o botão largaria a pessoa na estante para reencontrar o card. */
describe("MethodShelf — pedido de abrir vindo de fora", () => {
  it("abre o card pedido, já no código, e devolve o pedido", () => {
    const consumido = vi.fn();
    monta({ metodoPedido: "abstraction-laddering", onMetodoPedidoConsumido: consumido });

    expect(screen.getByText("abstraction-laddering.md")).toBeInTheDocument();
    expect(consumido).toHaveBeenCalledTimes(1);
  });

  it("sem pedido, a estante abre sem card aberto", () => {
    monta();
    expect(screen.queryByText("abstraction-laddering.md")).not.toBeInTheDocument();
  });
});

describe("MethodShelf — a lista vem da rota", () => {
  it("carregando diz que está carregando — não mostra estante vazia", () => {
    acervo.loading = true;
    monta({}, []);
    expect(screen.getAllByText("Carregando os métodos…").length).toBeGreaterThan(0);
    expect(screen.queryByText("Criar método")).not.toBeInTheDocument();
  });

  it("erro de rede é NOMEADO — nunca uma estante vazia em silêncio", () => {
    acervo.error = "500 Internal Server Error";
    monta({}, []);
    expect(screen.getAllByText(/Não foi possível carregar os métodos: 500/).length)
      .toBeGreaterThan(0);
  });
});

describe("MethodShelf — Criar método grava pela rota", () => {
  it("quem não cura não vê o card de criar", () => {
    monta();
    expect(screen.queryByRole("button", { name: "Criar método" })).not.toBeInTheDocument();
  });

  it("cria pelo acervo com slug derivado, e abre o método criado", async () => {
    const user = userEvent.setup();
    monta({ canCreate: true });

    await user.click(screen.getByRole("button", { name: "Criar método" }));
    const dialogo = within(screen.getByRole("dialog"));
    await user.type(dialogo.getByLabelText("Nome do método"), "Mapa de tensões");
    await user.type(dialogo.getByLabelText("Descrição"), "Cruza as forças.");
    await user.click(dialogo.getByRole("button", { name: "Criar método" }));

    expect(acervo.criarMetodo).toHaveBeenCalledWith({
      slug: "mapa-de-tensoes",
      name: "Mapa de tensões",
      kind: "technique",
      modes: [],
      description: "Cruza as forças.",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("recusado pela rota, o diálogo fica aberto com o que se escreveu", async () => {
    acervo.criarMetodo.mockResolvedValue(undefined);
    const user = userEvent.setup();
    monta({ canCreate: true });

    await user.click(screen.getByRole("button", { name: "Criar método" }));
    const dialogo = within(screen.getByRole("dialog"));
    await user.type(dialogo.getByLabelText("Nome do método"), "Mapa de tensões");
    await user.click(dialogo.getByRole("button", { name: "Criar método" }));

    expect(acervo.criarMetodo).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(dialogo.getByLabelText("Nome do método")).toHaveValue("Mapa de tensões");
  });

  it("sem descrição, manda `null` — e não uma string vazia", async () => {
    const user = userEvent.setup();
    monta({ canCreate: true });

    await user.click(screen.getByRole("button", { name: "Criar método" }));
    const dialogo = within(screen.getByRole("dialog"));
    await user.type(dialogo.getByLabelText("Nome do método"), "Outro");
    await user.click(dialogo.getByRole("button", { name: "Criar método" }));

    expect(acervo.criarMetodo).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "outro", description: null }),
    );
  });

  it("enquanto grava, o botão trava contra o duplo clique", async () => {
    acervo.salvando = true;
    const user = userEvent.setup();
    monta({ canCreate: true });

    await user.click(screen.getByRole("button", { name: "Criar método" }));
    const dialogo = within(screen.getByRole("dialog"));
    await user.type(dialogo.getByLabelText("Nome do método"), "Outro");
    expect(dialogo.getByRole("button", { name: "Criar método" })).toBeDisabled();
  });
});

describe("MethodShelf — Criar método com a estante vazia", () => {
  it("vazia, quem cura vê o estado vazio com o botão, e ele abre o diálogo", async () => {
    const user = userEvent.setup();
    monta({ canCreate: true }, []);

    expect(screen.getByText("Nenhum método na biblioteca ainda")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Criar método" }));

    expect(within(screen.getByRole("dialog")).getByLabelText("Nome do método")).toBeInTheDocument();
  });

  it("vazia, quem não cura vê o estado vazio SEM botão", () => {
    monta({}, []);

    expect(screen.getByText("Nenhum método na biblioteca ainda")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Criar método" })).not.toBeInTheDocument();
  });

  it("publica o gatilho do cabeçalho, que abre o mesmo diálogo", async () => {
    const gatilho = { current: null as (() => void) | null };
    monta({ canCreate: true, createTriggerRef: gatilho }, []);

    expect(gatilho.current).toBeTypeOf("function");
    act(() => gatilho.current?.());

    expect(await screen.findByRole("dialog")).toBeInTheDocument();
  });

  it("sem permissão, o gatilho não é publicado", () => {
    const gatilho = { current: null as (() => void) | null };
    monta({ createTriggerRef: gatilho }, []);

    expect(gatilho.current).toBeNull();
  });
});

/* Até 22/10 o Salvar da ficha só gravava na loja; agora vai pelo acervo à rota. */
describe("MethodShelf — Salvar a ficha grava pelo acervo", () => {
  async function abreFicha() {
    const user = userEvent.setup();
    const modos = renderShelf();
    await user.click(modos.getByText("Abertura"));
    await user.click(colunaDoModo("Abertura").getByText("abstraction-laddering"));
    return user;
  }

  it("Salvar manda o método editado ao acervo", async () => {
    const user = await abreFicha();
    const descricao = screen.getByLabelText("Descrição");
    await user.clear(descricao);
    await user.type(descricao, "Sobe e desce a escada de abstração.");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() =>
      expect(acervo.salvarMetodo).toHaveBeenCalledWith(
        expect.objectContaining({
          slug: "abstraction-laddering",
          description: "Sobe e desce a escada de abstração.",
        }),
      ),
    );
  });
});

describe("MethodShelf — Apagar (arquiva, avisando quem usa)", () => {
  /** Abre Abertura e o ⋮ de `abstraction-laddering` na coluna ao lado. */
  async function abreMenu(props: Partial<Parameters<typeof MethodShelf>[0]> = {}) {
    const user = userEvent.setup();
    monta(props);
    fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
    const modos = within(screen.getByRole("complementary", { name: "Modos dos métodos" }));
    await user.click(modos.getByText("Abertura"));
    await user.click(colunaDoModo("Abertura").getAllByRole("button", { name: "Mais opções" })[0]);
    return user;
  }

  it("livre: consulta o uso, confirma e arquiva", async () => {
    const user = await abreMenu({ canCreate: true });
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));

    const dialogo = within(await screen.findByRole("dialog"));
    expect(acervo.consultarUso).toHaveBeenCalledWith("abstraction-laddering");
    expect(dialogo.getByText(/fica arquivado/)).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Apagar" }));

    await waitFor(() => expect(acervo.apagarMetodo).toHaveBeenCalledWith("abstraction-laddering"));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("em uso: nomeia quem usa e não deixa apagar", async () => {
    acervo.consultarUso.mockResolvedValue([
      { tipo: "expert", slug: "facilitador", name: "Facilitador" },
      { tipo: "squad", slug: "comite", name: "Comitê de crédito" },
    ]);
    const user = await abreMenu({ canCreate: true });
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));

    const dialogo = within(await screen.findByRole("dialog"));
    expect(await dialogo.findByText("Facilitador")).toBeInTheDocument();
    expect(dialogo.getByText("Comitê de crédito")).toBeInTheDocument();
    expect(dialogo.queryByRole("button", { name: "Apagar" })).not.toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Entendi" }));
    expect(acervo.apagarMetodo).not.toHaveBeenCalled();
  });

  it("o servidor recusa por um vínculo novo: o diálogo passa a nomeá-lo", async () => {
    acervo.apagarMetodo.mockResolvedValue([
      { tipo: "expert", slug: "analista", name: "Analista" },
    ]);
    const user = await abreMenu({ canCreate: true });
    await user.click(screen.getByRole("menuitem", { name: "Apagar" }));
    const dialogo = within(await screen.findByRole("dialog"));
    await user.click(await dialogo.findByRole("button", { name: "Apagar" }));

    expect(await dialogo.findByText("Analista")).toBeInTheDocument();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("quem não cura não vê o Apagar", async () => {
    await abreMenu();
    expect(screen.queryByRole("menuitem", { name: "Apagar" })).not.toBeInTheDocument();
  });

  it("Baixar baixa o card — leitura, então vale para quem não cura", async () => {
    const user = await abreMenu();
    await user.click(screen.getByRole("menuitem", { name: "Baixar" }));

    expect(acervo.baixarMetodo).toHaveBeenCalledWith("abstraction-laddering");
  });
});
