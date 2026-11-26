/**
 * ReviewAttributesView — orquestração do wizard de criação de grupo.
 *
 * Arquivo separado do `ReviewAttributesView.test.tsx` (que exercita o reset do
 * create-new contra os passos REAIS) porque aqui os dois passos são duplos: o
 * alvo é o que a VIEW faz — chamar o motor de atributos, criar o grupo, consumir
 * o SSE e decidir se navega — não o que os formulários pintam (BriefingStep e
 * AttributesStep têm testes próprios).
 *
 * ⚠️ Regra do SSE nesta base: **fim de stream ≠ sucesso**. Um stream que fecha
 * sem o terminal `concluido` é `interrompido` e NÃO pode navegar — há um teste
 * dedicado a isso abaixo.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router";

const navigateMock = vi.hoisted(() => vi.fn());
vi.mock("react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-router")>();
  return { ...actual, useNavigate: () => navigateMock };
});

vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return { ...actual, useAuth: () => ({ accessToken: "test-token" }) };
});

/** Escopo de cliente que o wizard carimba em cada chamada ao motor. */
const ESCOPO = { "x-customer-id": "c1" };
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return {
    ...actual,
    useTenantScope: () => ({
      deferred: false,
      customerHeaders: { "x-customer-id": "c1" },
      scopeKey: "c1",
    }),
  };
});

const toastError = vi.hoisted(() => vi.fn());
const toastSuccess = vi.hoisted(() => vi.fn());
vi.mock("sonner", () => ({ toast: { error: toastError, success: toastSuccess } }));

const gerarAtributos = vi.hoisted(() => vi.fn());
const criarGrupo = vi.hoisted(() => vi.fn());
const deleteGrupo = vi.hoisted(() => vi.fn());
vi.mock("@/features/synthetic-users/services/personas-api", () => ({
  personasApi: { gerarAtributos, criarGrupo, deleteGrupo },
}));

/** Flag de rollout, mutável entre testes (a view lê a constante de @/lib/env). */
const envFlags = vi.hoisted(() => ({ PERSONAS_ASYNC_ENABLED: false }));
vi.mock("@/lib/env", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/env")>();
  return {
    ...actual,
    get PERSONAS_ASYNC_ENABLED() {
      return envFlags.PERSONAS_ASYNC_ENABLED;
    },
  };
});

const solicitarOrquestracao = vi.hoisted(() => vi.fn());
const orquestracaoEventSource = vi.hoisted(() => vi.fn());
vi.mock("@/features/synthetic-users/services/personas-orquestracao", () => ({
  solicitarOrquestracao,
  orquestracaoEventSource,
}));

const fetchGerarDiretoTicket = vi.hoisted(() => vi.fn());
/** Handlers do stream capturados pelo duplo — o teste dirige o progresso. */
const sse = vi.hoisted(() => ({
  onProgress: null as ((c: Record<string, unknown>) => void) | null,
  signal: null as AbortSignal | null,
}));
const gerarDiretoEventSource = vi.hoisted(() => vi.fn());
vi.mock("@/features/synthetic-users/services/personas-sse", () => ({
  fetchGerarDiretoTicket,
  gerarDiretoEventSource,
}));

/** Briefing duplo: expõe o form como campos controlados mínimos. */
vi.mock("./steps/BriefingStep", () => ({
  BriefingStep: ({
    value,
    onChange,
    onContinue,
    isSubmitting,
  }: {
    value: { name: string; descricao: string; audience: string };
    onChange: (v: Record<string, unknown>) => void;
    onContinue: () => void;
    isSubmitting?: boolean;
  }) => (
    <div data-testid="briefing" data-submitting={String(!!isSubmitting)}>
      <button
        data-testid="fill-briefing"
        onClick={() =>
          onChange({
            ...value,
            name: "Clientes do varejo",
            descricao: "compram no fim de semana",
            contexto: "  app de fidelidade  ",
            participantes: 5,
            tags: ["varejo"],
          })
        }
      >
        preencher
      </button>
      <button data-testid="to-b2b" onClick={() => onChange({ ...value, audience: "b2b" })}>
        B2B
      </button>
      <button data-testid="to-b2c" onClick={() => onChange({ ...value, audience: "b2c" })}>
        B2C
      </button>
      <button data-testid="continue" onClick={onContinue}>
        continuar
      </button>
    </div>
  ),
}));

