import { describe, it, expect, vi, beforeEach } from "vitest";
import type { ReactNode, Ref } from "react";
import { useImperativeHandle } from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { RunModeProvider } from "@/providers/RunModeProvider";
import { CHALLENGE_THEMES, challengePrompt } from "./challenge-suggestions";

const navigate = vi.fn();
vi.mock("react-router", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useNavigate: () => navigate,
}));

// RunModeToggle dispara toast ao trocar de modo; mock evita ruído no jsdom.
vi.mock("sonner", () => ({
  toast: Object.assign(vi.fn(), { success: vi.fn() }),
}));

// Perfil demo-febraban controlado pelos testes. Sem este mock a HomeView
// derrubaria a suíte: `useIsDemoFebraban` cai em `useCanUseFeature`, que usa
// `useAuth` e `useTenant` — ambos LANÇAM fora dos seus providers, e este teste
// não os monta (nem deveria: são boot + fetch).
const profile = vi.hoisted(() => ({
  isDemoFebraban: false,
  // Cliente Febraban escolhido no seletor de clientes — liga só os desafios.
  isFebrabanTenant: false,
  canAiSquad: true,
  canPersonas: true,
  canQuali: true,
  // `useTenantScope().deferred` — true só para o `mjv-admin` sem cliente
  // escolhido (regra 9). Separado das duas flags de propósito: o recorte do
  // admin é o que decide a home SEM que nenhuma tool esteja revogada.
  semCliente: false,
  // `useIsMjvAdmin` — separado de `semCliente`: o admin COM cliente escolhido
  // também perde a barra do rodapé, e é esse o caso que o mock precisa isolar.
  isMjvAdmin: false,
  // O nome de quem está logado: é por ele que o aviso da fila sabe se a sessão é própria.
  userName: "Bia Lima",
}));
vi.mock("@/providers/demo-profile", () => ({
  useIsDemoFebraban: () => profile.isDemoFebraban,
  useIsFebrabanTenantSelected: () => profile.isFebrabanTenant,
}));
// Mesma razão do mock acima: `useCanUseFeature` cai em `useAuth`/`useTenant`.
// O mock responde POR CHAVE: a home lê duas flags (`ai_squad` decide qual home,
// `personas_sinteticas` decide o botão "Rodar pesquisa"), e um mock que
// devolvesse o mesmo booleano para as duas deixaria o teste do botão passar sem
// provar nada.
vi.mock("@/providers/AuthProvider", () => ({
  useCanUseFeature: (key: string) => {
    if (key === "ai_squad") return profile.canAiSquad;
    if (key === "personas_sinteticas") return profile.canPersonas;
    if (key === "pesquisa_quali") return profile.canQuali;
    return true;
  },
  useIsMjvAdmin: () => profile.isMjvAdmin,
  useAuth: () => ({ accessToken: "tok", user: { name: profile.userName } }),
}));

// A fila do cliente: a home só lê a lista de sessões (o hook e a rota têm teste próprio).
const fila = vi.hoisted(() => ({ sessoes: [] as unknown[], args: [] as unknown[] }));
vi.mock("@/features/aira-squad/lib/use-sessoes-do-cliente", () => ({
  useSessoesDoCliente: (args: unknown) => {
    fila.args.push(args);
    return { sessoes: fila.sessoes, pronta: true };
  },
}));

// `useTenantScope` chama `useTenant`, que LANÇA fora do TenantProvider — mesma
// razão dos mocks acima. A superfície mockada é a mesma de `App.routes.test.tsx`:
// só `deferred` importa aqui, mas devolver o objeto inteiro evita que um
// consumidor novo de `customerHeaders`/`scopeKey` receba `undefined` em silêncio.
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({ currentTenantId: profile.semCliente ? null : "t1" }),
  useTenantScope: () => ({
    deferred: profile.semCliente,
    customerHeaders: profile.semCliente ? undefined : { "x-customer-id": "t1" },
    scopeKey: profile.semCliente ? "" : "t1",
  }),
}));

// Anexos da home: o hook (fila, upload, SSE) tem teste próprio; aqui só importa
// o que a HomeView faz com o estado dele.
const attachments = vi.hoisted(() => ({
  hookArgs: [] as unknown[],
  state: {} as Record<string, unknown>,
}));
function resetAttachments() {
  attachments.hookArgs = [];
  attachments.state = {
    add: vi.fn(),
    remove: vi.fn(),
    statusById: {},
    documentIdByRef: {},
    readyIds: [],
    blocking: false,
    blockReason: undefined,
    notice: undefined,
    attachDisabledReason: undefined,
  };
}
vi.mock("./use-home-attachments", () => ({
  useHomeAttachments: (auth: unknown) => {
    attachments.hookArgs.push(auth);
    return attachments.state;
  },
}));

