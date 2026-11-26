import { describe, it, expect, vi, beforeEach } from "vitest";
import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ClientLayer, ClientLayerDoc } from "../lib/use-client-layer";
import { ClientLayerContent, ClientLayerTree, useClientLayerView } from "./ClientLayerEditor";

/* A camada vem da API (`useClientLayer`); aqui ela é um dublê, e o que se mede é a tela:
   Diretrizes primeiro, o teto, o menu de adicionar e o Atualizar do link. */
const DOC_LINK: ClientLayerDoc = {
  id: "d1",
  kind: "documento",
  nome: "Relatório Anatel",
  descricao: "Números do setor",
  corpoMd: "Market share 32%.",
  origem: "link",
  fonte: { localizador: "https://anatel.gov.br/r", tipo: "web", capturado_em: "2026-09-22T10:00:00+00:00" },
  atualizadoEm: "2026-09-22T10:00:00+00:00",
};

const layer = vi.hoisted(() => ({ atual: null as unknown as ClientLayer }));
vi.mock("../lib/use-client-layer", () => ({ useClientLayer: () => layer.atual }));

function novaCamada(): ClientLayer {
  return {
    agentOnly: false,
    error: null,
    data: {
      diretrizes: { ...DOC_LINK, id: "dir", kind: "diretrizes", nome: "Diretrizes", corpoMd: "Fale por você.", origem: "texto", fonte: null },
      documentos: [DOC_LINK],
      dossies: [],
    },
    loading: false,
    salvarDiretrizes: vi.fn(async () => true),
    criarDocumento: vi.fn(async () => null),
    capturarLink: vi.fn(async () => ({ ...DOC_LINK, id: "novo" })),
    editarDocumento: vi.fn(async () => true),
    atualizarLink: vi.fn(async () => true),
    apagarDocumento: vi.fn(async () => true),
    criarDossie: vi.fn(async () => null),
    renomearDossie: vi.fn(async () => true),
    apagarDossie: vi.fn(async () => true),
  };
}

function Tela({ squadSlug, agentSlug }: { squadSlug?: string; agentSlug?: string }) {
  const view = useClientLayerView("t-claro", "Claro", { squadSlug, agentSlug });
  return (
    <>
      <ClientLayerTree view={view} />
      <ClientLayerContent view={view} />
    </>
  );
}

beforeEach(() => {
  layer.atual = novaCamada();
});

