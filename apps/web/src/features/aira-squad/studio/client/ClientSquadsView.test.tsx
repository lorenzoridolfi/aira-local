import { useEffect, useRef, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router";

import { montarCopiaDoCliente } from "../lib/copia-do-cliente";
import { StudioProvider, useStudioStore } from "../lib/studio-store";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { ClientLayer, ClientLayerCamada } from "../../lib/use-client-layer";
import type { GestosDoSquad } from "../shelf/ArvoreDeSquads";
import { ClientSquadsView } from "./ClientSquadsView";

/* A grade com a célula do cliente editável, como no motor antigo: estes testes descrevem a
   versão completa. O que a v4 de hoje mostra está em "na v4 de hoje", no fim. */
const recursos = vi.hoisted(() => ({
  dossiesDoCliente: true,
  personalizarAcervo: true,
  buscaNaWeb: true,
  comportamentos: true,
}));
vi.mock("./recursos-da-camada", () => ({ RECURSOS_DA_CAMADA: recursos }));

/* A loja daqui nasce vazia: o acervo vem do motor (`agents/loaded`, `methods/loaded`,
   `dossiers/loaded`). Aqui não há rede, então a fixture entra pelas mesmas ações, e a
   tela só monta com o acervo já na loja. */
function ComAcervo({ children }: { children: ReactNode }) {
  const { state, dispatch } = useStudioStore();
  useEffect(() => {
    const corpus = loadStudioCorpus();
    dispatch({ type: "agents/loaded", agents: corpus.agents });
    dispatch({ type: "methods/loaded", methods: corpus.methods });
    dispatch({ type: "dossiers/loaded", dossiers: corpus.dossiers });
  }, [dispatch]);
  return state.agentesCarregados && state.dossiersCarregados ? <>{children}</> : null;
}

/* A seção Squads da aba do cliente (spec 2026-10-19 §10.1 e §10.2): a coluna e a grade
   com os squads ASSOCIADOS ao cliente (a loja real, pela fixture; a audiência é dublê),
   e o squad aberto na ficha para o cliente, com o processo em grade (agentes nas
   linhas, fases nas colunas) e o comportamento do agente em cada fase. */

const AUTO = "t-auto";
const audiencia = vi.hoisted(() => ({ setAudience: vi.fn(async () => true) }));
vi.mock("../../lib/use-squad-audience", () => {
  const audienceOf = (slug: string) =>
    slug === "opportunity-committee"
      ? { tenantIds: [AUTO, "t-outro"], allClients: false }
      : { tenantIds: [], allClients: true };
  return {
    useSquadAudienceContext: () => ({ isMjv: true, currentTenantId: AUTO, audienceOf }),
    useSquadAudience: () => ({ audienceOf, setAudience: audiencia.setAudience, loading: false }),
  };
});
vi.mock("../../lib/corpus-agents", () => ({
  useCorpusAgents: () => ({ agents: [], loading: false, error: null }),
}));
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({ tenants: [{ id: AUTO, name: "Autocompara" }] }),
}));
/* O Voltar ao original e o Atualizar do original confirmam: aqui, sempre sim. */
vi.mock("@/hooks/use-confirm", () => ({ useConfirm: () => async () => true }));
const papel = vi.hoisted(() => ({ gere: true }));
vi.mock("@/providers/app-role", () => ({
  useCanManageSquad: () => papel.gere,
}));
const recarregar = vi.fn();
vi.mock("../../lib/use-client-layer", () => ({
  useClientLayer: (_t: string, _c: ClientLayerCamada = {}): ClientLayer => ({
    agentOnly: true,
    data: { diretrizes: null, documentos: [], dossies: [] },
    loading: false,
    error: null,
    salvarDiretrizes: vi.fn(async () => true),
    criarDocumento: vi.fn(async () => null),
    capturarLink: vi.fn(async () => null),
    editarDocumento: vi.fn(async () => true),
    atualizarLink: vi.fn(async () => true),
    apagarDocumento: vi.fn(async () => true),
    criarDossie: vi.fn(async () => null),
    renomearDossie: vi.fn(async () => true),
    apagarDossie: vi.fn(async () => true),
  }),
  useClientLayerResumo: () => ({
    data: {
      diretrizes: true,
      documentos: 2,
      squads: [{ slug: "opportunity-committee", nome: "Comitê de Oportunidades", diretrizes: false, documentos: 0 }],
      agentes: [
        { slug: "analista-de-mercado", nome: "Analista de Mercado", papel: "", squads: ["opportunity-committee"], diretrizes: true },
      ],
    },
    loading: false,
    recarregar,
  }),
  useClientLayerPreview: () => ({ system: "", catalogo: [] }),
}));

