import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ResearchView } from "./ResearchView";
import { ReviewProvider, type ReviewState } from "@/providers/ReviewContext";
import type { EntrevistaResultado } from "@/features/users/types";
import type { EntrevistaDetalheDTO } from "./services/entrevistas-api";

/**
 * Cobre o efeito de hidratação do ReviewContext em ResearchView: acesso direto
 * por URL (/research/:entrevistaId) com o contexto em memória vazio dispara
 * `fetchEntrevista` → `hydrateReviewForResultados` → `setReview`. Com `review`
 * já presente (ou sem id na URL) o efeito não busca nada; em erro degrada em
 * silêncio e os resultados reais continuam na tela.
 */

// Providers de auth/tenant não são montados aqui — só os hooks são substituídos.
// `quali.ligada` simula a tool `pesquisa_quali` do usuário logado.
const quali = vi.hoisted(() => ({ ligada: true, personas: true }));
vi.mock("@/providers/AuthProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/AuthProvider")>();
  return {
    ...actual,
    useAuth: () => ({ accessToken: "test-token" }),
    useCanUseFeature: (key: string) => {
      if (key === "pesquisa_quali") return quali.ligada;
      if (key === "personas_sinteticas") return quali.personas;
      return true;
    },
  };
});

// Mutável para simular o cliente em contexto resolvendo depois do 1º render.
const tenant = vi.hoisted(() => ({ id: "tenant-1" as string | null }));
vi.mock("@/providers/TenantProvider", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/providers/TenantProvider")>();
  return { ...actual, useTenant: () => ({ currentTenantId: tenant.id }) };
});

// Cliente HTTP de entrevistas: só `fetchEntrevista` é espionado; o mapeamento
// (hydrateReviewForResultados) permanece real — é ele que produz o grupo.
const fetchEntrevistaMock = vi.fn();
vi.mock("./services/entrevistas-api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./services/entrevistas-api")>();
  return {
    ...actual,
    fetchEntrevista: (...args: unknown[]) => fetchEntrevistaMock(...args),
  };
});

// GET /resultados: hook substituído por um estado controlado, sem rede.
const resultadosState = vi.hoisted(() => ({
  current: {
    data: null as EntrevistaResultado | null,
    loading: false,
    error: null as string | null,
  },
  lastId: undefined as string | undefined,
}));
vi.mock("./hooks/use-entrevista-resultados", () => ({
  useEntrevistaResultados: (id: string | undefined) => {
    resultadosState.lastId = id;
    return { ...resultadosState.current, refetch: vi.fn() };
  },
}));

const RESULTADO: EntrevistaResultado = {
  nome: "Pesquisa real",
  stats: { personas: 1, blocos: 1, perguntas: 1, respostas: 3 },
  blocos: [
    {
      titulo: "Bloco A",
      subtitulo: "Subtítulo A",
      texto: "Síntese do bloco A.",
      citacoes: [],
    },
  ],
  sintese: {},
  sintese_perguntas: [],
  personas: [
    {
      persona_id: "p1",
      nome: "Ana Lima",
      info: { genero: "Feminino", idade: 30, ocupacao: "Dev", cidade: "SP" },
      respostas: [],
    },
  ],
};

const DTO: EntrevistaDetalheDTO = {
  id: "e-1",
  nome: "Entrevista 1",
  status: "concluida",
  criado_em: "2026-01-01T00:00:00Z",
  roteiro: null,
  objetivo: "Entender o uso do app",
  grupo: "Ouvintes Mundo Livre",
  total_personas: 1,
  processadas: 1,
};

function renderAt(path: string, initialReview?: ReviewState) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ReviewProvider initialReview={initialReview}>
        <Routes>
          <Route path="/research" element={<ResearchView />} />
          <Route path="/research/:entrevistaId" element={<ResearchView />} />
        </Routes>
      </ReviewProvider>
    </MemoryRouter>,
  );
}

