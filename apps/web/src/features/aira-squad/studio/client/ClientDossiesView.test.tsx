/**
 * A seção Dossiês da aba do cliente (spec 2026-10-20 §5.3): a coluna separa os
 * documentos do cliente (De Autocompara) dos dossiês do acervo que os squads dele leem
 * (Do acervo); o documento do acervo aberto mostra o texto do acervo, só leitura, e o
 * complemento que o cliente escreve para ele.
 *
 * Os hooks da camada são dublês: o que se mede é a composição da tela.
 */

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { lembrarColuna } from "../../components/Moldura";
import { esquecerCopiasDeDocumento } from "../lib/documentos-do-cliente";
import type {
  ClientLayer,
  ClientLayerDoc,
  DetalheDoAcervo,
  DocumentoDoAcervo,
} from "../../lib/use-client-layer";
import { ClientDossiesView } from "./ClientDossiesView";

/* A tela inteira, como no motor antigo: estes testes descrevem a versão completa. O que a
   v4 de hoje mostra (recursos desligados) está no bloco "na v4 de hoje". */
const recursos = vi.hoisted(() => ({
  dossiesDoCliente: true,
  personalizarAcervo: true,
  buscaNaWeb: true,
  comportamentos: true,
}));
vi.mock("./recursos-da-camada", () => ({ RECURSOS_DA_CAMADA: recursos }));
const ligarTudo = (ligado: boolean) => {
  recursos.dossiesDoCliente = ligado;
  recursos.personalizarAcervo = ligado;
  recursos.buscaNaWeb = ligado;
  recursos.comportamentos = ligado;
};

const doc = (id: string, nome: string, dossie: string | null = "ds-op"): ClientLayerDoc => ({
  id,
  kind: "documento",
  nome,
  descricao: "",
  corpoMd: `# ${nome}`,
  origem: "texto",
  fonte: null,
  dossie,
  atualizadoEm: "2026-10-20T00:00:00Z",
});

/* Os dossiês do cliente (spec 2026-10-20 §10.1): a pasta que agrupa os documentos dele. */
const OPERACAO = { id: "ds-op", nome: "Operação de emissão", atualizadoEm: "2026-10-20T00:00:00Z" };
const MERCADO = { id: "ds-mer", nome: "Pesquisa de mercado", atualizadoEm: "2026-10-20T00:00:00Z" };
let dossies = [OPERACAO, MERCADO];
let documentos = [doc("d1", "Glossário da cotação"), doc("d2", "Indicadores de emissão")];
const criarDossie = vi.fn(async (nome: string) => ({ id: "ds-novo", nome, atualizadoEm: "" }));
const renomearDossie = vi.fn(async () => true);
const apagarDossie = vi.fn(async () => true);
const criarDocumento = vi.fn(async () => doc("novo", "Novo documento"));

/* O estado de cada dublê, trocado por teste: carregando, com erro, lista recarregada. */
let camadaCarregando = false;
const camadaFake = (): ClientLayer => ({
  data: { diretrizes: null, documentos, dossies },
  loading: camadaCarregando,
  error: null,
  agentOnly: false,
  salvarDiretrizes: vi.fn(async () => true),
  /* Volta um documento que a lista ainda não traz: o que a API faz antes do refetch. */
  criarDocumento,
  capturarLink: vi.fn(async () => null),
  editarDocumento: vi.fn(async () => true),
  atualizarLink: vi.fn(async () => true),
  apagarDocumento: vi.fn(async () => true),
  criarDossie,
  renomearDossie,
  apagarDossie,
});

const SUBSCRICAO = { slug: "especialista-em-subscricao-auto", nome: "Especialista em subscrição" };
const ACERVO: DocumentoDoAcervo[] = [
  {
    ref: "bonus-e-vigencia-auto/central-de-bonus-e-ci.md",
    dossie: "bonus-e-vigencia-auto",
    arquivo: "central-de-bonus-e-ci.md",
    purpose: "A central de bônus",
    leitores: [SUBSCRICAO],
    complemento: true,
  },
  {
    ref: "bonus-e-vigencia-auto/regra-da-classe.md",
    dossie: "bonus-e-vigencia-auto",
    arquivo: "regra-da-classe.md",
    purpose: "A regra da classe",
    leitores: [SUBSCRICAO],
    complemento: false,
  },
  { ref: "saiu/velho.md", dossie: "saiu", arquivo: "velho.md", purpose: "", leitores: [], complemento: true },
  {
    ref: "setor-financeiro/comportamento-pme.md",
    dossie: "setor-financeiro",
    arquivo: "comportamento-pme.md",
    purpose: "PME",
    leitores: [{ slug: "pesquisador-de-design", nome: "Pesquisador de Design" }],
    complemento: false,
  },
];

