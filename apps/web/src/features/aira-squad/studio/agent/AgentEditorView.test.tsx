/**
 * AgentEditorView — tela 5 contra a ROTA, com o editor de prosa mockado na
 * fronteira (Tiptap tem smoke próprio; aqui o que se afirma é o fluxo:
 * a ficha que abre a tela, o corpo que o Salvar manda, tensões, criação com
 * slug único e os estados de espera e de falha).
 *
 * Desde a T17 de `studio-agentes-sem-mock` o editor lê `GET /squad/v1/agents/{slug}` e
 * grava por `POST`/`PUT` — o reducer saiu do caminho da escrita. O dublê do
 * `useStudioAgents` mantém o mesmo contrato do hook real: semeia o store por
 * `agents/loaded`, devolve `undefined` quando a escrita é recusada e entrega a ficha com
 * o `_cru` pendurado.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { SidebarProvider } from "@aira/ui/components/sidebar";

import { loadStudioCorpus } from "../lib/studio-fixture";
import { StudioProvider } from "../lib/studio-store";

const held = vi.hoisted(() => ({ toastSuccess: vi.fn(), toastError: vi.fn() }));
vi.mock("sonner", () => ({
  toast: { success: held.toastSuccess, error: held.toastError },
}));

// Fronteira do Tiptap: textarea simples que reporta a prosa. As refs saem de "🔧 slug"
// no texto — a mesma serialização que o token do editor real imprime.
// O `data-opcoes` expõe o catálogo do `/` — é por ele que se prova que os dossiês
// chegaram ao menu (a ressalva que a T17 pedia para corrigir ou declarar).
vi.mock("./LensProseEditor", () => ({
  LensProseEditor: ({
    initialText,
    options,
    onChange,
  }: {
    initialText: string;
    options: { kind: string; slug: string }[];
    onChange: (texto: string, refs: unknown[]) => void;
  }) => (
    <textarea
      aria-label="A lente (mock)"
      data-opcoes={options.map((o) => `${o.kind}:${o.slug}`).join("|")}
      defaultValue={initialText}
      onChange={(e) =>
        onChange(
          e.target.value,
          [...e.target.value.matchAll(/🔧 ([a-z0-9-]+)/gu)].map((m) => ({
            kind: "method",
            slug: m[1],
          })),
        )
      }
    />
  ),
}));

/**
 * O acervo falso — MUTÁVEL, como o banco é: criar um agente o acrescenta, e a próxima
 * leitura da lista já o traz. É o que faz a navegação pós-`POST` cair num slug que
 * EXISTE, em vez de no "não está na biblioteca".
 */
const acervoFalso = vi.hoisted(() => ({
  versao: 0,
  criados: [] as string[],
  /** Liga a falha de `GET /{slug}` para o caso do estado de erro. */
  fichaFalha: false,
  criar: vi.fn(),
  salvar: vi.fn(),
  carregarFicha: vi.fn(),
}));

vi.mock("../lib/use-studio-agents", async () => {
  const { useEffect } = await import("react");
  const { useStudioStore } = await import("../lib/studio-store");
  const { loadStudioCorpus } = await import("../lib/studio-fixture");
  const base = loadStudioCorpus().agents;
  return {
    useStudioAgents: () => {
      const { dispatch } = useStudioStore();
      /* O hook real despacha `agents/loaded` quando a lista chega; aqui é o mesmo
         caminho, e a `versao` faz a lista voltar depois de cada escrita. */
      useEffect(() => {
        dispatch({
          type: "agents/loaded",
          agents: [
            ...base,
            ...acervoFalso.criados.map((slug) => ({ ...base[0], slug, name: slug })),
          ],
        });
      }, [dispatch, acervoFalso.versao]);
      return {
        agents: base,
        loading: false,
        error: null,
        recarregar: () => {},
        salvando: false,
        criarAgente: acervoFalso.criar,
        salvarAgente: acervoFalso.salvar,
        restaurarAgente: vi.fn(),
        apagarAgente: vi.fn(),
        carregarFicha: acervoFalso.carregarFicha,
        fichaDe: () => null,
      };
    },
  };
});

vi.mock("../lib/use-studio-methods", async () => {
  const { loadStudioCorpus } = await import("../lib/studio-fixture");
  const methods = loadStudioCorpus().methods.map((m) => ({
    slug: m.slug,
    name: m.name,
    description: m.description,
  }));
  return { useStudioMethods: () => ({ methods, loading: false, error: null }) };
});