/** Atributos duplo: sonda dos chips (globais e do grupo) + gatilhos de cada
    handler que a view passa pra baixo. */
vi.mock("./steps/AttributesStep", () => ({
  AttributesStep: ({
    audience,
    groups,
    attributes,
    getGroupAttrs,
    onUpdateChip,
    onUpdateChipLabel,
    onRemoveChip,
    onRestoreChip,
    onAddChip,
    onUpdateGroupChip,
    onUpdateGroupChipLabel,
    onRemoveGroupChip,
    onRestoreGroupChip,
    onAddGroupChip,
    onGenerate,
    isProcessing,
  }: Record<string, never> & {
    audience: string;
    groups: Array<{ id: string }>;
    attributes: Array<{ id: string; label: string; value: string }>;
    getGroupAttrs: (id: string) => Array<{ id: string; label: string; value: string }>;
    onUpdateChip: (id: string, value: string) => void;
    onUpdateChipLabel: (id: string, label: string) => void;
    onRemoveChip: (id: string) => void;
    onRestoreChip: (chip: unknown) => void;
    onAddChip: (chip: unknown) => void;
    onUpdateGroupChip: (gid: string, id: string, value: string) => void;
    onUpdateGroupChipLabel: (gid: string, id: string, label: string) => void;
    onRemoveGroupChip: (gid: string, id: string) => void;
    onRestoreGroupChip: (gid: string, chip: unknown) => void;
    onAddGroupChip: (gid: string, chip: unknown) => void;
    onGenerate: () => void;
    isProcessing?: boolean;
  }) => {
    const gid = groups[0]?.id ?? "";
    const chips = gid ? getGroupAttrs(gid) : attributes;
    const NEW = { id: "novo", label: "Novo", value: "v", type: "freetext", category: "demographic" };
    return (
      <div
        data-testid="attributes"
        data-audience={audience}
        data-group={gid}
        data-processing={String(!!isProcessing)}
        data-chips={chips.map((c) => `${c.id}=${c.label}:${c.value}`).join("|")}
      >
        <button data-testid="edit-value" onClick={() => onUpdateChip("faixa_etaria", "30-40")}>
          valor
        </button>
        <button data-testid="edit-label" onClick={() => onUpdateChipLabel("faixa_etaria", "Idade")}>
          rótulo
        </button>
        <button data-testid="remove" onClick={() => onRemoveChip("faixa_etaria")}>
          remover
        </button>
        <button
          data-testid="restore"
          onClick={() => onRestoreChip({ ...NEW, id: "faixa_etaria", label: "Faixa etária" })}
        >
          desfazer
        </button>
        <button data-testid="add" onClick={() => onAddChip(NEW)}>
          adicionar
        </button>
        <button
          data-testid="g-edit-value"
          onClick={() => onUpdateGroupChip(gid, "faixa_etaria", "30-40")}
        >
          valor do grupo
        </button>
        <button
          data-testid="g-edit-label"
          onClick={() => onUpdateGroupChipLabel(gid, "faixa_etaria", "Idade")}
        >
          rótulo do grupo
        </button>
        <button data-testid="g-remove" onClick={() => onRemoveGroupChip(gid, "faixa_etaria")}>
          remover do grupo
        </button>
        <button
          data-testid="g-restore"
          onClick={() =>
            onRestoreGroupChip(gid, { ...NEW, id: "faixa_etaria", label: "Faixa etária" })
          }
        >
          desfazer no grupo
        </button>
        <button data-testid="g-add" onClick={() => onAddGroupChip(gid, NEW)}>
          adicionar no grupo
        </button>
        <button data-testid="generate" onClick={onGenerate}>
          gerar
        </button>
      </div>
    );
  },
}));