const complemento = (ref: string, corpoMd: string): ClientLayerDoc => ({
  ...doc(`c-${ref}`, ref),
  kind: "complemento",
  complementa: ref,
  corpoMd,
});

const DETALHES: Record<string, DetalheDoAcervo> = {
  "bonus-e-vigencia-auto/central-de-bonus-e-ci.md": {
    ref: "bonus-e-vigencia-auto/central-de-bonus-e-ci.md",
    dossie: "bonus-e-vigencia-auto",
    arquivo: "central-de-bonus-e-ci.md",
    markdown: "# Central de bônus\n\nO texto do acervo.",
    complemento: complemento("bonus-e-vigencia-auto/central-de-bonus-e-ci.md", "Em Autocompara, 62%."),
    blocoDoAgente: "\n\n---\nComplemento do cliente desta sessão para esta slice (...):\nEm Autocompara, 62%.",
  },
  "bonus-e-vigencia-auto/regra-da-classe.md": {
    ref: "bonus-e-vigencia-auto/regra-da-classe.md",
    dossie: "bonus-e-vigencia-auto",
    arquivo: "regra-da-classe.md",
    markdown: "# Regra da classe",
    complemento: null,
    blocoDoAgente: "",
  },
  "saiu/velho.md": {
    ref: "saiu/velho.md",
    dossie: "saiu",
    arquivo: "velho.md",
    markdown: null,
    complemento: complemento("saiu/velho.md", "Órfão."),
    blocoDoAgente: "Órfão.",
  },
};

const salvar = vi.fn();
const apagar = vi.fn();
const recarregarAcervo = vi.fn();
let acervo: { data: DocumentoDoAcervo[] | null; loading: boolean; error: string | null } = {
  data: ACERVO,
  loading: false,
  error: null,
};
let erroDoDetalhe: string | null = null;
vi.mock("../../lib/use-client-layer", () => ({
  useClientLayer: () => camadaFake(),
  useClientLayerResumo: () => ({
    data: {
      diretrizes: false,
      documentos: 2,
      squads: [{ slug: "s1", nome: "Diagnóstico & Ideação", diretrizes: false, documentos: 0 }],
      agentes: [
        { slug: "cfo", nome: "Diretor Financeiro", papel: "", squads: ["s1"], diretrizes: false },
        { slug: "design", nome: "Pesquisador de Design", papel: "", squads: ["s1"], diretrizes: false },
      ],
    },
    loading: false,
    recarregar: vi.fn(),
  }),
  useClientLayerPreview: () => ({ system: "", catalogo: [] }),
  useClientLayerAcervo: () => ({ ...acervo, recarregar: recarregarAcervo }),
  useDocumentoDoAcervo: (_t: string, ref: string | null, onGravou?: () => void) => ({
    data: ref && !erroDoDetalhe ? (DETALHES[ref] ?? null) : null,
    loading: false,
    error: erroDoDetalhe,
    salvarComplemento: async (corpo: string) => {
      salvar(ref, corpo);
      onGravou?.();
      return true;
    },
    apagarComplemento: async () => {
      apagar(ref);
      onGravou?.();
      return true;
    },
  }),
}));
/* O Voltar ao original da cópia do documento confirma: aqui, sempre sim. */
vi.mock("@/hooks/use-confirm", () => ({ useConfirm: () => async () => true }));
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({
    tenants: [
      { id: "t-auto", name: "Autocompara" },
      { id: "t-itau", name: "Itaú" },
    ],
  }),
}));

/* Uma seção e uma lista só desde 23/10: os dossiês do cliente e, depois, os do acervo que
   os squads dele leem, na mesma coluna e na mesma grade, as duas com o nome do cliente.
   `grupo` só diz, para quem lê o teste, de qual dos dois ele trata. */