// Props de anexo que a HomeView repassa à barra (último render).
const barProps = vi.hoisted(() => ({ value: {} as Record<string, unknown> }));
const sentRefs = vi.hoisted(() => ({ value: undefined as unknown }));

// PromptBar real é pesado (Tiptap/slash); mock expõe o submit, o toolbarSlot
// (onde vive o RunModeToggle) e o `setText` do handle — este último é o que o
// ChallengeSuggestions chama via ref. Um mock sem `useImperativeHandle` deixa
// `promptRef.current` nulo e faria o teste do card passar sem provar nada.
const promptText = vi.hoisted(() => ({ value: "" }));
vi.mock("@/features/workspaces/components/PromptBar", () => ({
  PromptBar: ({
    onSubmit,
    toolbarSlot,
    ref,
    disabled,
    ...rest
  }: {
    onSubmit: (t: string, refs?: unknown) => void;
    toolbarSlot?: ReactNode;
    ref?: Ref<{ setText: (t: string) => void }>;
    disabled?: boolean;
  } & Record<string, unknown>) => {
    barProps.value = rest;
    useImperativeHandle(ref, () => ({
      setText: (t: string) => {
        promptText.value = t;
      },
    }));
    return (
      <div>
        {toolbarSlot}
        <button
          data-testid="send"
          disabled={disabled}
          // Não respeita `submitBlockedReason`: prova a guarda da própria HomeView.
          onClick={() => onSubmit("Reduzir filas no caixa", sentRefs.value)}
        >
          send
        </button>
      </div>
    );
  },
}));

import { HomeView } from "./HomeView";

function renderHome() {
  return render(
    <RunModeProvider>
      <MemoryRouter>
        <HomeView />
      </MemoryRouter>
    </RunModeProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  profile.isDemoFebraban = false;
  profile.isFebrabanTenant = false;
  profile.canAiSquad = true;
  profile.canPersonas = true;
  profile.canQuali = true;
  profile.semCliente = false;
  profile.isMjvAdmin = false;
  profile.userName = "Bia Lima";
  fila.sessoes = [];
  fila.args = [];
  promptText.value = "";
  barProps.value = {};
  sentRefs.value = undefined;
  resetAttachments();
});

describe("HomeView", () => {
  it("submit leva o desafio pra triagem", () => {
    renderHome();
    fireEvent.click(screen.getByTestId("send"));
    expect(navigate).toHaveBeenCalledWith(
      "/canvas/triage",
      expect.objectContaining({
        state: expect.objectContaining({ prompt: "Reduzir filas no caixa" }),
      }),
    );
  });

  /* Com `RUN_MODE_TOGGLE_ENABLED` desligada o seletor de modo não aparece no composer da
     home: toda sessão nasce em Manual. O seletor ligado é coberto em `RunModeToggle.test`. */
  it("sem o seletor de modo no composer enquanto a flag está desligada", () => {
    renderHome();
    expect(screen.queryByRole("button", { name: /Modo de execução/ })).not.toBeInTheDocument();
  });

  describe("desafios sugeridos (perfil demo-febraban)", () => {
    it("com o perfil desligado, 'Me sugira um desafio' não está no documento", () => {
      renderHome();
      expect(
        screen.queryByRole("button", { name: /Me sugira um desafio/i }),
      ).not.toBeInTheDocument();
    });

    it("com o perfil ligado, o gatilho de desafios aparece", () => {
      profile.isDemoFebraban = true;
      renderHome();
      expect(screen.getByRole("button", { name: /Me sugira um desafio/i })).toBeInTheDocument();
    });

    it("com o cliente Febraban escolhido no seletor, o gatilho aparece sem o perfil", () => {
      profile.isFebrabanTenant = true;
      renderHome();
      expect(screen.getByRole("button", { name: /Me sugira um desafio/i })).toBeInTheDocument();
    });

    it("com o cliente Febraban escolhido, o card preenche o PromptBar", () => {
      profile.isFebrabanTenant = true;
      renderHome();

      fireEvent.click(screen.getByRole("button", { name: /Me sugira um desafio/i }));
      const target = CHALLENGE_THEMES[0].suggestions[0];
      fireEvent.click(screen.getByText(target.title));

      expect(promptText.value).toBe(challengePrompt(target));
    });

    it("clicar num card de desafio chama setText do PromptBar com o prompt", () => {
      profile.isDemoFebraban = true;
      renderHome();

      fireEvent.click(screen.getByRole("button", { name: /Me sugira um desafio/i }));
      const target = CHALLENGE_THEMES[0].suggestions[0];
      fireEvent.click(screen.getByText(target.title));

      expect(promptText.value).toBe(challengePrompt(target));
      // Preencher não envia: a triagem só abre pelo submit explícito.
      expect(navigate).not.toHaveBeenCalled();
    });
  });
});