/** Sidebar duplo: só a contagem de atributos e o passo corrente interessam. */
vi.mock("./components/PersonasCreationSidebar", () => ({
  PersonasCreationSidebar: ({
    currentStep,
    attributesCount,
    onEditStep,
  }: {
    currentStep: string;
    attributesCount: number;
    onEditStep: (s: string) => void;
  }) => (
    <div data-testid="sidebar" data-step={currentStep} data-count={String(attributesCount)}>
      <button data-testid="back-to-briefing" onClick={() => onEditStep("briefing")}>
        voltar
      </button>
    </div>
  ),
}));

import { ReviewAttributesView } from "./ReviewAttributesView";
import { ApiError } from "@/lib/api";
import { ReviewProvider, useReview, type ReviewState } from "@/providers/ReviewContext";

/** Sonda do estado global: é nele que a view publica o resultado do wizard. */
function ReviewProbe() {
  const { review, isProcessing, processingProgress } = useReview();
  return (
    <div
      data-testid="review"
      data-name={review?.name ?? ""}
      data-phase={review?.phase ?? ""}
      data-groups={(review?.groups ?? []).map((g) => g.id).join(",")}
      data-contexto={review?.contextoProduto ?? ""}
      data-processing={String(isProcessing)}
      data-progress={String(Math.round(processingProgress))}
    />
  );
}

const review = () => screen.getByTestId("review");
const attrs = () => screen.getByTestId("attributes");

const ATRIBUTOS_RESP = {
  tipo_publico: "B2C",
  nome_grupo: "Clientes do varejo",
  resumo_grupo: "r",
  resumo_contexto_produto: "c",
  categorias: [
    {
      id: "demograficos",
      nome: "Demográficos",
      atributos: [
        { id: "faixa_etaria", nome: "Faixa etária", tags: ["25-34", "35-44"] },
        { id: "cidade", nome: "Cidade", tags: ["São Paulo"] },
      ],
    },
  ],
};

function renderView(startAt: "briefing" | "attributes" = "briefing", seed: ReviewState | null = null) {
  return render(
    <MemoryRouter initialEntries={["/personas/briefing"]}>
      <ReviewProvider initialReview={seed}>
        <ReviewProbe />
        <ReviewAttributesView descricao="" objetivos="objetivo da pesquisa" startAt={startAt} />
      </ReviewProvider>
    </MemoryRouter>,
  );
}

/** Percorre o briefing até os atributos, com o motor devolvendo os chips. */
async function goToAttributes() {
  renderView("briefing");
  fireEvent.click(screen.getByTestId("fill-briefing"));
  fireEvent.click(screen.getByTestId("continue"));
  await screen.findByTestId("attributes");
}

beforeEach(() => {
  vi.clearAllMocks();
  envFlags.PERSONAS_ASYNC_ENABLED = false;
  solicitarOrquestracao.mockResolvedValue({ job_id: "job-1", ticket: "tk-async", expires_in: 1800 });
  orquestracaoEventSource.mockResolvedValue({ status: "concluido" });
  gerarAtributos.mockResolvedValue(ATRIBUTOS_RESP);
  criarGrupo.mockResolvedValue({ id: "uuid-do-grupo" });
  deleteGrupo.mockResolvedValue(undefined);
  fetchGerarDiretoTicket.mockResolvedValue({ ticket: "tk-1", expires_in: 60 });
  gerarDiretoEventSource.mockImplementation(
    (_ticket: string, opts: { onProgress: (c: Record<string, unknown>) => void; signal: AbortSignal }) => {
      sse.onProgress = opts.onProgress;
      sse.signal = opts.signal;
      return Promise.resolve({ status: "concluido" });
    },
  );
});

