/**
 * `useStudioAgents` — a junção das duas metades: transporte e store.
 *
 * O que se afirma aqui é a ORDEM, que é a razão de o hook existir: escreve na rota
 * PRIMEIRO, despacha DEPOIS. Uma escrita recusada não pode deixar a tela mostrando o que o
 * banco não tem — e o jeito de provar isso é fazer a rota recusar e olhar o store.
 *
 * `fetch` é stubado e todo o resto é REAL (`apiFetch`, `agents-api`, o reducer): é a cadeia
 * inteira que se quer medir, e um dublê no meio apagaria justamente o elo. Molde:
 * `use-studio-dossiers.test.ts`.
 */

import { createElement, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, renderHook, waitFor } from "@testing-library/react";

import { StudioProvider } from "./studio-store";
import { useStudioAgents } from "./use-studio-agents";

const toastes = vi.hoisted(() => ({ error: vi.fn(), success: vi.fn() }));
vi.mock("sonner", () => ({ toast: toastes }));
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: "tok-123" }),
}));

const ANA = {
  slug: "ana-costa",
  name: "Ana Costa",
  description: "Pesquisadora",
  version: 3,
  status: "published",
  updated_at: "2026-09-20T10:00:00",
  archetype: "expert",
  avatar_url: "/avatars/ana.webp",
  group: "Pesquisa",
  traits: ["curiosa"],
};

const BRUNO = { ...ANA, slug: "bruno-dias", name: "Bruno Dias", group: null, traits: [] };

/** A ficha completa — com os quatro campos que a tela não modela (F-2). */
const FICHA_DA_ANA = {
  ...ANA,
  persona: "# Quem sou",
  tensions: [],
  uses_methods: true,
  uses_dossiers: true,
  uses_datasets: false,
  default_knowledge: ["setor-financeiro"],
  methods: [],
  dossiers: [],
  published_at: "2026-09-20T10:00:00",
};

const CONFLITO_DE_USO = {
  detail: "expert 'ana-costa' está em uso e não pode ser arquivado",
  referenciado_por: [{ entidade: "squad", slug: "discovery", name: "Discovery" }],
};

/** Uma resposta por (método, trecho da URL). O primeiro que casar responde; o que não
    casar vira 200 vazio — o teste declara só o que lhe interessa. Quando há duas respostas
    para a mesma rota, elas saem EM ORDEM: é como se prova que a lista foi re-buscada. */
function roteia(rotas: Array<[string, string, unknown, number?]>) {
  const chamadas: Array<{ metodo: string; url: string; body: unknown; headers: unknown }> = [];
  const restantes = [...rotas];
  const spy = vi.fn(
    async (
      url: unknown,
      init: { method?: string; body?: string; headers?: Record<string, string> } = {},
    ) => {
      const metodo = (init.method ?? "GET").toUpperCase();
      chamadas.push({
        metodo,
        url: String(url),
        body: init.body ? JSON.parse(init.body) : undefined,
        headers: init.headers ?? {},
      });
      const i = restantes.findIndex(
        ([m, trecho]) => m === metodo && String(url).includes(trecho),
      );
      const [, , corpo, status = 200] = i >= 0 ? restantes.splice(i, 1)[0] : [null, null, {}, 200];
      return new Response(status === 204 ? null : JSON.stringify(corpo), {
        status,
        headers: { "Content-Type": "application/json" },
      });
    },
  );
  vi.stubGlobal("fetch", spy);
  return chamadas;
}