const coluna = () => within(screen.getByRole("complementary", { name: /^Dossiês de / }));
const grade = () => within(screen.getByRole("region", { name: /^Dossiês de / }));
function secao(_grupo: "cliente" | "acervo", tenantId = "t-auto") {
  return <ClientDossiesView tenantId={tenantId} />;
}
const segundoNivel = (nome: string) => within(screen.getByRole("complementary", { name: nome }));
const trilha = () => screen.getByRole("navigation", { name: "breadcrumb" }).textContent;
/* A seção entra na grade de cards (20/10): o dossiê abre pelo clique. */
async function abrirDossie(user: ReturnType<typeof userEvent.setup>, nome: RegExp) {
  await user.click(coluna().getByRole("button", { name: nome }));
}

beforeEach(() => {
  /* A seção entra com a coluna fechada, como as outras abas (21/10); os testes a abrem
     como a pessoa que já mexeu no chevron. */
  lembrarColuna(true);
  esquecerCopiasDeDocumento();
  salvar.mockClear();
  apagar.mockClear();
  recarregarAcervo.mockClear();
  acervo = { data: ACERVO, loading: false, error: null };
  erroDoDetalhe = null;
  camadaCarregando = false;
  dossies = [OPERACAO, MERCADO];
  documentos = [doc("d1", "Glossário da cotação"), doc("d2", "Indicadores de emissão")];
  criarDossie.mockClear();
  renomearDossie.mockClear();
  apagarDossie.mockClear();
  criarDocumento.mockClear();
});

/* Quem lê cada documento, num botão discreto no cabeçalho: o número em repouso, e o clique
   abre o cartão com os agentes (20/10). O documento do cliente chega a todo agente dos
   squads dele; o do acervo, a quem o declara no card. */
describe("ClientDossiesView, os agentes de cada documento", () => {
  it("o documento do cliente mostra os agentes dos squads dele", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await abrirDossie(user, /Operação de emissão/);
    const botao = await screen.findByRole("button", { name: "Agentes que leem este documento" });
    expect(botao).toHaveTextContent("2");
    await user.click(botao);
    expect(await screen.findByText("2 agentes usam")).toBeInTheDocument();
    expect(screen.getByText("Diretor Financeiro")).toBeInTheDocument();
    expect(screen.getByText("Pesquisador de Design")).toBeInTheDocument();
  });

  it("o documento do acervo mostra quem o declara no card", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    const botao = await screen.findByRole("button", { name: "Agentes que leem este documento" });
    expect(botao).toHaveTextContent("1");
    await user.click(botao);
    expect(await screen.findByText("1 agente usa")).toBeInTheDocument();
    expect(screen.getAllByText("Especialista em subscrição").length).toBeGreaterThan(0);
  });
});

/* A revisão final (20/10): a seção não pode afirmar vazio enquanto carrega nem quando a
   leitura falhou, nem deixar a tela num beco depois de excluir o órfão. */