describe("ReviewAttributesView — briefing gera os atributos", () => {
  it("envia o briefing ao motor e abre a etapa de atributos com os chips", async () => {
    await goToAttributes();

    expect(gerarAtributos).toHaveBeenCalledWith("test-token", {
      quantidade: 5,
      instrucoes: "compram no fim de semana",
      tipo_publico: "B2C",
      nome_grupo: "Clientes do varejo",
      perfil_personas: "compram no fim de semana",
      // O contexto é aparado antes de subir (e vira null quando só espaços).
      contexto_produto: "app de fidelidade",
    }, ESCOPO);
    expect(attrs().dataset.chips).toBe(
      "faixa_etaria=Faixa etária:25-34 | 35-44|cidade=Cidade:São Paulo",
    );
    // O grupo nasce com o id local (= nome do briefing); o UUID real só vem na geração.
    expect(review().dataset.groups).toBe("Clientes do varejo");
    expect(review().dataset.phase).toBe("attributes");
    expect(review().dataset.contexto).toBe("app de fidelidade");
    expect(screen.getByTestId("sidebar").dataset.count).toBe("2");
  });

  it("público B2B sobe como tipo_publico B2B", async () => {
    renderView("briefing");
    fireEvent.click(screen.getByTestId("fill-briefing"));
    fireEvent.click(screen.getByTestId("to-b2b"));
    fireEvent.click(screen.getByTestId("continue"));

    await waitFor(() => expect(gerarAtributos).toHaveBeenCalled());
    expect(gerarAtributos.mock.calls[0][1].tipo_publico).toBe("B2B");
  });

  it("falha do motor avisa e mantém o usuário no briefing", async () => {
    gerarAtributos.mockRejectedValueOnce(new Error("500"));
    renderView("briefing");
    fireEvent.click(screen.getByTestId("fill-briefing"));

    fireEvent.click(screen.getByTestId("continue"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "Não foi possível gerar os atributos. Tente novamente.",
      ),
    );
    expect(screen.getByTestId("briefing")).toBeInTheDocument();
    expect(screen.queryByTestId("attributes")).not.toBeInTheDocument();
    // O botão volta a ficar clicável (o finally desliga o submitting).
    expect(screen.getByTestId("briefing").dataset.submitting).toBe("false");
  });

  it("voltar ao briefing pela sidebar reabre o passo", async () => {
    await goToAttributes();

    fireEvent.click(screen.getByTestId("back-to-briefing"));

    expect(screen.getByTestId("briefing")).toBeInTheDocument();
    expect(screen.getByTestId("sidebar").dataset.step).toBe("briefing");
  });
});

/* O público só é trocado no briefing (é lá que o Tabs B2C/B2B vive), e é lá que
   o efeito de sincronia roda — por isso a sonda aqui é a CONTAGEM da sidebar,
   que aparece nos dois passos, e não os chips do AttributesStep. */
describe("ReviewAttributesView — chips B2B seguem o público do briefing", () => {
  /** Os 4 campos que o schema da etapa 1 exige quando `tipo_perfil === "B2B"`. */
  const B2B_COUNT = 4;
  const count = () => screen.getByTestId("sidebar").dataset.count;

  it("virar B2B injeta os campos obrigatórios do schema; voltar a B2C os remove", () => {
    renderView("briefing");
    expect(count()).toBe("0");

    fireEvent.click(screen.getByTestId("to-b2b"));
    expect(count()).toBe(String(B2B_COUNT));

    fireEvent.click(screen.getByTestId("to-b2c"));
    expect(count()).toBe("0");
  });

  it("a injeção é idempotente: reentrar em B2B não duplica chip nenhum", () => {
    renderView("briefing");

    fireEvent.click(screen.getByTestId("to-b2b"));
    fireEvent.click(screen.getByTestId("to-b2c"));
    fireEvent.click(screen.getByTestId("to-b2b"));

    expect(count()).toBe(String(B2B_COUNT));
  });

  it("chips do grupo também acompanham o público, sem perder os do motor", async () => {
    await goToAttributes();
    expect(count()).toBe("2");

    fireEvent.click(screen.getByTestId("back-to-briefing"));
    fireEvent.click(screen.getByTestId("to-b2b"));

    // Os 2 do motor continuam no grupo; os 4 do schema B2B entram no MESMO grupo.
    expect(count()).toBe(String(2 + B2B_COUNT));

    fireEvent.click(screen.getByTestId("to-b2c"));
    expect(count()).toBe("2");
  });
});