function monta() {
  return renderHook(() => useStudioAgents(), {
    wrapper: ({ children }: { children: ReactNode }) =>
      createElement(StudioProvider, null, children),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  toastes.error.mockClear();
  toastes.success.mockClear();
});

describe("a leitura", () => {
  it("o acervo vem da rota e sai pelo STORE, com o crachá", async () => {
    roteia([["GET", "/squad/v1/agents", [ANA, BRUNO]]]);
    const { result } = monta();

    await waitFor(() => expect(result.current.agents).toHaveLength(2));
    const ana = result.current.agents[0];
    expect(ana.slug).toBe("ana-costa");
    expect(ana.avatarUrl).toBe("/avatars/ana.webp");
    expect(ana.group).toBe("Pesquisa");
    expect(ana.traits).toEqual(["curiosa"]);
  });

  it("o resumo não traz persona nem repertório — eles nascem vazios", () => {
    /* P-3: o crachá é público, o system prompt não. A ficha chega por `carregarFicha`, e
       um resumo que fingisse trazê-la faria a tela mostrar prosa em branco como se fosse
       o que o agente tem. */
    roteia([["GET", "/squad/v1/agents", [ANA]]]);
    const { result } = monta();

    return waitFor(() => {
      expect(result.current.agents[0].persona).toBe("");
      expect(result.current.agents[0].methodBindings).toEqual([]);
    });
  });

  it("NÃO manda `x-customer-id` — o acervo é compartilhado", async () => {
    // Mandar o header sugeriria um isolamento por cliente que o `ai_crew` não tem.
    const chamadas = roteia([["GET", "/squad/v1/agents", [ANA]]]);
    const { result } = monta();

    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    for (const c of chamadas) {
      expect(c.headers).not.toHaveProperty("x-customer-id");
    }
  });
});

describe("as escritas: rota primeiro, store depois", () => {
  it("criar grava, recarrega e o agente novo aparece sem F5", async () => {
    const chamadas = roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["POST", "/squad/v1/agents", { slug: "bruno-dias", version: 1, status: "published", acao: "criar_identidade" }],
      ["GET", "/squad/v1/agents", [ANA, BRUNO]],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.criarAgente({
        slug: "bruno-dias",
        name: "Bruno Dias",
        archetype: "expert",
      });
    });

    await waitFor(() => expect(result.current.agents).toHaveLength(2));
    expect(chamadas.map((c) => c.metodo)).toEqual(["GET", "POST", "GET"]);
  });

  it("uma gravação RECUSADA não muda o store", async () => {
    /* É a razão de o hook existir. Sem a ordem, um optimistic update deixaria na tela um
       agente que o banco recusou — e ninguém veria a diferença até o próximo F5. */
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["POST", "/squad/v1/agents", { detail: "corpo inválido" }, 422],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.criarAgente({ slug: "x", name: "X", archetype: "expert" });
    });

    expect(result.current.agents).toHaveLength(1);
    expect(toastes.error).toHaveBeenCalledWith(
      "Há algo incompleto — confira os campos antes de salvar.",
      expect.anything(),
    );
  });

  it("`inalterado` não diz que salvou", async () => {
    // O servidor compara o hash do conteúdo e não cria versão quando nada mudou.
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["PUT", "/squad/v1/agents/ana-costa", { slug: "ana-costa", version: 3, status: "published", acao: "inalterado" }],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.salvarAgente("ana-costa", {
        slug: "ana-costa",
        name: "Ana Costa",
        archetype: "expert",
      });
    });

    expect(toastes.success).toHaveBeenCalledWith("Nada mudou no agente");
  });
});

describe("apagarAgente", () => {
  it("arquivou = lista VAZIA, e o acervo é re-buscado", async () => {
    const chamadas = roteia([
      ["GET", "/squad/v1/agents", [ANA, BRUNO]],
      ["DELETE", "/squad/v1/agents/ana-costa", null, 204],
      ["GET", "/squad/v1/agents", [BRUNO]],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(2));

    let bloqueadores;
    await act(async () => {
      bloqueadores = await result.current.apagarAgente("ana-costa");
    });

    expect(bloqueadores).toEqual([]);
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    expect(chamadas.map((c) => c.metodo)).toEqual(["GET", "DELETE", "GET"]);
  });

  it("409 de uso devolve quem bloqueia, e NÃO dá toast", async () => {
    /* O toast e o diálogo juntos diriam a mesma coisa duas vezes, e o toast ainda
       ofereceria "Tentar de novo" para um gesto que será recusado de novo enquanto o
       vínculo existir. Quem chama abre o diálogo com estes nomes. */
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["DELETE", "/squad/v1/agents/ana-costa", CONFLITO_DE_USO, 409],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    let bloqueadores;
    await act(async () => {
      bloqueadores = await result.current.apagarAgente("ana-costa");
    });

    expect(bloqueadores).toEqual([{ tipo: "squad", slug: "discovery", name: "Discovery" }]);
    expect(toastes.error).not.toHaveBeenCalled();
    expect(result.current.agents).toHaveLength(1);
  });

  it("falha SEM nada a nomear vira toast", async () => {
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["DELETE", "/squad/v1/agents/ana-costa", { detail: "sumiu" }, 404],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.apagarAgente("ana-costa");
    });

    expect(toastes.error).toHaveBeenCalledWith("Este agente não existe mais. Recarregue a lista.");
  });
});