// Regra 7 de feature-flags-tools.md: a barra é a entrada do AI Squad que NÃO
// passa pela sidebar, então esconder só o menu deixaria o cliente com a tool
// revogada chegando ao squad pelo caminho mais usado. Em vez de desabilitar a
// barra, a home inteira troca: vira a das Personas Sintéticas, a órbita de
// avatares, e a barra passa a conversar com a Flint pelo /chat.
describe("HomeView — AI Squad revogado", () => {
  it("a home vira a órbita das Personas", () => {
    profile.canAiSquad = false;
    renderHome();

    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Conheça seu público e teste conceitos" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Seja preditivo e acelere a tomada de decisões com base em evidências."),
    ).toBeInTheDocument();
  });

  it("nada da home do squad sobra", () => {
    profile.canAiSquad = false;
    renderHome();

    expect(screen.queryByText("Especialistas a postos para te ajudar")).not.toBeInTheDocument();
    expect(screen.queryByText("AI Squads desativados pelo admin")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Modo de execução/ })).not.toBeInTheDocument();
  });

  // A barra do /chat está OCULTA por decisão de produto (`CHAT_BAR_OCULTA`),
  // não removida: com as duas tools ligadas a órbita fica sem ela.
  it("a barra do chat está oculta, mesmo com Personas ligada", () => {
    profile.canAiSquad = false;
    renderHome();

    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Pergunte algo à Flint")).not.toBeInTheDocument();
  });

  it("o convite da órbita leva à pesquisa quali", () => {
    profile.canAiSquad = false;
    renderHome();

    fireEvent.click(screen.getByRole("button", { name: "Rodar pesquisa" }));
    expect(navigate).toHaveBeenCalledWith("/quali/setup");
  });

  // `/quali/setup` está atrás do RequireFeature das Personas: sem a tool o
  // botão só levaria ao redirect do guard. A órbita e os textos ficam.
  it("sem a tool de Personas, o convite some e a órbita fica", () => {
    profile.canAiSquad = false;
    profile.canPersonas = false;
    renderHome();

    expect(screen.queryByRole("button", { name: "Rodar pesquisa" })).not.toBeInTheDocument();
    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Conheça seu público e teste conceitos" }),
    ).toBeInTheDocument();
  });

  // A Quali é recurso de Personas: desligada pelo mjv-admin, o convite some
  // da home — a órbita e os textos ficam.
  it("com a Quali desligada, o convite 'Rodar pesquisa' fica oculto", () => {
    profile.canAiSquad = false;
    profile.canQuali = false;
    renderHome();

    expect(screen.queryByRole("button", { name: "Rodar pesquisa" })).not.toBeInTheDocument();
    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Conheça seu público e teste conceitos" }),
    ).toBeInTheDocument();
  });

  // Com as DUAS tools revogadas não sobra convite: a barra some junto com o
  // botão. Ela é o único elemento interativo restante, e convidaria a conversar
  // sobre personas que este usuário não pode gerar nem entrevistar.
  it("sem AI Squads E sem Personas, a barra some", () => {
    profile.canAiSquad = false;
    profile.canPersonas = false;
    renderHome();

    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Pergunte algo à Flint")).not.toBeInTheDocument();
  });

  // Com a barra oculta, o convite segue sendo a única entrada da órbita.
  it("só o AI Squads revogado mantém o convite, sem a barra", () => {
    profile.canAiSquad = false;
    profile.canPersonas = true;
    renderHome();

    expect(screen.getByRole("button", { name: "Rodar pesquisa" })).toBeInTheDocument();
    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
  });

  it("as sugestões de desafio do demo não aparecem", () => {
    profile.isDemoFebraban = true;
    profile.canAiSquad = false;
    renderHome();
    expect(screen.queryByText("Me sugira um desafio")).not.toBeInTheDocument();
  });

  it("com a tool ligada, a home segue a dos especialistas", () => {
    renderHome();

    expect(screen.queryByTestId("home-hero-orbit")).not.toBeInTheDocument();
    expect(screen.getByText("Especialistas a postos para te ajudar")).toBeInTheDocument();
    expect(screen.getByTestId("send")).not.toBeDisabled();
  });

  // A tool de Personas não mexe na home do squad: só o botão da órbita depende
  // dela. Sem este caso, gatear o ramo errado passaria despercebido.
  it("sem Personas mas com o squad, a home dos especialistas não muda", () => {
    profile.canPersonas = false;
    renderHome();

    expect(screen.getByText("Especialistas a postos para te ajudar")).toBeInTheDocument();
    expect(screen.queryByTestId("home-hero-orbit")).not.toBeInTheDocument();
  });
});