describe("ResearchView — hidratação do review por :entrevistaId", () => {
  beforeEach(() => {
    tenant.id = "tenant-1";
    fetchEntrevistaMock.mockReset();
    resultadosState.current = { data: RESULTADO, loading: false, error: null };
    resultadosState.lastId = undefined;
  });

  it("busca o detalhe e hidrata o review quando a URL tem id e o contexto está vazio", async () => {
    fetchEntrevistaMock.mockResolvedValue(DTO);

    renderAt("/research/e-1");

    await waitFor(() => {
      expect(fetchEntrevistaMock).toHaveBeenCalledTimes(1);
    });
    expect(fetchEntrevistaMock).toHaveBeenCalledWith("e-1", "test-token", "tenant-1");

    // O grupo hidratado (dto.grupo) substitui o rótulo derivado de data.nome.
    await waitFor(() => {
      expect(screen.getByText("Ouvintes Mundo Livre")).toBeInTheDocument();
    });
    // O id da URL alimenta o GET /resultados.
    expect(resultadosState.lastId).toBe("e-1");
  });

  it("não busca o detalhe quando o review já está no contexto", async () => {
    const review: ReviewState = {
      name: "Do contexto",
      descricao: "",
      objetivos: "",
      participantes: 1,
      groups: [{ id: "grupo-ctx", label: "Grupo do contexto" }],
      phase: "interviews",
      entrevistaId: "e-1",
    };

    renderAt("/research/e-1", review);

    await waitFor(() => {
      expect(screen.getByText("Grupo do contexto")).toBeInTheDocument();
    });
    expect(fetchEntrevistaMock).not.toHaveBeenCalled();
  });

  // O header libera a aba "Questionário" pela fase do review: um review de OUTRA
  // pesquisa (sobra de navegação) com fase anterior deixava a aba desabilitada.
  it("re-hidrata quando o review em memória é de outra pesquisa", async () => {
    fetchEntrevistaMock.mockResolvedValue(DTO);
    const outra: ReviewState = {
      name: "Outra",
      descricao: "",
      objetivos: "",
      participantes: 1,
      groups: [{ id: "grupo-velho", label: "Grupo velho" }],
      phase: "personas",
      entrevistaId: "e-velha",
    };

    renderAt("/research/e-1", outra);

    await waitFor(() => expect(fetchEntrevistaMock).toHaveBeenCalledWith("e-1", "test-token", "tenant-1"));
    await waitFor(() => expect(screen.getByText("Ouvintes Mundo Livre")).toBeInTheDocument());
    expect(screen.queryByText("Grupo velho")).not.toBeInTheDocument();
  });

  it("uma busca que falhou é refeita quando o cliente em contexto muda", async () => {
    tenant.id = null;
    fetchEntrevistaMock.mockRejectedValueOnce(new Error("404")).mockResolvedValue(DTO);

    const { rerender } = renderAt("/research/e-1");
    await waitFor(() => expect(fetchEntrevistaMock).toHaveBeenCalledTimes(1));

    tenant.id = "tenant-1";
    rerender(
      <MemoryRouter initialEntries={["/research/e-1"]}>
        <ReviewProvider>
          <Routes>
            <Route path="/research/:entrevistaId" element={<ResearchView />} />
          </Routes>
        </ReviewProvider>
      </MemoryRouter>,
    );

    await waitFor(() => expect(fetchEntrevistaMock).toHaveBeenLastCalledWith("e-1", "test-token", "tenant-1"));
    await waitFor(() => expect(screen.getByText("Ouvintes Mundo Livre")).toBeInTheDocument());
    tenant.id = "tenant-1";
  });

  it("não busca o detalhe quando a URL não traz entrevistaId", async () => {
    renderAt("/research");

    await waitFor(() => {
      expect(screen.getByText("Resultado da pesquisa", { selector: "h1" })).toBeInTheDocument();
    });
    expect(fetchEntrevistaMock).not.toHaveBeenCalled();
  });

  it("degrada em silêncio quando o detalhe falha — os resultados reais seguem na tela", async () => {
    fetchEntrevistaMock.mockRejectedValue(new Error("404"));

    renderAt("/research/e-1");

    await waitFor(() => {
      expect(fetchEntrevistaMock).toHaveBeenCalledTimes(1);
    });
    // Sem review, o grupo único é rotulado pelo nome do resultado real.
    await waitFor(() => {
      expect(screen.getByText("Pesquisa real")).toBeInTheDocument();
    });
  });

  it("exibe o skeleton enquanto os resultados carregam, sem impedir a hidratação", async () => {
    resultadosState.current = { data: null, loading: true, error: null };
    fetchEntrevistaMock.mockResolvedValue(DTO);

    renderAt("/research/e-1");

    await waitFor(() => {
      expect(fetchEntrevistaMock).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole("heading", { name: /resultado da pesquisa/i })).toBeNull();
  });
});

/**
 * Portões de carregamento/erro/vazio dos resultados reais. Só valem quando há
 * `entrevistaId` E o contexto não trouxe o resultado via SSE.
 */
describe("ResearchView — estados de carregamento/erro/vazio", () => {
  beforeEach(() => {
    fetchEntrevistaMock.mockReset();
    fetchEntrevistaMock.mockResolvedValue(DTO);
    resultadosState.current = { data: RESULTADO, loading: false, error: null };
    resultadosState.lastId = undefined;
  });

  it("loading com entrevistaId → skeletons, sem o conteúdo da página", async () => {
    resultadosState.current = { data: null, loading: true, error: null };

    const { container } = renderAt("/research/e-1");

    await waitFor(() => {
      expect(container.querySelectorAll('[data-slot="skeleton"]').length).toBeGreaterThan(0);
    });
    expect(screen.queryByRole("tab", { name: /síntese/i })).toBeNull();
  });

  it("erro com entrevistaId → mensagem e botão de retry", async () => {
    resultadosState.current = {
      data: null,
      loading: false,
      error: "Não foi possível carregar os resultados.",
    };

    renderAt("/research/e-1");

    expect(
      await screen.findByText("Não foi possível carregar os resultados."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /tentar novamente/i })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: /síntese/i })).toBeNull();
  });

  it("resultado vazio (0 respostas) → aviso de pesquisa sem resultados", async () => {
    resultadosState.current = {
      data: {
        ...RESULTADO,
        stats: { personas: 0, blocos: 0, perguntas: 0, respostas: 0 },
        personas: [],
      },
      loading: false,
      error: null,
    };

    renderAt("/research/e-1");

    expect(
      await screen.findByText("Esta pesquisa ainda não tem resultados disponíveis."),
    ).toBeInTheDocument();
  });

  it("sem entrevistaId os portões não valem — a página renderiza mesmo com loading", async () => {
    resultadosState.current = { data: null, loading: true, error: null };

    renderAt("/research");

    expect(await screen.findByRole("tab", { name: /síntese/i })).toBeInTheDocument();
    expect(screen.queryByText("Não foi possível carregar os resultados.")).toBeNull();
  });
});