describe("ReviewAttributesView — edição dos chips", () => {
  it("no grupo: editar valor e rótulo, remover, desfazer e adicionar", async () => {
    await goToAttributes();

    fireEvent.click(screen.getByTestId("g-edit-value"));
    expect(attrs().dataset.chips).toContain("faixa_etaria=Faixa etária:30-40");

    fireEvent.click(screen.getByTestId("g-edit-label"));
    expect(attrs().dataset.chips).toContain("faixa_etaria=Idade:30-40");

    fireEvent.click(screen.getByTestId("g-remove"));
    expect(attrs().dataset.chips).not.toContain("faixa_etaria");
    expect(screen.getByTestId("sidebar").dataset.count).toBe("1");

    fireEvent.click(screen.getByTestId("g-restore"));
    expect(attrs().dataset.chips).toContain("faixa_etaria=Faixa etária:v");

    fireEvent.click(screen.getByTestId("g-add"));
    expect(attrs().dataset.chips).toContain("novo=Novo:v");
    expect(screen.getByTestId("sidebar").dataset.count).toBe("3");
  });

  it("sem grupo: os mesmos gestos valem na lista global", async () => {
    renderView("attributes");
    fireEvent.click(screen.getByTestId("add"));
    expect(attrs().dataset.chips).toBe("novo=Novo:v");

    fireEvent.click(screen.getByTestId("restore"));
    fireEvent.click(screen.getByTestId("edit-value"));
    fireEvent.click(screen.getByTestId("edit-label"));
    expect(attrs().dataset.chips).toContain("faixa_etaria=Idade:30-40");
    expect(screen.getByTestId("sidebar").dataset.count).toBe("2");

    fireEvent.click(screen.getByTestId("remove"));
    expect(attrs().dataset.chips).toBe("novo=Novo:v");
  });
});