describe("ClientDossiesView — carregando, erro e beco sem saída", () => {
  it("carregando, o dossiê não diz que não há nenhum, e a coluna não conta zero", () => {
    camadaCarregando = true;
    render(secao("cliente"));
    expect(screen.queryByText(/Nenhum documento/)).not.toBeInTheDocument();
    expect(coluna().getByRole("button", { name: /Operação de emissão/ }).parentElement).not.toHaveTextContent(/\d/);
  });

  it("carregando o acervo, a grade espera as duas listas", () => {
    acervo = { data: null, loading: true, error: null };
    render(secao("acervo"));
    expect(grade().getByText("Carregando…")).toBeInTheDocument();
    expect(grade().queryByRole("button", { name: "Operação de emissão" })).not.toBeInTheDocument();
  });

  it("o acervo que não carregou diz que falhou, e a grade mostra os dossiês do cliente", () => {
    acervo = { data: null, loading: false, error: "500" };
    render(secao("acervo"));
    expect(coluna().getByText("Não foi possível carregar os dossiês dos squads. Recarregue a página.")).toBeInTheDocument();
    expect(grade().getByRole("button", { name: "Operação de emissão" })).toBeInTheDocument();
  });

  it("o documento do acervo que não carregou diz que falhou, em vez de carregar para sempre", async () => {
    const user = userEvent.setup();
    erroDoDetalhe = "500";
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    expect(screen.getByText("Não foi possível carregar o documento. Recarregue a página.")).toBeInTheDocument();
    expect(screen.queryByText("Carregando documento…")).not.toBeInTheDocument();
  });

  it("excluído o órfão, o dossiê some da lista e a seção volta à grade", async () => {
    const user = userEvent.setup();
    const { rerender } = render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /saiu/ }));
    acervo = { data: ACERVO.filter((d) => d.dossie !== "saiu"), loading: false, error: null };
    rerender(secao("acervo"));
    expect(trilha()).toBe("4 dossiês");
    expect(grade().getByRole("button", { name: "bonus-e-vigencia-auto" })).toBeInTheDocument();
  });

  it("um documento recém-criado, antes de a lista voltar, não abre o editor de Diretrizes em Dossiês", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await abrirDossie(user, /Operação de emissão/);
    camadaCarregando = true;
    await user.click(segundoNivel("Operação de emissão").getByRole("button", { name: "Adicionar documento" }));
    await user.click(screen.getByRole("menuitem", { name: "Texto" }));
    expect(screen.queryByRole("textbox", { name: "Diretrizes" })).not.toBeInTheDocument();
  });
});