/* O acervo de dossiês, que até a T17 esta rota não chamava. O dublê faz o que o hook
   real faz para esta tela: despachar `dossiers/loaded`. */
vi.mock("../lib/use-studio-dossiers", async () => {
  const { useEffect } = await import("react");
  const { useStudioStore } = await import("../lib/studio-store");
  const { loadStudioCorpus } = await import("../lib/studio-fixture");
  const dossiers = loadStudioCorpus().dossiers;
  return {
    useStudioDossiers: () => {
      const { dispatch } = useStudioStore();
      useEffect(() => {
        dispatch({ type: "dossiers/loaded", dossiers });
      }, [dispatch]);
      return { dossiers, loading: false, error: null };
    },
  };
});

import { AgentEditorView } from "./AgentEditorView";

const corpus = loadStudioCorpus();
const alvo = corpus.agents.find((a) => a.slug === "analista-de-mercado") ?? corpus.agents[0];

/** A prosa que SÓ a ficha da rota tem — a fixture do store traz outra. */
const LENTE_DA_ROTA = "Lente que só a rota conhece.";
/** Campos que a tela não modela e que o `PUT` tem de devolver intactos (F-2). */
const SO_NO_CRU = {
  uses_methods: true,
  uses_dossiers: false,
  uses_datasets: true,
  default_knowledge: ["so-no-cru.md"],
  dossiers: [{ dossier_slug: "dossie-do-cru", slices: [] }],
};

const existeNoAcervo = (slug: string) =>
  corpus.agents.some((a) => a.slug === slug) || acervoFalso.criados.includes(slug);

function fichaDaRota(slug: string) {
  const base = corpus.agents.find((a) => a.slug === slug) ?? corpus.agents[0];
  return {
    ...base,
    slug,
    persona: LENTE_DA_ROTA,
    _cru: {
      slug,
      name: base.name,
      archetype: base.archetype,
      description: base.description,
      persona: LENTE_DA_ROTA,
      tensions: base.tensions,
      // O cru e o rascunho nascem da MESMA ficha: os vínculos são os mesmos dos dois lados.
      methods: base.methodBindings.map((b) => ({
        method_slug: b.methodSlug,
        purpose: b.purpose,
        modes: b.modes,
        ordinal: b.ordinal,
      })),
      version: 3,
      status: "draft",
      updated_at: "2026-09-29T00:00:00Z",
      published_at: null,
      ...SO_NO_CRU,
    },
  };
}

function renderEditor(slug: string) {
  return render(
    // O SidebarProvider é o que a rota real tem em volta: o header do editor é
    // o mesmo do canvas e abre com o opener do AppSidebar.
    <SidebarProvider>
      <MemoryRouter initialEntries={[`/canvas/library/agents/${slug}/edit`]}>
        <StudioProvider>
          <Routes>
            <Route path="canvas/library/agents/:slug/edit" element={<AgentEditorView />} />
          </Routes>
        </StudioProvider>
      </MemoryRouter>
    </SidebarProvider>,
  );
}

/** A tela abre depois da ficha chegar — o primeiro quadro é "Carregando agente…". */
async function abrir(slug: string) {
  renderEditor(slug);
  await screen.findByLabelText("Nome");
}