describe("ReviewAttributesView — geração das personas", () => {
  it("cria o grupo, consome o stream e navega com o UUID real do backend", async () => {
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/personas/selection"));
    expect(criarGrupo).toHaveBeenCalledWith(
      "test-token",
      expect.objectContaining({
        label: "Clientes do varejo",
        tipo: "b2c",
        participantes: 5,
        tags: ["varejo"],
      }),
      ESCOPO,
    );
    // Os atributos vão no payload do grupo E no do gerador.
    expect(criarGrupo.mock.calls[0][1].attributes).toHaveLength(2);
    expect(fetchGerarDiretoTicket.mock.calls[0][0]).toMatchObject({
      quantidade: 5,
      grupo: "Clientes do varejo",
      grupo_id: "uuid-do-grupo",
      // O resumo da Fase 1 vai junto para a geração (BG-07).
      nome_grupo: "Clientes do varejo",
      resumo_grupo: "r",
      resumo_contexto_produto: "c",
    });
    // ⭐ O ticket carrega o cliente selecionado: é o tenant resolvido AQUI que a
    // geração grava nas personas. Sem ele, um usuário MJV gera no tenant errado.
    expect(fetchGerarDiretoTicket.mock.calls[0][2]).toEqual(ESCOPO);
    // ⭐ O id local do grupo é substituído pelo UUID: é ele que a tela de
    // seleção usa para filtrar personas no servidor.
    expect(review().dataset.groups).toBe("uuid-do-grupo");
    expect(review().dataset.phase).toBe("personas");
    expect(toastSuccess).toHaveBeenCalledWith("Personas geradas com sucesso!");
    // `endProcessing` fecha a barra em 100% e só então desliga (200 ms).
    await waitFor(() => expect(review().dataset.processing).toBe("false"));
  });

  it("regenerar os atributos substitui o resumo; campo vazio não sobe", async () => {
    await goToAttributes();
    gerarAtributos.mockResolvedValueOnce({
      ...ATRIBUTOS_RESP,
      resumo_grupo: "novo resumo",
      resumo_contexto_produto: "",
    });
    fireEvent.click(screen.getByTestId("back-to-briefing"));
    fireEvent.click(await screen.findByTestId("continue"));
    await screen.findByTestId("attributes");
    await waitFor(() => expect(gerarAtributos).toHaveBeenCalledTimes(2));

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(fetchGerarDiretoTicket).toHaveBeenCalled());
    const payload = fetchGerarDiretoTicket.mock.calls[0][0];
    expect(payload.resumo_grupo).toBe("novo resumo");
    expect(payload).not.toHaveProperty("resumo_contexto_produto");
  });

  it("review sem resumo (montado antes dele) gera sem os campos", async () => {
    renderView("attributes", {
      name: "G",
      descricao: "d",
      objetivos: "o",
      participantes: 3,
      groups: [],
      phase: "attributes",
    });
    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(fetchGerarDiretoTicket).toHaveBeenCalled());
    const payload = fetchGerarDiretoTicket.mock.calls[0][0];
    expect(payload).not.toHaveProperty("resumo_grupo");
    expect(payload).not.toHaveProperty("nome_grupo");
    expect(payload).not.toHaveProperty("resumo_contexto_produto");
  });

  it("o progresso do stream alimenta a barra — inclusive sem percentual pronto", async () => {
    let resolveStream: (o: { status: string }) => void = () => {};
    gerarDiretoEventSource.mockImplementation(
      (_t: string, opts: { onProgress: (c: Record<string, unknown>) => void }) => {
        sse.onProgress = opts.onProgress;
        return new Promise<{ status: string }>((r) => {
          resolveStream = r;
        });
      },
    );
    await goToAttributes();
    fireEvent.click(screen.getByTestId("generate"));
    await waitFor(() => expect(sse.onProgress).not.toBeNull());

    fireEvent.click(screen.getByTestId("generate")); // no-op de segurança
    sse.onProgress!({ tipo: "progresso", progresso_percentual: 40 });
    await waitFor(() => expect(review().dataset.progress).toBe("40"));

    // Sem `progresso_percentual`, a view deriva de atual/total.
    sse.onProgress!({ tipo: "progresso", atual: 3, total: 4 });
    await waitFor(() => expect(review().dataset.progress).toBe("75"));

    // Chunk sem nenhum dos dois não mexe na barra.
    sse.onProgress!({ tipo: "progresso" });
    expect(review().dataset.progress).toBe("75");

    resolveStream({ status: "concluido" });
    await waitFor(() => expect(navigateMock).toHaveBeenCalled());
  });

  it("⭐ stream que fecha sem o `concluido` NÃO é sucesso: avisa e não navega", async () => {
    gerarDiretoEventSource.mockResolvedValue({ status: "interrompido" });
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith(
        "A geração foi interrompida antes de terminar. Tente novamente.",
      ),
    );
    expect(navigateMock).not.toHaveBeenCalled();
    // Volta pra etapa de atributos, com o processamento encerrado.
    expect(review().dataset.phase).toBe("attributes");
    await waitFor(() => expect(review().dataset.processing).toBe("false"));
  });

  it("erro terminal do backend usa a mensagem que veio no evento", async () => {
    gerarDiretoEventSource.mockResolvedValue({ status: "erro", mensagem: "cota esgotada" });
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("cota esgotada"));
    expect(navigateMock).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("erro sem mensagem cai numa copy genérica", async () => {
    gerarDiretoEventSource.mockResolvedValue({ status: "erro" });
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Erro na geração"));
  });

  it("cancelamento é silencioso: nem toast, nem navegação", async () => {
    gerarDiretoEventSource.mockResolvedValue({ status: "cancelado" });
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(review().dataset.processing).toBe("false"));
    expect(toastError).not.toHaveBeenCalled();
    expect(toastSuccess).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
  });

  it("falha ao criar o grupo aborta a geração com aviso", async () => {
    criarGrupo.mockRejectedValueOnce(new Error("409"));
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Erro na geração de personas"));
    expect(fetchGerarDiretoTicket).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("aborto do usuário não vira erro na tela", async () => {
    const abort = new Error("aborted");
    abort.name = "AbortError";
    criarGrupo.mockRejectedValueOnce(abort);
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(review().dataset.processing).toBe("false"));
    expect(toastError).not.toHaveBeenCalled();
  });

  it("sem grupo nenhum, gera a partir da lista global e nomeia o grupo padrão", async () => {
    renderView("attributes");
    fireEvent.click(screen.getByTestId("add"));

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(criarGrupo).toHaveBeenCalled());
    expect(criarGrupo.mock.calls[0][1].label).toBe("Grupo sem nome");
    expect(criarGrupo.mock.calls[0][1].attributes).toHaveLength(1);
    // Sem grupo prévio, a view cria um do zero com o UUID do backend.
    await waitFor(() => expect(review().dataset.groups).toBe("uuid-do-grupo"));
  });
});