describe("ClientDossiesView", () => {
  it("a coluna conta os documentos de cada dossiê do cliente, e um dossiê abre os documentos dele", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    const c = coluna();
    /* A contagem (`meta`) é irmã do botão na linha, não filha. */
    expect(c.getByRole("button", { name: /Operação de emissão/ }).parentElement).toHaveTextContent("2");
    expect(c.getByRole("button", { name: /Pesquisa de mercado/ }).parentElement).toHaveTextContent("0");

    await abrirDossie(user, /Operação de emissão/);
    expect(segundoNivel("Operação de emissão").getByRole("button", { name: "Adicionar documento" })).toBeInTheDocument();
    expect(trilha()).toBe("5 dossiês/Operação de emissão/Glossário da cotação");
    expect(screen.getByLabelText("Conteúdo")).toHaveValue("# Glossário da cotação");
  });

  it("a coluna é uma lista só: os dossiês do cliente e, depois, os do acervo, que contam os complementos", () => {
    render(secao("acervo"));
    const c = coluna();
    const nomes = c.getAllByRole("button", { name: /Operação de emissão|bonus-e-vigencia-auto/ });
    expect(nomes.map((b) => b.textContent)).toEqual([expect.stringMatching(/Operação/), expect.stringMatching(/bonus/)]);
    expect(c.queryByText("Do acervo")).not.toBeInTheDocument();
    expect(c.getByRole("button", { name: /bonus-e-vigencia-auto/ }).parentElement).toHaveTextContent("1");
    expect(c.getByRole("button", { name: /setor-financeiro/ }).parentElement).not.toHaveTextContent(/\d/);
  });

  it("um dossiê do acervo lista os documentos que os agentes leem e abre o primeiro, com o texto e o complemento", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));

    const nivel = segundoNivel("bonus-e-vigencia-auto");
    expect(nivel.getByRole("button", { name: /central-de-bonus-e-ci/ })).toHaveAttribute("aria-current", "true");
    expect(nivel.getByRole("button", { name: /central-de-bonus-e-ci/ }).parentElement).toHaveTextContent("1");
    expect(nivel.getByRole("button", { name: /regra-da-classe/ })).toBeInTheDocument();
    expect(trilha()).toBe("5 dossiês/bonus-e-vigencia-auto/central-de-bonus-e-ci");

    expect(
      screen.getByText(
        "Chega ao agente Especialista em subscrição junto com este documento, nos squads de Autocompara. Em conflito com o texto do acervo, o complemento vale.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/igual para todo cliente/)).not.toBeInTheDocument();
    expect(screen.getByLabelText("Complemento de Autocompara")).toHaveValue("Em Autocompara, 62%.");
    // Sem contador: o limite só aparece quando o texto passa dele.
    expect(screen.queryByText(/caracteres/)).not.toBeInTheDocument();
    expect(screen.getByText("Como o agente vê")).toBeInTheDocument();
  });

  /* O documento do acervo se edita como cópia do cliente (23/10), só na tela: o
     complemento e o motor não mudam. */
  it("editar o texto do acervo cria a cópia do cliente, e Voltar ao original a desfaz", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    const bloco = () => within(screen.getByText("central-de-bonus-e-ci.md").closest<HTMLElement>("[data-slot=code-block]")!);
    expect(screen.queryByText("Personalizado para Autocompara")).not.toBeInTheDocument();

    await user.click(bloco().getByRole("button", { name: "Editar" }));
    const campo = bloco().getByRole("textbox");
    await user.clear(campo);
    await user.type(campo, "# Central de bônus do Autocompara");
    await user.click(bloco().getByRole("button", { name: "Salvar" }));

    expect(screen.getByText("Personalizado para Autocompara")).toBeInTheDocument();
    expect(bloco().getByText(/Central de bônus do Autocompara/)).toBeInTheDocument();
    expect(salvar).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "Voltar ao original" }));
    expect(screen.queryByText("Personalizado para Autocompara")).not.toBeInTheDocument();
    expect(bloco().getByText(/O texto do acervo/)).toBeInTheDocument();
  });

  it("salvar grava o complemento e recarrega a contagem da coluna", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    await user.click(segundoNivel("bonus-e-vigencia-auto").getByRole("button", { name: /regra-da-classe/ }));
    const campo = screen.getByLabelText("Complemento de Autocompara");
    expect(campo).toHaveValue("");
    expect(screen.getByRole("button", { name: "Salvar" })).toBeDisabled();
    await user.type(campo, "Em Autocompara, a classe vai até 10.");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(salvar).toHaveBeenCalledWith("bonus-e-vigencia-auto/regra-da-classe.md", "Em Autocompara, a classe vai até 10.");
    expect(recarregarAcervo).toHaveBeenCalled();
    expect(screen.queryByRole("button", { name: "Excluir complemento" })).not.toBeInTheDocument();
  });

  it("excluir o complemento pede confirmação", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    await user.click(screen.getByRole("button", { name: "Excluir complemento" }));
    const dialogo = within(screen.getByRole("dialog", { name: "Excluir este complemento?" }));
    expect(dialogo.getByText("Os agentes passam a receber só o texto do acervo nas próximas sessões.")).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Excluir" }));
    expect(apagar).toHaveBeenCalledWith("bonus-e-vigencia-auto/central-de-bonus-e-ci.md");
  });

  it("o complemento de um documento que saiu do acervo diz que não chega a ninguém", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /saiu/ }));
    expect(screen.getByText("Este documento saiu do acervo. O complemento não chega a ninguém.")).toBeInTheDocument();
    expect(
      screen.getByText("Nenhum agente dos squads de Autocompara abre este documento: o complemento não chega a ninguém."),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Complemento de Autocompara")).toHaveValue("Órfão.");
    expect(screen.getByRole("button", { name: "Excluir complemento" })).toBeInTheDocument();
  });

  it("trocar de cliente volta à grade dele", async () => {
    const user = userEvent.setup();
    const { rerender } = render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    rerender(secao("acervo", "t-itau"));
    expect(trilha()).toBe("5 dossiês");
    expect(screen.queryByLabelText("Complemento de Itaú")).not.toBeInTheDocument();
  });
});

/* O ⋮ de uma linha da coluna: o botão "Mais opções" que mora na mesma linha do nome. */
async function abrirMenuDaLinha(user: ReturnType<typeof userEvent.setup>, nome: RegExp) {
  const linha = coluna().getByRole("button", { name: nome }).parentElement!;
  await user.click(within(linha).getByRole("button", { name: "Mais opções" }));
}