/**
 * Fonte dos dados quando não há resultado real: mock por cluster do grupo ativo,
 * caindo em Mundo Livre para cluster desconhecido/ausente.
 */
describe("ResearchView — fallback de mock por cluster", () => {
  beforeEach(() => {
    fetchEntrevistaMock.mockReset();
    resultadosState.current = { data: null, loading: false, error: null };
  });

  const reviewComCluster = (id: string): ReviewState => ({
    name: "Review",
    descricao: "",
    objetivos: "",
    participantes: 1,
    groups: [{ id, label: `Grupo ${id}` }],
    phase: "interviews",
  });

  it("usa o mock do cluster ativo", async () => {
    renderAt("/research", reviewComCluster("donos-veiculos-vibra"));

    expect(await screen.findByText(/confiança e previsibilidade/i)).toBeInTheDocument();
  });

  it("cai em Mundo Livre quando o cluster ativo não tem mock", async () => {
    renderAt("/research", reviewComCluster("cluster-inexistente"));

    expect(
      await screen.findByText(/curadoria humana contra fadiga do algoritmo/i),
    ).toBeInTheDocument();
  });

  it("cai em Mundo Livre quando não há grupo ativo", async () => {
    renderAt("/research");

    expect(
      await screen.findByText(/curadoria humana contra fadiga do algoritmo/i),
    ).toBeInTheDocument();
  });
});

// A Quali é recurso de Personas que o mjv-admin desliga por cliente: sem ela o
// resultado segue na tela, mas "Baixar" e "Enviar por email" somem.
describe("ResearchView — ações de exportação seguem a tool pesquisa_quali", () => {
  beforeEach(() => {
    fetchEntrevistaMock.mockReset();
    fetchEntrevistaMock.mockResolvedValue(DTO);
    resultadosState.current = { data: RESULTADO, loading: false, error: null };
    resultadosState.lastId = undefined;
    quali.ligada = true;
    quali.personas = true;
  });

  it("com a Quali ligada mostra Baixar e Enviar por email", async () => {
    renderAt("/research/e-1");

    expect(await screen.findByText("Resultado da pesquisa")).toBeInTheDocument();
    expect(screen.getAllByText("Enviar por email").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Baixar" })).toBeInTheDocument();
  });

  it("com a Quali desligada oculta Baixar e Enviar por email, e o resultado fica", async () => {
    quali.ligada = false;
    renderAt("/research/e-1");

    expect(await screen.findByText("Resultado da pesquisa")).toBeInTheDocument();
    expect(screen.queryByText("Enviar por email")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Baixar" })).not.toBeInTheDocument();
  });

  // Spec `quali-edicao-pela-tool-de-pesquisa`, QED-05.
  it("com a tool de Personas do usuário desligada e a Quali ligada mostra Baixar e Enviar por email", async () => {
    quali.personas = false;
    renderAt("/research/e-1");

    expect(await screen.findByText("Resultado da pesquisa")).toBeInTheDocument();
    expect(screen.getAllByText("Enviar por email").length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Baixar" })).toBeInTheDocument();
  });
});