describe("ClientLayerEditor", () => {
  it("abre nas Diretrizes, e Salvar só acende com mudança dentro do teto", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    const campo = screen.getByLabelText("Diretrizes");
    expect(campo).toHaveValue("Fale por você.");
    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(salvar).toBeDisabled();

    await user.type(campo, " Nunca cite concorrentes.");
    expect(salvar).toBeEnabled();
    await user.click(salvar);
    expect(layer.atual.salvarDiretrizes).toHaveBeenCalledWith(
      "Fale por você. Nunca cite concorrentes.",
    );
  });

  /* Sem contador na tela (20/10): o limite só aparece quando o texto passa dele. */
  it("o campo não mostra contador; acima do teto, avisa e o Salvar apaga", () => {
    render(<Tela />);
    expect(screen.queryByText(/caracteres/)).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText("Diretrizes"), { target: { value: "x".repeat(6001) } });
    expect(
      screen.getByText("O texto passa de 6.000 caracteres. Encurte para salvar."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
  });

  it("Reverter devolve o texto salvo e apaga o Salvar", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    const campo = screen.getByLabelText("Diretrizes");
    const reverter = screen.getByRole("button", { name: "Reverter" });
    expect(reverter).toBeDisabled();
    await user.type(campo, " Mais uma regra.");
    expect(reverter).toBeEnabled();
    await user.click(reverter);
    expect(campo).toHaveValue("Fale por você.");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    expect(layer.atual.salvarDiretrizes).not.toHaveBeenCalled();
  });

  it("diz de quem são as diretrizes em cada camada", () => {
    const { unmount } = render(<Tela />);
    expect(screen.getByText(/Tom de voz, regras e limites de Claro/)).toBeInTheDocument();
    unmount();
    render(<Tela squadSlug="concorrencia" />);
    expect(screen.getByText(/Só para este squad. Em conflito com as de Claro/)).toBeInTheDocument();
  });

  it("o rascunho de diretrizes de um agente não atravessa para outro agente", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Tela agentSlug="cfo" />);
    await user.type(screen.getByLabelText("Diretrizes"), " Só para o CFO.");
    expect(screen.getByLabelText("Diretrizes")).toHaveValue("Fale por você. Só para o CFO.");
    /* Mesma instância, outra camada: o editor relê o salvo em vez de carregar o rascunho. */
    rerender(<Tela agentSlug="design" />);
    expect(screen.getByLabelText("Diretrizes")).toHaveValue("Fale por você.");
  });

  it("o documento de link mostra a origem e se atualiza", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    await user.click(screen.getByText("Relatório Anatel"));
    expect(screen.getByLabelText("Para que serve")).toHaveValue("Números do setor");
    expect(screen.getByRole("link", { name: "https://anatel.gov.br/r" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Atualizar" }));
    expect(layer.atual.atualizarLink).toHaveBeenCalledWith("d1");

    await user.click(screen.getAllByText("Diretrizes")[0]);
    expect(screen.getByLabelText("Diretrizes")).toHaveValue("Fale por você.");
  });

  it("Adicionar documento › Link captura a página", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    await user.click(screen.getByRole("button", { name: "Adicionar documento" }));
    await user.click(await screen.findByRole("menuitem", { name: "Link" }));
    await user.type(screen.getByLabelText("Endereço"), "https://exemplo.com");
    await user.click(screen.getByRole("button", { name: "Capturar página" }));
    expect(layer.atual.capturarLink).toHaveBeenCalledWith("https://exemplo.com");
  });

  it("o envio de arquivo avisa de dado pessoal, não pede tudo anonimizado", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    await user.click(screen.getByRole("button", { name: "Adicionar documento" }));
    await user.click(await screen.findByRole("menuitem", { name: "Arquivo" }));
    expect(
      screen.getByText(
        "Se o arquivo tiver dado pessoal, anonimize antes de enviar: os agentes leem o texto como está. Por enquanto, .md e .txt.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/já anonimizado/)).not.toBeInTheDocument();
  });

  /* Sem busca no motor, o "Para que serve" decide a leitura; vazio, o catálogo diz só
     "Material do cliente: X" (spec 2026-10-20-anexos §3). A lista e o editor avisam. */
  it("documento sem para que serve tem o aviso na lista e no editor", async () => {
    const user = userEvent.setup();
    layer.atual.data.documentos = [DOC_LINK, { ...DOC_LINK, id: "d2", nome: "Ata da reunião", descricao: "" }];
    render(<Tela />);
    expect(screen.getAllByLabelText("Sem para que serve")).toHaveLength(1);
    await user.click(screen.getByText("Ata da reunião"));
    expect(screen.getByLabelText("Para que serve")).toHaveAccessibleDescription(
      "Sem esta frase, o agente vê só “Material do cliente: Ata da reunião”.",
    );
  });

  it("com muitos documentos, a busca filtra pelo nome e pelo para que serve", async () => {
    const user = userEvent.setup();
    layer.atual.data.documentos = [
      DOC_LINK,
      ...["Ata", "Glossário", "Política de bônus", "Tabela FIPE", "Pesquisa de NPS"].map((nome, i) => ({
        ...DOC_LINK,
        id: `n${i}`,
        nome,
        descricao: nome === "Tabela FIPE" ? "preço de referência do carro" : "",
      })),
    ];
    render(<Tela />);
    await user.type(screen.getByLabelText("Buscar documento"), "preco");
    expect(screen.getByText("Tabela FIPE")).toBeInTheDocument();
    expect(screen.queryByText("Ata")).not.toBeInTheDocument();
    await user.clear(screen.getByLabelText("Buscar documento"));
    await user.type(screen.getByLabelText("Buscar documento"), "nada disso");
    expect(screen.getByText("Nenhum documento com esse termo.")).toBeInTheDocument();
  });

  it("com poucos documentos, não há busca", () => {
    render(<Tela />);
    expect(screen.queryByLabelText("Buscar documento")).not.toBeInTheDocument();
  });

  it("o para que serve diz que o agente escolhe por ele", async () => {
    const user = userEvent.setup();
    render(<Tela />);
    await user.click(screen.getByText("Relatório Anatel"));
    expect(screen.getByLabelText("Para que serve")).toHaveAccessibleDescription(
      "O agente escolhe o que abrir por esta frase.",
    );
  });
});