describe("ClientDossiesView, os dossiês do cliente", () => {
  it("Criar dossiê pede o nome, cria e abre o dossiê novo", async () => {
    const user = userEvent.setup();
    const { rerender } = render(secao("cliente"));
    await user.click(coluna().getByRole("button", { name: "Criar dossiê" }));
    const dialogo = within(screen.getByRole("dialog", { name: "Criar dossiê" }));
    const criar = dialogo.getByRole("button", { name: "Criar dossiê" });
    expect(criar).toBeDisabled();
    await user.type(dialogo.getByLabelText("Nome"), "Atas do comitê");
    await user.click(criar);
    expect(criarDossie).toHaveBeenCalledWith("Atas do comitê");
    dossies = [...dossies, { id: "ds-novo", nome: "Atas do comitê", atualizadoEm: "" }];
    rerender(secao("cliente"));
    expect(trilha()).toBe("6 dossiês/Atas do comitê");
    expect(screen.getByText("Nenhum documento neste dossiê. Adicione um pela coluna.")).toBeInTheDocument();
  });

  it("o documento novo nasce no dossiê aberto", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await user.click(coluna().getByRole("button", { name: /Pesquisa de mercado/ }));
    await user.click(segundoNivel("Pesquisa de mercado").getByRole("button", { name: "Adicionar documento" }));
    await user.click(screen.getByRole("menuitem", { name: "Texto" }));
    expect(criarDocumento).toHaveBeenCalledWith(expect.objectContaining({ dossie: "ds-mer" }));
  });

  it("cada dossiê lista só os documentos dele", async () => {
    const user = userEvent.setup();
    documentos = [doc("d1", "Glossário da cotação"), doc("d3", "Share por região", "ds-mer")];
    render(secao("cliente"));
    await abrirDossie(user, /Operação de emissão/);
    expect(segundoNivel("Operação de emissão").queryByText("Share por região")).not.toBeInTheDocument();
    await user.click(coluna().getByRole("button", { name: /Pesquisa de mercado/ }));
    expect(segundoNivel("Pesquisa de mercado").getByText("Share por região")).toBeInTheDocument();
    expect(trilha()).toBe("5 dossiês/Pesquisa de mercado/Share por região");
  });

  it("Renomear, no ⋮ do dossiê, grava o nome novo", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await abrirMenuDaLinha(user, /Pesquisa de mercado/);
    await user.click(screen.getByRole("menuitem", { name: "Renomear" }));
    const dialogo = within(screen.getByRole("dialog", { name: "Renomear dossiê" }));
    const campo = dialogo.getByLabelText("Nome");
    expect(campo).toHaveValue("Pesquisa de mercado");
    await user.clear(campo);
    await user.type(campo, "Mercado de seguros");
    await user.click(dialogo.getByRole("button", { name: "Salvar" }));
    expect(renomearDossie).toHaveBeenCalledWith("ds-mer", "Mercado de seguros");
  });

  it("Excluir, no ⋮ do dossiê, confirma dizendo quantos documentos saem junto", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await abrirMenuDaLinha(user, /Operação de emissão/);
    await user.click(screen.getByRole("menuitem", { name: "Excluir" }));
    const dialogo = within(screen.getByRole("dialog", { name: "Excluir este dossiê?" }));
    expect(
      dialogo.getByText("“Operação de emissão” e os 2 documentos dele saem, e os agentes deixam de lê-los nas próximas sessões."),
    ).toBeInTheDocument();
    await user.click(dialogo.getByRole("button", { name: "Excluir dossiê" }));
    expect(apagarDossie).toHaveBeenCalledWith("ds-op");
  });

  it("documento de antes dos dossiês fica em Sem dossiê, que só aparece quando há algum", async () => {
    const user = userEvent.setup();
    const { unmount } = render(secao("cliente"));
    expect(coluna().queryByRole("button", { name: /Sem dossiê/ })).not.toBeInTheDocument();
    unmount();
    documentos = [doc("d1", "Glossário da cotação"), doc("d9", "Briefing antigo", null)];
    render(secao("cliente"));
    await user.click(coluna().getByRole("button", { name: /Sem dossiê/ }));
    expect(segundoNivel("Sem dossiê").getByText("Briefing antigo")).toBeInTheDocument();
  });

  it("sem dossiê nenhum, a coluna e a grade oferecem criar", () => {
    dossies = [];
    documentos = [];
    render(secao("cliente"));
    expect(coluna().getByRole("button", { name: "Criar dossiê" })).toBeInTheDocument();
    expect(grade().getByRole("button", { name: "Criar dossiê" })).toBeInTheDocument();
  });
});