describe("carregarFicha", () => {
  it("busca a ficha, guarda o cru e NÃO recarrega a lista", async () => {
    /* O `_cru` é o que a F-2 exige para gravar sem zerar campo não modelado. Re-buscar o
       acervo inteiro para preencher uma persona desfaria o motivo de ela não vir no
       resumo. */
    const chamadas = roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["GET", "/squad/v1/agents/ana-costa", FICHA_DA_ANA],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    let ficha;
    await act(async () => {
      ficha = await result.current.carregarFicha("ana-costa");
    });

    expect(ficha!.persona).toBe("# Quem sou");
    expect(ficha!._cru.uses_methods).toBe(true);
    expect(ficha!._cru.default_knowledge).toEqual(["setor-financeiro"]);
    expect(result.current.fichaDe("ana-costa")).toBe(ficha);
    // Duas leituras: o acervo e a ficha. Nenhuma recarga.
    expect(chamadas.filter((c) => c.metodo === "GET")).toHaveLength(2);
  });

  it("o agente da ficha lida vai ao store COM o repertório, e sem o cru", async () => {
    /* É do store que o painel da aba Agentes lê métodos e dossiês (`agent-repertoire`):
       a ficha que só servisse ao Salvar deixava todo agente sem método na tela (23/10). */
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      [
        "GET",
        "/squad/v1/agents/ana-costa",
        {
          ...FICHA_DA_ANA,
          methods: [{ method_slug: "jtbd", purpose: "achar o job", modes: [], ordinal: 0 }],
          dossiers: [{ dossier_slug: "setor", slices: [] }],
        },
      ],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.carregarFicha("ana-costa");
    });

    await waitFor(() =>
      expect(result.current.agents[0].methodBindings.map((b) => b.methodSlug)).toEqual(["jtbd"]),
    );
    const ana = result.current.agents[0];
    expect(ana.dossierBindings.map((b) => b.dossierSlug)).toEqual(["setor"]);
    expect("_cru" in ana).toBe(false);
  });

  it("ficha que não carregou devolve `null` e avisa", async () => {
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["GET", "/squad/v1/agents/sumido", { detail: "não encontrado" }, 404],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    let ficha;
    await act(async () => {
      ficha = await result.current.carregarFicha("sumido");
    });

    expect(ficha).toBeNull();
    expect(result.current.fichaDe("sumido")).toBeNull();
    expect(toastes.error).toHaveBeenCalled();
  });
});

describe("salvar relê a ficha", () => {
  it("depois do PUT a ficha volta da rota, e o repertório da tela é o gravado", async () => {
    const chamadas = roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["PUT", "/squad/v1/agents/ana-costa", { slug: "ana-costa", version: 4, status: "published", acao: "nova_versao" }],
      ["GET", "/squad/v1/agents/ana-costa", FICHA_DA_ANA],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));

    await act(async () => {
      await result.current.salvarAgente("ana-costa", {
        slug: "ana-costa",
        name: "Ana Costa",
        archetype: "expert",
      });
    });

    await waitFor(() =>
      expect(
        chamadas.some((c) => c.metodo === "GET" && c.url.endsWith("/squad/v1/agents/ana-costa")),
      ).toBe(true),
    );
  });
});

describe("revisao", () => {
  /* A lista de participantes recarrega por este número (F5). Se ele não subisse, um agente
     recém-salvo apareceria no editor e não na lista; se subisse numa recusa, a lista
     re-buscaria à toa. */
  it("sobe depois de cada escrita bem-sucedida", async () => {
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["POST", "/squad/v1/agents", { slug: "bruno-dias", version: 1, status: "published", acao: "criar_identidade" }],
      ["GET", "/squad/v1/agents", [ANA, BRUNO]],
      ["DELETE", "/squad/v1/agents/bruno-dias", null, 204],
      ["GET", "/squad/v1/agents", [ANA]],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    const inicial = result.current.revisao;

    await act(async () => {
      await result.current.criarAgente({ slug: "bruno-dias", name: "Bruno Dias", archetype: "expert" });
    });
    expect(result.current.revisao).toBe(inicial + 1);

    await act(async () => {
      await result.current.apagarAgente("bruno-dias");
    });
    expect(result.current.revisao).toBe(inicial + 2);
  });

  it("NÃO muda numa escrita recusada, nem num arquivamento bloqueado", async () => {
    roteia([
      ["GET", "/squad/v1/agents", [ANA]],
      ["POST", "/squad/v1/agents", { detail: "corpo inválido" }, 422],
      ["DELETE", "/squad/v1/agents/ana-costa", CONFLITO_DE_USO, 409],
    ]);
    const { result } = monta();
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    const inicial = result.current.revisao;

    await act(async () => {
      await result.current.criarAgente({ slug: "x", name: "X", archetype: "expert" });
    });
    await act(async () => {
      await result.current.apagarAgente("ana-costa");
    });

    expect(result.current.revisao).toBe(inicial);
  });
});

describe("ativo", () => {
  it("desligado não lê; ligado depois, lê uma vez", async () => {
    const chamadas = roteia([["GET", "/squad/v1/agents", [ANA]]]);
    const { result, rerender } = renderHook(({ ativo }) => useStudioAgents(ativo), {
      initialProps: { ativo: false },
      wrapper: ({ children }: { children: ReactNode }) =>
        createElement(StudioProvider, null, children),
    });
    await act(async () => {});
    expect(chamadas).toHaveLength(0);

    rerender({ ativo: true });
    await waitFor(() => expect(result.current.agents).toHaveLength(1));
    expect(chamadas).toHaveLength(1);
  });
});