/* A versão do cliente por fase (o hook fala com a rota, ou com o mock dela): o Analista de
   Mercado tem a tarefa dele nas três fases em que participa (3, 5 e 6, ids 2, 4 e 5). O
   squad é o Comitê de Oportunidades, que a fixture do estúdio tem em todo checkout. */
const comportamentos = vi.hoisted(() => ({ gravar: vi.fn(async () => true) }));
vi.mock("../../lib/use-comportamentos", () => ({
  CELULA_VAZIA: { tarefa: "", busca: null },
  useComportamentos: () => ({
    loading: false,
    de: (faseId: string, agente: string) => ({
      tarefa: agente === "analista-de-mercado" && ["2", "4", "5"].includes(faseId) ? "Traga o payback em meses." : "",
      busca: null,
    }),
    gravar: comportamentos.gravar,
  }),
  /* O Duplicar da ficha leva o comportamento junto (`useDuplicateSquad`). */
  useCopiarComportamentos: () => vi.fn(),
}));

function Onde() {
  const { pathname, search } = useLocation();
  return <span data-testid="onde">{pathname + search}</span>;
}

/* A seção lê o squad da URL do Studio, como o `ComposeView` lhe passa: abrir e fechar a
   ficha navegam, e é a rota quem devolve o slug (21/10). */
type Extra = { busca?: string; onCriar?: () => void };
function Secao({ gestos, extra }: { gestos?: GestosDoSquad; extra?: Extra }) {
  const { slug } = useParams();
  return (
    <ClientSquadsView
      tenantId={AUTO}
      nomeDoCliente="Autocompara"
      squadSlug={slug ?? null}
      header={<div />}
      gestos={gestos}
      {...extra}
    />
  );
}

const montar = (squadSlug: string | null = null, gestos?: GestosDoSquad, extra?: Extra) =>
  render(
    <MemoryRouter initialEntries={[squadSlug ? `/canvas/studio/squads/${squadSlug}/client` : "/canvas/studio/client"]}>
      <StudioProvider>
        <ComAcervo>
        <Routes>
          <Route path="/canvas/studio/client" element={<Secao gestos={gestos} extra={extra} />} />
          <Route path="/canvas/studio/squads/:slug/client" element={<Secao gestos={gestos} extra={extra} />} />
          {/* O Workflows, destino do Editar Workflow e da cópia do Duplicar. */}
          <Route path="*" element={null} />
        </Routes>
      </ComAcervo>
      </StudioProvider>
      <Onde />
    </MemoryRouter>,
  );

/* Arquivar como o `ComposeView` arquiva: marca na loja, sem tirar o squad dela. */
function ComArquivoNaLoja() {
  const { dispatch } = useStudioStore();
  const gestos: GestosDoSquad = {
    arquivar: (s) =>
      dispatch({
        type: "squad/archive",
        arquivo: { slug: s.slug, name: s.name, description: s.description, archivedAt: "", noBanco: false },
      }),
    excluir: vi.fn(),
  };
  return (
    <ClientSquadsView tenantId={AUTO} nomeDoCliente="Autocompara" squadSlug={null} header={<div />} gestos={gestos} />
  );
}

const DIAGNOSTICO = "Comitê de Oportunidades";
/* A vista Processos do squad aberto (23/10): a grade agentes × fases. A ficha abre na
   vista Squad, e a coluna do segundo nível troca. */
const verProcessos = () => fireEvent.click(screen.getByRole("button", { name: "Processos" }));
const linhaNaColuna = (nome: string) =>
  within(screen.getByRole("complementary", { name: "Squads de Autocompara" })).getByRole("button", { name: nome });