/* A entrada da seção é a grade de cards, como em Dossiês da biblioteca (20/10): os
   dossiês do cliente, com o card de criar, e abaixo os do acervo que os squads dele leem
   (um bloco cada, na mesma seção desde 23/10). */
describe("ClientDossiesView, a grade de entrada", () => {
  it("a seção abre na grade, com o card de criar e os dossiês do cliente", () => {
    render(secao("cliente"));
    expect(trilha()).toBe("5 dossiês");
    expect(screen.queryByLabelText("Conteúdo")).not.toBeInTheDocument();
    expect(screen.queryByRole("complementary", { name: "Operação de emissão" })).not.toBeInTheDocument();
    const g = grade();
    expect(g.getByRole("button", { name: "Criar dossiê" })).toBeInTheDocument();
    expect(g.getByRole("button", { name: "Operação de emissão" })).toHaveTextContent(
      "Glossário da cotação · Indicadores de emissão",
    );
    expect(g.getByRole("button", { name: "Pesquisa de mercado" })).toHaveTextContent("Dossiê vazio");
  });

  it("os dossiês do acervo entram na mesma grade, sem bloco à parte", () => {
    render(secao("acervo"));
    expect(trilha()).toBe("5 dossiês");
    const g = grade();
    expect(g.queryByText("Do acervo")).not.toBeInTheDocument();
    expect(g.queryByText(/Igual para todo cliente/)).not.toBeInTheDocument();
    expect(g.getByRole("button", { name: "bonus-e-vigencia-auto" })).toHaveTextContent(
      "central-de-bonus-e-ci · regra-da-classe",
    );
    expect(g.getByRole("button", { name: "Operação de emissão" })).toBeInTheDocument();
  });

  it("o card abre o dossiê, e o primeiro passo da trilha volta à grade", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await user.click(grade().getByRole("button", { name: "Operação de emissão" }));
    expect(trilha()).toBe("5 dossiês/Operação de emissão/Glossário da cotação");
    await user.click(screen.getByRole("button", { name: "5 dossiês" }));
    expect(trilha()).toBe("5 dossiês");
  });

  it("o card do acervo abre o dossiê no primeiro documento", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(grade().getByRole("button", { name: "bonus-e-vigencia-auto" }));
    expect(trilha()).toBe("5 dossiês/bonus-e-vigencia-auto/central-de-bonus-e-ci");
  });

  it("o card de criar da grade abre o mesmo diálogo da coluna", async () => {
    const user = userEvent.setup();
    render(secao("cliente"));
    await user.click(grade().getByRole("button", { name: "Criar dossiê" }));
    expect(screen.getByRole("dialog", { name: "Criar dossiê" })).toBeInTheDocument();
  });
});

/* A v4 de 01/11 não guarda pastas do cliente nem complemento ou cópia de documento do
   acervo (`recursos-da-camada.ts`): a seção não oferece o que o servidor recusaria. */
describe("ClientDossiesView na v4 de hoje", () => {
  beforeEach(() => {
    ligarTudo(false);
    dossies = [];
  });
  afterEach(() => ligarTudo(true));

  it("sem pastas: os documentos do cliente num card só, mesmo vazio, e nada de Criar dossiê", async () => {
    documentos = [];
    const user = userEvent.setup();
    render(secao("cliente"));
    expect(coluna().queryByRole("button", { name: "Criar dossiê" })).not.toBeInTheDocument();
    expect(grade().queryByRole("button", { name: /Criar/ })).not.toBeInTheDocument();
    await user.click(coluna().getByRole("button", { name: /Documentos de Autocompara/ }));
    expect(trilha()).toContain("Documentos de Autocompara");
    expect(screen.queryByText(/antes dos dossiês/)).not.toBeInTheDocument();
  });

  it("o documento do acervo se lê inteiro, sem complemento nem cópia", async () => {
    const user = userEvent.setup();
    render(secao("acervo"));
    await user.click(coluna().getByRole("button", { name: /bonus-e-vigencia-auto/ }));
    const bloco = within(screen.getByText("central-de-bonus-e-ci.md").closest<HTMLElement>("[data-slot=code-block]")!);
    expect(bloco.getByText(/O texto do acervo/)).toBeInTheDocument();
    expect(bloco.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Complemento de Autocompara")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Excluir complemento" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
  });
});