describe("ReviewAttributesView — rollout do fluxo assíncrono (VITE_PERSONAS_ASYNC)", () => {
  it("⭐ flag ausente mantém o fluxo síncrono de hoje — default OFF", async () => {
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/personas/selection"));
    expect(fetchGerarDiretoTicket).toHaveBeenCalled();
    expect(gerarDiretoEventSource).toHaveBeenCalled();
    expect(solicitarOrquestracao).not.toHaveBeenCalled();
    expect(orquestracaoEventSource).not.toHaveBeenCalled();
  });

  it("flag ligada usa o POST de orquestração e o stream do job", async () => {
    envFlags.PERSONAS_ASYNC_ENABLED = true;
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(navigateMock).toHaveBeenCalledWith("/personas/selection"));
    expect(solicitarOrquestracao).toHaveBeenCalledWith(
      expect.objectContaining({
        quantidade: 5,
        grupo_id: "uuid-do-grupo",
        nome_grupo: "Clientes do varejo",
        resumo_grupo: "r",
        resumo_contexto_produto: "c",
      }),
      "test-token",
      ESCOPO,
    );

    expect(orquestracaoEventSource).toHaveBeenCalledWith(
      "job-1",
      "tk-async",
      expect.objectContaining({ onProgress: expect.any(Function) }),
    );
    // Nenhum vazamento para o caminho antigo.
    expect(fetchGerarDiretoTicket).not.toHaveBeenCalled();
    expect(gerarDiretoEventSource).not.toHaveBeenCalled();
  });

  it("⭐ 503 no disparo avisa e NÃO cai no fluxo síncrono", async () => {
    envFlags.PERSONAS_ASYNC_ENABLED = true;
    solicitarOrquestracao.mockRejectedValue(new Error("503 Service Unavailable"));
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(toastError.mock.calls[0][0]).toContain("Não foi possível iniciar a geração assíncrona");
    expect(navigateMock).not.toHaveBeenCalled();
    // O ponto do teste: sem fallback silencioso para o caminho antigo.
    expect(fetchGerarDiretoTicket).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("o progresso do job alimenta a mesma barra do fluxo síncrono", async () => {
    envFlags.PERSONAS_ASYNC_ENABLED = true;
    let resolveStream: (o: { status: string }) => void = () => {};
    orquestracaoEventSource.mockImplementation(
      (_j: string, _t: string, opts: { onProgress: (c: Record<string, unknown>) => void }) => {
        sse.onProgress = opts.onProgress;
        return new Promise<{ status: string }>((r) => {
          resolveStream = r;
        });
      },
    );
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));
    await waitFor(() => expect(sse.onProgress).toBeTypeOf("function"));

    sse.onProgress!({
      tipo: "progresso",
      progresso_percentual: 37.5,
      sub_etapa_label: "Compondo narrativa e arco na categoria...",
      persona_nome: "Ana",
    });

    // A barra arredonda o percentual (37.5 -> 38), como no fluxo síncrono.
    await waitFor(() => expect(review().dataset.progress).toBe("38"));
    resolveStream({ status: "concluido" });
    await waitFor(() => expect(navigateMock).toHaveBeenCalled());
  });

  it("stream do job interrompido além do teto de reconexões NÃO navega", async () => {
    envFlags.PERSONAS_ASYNC_ENABLED = true;
    orquestracaoEventSource.mockResolvedValue({ status: "interrompido" });
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalled());
    expect(navigateMock).not.toHaveBeenCalled();
  });
});