// Regra 9 de feature-flags-tools.md: o `mjv-admin` sem cliente escolhido não
// opera as tools em nome de ninguém. A sidebar já recortava as três tools por
// essa condição; a home passa a recortar as duas flags dela — e o recorte vale
// com as duas tools LIGADAS, que é o estado real desse usuário (`mjv-*` sem
// cliente vê tudo ligado pelo escape do `CLIENT_TOOLS`).
describe("HomeView — mjv-admin sem cliente escolhido", () => {
  it("com as duas tools ligadas, a home é a órbita das Personas", () => {
    profile.semCliente = true;
    renderHome();

    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Conheça seu público e teste conceitos" }),
    ).toBeInTheDocument();
    expect(
      screen.getByText("Seja preditivo e acelere a tomada de decisões com base em evidências."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Especialistas a postos para te ajudar")).not.toBeInTheDocument();
  });

  it("o botão 'Rodar pesquisa' não aparece", () => {
    profile.semCliente = true;
    renderHome();

    expect(screen.queryByRole("button", { name: "Rodar pesquisa" })).not.toBeInTheDocument();
  });

  // Decisão do usuário, 22/09/2026: a barra some junto. Depois de a regra 10
  // tirar "Novo chat" do menu desse usuário, mantê-la aqui devolveria por outra
  // porta o chat que a regra 10 retirou.
  it("a barra do rodapé também não aparece", () => {
    profile.semCliente = true;
    profile.isMjvAdmin = true;
    renderHome();

    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Pergunte algo à Flint")).not.toBeInTheDocument();
  });

  // O recorte é do cliente, não do perfil de demo: sem este caso, gatear pela
  // flag errada passaria despercebido.
  it("as sugestões de desafio do demo não aparecem", () => {
    profile.semCliente = true;
    profile.isDemoFebraban = true;
    renderHome();

    expect(screen.queryByText("Me sugira um desafio")).not.toBeInTheDocument();
  });

  // Escolher o cliente é a saída: a home volta a seguir as flags DELE, como a
  // tabela da regra 9 promete. Sem este caso, um recorte por role (em vez de
  // por cliente) passaria verde.
  it("com cliente escolhido, a home volta a ser a dos especialistas", () => {
    profile.semCliente = false;
    renderHome();

    expect(screen.getByText("Especialistas a postos para te ajudar")).toBeInTheDocument();
    expect(screen.queryByTestId("home-hero-orbit")).not.toBeInTheDocument();
    expect(screen.getByTestId("send")).not.toBeDisabled();
  });

  // Com cliente escolhido e AI Squads revogada para ele, o convite volta: o
  // recorte do admin não pode deixar o botão morto no caso da regra 7.
  it("com cliente escolhido e squad revogado, o convite 'Rodar pesquisa' volta", () => {
    profile.semCliente = false;
    profile.canAiSquad = false;
    renderHome();

    expect(screen.getByRole("button", { name: "Rodar pesquisa" })).toBeInTheDocument();
  });
});

// O `mjv-admin` com cliente escolhido e AI Squads revogada para ele cai na
// home-órbita (regra 7), mas sem a barra do rodapé: a regra 10 já tirou "Novo
// chat" do menu dele, e a barra devolveria o chat por outra porta.
describe("HomeView — mjv-admin com cliente sem AI Squads", () => {
  it("a barra do rodapé não aparece", () => {
    profile.isMjvAdmin = true;
    profile.canAiSquad = false;
    renderHome();

    expect(screen.getByTestId("home-hero-orbit")).toBeInTheDocument();
    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
  });

  // O recorte é só da barra: o convite segue a tool de Personas do cliente.
  it("o convite 'Rodar pesquisa' continua", () => {
    profile.isMjvAdmin = true;
    profile.canAiSquad = false;
    renderHome();

    expect(screen.getByRole("button", { name: "Rodar pesquisa" })).toBeInTheDocument();
  });

  // Com AI Squads ligada para o cliente, a barra é a do squad (triagem) e fica.
  it("com AI Squads ligada, a barra de desafio segue", () => {
    profile.isMjvAdmin = true;
    renderHome();

    expect(screen.getByText("Especialistas a postos para te ajudar")).toBeInTheDocument();
    expect(screen.getByTestId("send")).toBeInTheDocument();
  });

  // A barra da órbita está oculta para todos (`CHAT_BAR_OCULTA`), inclusive o
  // `customer-*` sem squad, que pela regra 7 a veria.
  it("para quem não é mjv-admin, a barra da órbita também está oculta", () => {
    profile.canAiSquad = false;
    renderHome();

    expect(screen.queryByTestId("send")).not.toBeInTheDocument();
  });
});

// Spec `home-anexos-resumo-no-desafio` (W6): a barra do squad sobe os anexos ao
// RAG do cliente e a triagem recebe só os ids prontos.
describe("HomeView — anexos da home", () => {
  it("liga a barra ao hook com o token e o cliente da sessão", () => {
    renderHome();

    expect(attachments.hookArgs[attachments.hookArgs.length - 1]).toEqual({ token: "tok", customerId: "t1" });
    expect(barProps.value.onAttach).toBe(attachments.state.add);
    expect(barProps.value.onRemoveAttachment).toBe(attachments.state.remove);
    expect(barProps.value.attachmentStatus).toBe(attachments.state.statusById);
    expect(barProps.value.attachAccept).toBe(".pdf,.docx,.md,.txt");
    expect(barProps.value.canAttach).toBe(true);
  });

  it("o state da navegação leva os attachmentIds prontos e o documentId no ref", () => {
    attachments.state.readyIds = ["doc-1"];
    attachments.state.documentIdByRef = { "ref-1": "doc-1" };
    sentRefs.value = [
      { kind: "file", id: "ref-1", name: "a.pdf", size: 10 },
      { kind: "space", id: "sp-1", name: "Espaço" },
    ];
    renderHome();

    fireEvent.click(screen.getByTestId("send"));

    expect(navigate).toHaveBeenCalledWith(
      "/canvas/triage",
      expect.objectContaining({
        state: expect.objectContaining({
          attachmentIds: ["doc-1"],
          attachments: [
            { kind: "file", id: "ref-1", name: "a.pdf", size: 10, documentId: "doc-1" },
            { kind: "space", id: "sp-1", name: "Espaço" },
          ],
        }),
      }),
    );
  });

  it("sem anexo, attachmentIds vai vazio", () => {
    renderHome();
    fireEvent.click(screen.getByTestId("send"));
    expect(navigate.mock.calls[0][1].state.attachmentIds).toEqual([]);
  });

  it("com anexo processando, o envio fica bloqueado", () => {
    attachments.state.blocking = true;
    attachments.state.blockReason = "Aguarde os anexos terminarem de processar";
    renderHome();

    expect(barProps.value.submitBlockedReason).toBe("Aguarde os anexos terminarem de processar");
    fireEvent.click(screen.getByTestId("send"));
    expect(navigate).not.toHaveBeenCalled();
  });

  it("com anexos indisponíveis (503), o clipe sai e a dica aparece", () => {
    attachments.state.attachDisabledReason = "Anexos indisponíveis no momento";
    renderHome();

    expect(barProps.value.canAttach).toBe(false);
    expect(screen.getByText("Anexos indisponíveis no momento")).toBeInTheDocument();
  });

  it("o aviso da fila aparece como dica", () => {
    attachments.state.notice = "Limite de 20 anexos";
    renderHome();
    expect(screen.getByText("Limite de 20 anexos")).toBeInTheDocument();
  });
});

/* Itens 1 e 2: o cliente roda uma sessão por vez, e a home avisa da fila ANTES do envio.
   COM e SEM os campos opcionais do motor (`created_by_name`, `holds_slot`). */
describe("HomeView — aviso da fila antes de enviar", () => {
  const sessao = (over: Record<string, unknown>) => ({
    id: "s1",
    squad: "Squad",
    recipe: "r",
    challenge: "Desafio",
    status: "running",
    created: "2026-11-19T12:00:00Z",
    ...over,
  });
  const aviso = () => screen.queryByRole("status");

  it("sem sessão em andamento no cliente, não há aviso", () => {
    fila.sessoes = [sessao({ status: "done" })];
    renderHome();
    expect(aviso()).not.toBeInTheDocument();
  });

  it("H2: sessão do time em andamento, SEM o nome de quem criou", () => {
    fila.sessoes = [sessao({})];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Seu time já tem uma sessão em andamento. Ao enviar um desafio agora, você entra na fila de espera.",
    );
    expect(screen.queryByRole("button", { name: "Abrir sessão pausada" })).not.toBeInTheDocument();
  });

  it("H1: sessão do time em andamento, COM o nome de quem criou", () => {
    fila.sessoes = [sessao({ created_by_name: "Ana Souza" })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "A sessão de Ana está em andamento. Ao enviar um desafio agora, você entra na fila de espera.",
    );
  });

  it("H4: a sessão em andamento é de quem está logado", () => {
    fila.sessoes = [sessao({ status: "awaiting", created_by_name: "Bia Lima" })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Você já tem uma sessão em andamento. Ao enviar um novo desafio, ele entra na fila de espera.",
    );
  });

  it("H3: em andamento e mais sessões na fila", () => {
    fila.sessoes = [sessao({}), sessao({ id: "q1", status: "queued", queue_position: 1 })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Seu time tem 1 sessão em andamento e 1 na fila. Ao enviar um desafio agora, você entra no fim da fila.",
    );
  });

  it("o aviso não bloqueia: enviar continua levando o desafio à triagem", () => {
    fila.sessoes = [sessao({})];
    renderHome();
    fireEvent.click(screen.getByTestId("send"));
    expect(navigate).toHaveBeenCalledWith(
      "/canvas/triage",
      expect.objectContaining({ state: expect.objectContaining({ prompt: "Reduzir filas no caixa" }) }),
    );
  });

  it("H5 e H9: pausada própria que guarda a vez, COM prazo, e o botão abre a sala dela", () => {
    fila.sessoes = [sessao({ id: "pausada-1", status: "paused", created_by_name: "Bia Lima", holds_slot: true })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Você tem uma sessão pausada. Ao enviar um novo desafio, ele começa em até 10 min.",
    );

    fireEvent.click(screen.getByRole("button", { name: "Abrir sessão pausada" }));
    expect(navigate).toHaveBeenCalledWith("/canvas/pausada-1/arquivos");
  });

  it("H6: pausada própria SEM holds_slot não promete prazo, e o botão continua", () => {
    fila.sessoes = [sessao({ id: "pausada-1", status: "paused", created_by_name: "Bia Lima" })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Você tem uma sessão pausada. Ao enviar um novo desafio, ele entra na fila de espera.",
    );
    expect(screen.getByRole("button", { name: "Abrir sessão pausada" })).toBeInTheDocument();
  });

  it("H7 e H8: pausada do time, COM e SEM holds_slot, sem o botão", () => {
    fila.sessoes = [sessao({ status: "paused", created_by_name: "Ana Souza", holds_slot: true })];
    const tela = renderHome();
    expect(aviso()).toHaveTextContent(
      "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera e começa em até 10 min.",
    );
    expect(screen.queryByRole("button", { name: "Abrir sessão pausada" })).not.toBeInTheDocument();
    tela.unmount();

    fila.sessoes = [sessao({ status: "paused" })];
    renderHome();
    expect(aviso()).toHaveTextContent(
      "Seu time tem uma sessão pausada. Ao enviar um desafio agora, você entra na fila de espera.",
    );
  });

  it("a fila só é lida na home do squad", () => {
    renderHome();
    expect(fila.args[fila.args.length - 1]).toEqual(expect.objectContaining({ ativo: true }));

    fila.args = [];
    profile.canAiSquad = false;
    fila.sessoes = [sessao({})];
    renderHome();
    expect(fila.args[fila.args.length - 1]).toEqual(expect.objectContaining({ ativo: false }));
    expect(screen.queryByText(/Seu time já tem uma sessão/)).not.toBeInTheDocument();
  });
});