describe("AgentEditorView", () => {
  beforeEach(() => {
    held.toastSuccess.mockClear();
    held.toastError.mockClear();
    acervoFalso.criados = [];
    acervoFalso.versao = 0;
    acervoFalso.fichaFalha = false;

    acervoFalso.carregarFicha.mockReset();
    acervoFalso.carregarFicha.mockImplementation(async (slug: string) =>
      acervoFalso.fichaFalha || !existeNoAcervo(slug) ? null : fichaDaRota(slug),
    );
    acervoFalso.salvar.mockReset();
    acervoFalso.salvar.mockResolvedValue({
      slug: alvo.slug,
      version: 4,
      status: "draft",
      acao: "nova_versao",
    });
    acervoFalso.criar.mockReset();
    acervoFalso.criar.mockImplementation(async (corpo: { slug: string }) => {
      acervoFalso.criados.push(corpo.slug);
      acervoFalso.versao += 1;
      return { slug: corpo.slug, version: 1, status: "draft", acao: "criar_identidade" };
    });
  });

  it("abre pela ficha da rota, não pelo que o store tinha", async () => {
    await abrir(alvo.slug);

    expect(acervoFalso.carregarFicha).toHaveBeenCalledWith(alvo.slug);
    expect(screen.getByLabelText("Nome")).toHaveValue(alvo.name);
    /* A prova de origem: a lente é a da FICHA. A fixture do store tem outra prosa, e
       enquanto a leitura vinha do reducer era ela que aparecia aqui. */
    expect(screen.getByLabelText("A lente (mock)")).toHaveValue(LENTE_DA_ROTA);
    /* O ID card "N squads usam" SAIU na T18: ele vinha de `state.squads`, a fixture, e a
       v3 não tem rota que leia o vínculo reverso (`SquadResumo` traz `members_count`,
       não o elenco). Afirmar a ausência é o que impede alguém de religá-lo na fixture. */
    expect(screen.queryByText(/squads? usam?/)).toBeNull();
    expect(screen.queryByRole("heading", { name: "Uso" })).toBeNull();
    // Modelo nunca vira lista de providers; null = definido pelo operador.
    if (alvo.model === null) {
      expect(screen.getByText("Definido pelo operador")).toBeInTheDocument();
    }
  });

  it("enquanto a ficha não chega, a tela diz que está carregando", () => {
    renderEditor(alvo.slug);
    expect(screen.getByText("Carregando agente…")).toBeInTheDocument();
  });

  it("salvar manda a lente e as tensões, e preserva o que a tela não modela (F-2)", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);

    await user.type(screen.getByLabelText("Uma linha sobre o que ele vê"), " — revista");
    const outro = corpus.agents.find(
      (a) => a.slug !== alvo.slug && !alvo.tensions.includes(a.slug),
    )!;
    await user.selectOptions(screen.getByLabelText("Adicionar tensão"), outro.slug);
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    const [slugEnviado, corpo] = acervoFalso.salvar.mock.calls[0];
    expect(slugEnviado).toBe(alvo.slug);
    expect(corpo.description).toBe(`${alvo.description} — revista`);
    expect(corpo.persona).toBe(LENTE_DA_ROTA);
    expect(corpo.tensions).toContain(outro.slug);
    // O que a tela nem desenha volta intacto — é a F-2, e é o que o cru serve.
    expect(corpo.default_knowledge).toEqual(["so-no-cru.md"]);
    expect(corpo.uses_datasets).toBe(true);
    expect(corpo.dossiers).toEqual(SO_NO_CRU.dossiers);
    // Sem método novo nem removido, os vínculos são os do cru.
    expect(corpo.methods).toEqual(fichaDaRota(alvo.slug)._cru.methods);
    // Os metadados de versão NÃO viajam no corpo de escrita.
    expect(corpo).not.toHaveProperty("version");
    expect(corpo).not.toHaveProperty("status");
  });

  /* ASM-21: o toast dizia "Válido nesta aba até a rota de escrita do painel existir".
     A rota existe; quem avisa agora é o `useMutation` do hook, com o que o servidor
     respondeu — inclusive o "Nada mudou no agente" do `inalterado`. */
  it("a ressalva de que a gravação é local saiu da tela", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);

    expect(screen.queryByText(/rota de escrita do painel ainda não existe/)).toBeNull();
    await user.type(screen.getByLabelText("Uma linha sobre o que ele vê"), "!");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    // A view não dá mais toast por conta própria: quem fala é o hook.
    expect(held.toastSuccess).not.toHaveBeenCalled();
    expect(screen.queryByText(/vale nesta aba/)).toBeNull();
  });

  it("recusa do servidor mantém o rascunho e o Salvar de pé", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);

    // `useMutation` devolve `undefined` quando recusou — e já deu o toast do motivo.
    acervoFalso.salvar.mockResolvedValue(undefined);
    await user.type(screen.getByLabelText("Uma linha sobre o que ele vê"), " — revista");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    expect(screen.getByLabelText("Uma linha sobre o que ele vê")).toHaveValue(
      `${alvo.description} — revista`,
    );
    expect(screen.getByRole("button", { name: "Salvar" })).toBeEnabled();
  });

  it("tensões: adicionar pela lista e remover pelo chip", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);

    const outro = corpus.agents.find(
      (a) => a.slug !== alvo.slug && !alvo.tensions.includes(a.slug),
    )!;
    await user.selectOptions(screen.getByLabelText("Adicionar tensão"), outro.slug);
    expect(screen.getByText(outro.name)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Remover tensão com ${outro.name}` }));
    expect(screen.queryByRole("button", { name: `Remover tensão com ${outro.name}` })).toBeNull();
  });

  it("criar: slug sugerido do nome, colisão bloqueia, e o POST leva a lente", async () => {
    const user = userEvent.setup();
    renderEditor("new");
    expect(screen.getByRole("heading", { name: "Criar agente" })).toBeInTheDocument();

    await user.type(screen.getByLabelText("Nome"), alvo.name);
    // Slug sugerido colide com o agente do acervo → bloqueia com aviso.
    expect(screen.getByText(/Já existe agente com este slug/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Criar agente" })).toBeDisabled();

    await user.clear(screen.getByLabelText("Slug"));
    await user.type(screen.getByLabelText("Slug"), "lente-nova-de-teste");
    await user.type(screen.getByLabelText("A lente (mock)"), "Vê o mercado de baixo.");
    await user.click(screen.getByRole("button", { name: "Criar agente" }));

    await waitFor(() => expect(acervoFalso.criar).toHaveBeenCalled());
    const [corpo] = acervoFalso.criar.mock.calls[0];
    expect(corpo).toMatchObject({
      slug: "lente-nova-de-teste",
      name: alvo.name,
      persona: "Vê o mercado de baixo.",
      tensions: [],
    });
  });

  /* O defeito: o `/` inseria o método na prosa e o Salvar não o mandava — o servidor não
     lê a prosa, e o vínculo nunca era gravado. */
  it("método citado pelo / vira vínculo no PUT, com uses_methods ligado", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);
    const jaVinculados = alvo.methodBindings.map((b) => b.methodSlug);
    const metodo = corpus.methods.find((m) => !jaVinculados.includes(m.slug))!;

    await user.type(screen.getByLabelText("A lente (mock)"), ` Usa 🔧 ${metodo.slug}.`);
    expect(screen.getByText(`🔧 ${metodo.slug} · da prosa`)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    const [, corpo] = acervoFalso.salvar.mock.calls[0];
    expect(corpo.uses_methods).toBe(true);
    expect(corpo.methods.map((m: { method_slug: string }) => m.method_slug)).toEqual([
      ...jaVinculados,
      metodo.slug,
    ]);
    expect(corpo.methods.at(-1)).toMatchObject({ purpose: "", modes: [] });
    // Gravado, o método sai de "da prosa" e vira chip do vínculo.
    await waitFor(() => expect(screen.queryByText(/· da prosa/)).toBeNull());
    expect(screen.getByText(`🔧 ${metodo.name}`)).toBeInTheDocument();
  });

  it("o X do chip tira o método do repertório, e o PUT vai sem ele", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);
    const [primeiro, ...resto] = alvo.methodBindings;
    expect(primeiro).toBeDefined();
    const nome = corpus.methods.find((m) => m.slug === primeiro.methodSlug)?.name ?? primeiro.methodSlug;

    await user.click(screen.getByRole("button", { name: `Remover ${nome} do repertório` }));
    expect(screen.queryByText(`🔧 ${nome}`)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    const [, corpo] = acervoFalso.salvar.mock.calls[0];
    expect(corpo.methods.map((m: { method_slug: string }) => m.method_slug)).toEqual(
      resto.map((b) => b.methodSlug),
    );
  });

  /* O token pode seguir na prosa depois do X: sem a lista de removidos, o Salvar o leria
     como vínculo novo e desfaria a remoção em silêncio. */
  it("método removido não volta pelo token que ficou na prosa", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);
    const jaVinculados = alvo.methodBindings.map((b) => b.methodSlug);
    const metodo = corpus.methods.find((m) => !jaVinculados.includes(m.slug))!;

    await user.type(screen.getByLabelText("A lente (mock)"), ` Usa 🔧 ${metodo.slug}.`);
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalledTimes(1));

    await user.click(
      await screen.findByRole("button", { name: `Remover ${metodo.name} do repertório` }),
    );
    expect(screen.queryByText(`🔧 ${metodo.slug} · da prosa`)).toBeNull();
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalledTimes(2));
    const [, corpo] = acervoFalso.salvar.mock.calls[1];
    expect(corpo.methods.map((m: { method_slug: string }) => m.method_slug)).not.toContain(
      metodo.slug,
    );
  });

  it("criar com método citado pelo / manda methods no POST", async () => {
    const user = userEvent.setup();
    renderEditor("new");
    const metodo = corpus.methods[0];

    await user.type(screen.getByLabelText("Nome"), "Lente com método");
    await user.type(screen.getByLabelText("A lente (mock)"), `Usa 🔧 ${metodo.slug}.`);
    await user.click(screen.getByRole("button", { name: "Criar agente" }));

    await waitFor(() => expect(acervoFalso.criar).toHaveBeenCalled());
    const [corpo] = acervoFalso.criar.mock.calls[0];
    expect(corpo.uses_methods).toBe(true);
    expect(corpo.methods).toEqual([
      { method_slug: metodo.slug, purpose: "", modes: [], ordinal: 0 },
    ]);
  });

  it("slug fora do acervo cai no NotFound", async () => {
    renderEditor("nao-existe");
    expect(await screen.findByText(/não está na biblioteca/)).toBeInTheDocument();
  });

  /* Falhar em LER a ficha de um agente que existe não é "não está na biblioteca": o
     acervo o lista. Dizer o contrário mandaria a pessoa procurar um agente que está lá. */
  it("ficha que não carrega vira falha com Tentar de novo, não NotFound", async () => {
    const user = userEvent.setup();
    acervoFalso.fichaFalha = true;
    renderEditor(alvo.slug);

    expect(await screen.findByText("Não foi possível abrir este agente.")).toBeInTheDocument();
    expect(screen.queryByText(/não está na biblioteca/)).toBeNull();

    acervoFalso.fichaFalha = false;
    await user.click(screen.getByRole("button", { name: "Tentar de novo" }));
    expect(await screen.findByLabelText("Nome")).toHaveValue(alvo.name);
  });

  /* 23/10: o vínculo agente → dossiê se edita aqui. Antes o corpo devolvia `dossiers` do
     cru, intacto, e a tela só lia o repertório. */
  it("vincular e desvincular dossiês vai no corpo do PUT, sobre a lista crua", async () => {
    const user = userEvent.setup();
    await abrir(alvo.slug);

    await user.click(screen.getByRole("button", { name: "Desvincular dossie-do-cru" }));
    const novo = corpus.dossiers[0];
    await user.selectOptions(screen.getByLabelText("Vincular dossiê"), novo.slug);
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(acervoFalso.salvar).toHaveBeenCalled());
    const [, corpo] = acervoFalso.salvar.mock.calls[0];
    expect(corpo.dossiers).toEqual([{ dossier_slug: novo.slug, slices: [] }]);
    // O que a tela não modela continua vindo do cru.
    expect(corpo.default_knowledge).toEqual(["so-no-cru.md"]);
  });

  /* A ressalva da T17, corrigida: sem `useStudioDossiers` esta rota deixava
     `state.dossiers` vazio e o menu do `/` oferecia só métodos. */
  it("o menu do / oferece métodos E dossiês do acervo", async () => {
    await abrir(alvo.slug);

    const opcoes = screen.getByLabelText("A lente (mock)").getAttribute("data-opcoes") ?? "";
    expect(opcoes).toContain(`method:${corpus.methods[0].slug}`);
    expect(opcoes).toContain(`dossier:${corpus.dossiers[0].slug}`);
  });
});

describe("agent/create no reducer", () => {
  it("não sobrescreve agente existente", () => {
    // Guarda direta do reducer (o fluxo de UI bloqueia antes; isto pina o store).
    const estado = {
      squads: [],
      recipes: [],
      agents: [alvo],
      agentesCarregados: true,
      methods: [],
      dossiers: [],
      dossiersCarregados: true,
      revisionsBySquad: {},
      savedAtBySquad: {},
      versaoDoBancoPorSquad: {},
      persistidosNaAba: {},
      modulosEditados: {},
      arquivados: {},
      squadsExcluidos: {},
      agentesArquivados: {},
      agentesExcluidos: {},
      revisaoDoArquivo: 0,
      recursosLiberados: {
        agentes: false,
        metodos: false,
        dossies: false,
        participantes: false,
        gruposDePersona: false,
        squadsArquivados: false,
        agentesArquivados: false,
      },
    };
    // import dinâmico para não poluir o topo com o reducer.
    return import("../lib/studio-store").then(({ studioReducer }) => {
      const novo = studioReducer(estado, {
        type: "agent/create",
        agent: { ...alvo, description: "impostor" },
      });
      expect(novo).toBe(estado);
    });
  });
});