/** 422 do teto de Capacidade, no formato do api-personas-sinteticas-quali. */
const limite = (message: string, recurso = "personas_por_grupo") =>
  new ApiError(422, JSON.stringify({
    detail: { code: "limite_capacidade", message, recurso, limite: 3, em_uso: 0 },
  }));

describe("ReviewAttributesView — teto de Capacidade do tenant", () => {
  it("teto de grupos no criarGrupo mostra a mensagem e não gera", async () => {
    criarGrupo.mockRejectedValueOnce(
      limite("Este cliente atingiu o limite de 2 grupos de persona.", "personas_grupos"),
    );
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Este cliente atingiu o limite de 2 grupos de persona."),
    );
    expect(fetchGerarDiretoTicket).not.toHaveBeenCalled();
    // Nada foi criado neste clique: nada a descartar.
    expect(deleteGrupo).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("⭐ teto de personas no ticket mostra a mensagem e descarta o grupo recém-criado", async () => {
    fetchGerarDiretoTicket.mockRejectedValueOnce(
      limite("Este grupo comporta no máximo 3 personas (restam 3)."),
    );
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Este grupo comporta no máximo 3 personas (restam 3)."),
    );
    expect(deleteGrupo).toHaveBeenCalledWith("test-token", "uuid-do-grupo", ESCOPO);
    expect(gerarDiretoEventSource).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("teto de personas no disparo assíncrono também descarta o grupo", async () => {
    envFlags.PERSONAS_ASYNC_ENABLED = true;
    solicitarOrquestracao.mockRejectedValueOnce(
      limite("Este grupo comporta no máximo 3 personas (restam 3)."),
    );
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() =>
      expect(toastError).toHaveBeenCalledWith("Este grupo comporta no máximo 3 personas (restam 3)."),
    );
    expect(deleteGrupo).toHaveBeenCalledWith("test-token", "uuid-do-grupo", ESCOPO);
    expect(orquestracaoEventSource).not.toHaveBeenCalled();
    expect(review().dataset.phase).toBe("attributes");
  });

  it("falha ao descartar o grupo não muda o aviso", async () => {
    fetchGerarDiretoTicket.mockRejectedValueOnce(limite("Este grupo comporta no máximo 3 personas (restam 3)."));
    deleteGrupo.mockRejectedValueOnce(new Error("500"));
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(deleteGrupo).toHaveBeenCalled());
    expect(toastError).toHaveBeenCalledTimes(1);
    expect(review().dataset.phase).toBe("attributes");
  });

  it("erro comum no ticket segue com a copy genérica e não descarta o grupo", async () => {
    fetchGerarDiretoTicket.mockRejectedValueOnce(new ApiError(500, "boom"));
    await goToAttributes();

    fireEvent.click(screen.getByTestId("generate"));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith("Erro na geração de personas"));
    expect(deleteGrupo).not.toHaveBeenCalled();
  });
});