async function abrirMenuDaLinha(user: ReturnType<typeof userEvent.setup>, nome: string) {
  await user.click(screen.getByRole("button", { name: "Expandir" }));
  await user.click(within(linhaNaColuna(nome).parentElement!).getByRole("button", { name: "Mais opções" }));
}

describe("ClientSquadsView", () => {
  it("lista só os squads associados ao cliente, na coluna e na grade", async () => {
    const user = userEvent.setup();
    montar();
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent("1 squad");
    /* A trilha começa na contagem: o nome do cliente já está na aba do header (21/10). */
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).not.toHaveTextContent("Autocompara");
    /* A grade: um card, o do squad associado (o título do `SquadCard` é o heading). */
    expect(screen.getByRole("heading", { name: DIAGNOSTICO })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: /Comitê de Crise/ })).not.toBeInTheDocument();
    /* A coluna entra fechada, como a da aba Squads; aberta, lista o mesmo recorte. */
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    const coluna = within(screen.getByRole("complementary", { name: "Squads de Autocompara" }));
    expect(coluna.getByRole("button", { name: /Comitê de Oportunidades/ })).toBeInTheDocument();
    expect(coluna.queryByRole("button", { name: /Comitê de Crise/ })).not.toBeInTheDocument();
  });

  /* A ficha mostra o processo em grade só de leitura, desde 20/10: cada agente numa
     linha, como uma raia, e as fases nas colunas, da esquerda para a direita. A marca é
     o rosto de quem participa, e abre a tarefa dele naquela fase. O painel do Workflows
     com os controles desligados, que esteve aqui antes, não dizia nada que a marca não
     diga. */
  it("abrir um squad mostra o processo em grade: agentes nas linhas, fases nas colunas", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("heading", { name: DIAGNOSTICO }));
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent("1 squad/Comitê de Oportunidades");
    /* 23/10: a descrição fica aberta na vista Squad, em prosa, e some em Processos; nas
       duas, sem dica. A frase de alcance saiu antes. */
    expect(screen.getByText(/^Qualifica e prioriza oportunidades no setor financeiro/)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Processos" }));
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent(
      "1 squad/Comitê de Oportunidades/Processos",
    );
    expect(screen.queryByText(/^Qualifica e prioriza oportunidades no setor financeiro/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Qualifica e prioriza oportunidades no setor financeiro/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/se edita no Workflows/)).not.toBeInTheDocument();
    const grade = within(screen.getByRole("table", { name: "Agentes por fase" }));
    expect(grade.getByRole("columnheader", { name: /Setup & Enquadramento/ })).toBeInTheDocument();
    expect(grade.getByRole("rowheader", { name: /Analista de Mercado/ })).toBeInTheDocument();
    /* O orquestrador é a primeira linha, e marca as fases em que age (a 2 tem tarefa dele). */
    expect(grade.getAllByRole("rowheader")[0]).toHaveTextContent("Facilitador Estratégico");
    expect(grade.getByRole("button", { name: "Facilitador Estratégico conduz a fase 2" })).toBeInTheDocument();
    /* A marca diz quem participa; quem não participa fica com a célula vazia. */
    expect(grade.getByRole("button", { name: "Especialista de Setor Financeiro participa da fase 2" })).toBeInTheDocument();
    expect(grade.queryByRole("button", { name: "Analista de Mercado participa da fase 2" })).not.toBeInTheDocument();
    /* Nada do processo se edita aqui: sem interruptor, sem campo, sem fase a remover. */
    expect(screen.queryByRole("switch")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
    expect(screen.queryByRole("tablist")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Remover fase" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Adicionar fase/ })).not.toBeInTheDocument();

    /* A versão do cliente é por fase e mora na célula: a linha do agente não tem botão. */
    expect(within(grade.getByRole("rowheader", { name: /Pesquisador de Design/ })).queryByRole("button")).toBeNull();
  });

  it("o rosto abre a tarefa do agente naquela fase, já com a do squad copiada, e grava a do cliente", async () => {
    comportamentos.gravar.mockClear();
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    await user.click(screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" }));
    const dialogo = within(screen.getByRole("dialog", { name: "O que esta fase pede a Pesquisador de Design" }));
    expect(dialogo.getByText("Fase 2 · Leitura Setorial e Voz do Cliente · Autocompara")).toBeInTheDocument();
    const campo = dialogo.getByRole("textbox", { name: "Tarefa de Pesquisador de Design" });
    expect((campo as HTMLTextAreaElement).value).toMatch(/Leia o desafio pela lente do cliente/);
    await user.clear(campo);
    await user.type(campo, "Fale da tela do gerente.");
    await user.click(dialogo.getByRole("button", { name: "Salvar" }));
    /* A busca, intocada, segue a do squad (que aqui não busca). */
    expect(comportamentos.gravar).toHaveBeenCalledWith("1", "pesquisador-de-design", {
      tarefa: "Fale da tela do gerente.",
      busca: null,
    });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  /* Desde 23/10 a busca mora no mesmo popup da tarefa, e a célula não tem globo. */
  it("o mesmo popup liga a busca do agente para o cliente, com um site que o squad não lista", async () => {
    comportamentos.gravar.mockClear();
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    const celula = screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" }).closest("td")!;
    expect(within(celula).getAllByRole("button")).toHaveLength(1);
    await user.click(within(celula).getByRole("button"));
    const dialogo = within(screen.getByRole("dialog", { name: "O que esta fase pede a Pesquisador de Design" }));
    const qualquer = dialogo.getByRole("checkbox", { name: "Qualquer fonte pública" });
    expect(qualquer).not.toBeChecked();
    expect(dialogo.getByText("Sem nenhuma fonte marcada, Pesquisador de Design não busca na web nesta fase.")).toBeInTheDocument();
    await user.type(dialogo.getByRole("textbox", { name: "Outro site para Pesquisador de Design" }), "https://www.Susep.gov.br/menu{Enter}");
    expect(dialogo.getByRole("checkbox", { name: "www.susep.gov.br" })).toBeChecked();
    await user.type(dialogo.getByRole("textbox", { name: "Pergunta de busca de Pesquisador de Design" }), "preços");
    await user.click(dialogo.getByRole("button", { name: "Salvar" }));
    expect(comportamentos.gravar).toHaveBeenCalledWith("1", "pesquisador-de-design", {
      tarefa: "",
      busca: { pergunta: "preços", qualquerFonte: false, sites: ["www.susep.gov.br"] },
    });
  });

  it("o site que não é endereço fica no campo, com o erro", async () => {
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    await user.click(screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" }));
    const dialogo = within(screen.getByRole("dialog", { name: "O que esta fase pede a Pesquisador de Design" }));
    await user.type(dialogo.getByRole("textbox", { name: "Outro site para Pesquisador de Design" }), "susep{Enter}");
    expect(dialogo.getByRole("alert")).toHaveTextContent("Escreva só o endereço do site, como bcb.gov.br.");
    expect(dialogo.queryByRole("checkbox", { name: "susep" })).toBeNull();
  });

  it("Voltar ao original repõe a tarefa do squad, e o Salvar apaga a do cliente", async () => {
    comportamentos.gravar.mockClear();
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    await user.click(screen.getByRole("button", { name: "Analista de Mercado participa da fase 5" }));
    const dialogo = within(screen.getByRole("dialog", { name: "O que esta fase pede a Analista de Mercado" }));
    const campo = dialogo.getByRole("textbox", { name: "Tarefa de Analista de Mercado" }) as HTMLTextAreaElement;
    expect(campo.value).toBe("Traga o payback em meses.");
    await user.click(dialogo.getByRole("button", { name: "Voltar ao original" }));
    expect(campo.value).not.toBe("Traga o payback em meses.");
    expect(dialogo.getByRole("button", { name: "Voltar ao original" })).toBeDisabled();
    await user.click(dialogo.getByRole("button", { name: "Salvar" }));
    expect(comportamentos.gravar).toHaveBeenCalledWith("4", "analista-de-mercado", { tarefa: "", busca: null });
  });

  it("o mouse na marca abre a tarefa do agente na fase: a própria, ou a da fase quando ele a herda", async () => {
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    /* O cartão pelo nome de quem ele fala, não pela ordem no DOM: o temporizador de
       foco do Radix pode reabrir o anterior depois do Escape. */
    const cartaoDe = (quem: string) =>
      Array.from(document.body.querySelectorAll('[data-slot="hover-card-content"]')).find((c) =>
        c.textContent?.startsWith(quem),
      );

    await user.hover(screen.getByRole("button", { name: "Especialista de Setor Financeiro participa da fase 2" }));
    await waitFor(() =>
      expect(cartaoDe("Especialista de Setor Financeiro")).toHaveTextContent(
        "Fase 2 · Leitura Setorial e Voz do Cliente · Tarefa específica",
      ),
    );
    expect(cartaoDe("Especialista de Setor Financeiro")).toHaveTextContent(/Leia o desafio pela lente setorial/);
  });

  it("a tarefa do cliente vale só na fase em que o agente a tem", () => {
    montar("opportunity-committee");
    verProcessos();
    expect(screen.getByRole("button", { name: "Analista de Mercado participa da fase 5" })).toHaveAccessibleDescription(
      /^Tarefa para Autocompara: Traga o payback em meses\./,
    );
    expect(screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" })).not.toHaveAccessibleDescription(
      /Tarefa para Autocompara/,
    );
  });

  /* Spec 2026-10-22 cópia do cliente: o Editar Workflow abre o squad no contexto do
     cliente (`?cliente=`), e a primeira gravação lá cria a cópia dele. */
  it("o Editar Workflow abre o squad no contexto do cliente", async () => {
    const user = userEvent.setup();
    montar("opportunity-committee");
    verProcessos();
    await user.click(screen.getByRole("button", { name: "Editar Workflow" }));
    expect(screen.getByTestId("onde")).toHaveTextContent(
      "/canvas/studio/squads/opportunity-committee/workflow?cliente=t-auto",
    );
  });

  it("o mjv-member também edita o Workflow para o cliente, e segue editando a célula", async () => {
    papel.gere = false;
    try {
      const user = userEvent.setup();
      montar("opportunity-committee");
      verProcessos();
      expect(screen.getByRole("button", { name: "Editar Workflow" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" }));
      expect(screen.getByRole("dialog", { name: "O que esta fase pede a Pesquisador de Design" })).toBeInTheDocument();
    } finally {
      papel.gere = true;
    }
  });

  /* 23/10: a coluna do squad aberto, na posição do "Clientes associados" do Squad
     Studio, escolhe a vista. Squad é a ficha do acervo; Processos, a grade com o
     processo fase a fase embaixo. Associar a clientes não existe aqui. */
  it("o squad abre na vista Squad, com a mesa em cards, e a coluna troca para Processos e Entregável", () => {
    montar("opportunity-committee");
    const coluna = within(screen.getByRole("complementary", { name: DIAGNOSTICO }));
    expect(coluna.getByRole("button", { name: "Squad" })).toHaveAttribute("aria-current");
    expect(screen.queryByRole("button", { name: /Associar a clientes/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Agentes por fase" })).not.toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Analista de Mercado" })).toBeInTheDocument();
    /* O processo fase a fase saiu da vista Squad (23/10): mora em Processos. */
    expect(screen.queryByRole("list", { name: "Fases do processo" })).not.toBeInTheDocument();
    verProcessos();
    expect(screen.getByRole("table", { name: "Agentes por fase" })).toBeInTheDocument();
    expect(screen.getByRole("list", { name: "Fases do processo" })).toBeInTheDocument();
    expect(coluna.getByRole("button", { name: "Processos" })).toHaveAttribute("aria-current");
    /* Entregável é o conteúdo do diálogo do card, na página. */
    fireEvent.click(coluna.getByRole("button", { name: "Entregável" }));
    expect(screen.getByRole("region", { name: "Entregável" })).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Agentes por fase" })).not.toBeInTheDocument();
    expect(screen.getByRole("navigation", { name: "breadcrumb" })).toHaveTextContent(
      "1 squad/Comitê de Oportunidades/Entregável",
    );
  });

  it("com o squad da URL, abre já nele", () => {
    montar("opportunity-committee");
    verProcessos();
    expect(screen.getByRole("table", { name: "Agentes por fase" })).toBeInTheDocument();
  });

  /* A URL é a fonte do squad aberto (21/10): o Studio e a ficha falam do mesmo squad,
     e fechar pela trilha volta à URL sem squad. */
  it("abrir um squad põe o slug na URL, e a trilha o tira", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("heading", { name: DIAGNOSTICO }));
    expect(screen.getByTestId("onde")).toHaveTextContent("/canvas/studio/squads/opportunity-committee/client");
    verProcessos();
    expect(screen.getByRole("table", { name: "Agentes por fase" })).toBeInTheDocument();
    await user.click(within(screen.getByRole("navigation", { name: "breadcrumb" })).getByRole("button", { name: "1 squad" }));
    expect(screen.getByTestId("onde")).toHaveTextContent(/\/canvas\/studio\/client$/);
    expect(screen.queryByRole("table", { name: "Agentes por fase" })).not.toBeInTheDocument();
  });

  /* A linha do nome é a da ficha do acervo: os ícones de autoria, com os gestos, e o
     Editar Workflow. A descrição segue na dica, e o Entregável fecha a ficha. */
  it("a linha do nome tem Arquivar, Excluir e Duplicar com os gestos, e a ficha mostra o Entregável", async () => {
    const user = userEvent.setup();
    const gestos: GestosDoSquad = { arquivar: vi.fn(), excluir: vi.fn() };
    montar("opportunity-committee", gestos);
    const cabeca = screen.getByRole("heading", { name: DIAGNOSTICO }).closest("header")!;
    await user.click(within(cabeca).getByRole("button", { name: "Arquivar" }));
    expect(gestos.arquivar).toHaveBeenCalledWith(expect.objectContaining({ slug: "opportunity-committee" }));
    await user.click(within(cabeca).getByRole("button", { name: "Excluir" }));
    expect(gestos.excluir).toHaveBeenCalledWith(expect.objectContaining({ slug: "opportunity-committee" }));
    expect(within(cabeca).getByRole("button", { name: "Editar Workflow" })).toBeInTheDocument();
    expect(within(cabeca).queryByRole("button", { name: "Editar conteúdo" })).not.toBeInTheDocument();
    /* O Entregável é uma vista da coluna do squad aberto (23/10). */
    expect(within(screen.getByRole("complementary", { name: DIAGNOSTICO })).getByRole("button", { name: "Entregável" })).toBeInTheDocument();
    /* Duplicar cria a cópia e abre o Workflows dela, como na aba Squads. */
    await user.click(within(cabeca).getByRole("button", { name: "Duplicar" }));
    expect(screen.getByTestId("onde")).toHaveTextContent(/^\/canvas\/studio\/squads\/opportunity-committee-[^/]+\/workflow$/);
  });

  it("sem os gestos, a linha do nome fica só com o Editar Workflow", () => {
    montar("opportunity-committee");
    verProcessos();
    const cabeca = screen.getByRole("heading", { name: DIAGNOSTICO }).closest("header")!;
    expect(within(cabeca).queryByRole("button", { name: "Arquivar" })).not.toBeInTheDocument();
    expect(within(cabeca).queryByRole("button", { name: "Duplicar" })).not.toBeInTheDocument();
    expect(within(cabeca).getByRole("button", { name: "Editar Workflow" })).toBeInTheDocument();
  });

  /* A coluna é a da aba Squads (20/10): o nome sem ícone, e o ⋮ com os gestos dela e,
     aqui, o Desassociar do cliente. */
  it("a linha da coluna não tem ícone, e o ⋮ tem Arquivar, Desassociar e Excluir", async () => {
    const user = userEvent.setup();
    const gestos = { arquivar: vi.fn(), excluir: vi.fn() };
    montar(null, gestos);
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(linhaNaColuna(DIAGNOSTICO).querySelector("svg")).toBeNull();
    await user.click(within(linhaNaColuna(DIAGNOSTICO).parentElement!).getByRole("button", { name: "Mais opções" }));
    expect(screen.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
      "Arquivar",
      "Desassociar",
      "Excluir",
    ]);
    await user.click(screen.getByRole("menuitem", { name: "Excluir" }));
    expect(gestos.excluir).toHaveBeenCalledWith(
      expect.objectContaining({ slug: "opportunity-committee" }),
    );
  });

  it("Desassociar tira só este cliente da audiência do squad", async () => {
    audiencia.setAudience.mockClear();
    const user = userEvent.setup();
    montar(null, { arquivar: vi.fn(), excluir: vi.fn() });
    await abrirMenuDaLinha(user, DIAGNOSTICO);
    await user.click(screen.getByRole("menuitem", { name: "Desassociar" }));
    /* Confirma antes: o squad some da lista na hora. */
    expect(screen.getByRole("heading", { name: "Desassociar este squad?" })).toBeInTheDocument();
    expect(audiencia.setAudience).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Desassociar squad" }));
    expect(audiencia.setAudience).toHaveBeenCalledWith("opportunity-committee", {
      allClients: false,
      tenantIds: ["t-outro"],
    });
  });

  it("arquivado pelo ⋮, o squad sai da coluna e da grade", async () => {
    const user = userEvent.setup();
    render(
      <MemoryRouter initialEntries={["/canvas/studio/client"]}>
        <StudioProvider>
        <ComAcervo>
          <ComArquivoNaLoja />
        </ComAcervo>
      </StudioProvider>
      </MemoryRouter>,
    );
    await abrirMenuDaLinha(user, DIAGNOSTICO);
    await user.click(screen.getByRole("menuitem", { name: "Arquivar" }));
    expect(screen.queryByRole("heading", { name: DIAGNOSTICO })).not.toBeInTheDocument();
    expect(screen.getByText(/^Nenhum squad associado a Autocompara\./)).toBeInTheDocument();
  });

  it("sem os gestos (quem não cria squad), a linha não tem ⋮", async () => {
    const user = userEvent.setup();
    montar();
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(
      within(linhaNaColuna(DIAGNOSTICO).parentElement!).queryByRole("button", { name: "Mais opções" }),
    ).not.toBeInTheDocument();
  });

  /* A grade é a da aba Squads (21/10): o card fantasma cria (o squad nasce do cliente
     escolhido, por `useCreateSquad`), o checkbox marca e a trilha age sobre os marcados. */
  it("com onCriar, o card fantasma Criar squad abre a criação; sem ele, não existe", () => {
    const onCriar = vi.fn();
    const { unmount } = montar(null, undefined, { onCriar });
    screen.getByRole("button", { name: "Criar squad" }).click();
    expect(onCriar).toHaveBeenCalledTimes(1);
    unmount();
    montar();
    expect(screen.queryByRole("button", { name: "Criar squad" })).not.toBeInTheDocument();
  });

  it("marcar cards acende Arquivar e Excluir na trilha, e arquivar leva os marcados", async () => {
    const user = userEvent.setup();
    const gestos: GestosDoSquad = {
      arquivar: vi.fn(),
      excluir: vi.fn(),
      arquivarVarios: vi.fn(async (alvos) => alvos.map((s) => s.slug)),
      excluirVarios: vi.fn(async () => []),
    };
    montar(null, gestos);
    expect(screen.queryByRole("button", { name: "Arquivar" })).not.toBeInTheDocument();
    const caixas = screen.getAllByRole("checkbox");
    expect(caixas.length).toBeGreaterThan(0);
    await user.click(caixas[0]);
    await user.click(screen.getByRole("button", { name: "Arquivar" }));
    expect(gestos.arquivarVarios).toHaveBeenCalledWith([expect.objectContaining({ slug: "opportunity-committee" })]);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Arquivar" })).not.toBeInTheDocument());
  });

  it("sem os gestos de vários, os cards não têm checkbox", () => {
    montar(null, { arquivar: vi.fn(), excluir: vi.fn() });
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
  });

  it("a busca recorta a grade e deixa a coluna inteira", async () => {
    const user = userEvent.setup();
    montar(null, undefined, { busca: "zzz-nada" });
    expect(screen.getByText("Nenhum squad com esse nome · limpe a busca.")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(
      within(screen.getByRole("complementary", { name: "Squads de Autocompara" })).getByRole("button", { name: DIAGNOSTICO }),
    ).toBeInTheDocument();
  });
});

/* A cópia do cliente na aba dele (spec 2026-10-22): ocupa o lugar do original, com o selo,
   o aviso de que o original mudou e o Voltar ao original. */
describe("ClientSquadsView — a cópia do cliente", () => {
  function SementeDeCopia({ mudarOriginal = false }: { mudarOriginal?: boolean }) {
    const { state, dispatch } = useStudioStore();
    const feito = useRef(false);
    if (!feito.current) {
      feito.current = true;
      const original = state.squads.find((s) => s.slug === "opportunity-committee")!;
      const receita = state.recipes.find((r) => r.slug === original.recipeSlug)!;
      const copia = montarCopiaDoCliente(
        { ...original, name: "Comitê para Autocompara" },
        receita,
        { squad: original, recipe: receita },
        AUTO,
      );
      dispatch({ type: "squad/create", squad: copia.squad, recipe: copia.recipe });
      if (mudarOriginal) {
        dispatch({ type: "squad/update", squad: { ...original, description: "Mudou no acervo" }, savedAt: "" });
      }
    }
    return null;
  }
  const COPIA = "opportunity-committee--t-auto";
  const montarComCopia = (slug: string | null, mudarOriginal = false) =>
    render(
      <MemoryRouter initialEntries={[slug ? `/canvas/studio/squads/${slug}/client` : "/canvas/studio/client"]}>
        <StudioProvider>
        <ComAcervo>
          <SementeDeCopia mudarOriginal={mudarOriginal} />
          <Routes>
            <Route path="/canvas/studio/client" element={<Secao />} />
            <Route path="/canvas/studio/squads/:slug/client" element={<Secao />} />
            <Route path="*" element={null} />
          </Routes>
        </ComAcervo>
      </StudioProvider>
        <Onde />
      </MemoryRouter>,
    );

  it("a cópia fica no lugar do original, e abre direto no Workflow dela", async () => {
    const user = userEvent.setup();
    montarComCopia(null);
    expect(screen.getByRole("heading", { name: "Comitê para Autocompara" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: DIAGNOSTICO })).not.toBeInTheDocument();

    await user.click(screen.getByRole("heading", { name: "Comitê para Autocompara" }));
    expect(screen.getByText("Personalizado para Autocompara")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Atualizar do original" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Editar Workflow" }));
    expect(screen.getByTestId("onde")).toHaveTextContent(`/canvas/studio/squads/${COPIA}`);
    expect(screen.getByTestId("onde")).not.toHaveTextContent("cliente=");
  });

  it("com o original mudado, a ficha avisa e oferece Atualizar do original", () => {
    montarComCopia(COPIA, true);
    expect(screen.getByText(/mudou depois desta personalização/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Atualizar do original" })).toBeInTheDocument();
  });

  it("Voltar ao original desfaz a cópia e devolve o squad do acervo", async () => {
    const user = userEvent.setup();
    montarComCopia(COPIA);
    await user.click(screen.getByRole("button", { name: "Voltar ao original" }));
    await waitFor(() =>
      expect(screen.getByTestId("onde")).toHaveTextContent("/canvas/studio/squads/opportunity-committee/client"),
    );
    verProcessos();
    expect(screen.getByRole("table", { name: "Agentes por fase" })).toBeInTheDocument();
    expect(screen.queryByText("Personalizado para Autocompara")).not.toBeInTheDocument();
  });
});


/* A v4 de 01/11 não guarda a célula do cliente (`recursos-da-camada.ts`): o clique no rosto
   abre o Workflows, como na ficha do acervo, e nada se busca ou grava como comportamento. */
describe("ClientSquadsView na v4 de hoje", () => {
  it("o rosto da grade abre o Workflows para o cliente, sem o popup da célula", async () => {
    recursos.comportamentos = false;
    comportamentos.gravar.mockClear();
    try {
      const user = userEvent.setup();
      montar("opportunity-committee");
      verProcessos();
      await user.click(screen.getByRole("button", { name: "Pesquisador de Design participa da fase 2" }));
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.getByTestId("onde").textContent).toMatch(/\/workflow/);
      expect(comportamentos.gravar).not.toHaveBeenCalled();
    } finally {
      recursos.comportamentos = true;
    }
  });
});
