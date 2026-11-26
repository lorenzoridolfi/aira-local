/**
 * ComposeView — os fluxos que o wireframe promete, sobre a fixture real:
 * árvore→seção, form e documento como o MESMO spec (pin 17), salvar com erro
 * bloqueado e ancorado (tela 6), salvar limpo com "Salvo às".
 *
 * Desde 2026-09-11 o Workflows é só o PLANO: o canva (React Flow) saiu da v1.
 * Os testes do canva (raias, nós, arrasto, `fitView`) saíram com ele; os que
 * afirmavam regra da tela e não do canva (a fase, a mesa, o "Ir para o
 * campo", publicar) passaram a rodar sobre o plano.
 */

import { useRef, type ReactNode } from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router";
import { SidebarProvider } from "@aira/ui/components/sidebar";

import { ApiError } from "@/lib/api";
import { loadStudioCorpus } from "../lib/studio-fixture";
import { StudioProvider, squadBySlug, useStudioStore } from "../lib/studio-store";
import type { StudioRecipe, StudioSquad } from "../lib/studio-types";
import type { ShelfFilters } from "../lib/use-studio-squads";
import { DECISION_QUESTION } from "../create/decision-question";
import { PLAN_NAV, planBlockElementId, scrollToPlanBlock } from "../plan/plan-nav";
import { entryPoints } from "../plan/plan-summary";

const held = vi.hoisted(() => ({
  toastSuccess: vi.fn(),
  toastError: vi.fn(),
  toastInfo: vi.fn(),
  confirmResult: true,
}));

vi.mock("sonner", () => ({
  toast: { success: held.toastSuccess, error: held.toastError, info: held.toastInfo },
}));
vi.mock("@/hooks/use-confirm", () => ({
  useConfirm: () => () => Promise.resolve(held.confirmResult),
}));
/* A rolagem da faixa do plano mede o slide e escreve o `scrollLeft` — no jsdom
   não há layout. O que se afirma aqui é para ONDE a tela manda; o como rolar
   tem teste próprio em `plan-nav.test.ts`. */
vi.mock("../plan/plan-nav", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../plan/plan-nav")>()),
  scrollToPlanBlock: vi.fn(),
}));
const rolouPara = vi.mocked(scrollToPlanBlock);

/**
 * O acervo de agentes, dublado — mas dublado no CAMINHO NOVO.
 *
 * Desde `studio-agentes-sem-mock` a aba não costura mais vitrine com loja: ela lê
 * `state.agents`, que só `agents/loaded` preenche, e grava pela rota. Um dublê que só
 * devolvesse uma lista não provaria nada — a tela não a lê. Então este aqui faz o que o
 * hook real faz: semeia o store ao montar e, a cada escrita, **atualiza o acervo e
 * despacha de novo**. É o ciclo "escreve na rota, recarrega, store atualiza" sem rede.
 *
 * O conteúdo é a fixture, como antes: o que estes casos medem é o compor, não a origem
 * do dado. O mapeamento de verdade tem teste próprio em `use-studio-agents.test.ts`.
 */
const acervoFalso = vi.hoisted(() => ({
  modo: "lista" as "lista" | "carregando" | "erro",
  agents: [] as import("../lib/studio-types").StudioAgent[],
  /* Quem impede o arquivamento. Vazio = o servidor aceita (204). É o que o hook real
     devolve depois de ler `referenciado_por` do 409 (`bloqueadoresDe`, F-4). */
  bloqueadores: [] as { tipo: string; slug: string; name: string }[],
}));

vi.mock("../lib/use-studio-agents", async () => {
  const { useEffect } = await import("react");
  const { toast } = await import("sonner");
  const { useStudioStore } = await import("../lib/studio-store");
  type Agente = import("../lib/studio-types").StudioAgent;
  type Corpo = import("../lib/agents-api").AgentCorpoV3;

  /* O corpo que a tela mandou, de volta na forma da loja — é o que a recarga traria. */
  const daEscrita = (corpo: Corpo): Agente => ({
    slug: corpo.slug,
    name: corpo.name,
    archetype: corpo.archetype,
    description: corpo.description ?? "",
    model: null,
    persona: corpo.persona ?? "",
    origin: "panel",
    tensions: corpo.tensions ?? [],
    methodBindings: (corpo.methods ?? []).map((m) => ({
      methodSlug: m.method_slug,
      purpose: m.purpose ?? "",
      modes: m.modes ?? [],
      ordinal: m.ordinal,
    })),
    dossierBindings: [],
    ...(corpo.avatar_url ? { avatarUrl: corpo.avatar_url } : {}),
  });

  /* A ficha COMPLETA, com os quatro campos que a tela não modela preenchidos: é o que
     permite afirmar que o Salvar não os zera (F-2). */
  const fichaDe = (slug: string) => {
    const a = acervoFalso.agents.find((x) => x.slug === slug);
    if (!a) return null;
    return {
      ...a,
      _cru: {
        slug: a.slug,
        name: a.name,
        archetype: a.archetype as Corpo["archetype"],
        description: a.description,
        persona: a.persona,
        tensions: a.tensions,
        uses_methods: true,
        uses_dossiers: true,
        uses_datasets: false,
        default_knowledge: ["setor-financeiro"],
        methods: a.methodBindings.map((b) => ({
          method_slug: b.methodSlug,
          purpose: b.purpose,
          modes: b.modes,
          ordinal: b.ordinal,
        })),
        dossiers: [],
        ...(a.avatarUrl ? { avatar_url: a.avatarUrl } : {}),
        version: 1,
        status: "published",
        updated_at: "2026-09-01T17:55:13Z",
        published_at: "2026-09-01T17:55:13Z",
      },
    };
  };
  /* Estáveis de propósito: o efeito que carrega a ficha aberta tem `carregarFicha` nas
     deps, e uma identidade nova a cada render viraria laço infinito. */
  const carregarFicha = async (slug: string) => fichaDe(slug);

  return {
    useStudioAgents: () => {
      const { dispatch } = useStudioStore();
      useEffect(() => {
        if (acervoFalso.modo === "lista") {
          dispatch({ type: "agents/loaded", agents: acervoFalso.agents });
        }
      }, [dispatch]);
      const recarregar = (lista: Agente[]) => {
        acervoFalso.agents = lista;
        dispatch({ type: "agents/loaded", agents: lista });
      };
      return {
        agents: acervoFalso.agents,
        loading: acervoFalso.modo === "carregando",
        error: acervoFalso.modo === "erro" ? "HTTP 500" : null,
        recarregar: () => recarregar(acervoFalso.agents),
        revisao: 0,
        salvando: false,
        /* O eco do gesto é do HOOK, não da tela (é o `successMessage` do `useMutation`).
           O dublê o reproduz porque vários casos daqui afirmam o aviso — e sem ele o
           teste mediria a ausência de um toast que a tela nunca prometeu emitir. */
        criarAgente: async (corpo: Corpo) => {
          recarregar([...acervoFalso.agents, daEscrita(corpo)]);
          toast.success("Agente criado");
          return { slug: corpo.slug, version: 1, status: "published", acao: "criar_identidade" };
        },
        salvarAgente: async (slug: string, corpo: Corpo) => {
          recarregar(acervoFalso.agents.map((a) => (a.slug === slug ? daEscrita(corpo) : a)));
          toast.success("Agente salvo");
          return { slug, version: 2, status: "published", acao: "nova_versao" };
        },
        restaurarAgente: async () => undefined,
        apagarAgente: async (slug: string) => {
          if (acervoFalso.bloqueadores.length) return acervoFalso.bloqueadores;
          recarregar(acervoFalso.agents.filter((a) => a.slug !== slug));
          return [];
        },
        carregarFicha,
        fichaDe,
      };
    },
  };
});

/* A estante do estúdio lê `GET /squad/v1/squads` por `useFetch`, que exige o
   AuthProvider (spec `studio-estante-via-v3`). A suíte a responde com a própria
   loja — o acervo que ela semeia — e liga carregando/erro nos casos da EV3-06.
   O mapeamento v3→loja tem teste próprio em `use-studio-squads-v3.test.ts`. */
const estanteV3 = vi.hoisted(() => ({
  modo: "loja" as "loja" | "carregando" | "erro",
  ativo: [] as boolean[],
  /* Squads que só o banco tem (rascunhos que a loja, hidratada pelos publicados, não tem). */
  soNoBanco: [] as { slug: string; name: string }[],
}));
vi.mock("../lib/use-studio-squads-v3", async () => {
  const { useStudioSquads } = await import("../lib/use-studio-squads");
  return {
    useStudioSquadsV3: (filters: ShelfFilters, ativo: boolean) => {
      estanteV3.ativo.push(ativo);
      const daLoja = useStudioSquads(filters);
      const squads = [
        ...daLoja,
        ...estanteV3.soNoBanco
          .filter(() => filters.lifecycle !== "published")
          .map((extra) => ({ ...daLoja[0], ...extra, lifecycle: "draft" as const })),
      ];
      if (estanteV3.modo === "carregando") return { squads: [], loading: true, error: null };
      if (estanteV3.modo === "erro") return { squads: [], loading: false, error: "HTTP 500" };
      return { squads, loading: false, error: null };
    },
  };
});
/* O arquivo do Studio (porte do `a65fdb4`): os dois hooks falam com a rota, e aqui a
   suíte não tem rede. Os dublês fazem o que os reais fazem na loja — marcam, restauram e
   excluem — e o agente recusa por uso quando `acervoFalso.bloqueadores` diz. A cadeia rota
   → loja tem teste próprio em `use-arquivo-de-squads.test.ts`. */
const arquivoFalso = vi.hoisted(() => ({ gestos: [] as string[] }));
vi.mock("../lib/use-arquivo-de-squads", async () => {
  const { useStudioStore } = await import("../lib/studio-store");
  type Alvo = { slug: string; name: string; description: string };
  return {
    useArquivoDeSquads: () => {
      const { state, dispatch } = useStudioStore();
      const marca = (s: Alvo) =>
        dispatch({
          type: "squad/archive",
          arquivo: { ...s, archivedAt: "2026-10-15T12:00:00Z", noBanco: true },
        });
      return {
        arquivados: Object.values(state.arquivados),
        ocupado: false,
        arquivar: async (s: Alvo) => {
          arquivoFalso.gestos.push(`arquivar:${s.slug}`);
          marca(s);
          return true;
        },
        arquivarVarios: async (lista: Alvo[]) => {
          lista.forEach((s) => {
            arquivoFalso.gestos.push(`arquivar:${s.slug}`);
            marca(s);
          });
          return lista.map((s) => s.slug);
        },
        restaurar: async (slug: string) => {
          arquivoFalso.gestos.push(`restaurar:${slug}`);
          dispatch({ type: "squad/restore", slug });
          return true;
        },
        excluirArquivados: async (slugs: string[]) => {
          slugs.forEach((slug) => {
            arquivoFalso.gestos.push(`excluir:${slug}`);
            dispatch({ type: "squad/remove", slug });
          });
          return slugs;
        },
        excluirDoAcervo: async (lista: Alvo[]) => {
          lista.forEach((s) => {
            arquivoFalso.gestos.push(`excluir:${s.slug}`);
            dispatch({ type: "squad/remove", slug: s.slug });
          });
          return lista.map((s) => s.slug);
        },
      };
    },
  };
});
vi.mock("../lib/use-arquivo-de-agentes", async () => {
  const { useStudioStore } = await import("../lib/studio-store");
  type Alvo = { slug: string; name: string; description?: string };
  return {
    useArquivoDeAgentes: () => {
      const { state, dispatch } = useStudioStore();
      const arquivarUm = (a: Alvo) => {
        if (acervoFalso.bloqueadores.length) return { agente: a, quem: acervoFalso.bloqueadores };
        arquivoFalso.gestos.push(`arquivar-agente:${a.slug}`);
        dispatch({
          type: "agent/archive",
          arquivo: {
            slug: a.slug,
            name: a.name,
            description: a.description ?? "",
            archivedAt: "2026-10-15T12:00:00Z",
            noBanco: true,
          },
        });
        return null;
      };
      const arquivar = async (lista: Alvo[]) => {
        const recusas = lista.map(arquivarUm).filter((r) => r !== null);
        const recusados = new Set(recusas.map((r) => r.agente.slug));
        return { feitos: lista.map((a) => a.slug).filter((s) => !recusados.has(s)), recusas };
      };
      return {
        arquivados: Object.values(state.agentesArquivados),
        ocupado: false,
        arquivar,
        restaurar: async (slug: string) => {
          dispatch({ type: "agent/restore", slug });
          return true;
        },
        excluirArquivados: async (slugs: string[]) => {
          slugs.forEach((slug) => {
            arquivoFalso.gestos.push(`excluir-agente:${slug}`);
            dispatch({ type: "agent/purge", slug });
          });
          return slugs;
        },
        excluirDoAcervo: async (lista: Alvo[]) => {
          const r = await arquivar(lista);
          r.feitos.forEach((slug) => {
            arquivoFalso.gestos.push(`excluir-agente:${slug}`);
            dispatch({ type: "agent/purge", slug });
          });
          return r;
        },
      };
    },
  };
});
/* O squad aberto vem do banco (`GET /squad/v1/squads/{slug}`, spec
   `studio-compor-via-v3`) pelo `useSquadDoBanco`, que exige o AuthProvider. A
   suíte responde com a própria loja: slug nela = pronto, fora = 404. Os estados
   de carregando e erro ligam por caso; a leitura e a hidratação têm teste
   próprio em `use-squad-do-banco.test.tsx`. */
const doBanco = vi.hoisted(() => ({ modo: "loja" as "loja" | "carregando" | "erro" | "sessao" }));
vi.mock("../lib/use-squad-do-banco", async (importOriginal) => {
  const { useStudioStore } = await import("../lib/studio-store");
  const real = await importOriginal<typeof import("../lib/use-squad-do-banco")>();
  return {
    ...real,
    useSquadDoBanco: (slug: string | undefined) => {
      const { state } = useStudioStore();
      if (!slug) return { estado: "sem-slug" };
      if (doBanco.modo === "carregando") return { estado: "carregando" };
      if (doBanco.modo === "erro") return { estado: "erro", mensagem: "HTTP 500" };
      /* Como o real: o squad que só esta aba tem é "local" (o banco não sabe dele). */
      if (doBanco.modo === "sessao" && real.ehSquadDaSessao(state, slug)) return { estado: "local" };
      return state.squads.some((s) => s.slug === slug)
        ? { estado: "pronto" }
        : { estado: "nao-encontrado" };
    },
  };
});
/* O `Continuar` do Processo grava as fases na v3 (spec `studio-salvar-fases-v3`).
   Aqui não há rede: o gravador é dublê, e o que ele faz tem teste próprio em
   `salvar-fases-v3.test.ts`. O padrão responde bem; o caso do erro o troca. */
const gravador = vi.hoisted(() => ({
  resultado: { ok: true, acao: "nova_versao" } as { ok: true; acao: string } | { ok: false; mensagem: string },
  chamadas: [] as string[],
}));
vi.mock("../lib/salvar-fases-v3", async (importOriginal) => ({
  /* As conversões puras (`mesaParaFicha`, `sobreParaFicha`) ficam as reais. */
  ...(await importOriginal<typeof import("../lib/salvar-fases-v3")>()),
  salvarFasesV3: async (slug: string) => {
    gravador.chamadas.push(slug);
    return gravador.resultado;
  },
  /* O Publicar grava a ficha inteira da tela antes de publicar (22/10). */
  salvarSquadDaTelaV3: async (slug: string) => {
    gravador.chamadas.push(`tela:${slug}`);
    return gravador.resultado;
  },
}));
/* O squad desta aba vai ao banco no primeiro gesto que grava (22/10): o dublê do POST
   devolve o par com o slug tirado do nome, como o real (`criar-squad-v3.test.ts`). */
const criacao = vi.hoisted(() => ({ chamadas: [] as string[] }));
vi.mock("../lib/criar-squad-v3", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/criar-squad-v3")>()),
  persistirSquadNovo: async (squad: StudioSquad, recipe: StudioRecipe) => {
    criacao.chamadas.push(squad.name);
    const slug = squad.name.toLowerCase().replace(/[^a-z0-9]+/g, "-");
    return {
      ok: true,
      squad: { ...squad, slug, recipeSlug: `${slug}-receita` },
      recipe: { ...recipe, slug: `${slug}-receita` },
      versao: "1@criado",
    };
  },
}));
/* Publicar vai ao banco (spec `studio-publicar-squad`): o cliente é dublê, e o
   contrato HTTP tem teste próprio em `studio-api.test.ts`. O padrão publica;
   o caso da falha troca o `erro`. */
const publicacao = vi.hoisted(() => ({
  erro: null as unknown,
  chamadas: [] as string[],
  despublicadas: [] as string[],
}));
vi.mock("../lib/studio-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../lib/studio-api")>()),
  publicarSquad: async (slug: string) => {
    publicacao.chamadas.push(slug);
    if (publicacao.erro) throw publicacao.erro;
    return { slug, version: 2, status: "published" };
  },
  despublicarSquad: async (slug: string) => {
    publicacao.despublicadas.push(slug);
    if (publicacao.erro) throw publicacao.erro;
    return { slug, version: 3, status: "draft" };
  },
}));
/* Criar squad é só do mjv-admin (`canCreateSquad`), e o hook real lê o
   AuthProvider. Liberado por padrão, o papel em que estes testes descrevem o
   estúdio; o caso de quem não cria desliga e religa. */
const papel = vi.hoisted(() => ({ podeCriarSquad: true, podeCurarAcervo: true }));
vi.mock("@/providers/app-role", () => ({
  useCanCreateSquad: () => papel.podeCriarSquad,
  /* A curadoria do acervo de dossiês (`canCurateLibrary`). Entrou quando o `canUpload`
     da aba Dossiês deixou de ser a constante `true` e virou gate de papel de verdade. */
  useCanCurateLibrary: () => papel.podeCurarAcervo,
}));
/* A aba Dossiês lê o acervo do banco (`GET /squad/v1/dossiers`). Aqui não há rede:
   o acervo é declarado, e o que esta suíte afirma da aba é o WIRING — que a aba monta a
   seção com o que o hook trouxe. O comportamento da seção tem suíte própria em
   `knowledge/KnowledgeExplorer.test.tsx`. */
const acervoDeDossies = vi.hoisted(() => [
  {
    slug: "setor-financeiro",
    name: "Setor Financeiro",
    description: "",
    origin: "files" as const,
    updatedAt: "2026-09-20T10:00:00",
    slices: [],
  },
]);
vi.mock("../lib/use-studio-dossiers", () => ({
  useStudioDossiers: () => ({
    dossiers: acervoDeDossies,
    loading: false,
    error: null,
    salvando: false,
    recarregar: () => {},
    criarDossie: vi.fn(),
    renomearDossie: vi.fn(),
    apagarDossie: vi.fn(),
    restaurarDossie: vi.fn(),
    salvarSlice: vi.fn(),
    apagarSlice: vi.fn(),
    moverSlice: vi.fn(),
    carregarCorpo: vi.fn(),
  }),
}));
/* O catálogo do seletor de métodos vem da estante (`GET /squad/v1/methods`, ASM-12); o
   mapeamento tem teste próprio em `use-studio-methods.test.ts`. O dublê serve a mesma
   lista da fixture que a loja servia — o que estes casos medem é a ficha, não a rota — e
   sem ele o `useFetch` por baixo sairia para uma rede que o jsdom não tem. */
vi.mock("../lib/use-studio-methods", async () => {
  const { useEffect } = await import("react");
  const { loadStudioCorpus } = await import("../lib/studio-fixture");
  const { useStudioStore } = await import("../lib/studio-store");
  const daFixture = loadStudioCorpus().methods;
  const methods = daFixture.map((m) => ({
    slug: m.slug,
    name: m.name,
    description: m.description,
  }));
  return {
    useStudioMethods: () => ({ methods, loading: false, error: null }),
    /* A estante (`GET /squad/v1/methods`): despacha `methods/loaded` como o hook
       real, com os cards da fixture — é o que a aba Métodos e as rubricas do quality
       gate leem do store. A rota tem teste próprio em `use-studio-methods.test.ts`. */
    useEstanteDeMetodos: () => {
      const { dispatch } = useStudioStore();
      useEffect(() => {
        dispatch({ type: "methods/loaded", methods: daFixture });
      }, [dispatch]);
      return {
        methods: daFixture, catalogo: methods, loading: false, error: null, versao: 0,
        salvando: false,
        criarMetodo: async () => undefined, salvarMetodo: async () => true,
        consultarUso: async () => [], apagarMetodo: async () => [], baixarMetodo: async () => undefined,
      };
    },
  };
});
/* O selo da audiência no header e o "Associar a clientes" da ficha (22/09) lêem o
   papel do AuthProvider, que esta suíte não monta: aqui é sempre a MJV-admin. */
vi.mock("@/providers/AuthProvider", () => ({
  useIsMJV: () => true,
  useIsMjvAdmin: () => true,
  // O seletor de cliente do header (`TenantSwitcher`, 23/09).
  useIsMjvMember: () => false,
  /* Sem token o assistente do bloco 1 não alcança o motor: aqui não há rede.

     Quem publica o `propor` é a `AuthoringBoundary` (via `lib/propor-context.ts`), e sem ela
     na árvore o `PlanContent` cai no stub — que é exatamente o que este teste quer. */
  useAuth: () => ({ accessToken: null }),
}));
/* A estante e o seletor leem o cliente do seletor (`useSquadAudienceContext` →
   `useTenant`): desde 23/09 o Studio também recorta, na aba do cliente. */
/* O cliente do seletor: `null` (Visão geral) na suíte; o caso da aba do cliente o liga. */
const seletor = vi.hoisted(() => ({ cliente: null as string | null, trocas: [] as (string | null)[] }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenant: () => ({
    currentTenantId: seletor.cliente,
    setCurrentTenant: (id: string | null) => seletor.trocas.push(id),
    isCrossTenant: seletor.cliente === null,
  }),
  useTenantScope: () => ({ deferred: false, customerHeaders: undefined, scopeKey: "" }),
}));
/* O mapa de audiência (`GET /squad/catalog/audience`), que a aba do cliente usa para
   recortar. Vazio na suíte (todo squad é Interno); o caso da aba do cliente o preenche. */
const audiencias = vi.hoisted(() => ({
  mapa: {} as Record<string, { tenantIds: string[]; allClients: boolean }>,
}));
vi.mock("../../lib/use-squad-audience", async (original) => {
  const real = await original<typeof import("../../lib/use-squad-audience")>();
  const audienceOf = (slug: string) => audiencias.mapa[slug];
  return {
    ...real,
    useSquadAudience: () => ({ ...real.NO_AUDIENCE, audienceOf }),
    useSquadAudienceContext: () => ({ isMjv: true, currentTenantId: null, audienceOf }),
  };
});
/* Os clientes de "Duplicar para outro cliente". O `useTenants` real exige o
   TenantsProvider, que esta suíte não monta — mesmo motivo dos mocks acima. */
vi.mock("@/features/tenants/hooks/use-tenants", () => ({
  useTenants: () => ({
    tenants: [
      { id: "t-bradesco", name: "Bradesco" },
      { id: "t-itau", name: "Itaú" },
    ],
  }),
}));

/* A lista da aba Agentes (spec `squad-studio-participants`). O hook real sai para
   `GET /squad/v1/participants`, que o jsdom não tem; escopo, headers, paginação e recarga
   têm teste próprio em `use-studio-participants.test.ts`. O dublê serve os AGENTES a partir
   do mesmo `acervoFalso` que o `useStudioAgents` falso despacha para a loja, porque é assim
   no banco: as duas rotas leem o mesmo acervo. Uma escrita que troca `acervoFalso.agents`
   aparece nas duas, como a `revisao` faz aparecer de verdade. As PERSONAS vêm de
   `personasFalsas`.

   O recorte é do SERVIDOR desde a paginação (`api-ai-squad-v4-participants/pagination.md`):
   o dublê faz o papel dele, recortando por aba, grupo e busca, e guarda o filtro que a tela
   pediu em `listaFalsa.filtro`. `ignorarBusca` faz o "servidor" devolver a lista sem
   recortar pela busca: é como se prova que a tela não filtra de novo por conta própria. */
const listaFalsa = vi.hoisted(() => ({
  filtro: null as null | {
    tab: string;
    q: string;
    groupId: string | null;
    revisao: number;
    cliente?: string | null;
  },
  ignorarBusca: false,
  hasMore: false,
  loadingMore: false,
  loadMore: (() => {}) as () => void,
}));

const personasFalsas = vi.hoisted(() => {
  /** O perfil COMPLETO, como `GET /personas/grupos/{id}/personas` o devolve. */
  const pessoa = (id: string, nome: string) => ({
    id,
    nome,
    idade: 34,
    sexo: "Feminino",
    classe: "B",
    escolaridade: "Superior completo",
    estadoCivil: "Casada",
    filhos: 1,
    profissao: "Corretora",
    cidade: "São Paulo",
    resumo: `Resumo de ${nome}.`,
    bairro: "Pinheiros",
    cargo: "Gerente de carteira",
    rendaFamiliar: "R$ 12.000",
    idadeFilhos: "8 anos",
  });
  const grupos = {
    "pg-corretores": { id: "pg-corretores", label: "Corretores de seguros", description: "vendem na ponta" },
    "pg-segurados": { id: "pg-segurados", label: "Segurados recentes", description: "contrataram este ano" },
  };
  const porGrupo: Record<string, ReturnType<typeof pessoa>[]> = {
    "pg-corretores": [pessoa("p1", "Marina Alves"), pessoa("p2", "Rafael Souza")],
    "pg-segurados": [pessoa("p3", "Clara Nogueira")],
  };
  /** A mesma gente como a LISTA de participantes a traz: só a demografia do card. */
  const lista = Object.entries(porGrupo).flatMap(([grupoId, pessoas]) =>
    pessoas.map((p) => ({
      kind: "persona" as const,
      ref: `persona:${p.id}`,
      id: p.id,
      name: p.nome,
      description: null,
      avatar_url: null,
      group: grupos[grupoId as keyof typeof grupos],
      tags: [],
      tenant_id: "t-bradesco",
      demographics: { idade: p.idade, genero: p.sexo, profissao: p.profissao, cidade: p.cidade },
    })),
  );
  return {
    /** O estado da LISTA de participantes, do lado das personas. */
    modo: "ok" as "ok" | "carregando" | "erro" | "sem-personas",
    /** O estado do perfil completo, pedido no clique. */
    perfilModo: "ok" as "ok" | "carregando",
    /** O último grupo que a tela pediu ao `usePersonasDoGrupo`. */
    grupoPedido: null as string | null,
    porGrupo,
    lista,
  };
});

vi.mock("../lib/use-studio-participants", () => {
  type Agente = import("../lib/studio-types").StudioAgent;
  /* Identidade estável por lista: o `acervoFalso.agents` só troca de referência numa
     escrita, e a lista falsa acompanha. */
  const cache = new WeakMap<Agente[], unknown[]>();
  const paraParticipante = (a: Agente) => ({
    kind: "agent" as const,
    ref: `agent:${a.slug}`,
    slug: a.slug,
    name: a.name,
    description: a.description,
    avatar_url: a.avatarUrl ?? null,
    group: a.group ? { id: null, label: a.group, description: null } : null,
    tags: a.traits ?? [],
    archetype: a.archetype,
    tenant_id: null,
  });
  const agentesDe = (lista: Agente[]) => {
    if (!cache.has(lista)) cache.set(lista, lista.map(paraParticipante));
    return cache.get(lista)! as ReturnType<typeof paraParticipante>[];
  };
  /* Identidade estável também por RECORTE: a mesma lista e o mesmo filtro devolvem o mesmo
     array, como o hook real devolve entre renders. */
  const recortes = new WeakMap<object, Map<string, unknown>>();
  const recortado = <T,>(base: object, chave: string, fazer: () => T): T => {
    if (!recortes.has(base)) recortes.set(base, new Map());
    const porChave = recortes.get(base)!;
    if (!porChave.has(chave)) porChave.set(chave, fazer());
    return porChave.get(chave) as T;
  };
  return {
    useStudioParticipants: (filtro: {
      tab: string;
      q: string;
      groupId: string | null;
      revisao: number;
      cliente?: string | null;
    }) => {
      listaFalsa.filtro = filtro;
      const carregando = acervoFalso.modo === "carregando" || personasFalsas.modo === "carregando";
      const erro = acervoFalso.modo === "erro" || personasFalsas.modo === "erro";
      const termo = listaFalsa.ignorarBusca ? "" : filtro.q.trim().toLowerCase();
      const casa = (...campos: (string | null | undefined)[]) =>
        !termo || campos.some((c) => (c ?? "").toLowerCase().includes(termo));
      const chave = `${filtro.tab}|${filtro.groupId}|${termo}`;
      const todosOsAgentes = acervoFalso.modo === "lista" ? agentesDe(acervoFalso.agents) : [];
      const agentes = recortado(todosOsAgentes, chave, () =>
        filtro.tab === "agent-persona"
          ? []
          : todosOsAgentes.filter(
              (a) =>
                (filtro.tab !== "agent-stakeholder" || a.archetype === "stakeholder") &&
                (filtro.tab !== "agent-expert" || a.archetype !== "stakeholder") &&
                casa(a.name, a.description, a.group?.label, a.archetype),
            ),
      );
      const todasAsPersonas = personasFalsas.modo === "ok" ? personasFalsas.lista : [];
      const personas = recortado(todasAsPersonas, chave, () =>
        filtro.tab === "agent-expert" || filtro.tab === "agent-stakeholder"
          ? []
          : todasAsPersonas.filter(
              (p) =>
                (filtro.tab !== "agent-persona" ||
                  !filtro.groupId ||
                  p.group.id === filtro.groupId) &&
                casa(p.name, p.group.label, p.group.description),
            ),
      );
      return {
        agentes,
        personas,
        loading: carregando,
        loadingMore: listaFalsa.loadingMore,
        hasMore: listaFalsa.hasMore,
        error: erro ? "HTTP 500" : null,
        loadMoreError: null,
        loadMore: listaFalsa.loadMore,
      };
    },
  };
});

/* Os grupos da barra da sub-aba Personas, que agora vêm do escopo
   (`/participants/groups`), e não das pessoas carregadas. */
vi.mock("../lib/use-studio-persona-groups", () => {
  const grupos = [
    { id: "pg-corretores", label: "Corretores de seguros", description: "vendem na ponta" },
    { id: "pg-segurados", label: "Segurados recentes", description: "contrataram este ano" },
  ];
  const nenhum: typeof grupos = [];
  return {
    useStudioPersonaGroups: () => ({
      grupos: personasFalsas.modo === "sem-personas" ? nenhum : grupos,
      loading: false,
      error: null,
    }),
  };
});

/* O perfil completo no clique. O hook real e o cache por grupo têm teste próprio em
   `use-personas-do-grupo.test.ts`; o dublê guarda o grupo PEDIDO, para estes casos
   provarem que é o grupo da persona aberta, e só no clique. */
vi.mock("../lib/use-personas-do-grupo", () => ({
  usePersonasDoGrupo: (grupoId: string | null) => {
    personasFalsas.grupoPedido = grupoId;
    const pronto = grupoId !== null && personasFalsas.perfilModo === "ok";
    return {
      perfil: (id: string) =>
        pronto ? personasFalsas.porGrupo[grupoId]?.find((p) => p.id === id) : undefined,
      loading: grupoId !== null && !pronto,
      error: null,
    };
  },
}));

import { ComposeView } from "./ComposeView";

const corpus = loadStudioCorpus();
const alvo = corpus.squads.find((s) => s.recipeSlug === "opportunity-committee")!;
const receita = corpus.recipes.find((r) => r.slug === "opportunity-committee")!;

/* Squads em branco, como "Montar do zero" os cria: receita própria e vazia.
   Dois, para o select ter uma receita vazia ALHEIA a esconder. */
const RECEITA_VAZIA = (slug: string): StudioRecipe => ({
  slug: `${slug}-receita`,
  name: "",
  backbone: "",
  readoutTemplate: null,
  roles: [],
  phases: [],
});
const EM_BRANCO = (slug: string): StudioSquad => ({
  slug,
  name: "",
  recipeSlug: `${slug}-receita`,
  description: "",
  language: "pt-BR",
  orchestratorTitle: "Orquestrador",
  orchestratorType: null,
  lifecycle: "draft",
  origin: "panel",
  synthesizerAgent: null,
  qualityGate: { enabled: null, rubric: null, grounding: null, judgeModel: null, samples: null },
  context: "",
  posture: [],
  rationale: {},
  members: [],
});

/** Semeia o acervo e os squads em branco no store antes do primeiro render da rota. */
function Semente({
  slugs,
  rascunhos = [],
  children,
}: {
  slugs: string[];
  rascunhos?: string[];
  children: ReactNode;
}) {
  const { state, dispatch } = useStudioStore();
  const feito = useRef(false);
  if (!feito.current) {
    feito.current = true;
    for (const slug of slugs) {
      if (!squadBySlug(state, slug)) {
        dispatch({ type: "squad/create", squad: EM_BRANCO(slug), recipe: RECEITA_VAZIA(slug) });
      }
    }
    /* Os squads do corpus nascem ativos, e ativo mostra Despublicar: quem testa
       o Publicar abre o squad em rascunho. */
    for (const slug of rascunhos) dispatch({ type: "squad/unpublish", slug });
  }
  return <>{children}</>;
}

/** Sensor da URL: as abas e o seletor de squad NAVEGAM, e é isto que diz
    para onde. */
function Onde() {
  const { pathname } = useLocation();
  return <p data-testid="onde">{pathname}</p>;
}
const onde = () => screen.getByTestId("onde").textContent;

/** Monta o estúdio como o App o monta: `slug` nulo é o estúdio sem squad, e
    `tab` é a aba (vazio = Workflows, que com slug é o segmento `workflow`;
    `squads` com slug é o segmento ausente). `emRascunho` abre o squad como
    rascunho (o do corpus nasce ativo). */
function renderCompose(
  slug: string | null = alvo.slug,
  tab = "",
  emBranco: string[] = [],
  emRascunho = false,
) {
  const sufixo = tab.startsWith("?")
    ? `/workflow${tab}`
    : tab === "squads"
      ? ""
      : `/${tab || "workflow"}`;
  const entrada = slug ? `/canvas/studio/squads/${slug}${sufixo}` : `/canvas/studio/${tab || "squads"}`;
  return render(
    // O SidebarProvider é o que a rota real tem em volta: o header do compor é
    // o mesmo do canvas da sessão e abre com o opener do AppSidebar.
    <SidebarProvider>
      <MemoryRouter initialEntries={[entrada]}>
        <StudioProvider>
          <Semente slugs={emBranco} rascunhos={emRascunho && slug ? [slug] : []}>
          <Onde />
          <Routes>
            <Route path="canvas/studio/squads/:slug/:tab?" element={<ComposeView />} />
            <Route path="canvas/studio/:tab" element={<ComposeView />} />
          </Routes>
          </Semente>
        </StudioProvider>
      </MemoryRouter>
    </SidebarProvider>,
  );
}

/** Um bloco do plano, pelo nome acessível da região (`N · título`). */
const bloco = (rotulo: string) => screen.getByRole("region", { name: rotulo });
const mesa = () => bloco("2 · Agentes");
const processo = () => bloco("3 · O processo");

/** A linha da mesa pelo nome visível do agente: Editar/Substituir/Remover/⋮
    não levam mais o nome no rótulo (15/09 à tarde), só a linha distingue. */
const linhaDaMesa = (nome: string) => within(mesa()).getByText(nome).closest("tr")!;

/** Abre a fase N na fila do bloco 3 e devolve o painel dela. */
async function abrirFase(user: ReturnType<typeof userEvent.setup>, n: number) {
  await user.click(within(processo()).getAllByRole("tab")[n - 1]);
  return within(processo()).getByRole("tabpanel");
}


/* O Workflows não é aba desde 21/10 (como no PC): volta-se a ele pela aba Squad Studio,
   que mostra a ficha do squad aberto, e pelo "Editar Workflow" do rodapé dela. */
async function irAoWorkflow(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("tab", { name: "Squad Studio" }));
  await user.click(screen.getByRole("button", { name: "Editar Workflow" }));
}

describe("ComposeView", () => {
  beforeEach(() => {
    /* O acervo falso é MUTÁVEL (as escritas o alteram, como a rota alteraria o banco):
       sem este reset, um agente criado num caso apareceria na lista do seguinte. */
    acervoFalso.modo = "lista";
    acervoFalso.agents = loadStudioCorpus().agents;
    acervoFalso.bloqueadores = [];
    arquivoFalso.gestos = [];
    personasFalsas.modo = "ok";
    personasFalsas.perfilModo = "ok";
    personasFalsas.grupoPedido = null;
    listaFalsa.filtro = null;
    listaFalsa.ignorarBusca = false;
    listaFalsa.hasMore = false;
    listaFalsa.loadingMore = false;
    listaFalsa.loadMore = () => {};
    held.toastSuccess.mockClear();
    doBanco.modo = "loja";
    held.toastError.mockClear();
    held.toastInfo.mockClear();
    held.confirmResult = true;
    rolouPara.mockClear();
  });

  it("no Squad Studio o header não tem linha embaixo, e o ciclo de vida aparece só nele", () => {
    renderCompose();
    // A linha sob a barra saiu a pedido (11/09); nas outras telas da moldura ela
    // fica (CanvasShell.test.tsx).
    const header = screen.getByRole("tab", { name: "Squad Studio" }).closest("header");
    expect(header).not.toHaveClass("border-b");
    // O chip do título do plano repetia o do header, lado a lado na mesma tela.
    expect(screen.getAllByText(/^(Rascunho|Ativa)$/)).toHaveLength(1);
  });

  /* O canva saiu da v1 em 2026-09-11 (usuário: "eu apagaria"), e na tarde do
     mesmo dia a barra do workflow saiu inteira: o select de processo desceu
     para o bloco 3 do plano, e o header ganhou o seletor de SQUAD. */
  it("abre no plano, sem canva: o processo se escolhe no bloco 3 e o plano diz o squad", () => {
    const { container } = renderCompose();
    // Como no PC (21/10): o nome da ferramenta saiu do header, a volta para a lista é a
    // aba Squad Studio, e o Workflows não é aba (abre pelo "Editar Workflow" da ficha).
    expect(screen.getByRole("tab", { name: "Squad Studio" })).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Workflows" })).not.toBeInTheDocument();
    // Quem nomeia o squad é o título do plano (o seletor do header saiu em 22/10).
    expect(screen.queryByRole("button", { name: "Squad aberto" })).not.toBeInTheDocument();
    expect(screen.getByLabelText("Nome do squad")).toHaveValue(alvo.name);
    expect(screen.getByRole("navigation", { name: "Índice do plano" })).toBeInTheDocument();

    expect(
      within(processo()).getByRole("combobox", { name: "Processo do squad" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("tab", { name: "Canva" })).not.toBeInTheDocument();
    expect(container.querySelector(".react-flow")).toBeNull();
    // A Descrição era do nó Definição do canva; sem ele, mora só na aba Code.
    expect(screen.queryByLabelText("Descrição")).not.toBeInTheDocument();

    for (const aba of ["Squad Studio", "Agentes", "Dossiês", "Métodos", "Entregável"]) {
      expect(screen.getByRole("tab", { name: aba })).toBeInTheDocument();
    }
    // O Code não é aba do header (11/09): é a segunda vista do Workflows, na
    // barra que flutua sobre ele.
    const barra = screen.getByRole("region", { name: "Workflow" });
    expect(within(barra).getByRole("tab", { name: "Plano" })).toHaveAttribute("aria-selected", "true");
    expect(within(barra).getByRole("tab", { name: "Code" })).toBeInTheDocument();
  });

  /* "Peça à IA" e a coluna de chat saíram em 2026-09-11 (usuário: "a IA não
     vai ter uso" aqui). O estúdio é só o canvas. */
  it("não há chat nem 'Peça à IA': o estúdio é só o canvas", () => {
    const { container } = renderCompose();
    expect(screen.queryByRole("button", { name: "Peça à IA" })).not.toBeInTheDocument();
    expect(container.querySelector("[data-slot='canvas-chat-pane']")).toBeNull();
  });

  /* A ordem do painel é a ordem em que as perguntas se respondem (2026-09-10):
     o que a fase pede, de quem, como essa gente interage, e quando para. */
  it("o painel da fase se lê de cima para baixo: tarefa, quem, forma, checkpoint", async () => {
    const user = userEvent.setup();
    renderCompose();

    // A fase 2, porque a 1 é a triagem — e a triagem não escolhe forma.
    const painel = await abrirFase(user, 2);
    const depoisDe = (antes: Element, depois: Element) =>
      Boolean(antes.compareDocumentPosition(depois) & Node.DOCUMENT_POSITION_FOLLOWING);

    const tarefa = within(painel).getByLabelText("Tarefa da fase");
    const quem = within(painel).getAllByRole("button", {
      name: /^(Definir tarefa|Tarefa específica) de /,
    })[0];
    const forma = within(painel).getByRole("group", { name: /^Forma de interação da fase 2/ });
    // "HITL (human in the loop)" desde 14/09; era "Checkpoint". Desde a noite
    // de 23/09 o controle é o cartão "A fase tem validação humana (HITL)?".
    expect(within(painel).getByText("A fase tem validação humana (HITL)?")).toBeInTheDocument();
    const checkpoint = within(painel).getByRole("group", { name: /^HITL da fase 2/ });

    expect(depoisDe(tarefa, quem)).toBe(true);
    expect(depoisDe(quem, forma)).toBe(true);
    expect(depoisDe(forma, checkpoint)).toBe(true);
  });

  /* Quem participa é uma lista de PESSOAS (2026-09-04), e o que se pede a cada
     uma abre num POPUP (2026-09-10). Os três painelistas deste squad dividem o
     assento `panelist`, e cada um responde por si: `participants` e `tasks`
     são endereçados pelo SLUG do agente, que é o que o motor já valida. */
  it("cada painelista tem o seu interruptor e o seu botão de tarefa", async () => {
    const user = userEvent.setup();
    const crise = corpus.squads.find((s) => s.slug === "comite-de-crise-risco")!;
    renderCompose(crise.slug);
    const nomes = crise.members.map(
      (m) => corpus.agents.find((a) => a.slug === m.agentSlug)!.name,
    );
    expect(nomes.length).toBe(3);

    const painel = await abrirFase(user, 2);
    const chave = (nome: string) => within(painel).getByLabelText(`${nome} participa desta fase`);
    for (const nome of nomes) expect(chave(nome)).toBeChecked();
    expect(within(painel).queryByRole("button", { name: "panelist" })).not.toBeInTheDocument();
    expect(painel.querySelectorAll("[data-seat='panelist']")).toHaveLength(3);

    const NOME_DO_BOTAO = /^(Definir tarefa|Tarefa específica) de /;
    const botao = (nome: string) =>
      within(painel).getByRole("button", { name: new RegExp(`${NOME_DO_BOTAO.source}${nome}$`) });
    expect(within(painel).getAllByRole("button", { name: NOME_DO_BOTAO })).toHaveLength(3);
    // A receita diz `tarefa_por_especialista: { panelist: … }`: herdar é ter. O botão
    // é só ícone desde 21/10: o estado está no nome acessível (e no tooltip).
    for (const nome of nomes) expect(botao(nome)).toHaveAccessibleName(/^Tarefa específica/);

    const popupFechado = () => screen.queryByLabelText(`Tarefa de ${nomes[0]}`) === null;

    await user.click(botao(nomes[0]));
    const popup = await screen.findByRole("dialog", { name: /o que esta fase pede a/i });
    expect(within(popup).queryByText(/vale para 3 pessoas/)).not.toBeInTheDocument();
    const tarefa = within(popup).getByLabelText(`Tarefa de ${nomes[0]}`);
    expect(tarefa).toHaveAttribute(
      "placeholder",
      "Escreva só o que muda para quem senta aqui. Vazio, o assento herda a tarefa da fase.",
    );

    // Cancelar não escreve: o texto fica em rascunho até o Salvar.
    await user.clear(tarefa);
    await user.type(tarefa, "Rascunho descartado");
    await user.click(within(popup).getByRole("button", { name: "Cancelar" }));
    await waitFor(() => expect(popupFechado()).toBe(true));
    expect(botao(nomes[0])).toHaveAccessibleName(/^Tarefa específica/);

    // Esvaziar e salvar devolve ESTA pessoa ao que a fase pede a todo mundo.
    await user.click(botao(nomes[0]));
    const vazio = await screen.findByRole("dialog", { name: /o que esta fase pede a/i });
    await user.clear(within(vazio).getByLabelText(`Tarefa de ${nomes[0]}`));
    await user.click(within(vazio).getByRole("button", { name: "Salvar" }));
    await waitFor(() => expect(popupFechado()).toBe(true));
    expect(botao(nomes[0])).toHaveAccessibleName(/^Definir tarefa/);
    expect(botao(nomes[1])).toHaveAccessibleName(/^Tarefa específica/);
    expect(botao(nomes[2])).toHaveAccessibleName(/^Tarefa específica/);

    // Desmarcar tira UMA pessoa da fase, e leva o botão dela junto.
    await user.click(chave(nomes[0]));
    expect(chave(nomes[0])).not.toBeChecked();
    expect(chave(nomes[1])).toBeChecked();
    expect(chave(nomes[2])).toBeChecked();
    expect(within(painel).getAllByRole("button", { name: NOME_DO_BOTAO })).toHaveLength(2);
    // E a linha de quem saiu vai para o fundo da página (14/09).
    expect(chave(nomes[0]).closest("li")).toHaveClass("bg-background");
    expect(chave(nomes[1]).closest("li")).not.toHaveClass("bg-background");
    // …e o nome dela recua para 70%.
    expect(within(chave(nomes[0]).closest("li")!).getByText(nomes[0])).toHaveClass("text-foreground/70");
    expect(within(chave(nomes[1]).closest("li")!).getByText(nomes[1])).not.toHaveClass("text-foreground/70");
  });

  /* Manipulação direta sem desfazer é armadilha (spec §7). O atalho morava no
     canva e veio para o compor quando ele saiu (11/09): sem isto o plano ficava
     sem Ctrl+Z. */
  it("Ctrl+Z desfaz a última mudança de fase, e Ctrl+Shift+Z refaz", async () => {
    const user = userEvent.setup();
    renderCompose();
    await abrirFase(user, 2);
    const grupo = () =>
      within(within(processo()).getByRole("tabpanel")).getByRole("group", {
        name: /^Forma de interação da fase 2/,
      });
    const marcada = () =>
      within(grupo())
        .getAllByRole("radio")
        .find((r) => r.getAttribute("aria-checked") === "true")?.textContent;

    expect(marcada()).toBe("Em paralelo, sem se ver");
    await user.click(within(grupo()).getByRole("radio", { name: "Convergir" }));
    expect(marcada()).toBe("Convergir");

    // O foco está no radio (um botão), fora de campo de texto.
    await user.keyboard("{Control>}z{/Control}");
    expect(marcada()).toBe("Em paralelo, sem se ver");
    await user.keyboard("{Control>}{Shift>}z{/Shift}{/Control}");
    expect(marcada()).toBe("Convergir");
    expect(screen.getByRole("button", { name: "Salvar squad" })).toBeEnabled();
  });

  /* A tela fala a FAMÍLIA do PRD §4.1, e o que se grava é um SLUG do corpus:
     o motor lê o slug (tarefa padrão, unidade de registro, teto por unidade), e
     gravar `converge` por cima perderia tudo isso em silêncio. */
  it("a forma de interação é a família, em português, e o que se grava é um slug do corpus", async () => {
    const user = userEvent.setup();
    renderCompose();
    const painel = await abrirFase(user, 2);

    const grupo = within(painel).getByRole("group", { name: /^Forma de interação da fase 2/ });
    const formas = within(grupo).getAllByRole("radio");
    /* Pelo TEXTO do item: o nome vem do `<span>` ao lado do ícone, e não de um
       `aria-label` no radio (era isso que o teste lia, e ele vinha vazio). */
    expect(formas.map((r) => r.textContent)).toEqual(["Em paralelo, sem se ver", "Convergir"]);
    expect(formas[0]).toHaveAttribute("aria-checked", "true");
    for (const slug of new Set(receita.phases.map((p) => p.spec.primitive))) {
      expect(screen.queryByText(slug)).not.toBeInTheDocument();
    }

    await user.click(within(grupo).getByRole("radio", { name: "Convergir" }));
    await user.click(screen.getByRole("tab", { name: "Code" }));
    const codigo = screen.getByLabelText<HTMLTextAreaElement>(`Código de ${receita.slug}.md`);
    expect(codigo.value).toContain("primitive: synthesis");
    expect(codigo.value).not.toContain("primitive: converge\n");
  });

  /* A forma é a INTENÇÃO e a execução é outra conta (2026-09-15): o tooltip diz
     o que a forma pretende, e a frase debaixo do grupo diz como a fase roda. */
  it("cada forma tem tooltip do que pretende, e o grupo diz como a fase roda na sessão", async () => {
    const user = userEvent.setup();
    renderCompose();
    const painel = await abrirFase(user, 2);

    // A fase 2 do opportunity-committee senta dois agentes, e os dois rodam juntos.
    expect(
      within(painel).getByText("Na sessão, os 2 agentes trabalham ao mesmo tempo."),
    ).toBeInTheDocument();

    const grupo = within(painel).getByRole("group", { name: /^Forma de interação da fase 2/ });
    const convergir = within(grupo).getByRole("radio", { name: "Convergir" });
    await user.hover(convergir);
    expect(await screen.findByRole("tooltip")).toHaveTextContent(/^Fecha o leque/);

    // Trocar para Convergir grava `synthesis`, que o motor roda só com o
    // orquestrador: os dois agentes saem da execução, e a frase diz isso.
    await user.click(convergir);
    expect(convergir).toHaveAttribute("aria-checked", "true");
    expect(
      within(painel).getByText("Na sessão, só o orquestrador trabalha nesta fase."),
    ).toBeInTheDocument();
  });

  it("remover fase pede confirmação, e a fila perde a fase", async () => {
    const user = userEvent.setup();
    renderCompose();
    const n = receita.phases.length;
    const abas = () => within(processo()).getAllByRole("tab");
    const remover = () =>
      within(within(processo()).getByRole("tabpanel")).getByRole("button", { name: "Remover fase" });

    await abrirFase(user, n);
    held.confirmResult = false;
    await user.click(remover());
    expect(abas()).toHaveLength(n);

    held.confirmResult = true;
    await user.click(remover());
    await waitFor(() => expect(abas()).toHaveLength(n - 1));
  });

  it("adicionar fase pede só o nome e abre a fase nova na fila", async () => {
    const user = userEvent.setup();
    renderCompose();

    await user.click(within(processo()).getByRole("button", { name: "Adicionar fase" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Nome"), "Leitura regulatória");
    await user.click(within(dialog).getByRole("button", { name: "Adicionar fase" }));

    const abas = within(processo()).getAllByRole("tab");
    expect(abas).toHaveLength(receita.phases.length + 1);
    expect(abas[abas.length - 1]).toHaveAttribute("aria-selected", "true");
    expect(
      within(processo()).getByLabelText(`Nome da fase ${receita.phases.length + 1}`),
    ).toHaveValue("Leitura regulatória");
  });

  /* A árvore de arquivos saiu com o Code para dentro do Workflows (11/09):
     o sumário do plano é a navegação das duas vistas. */
  it("o Code não tem árvore própria: o sumário do plano acende as linhas do bloco", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    // A única coluna é a do sumário (desde 14/09): nenhuma árvore ao lado dela.
    expect(container.querySelectorAll("aside")).toHaveLength(1);
    const coluna = screen.getByRole("complementary", { name: "Sumário do workflow" });
    const sumario = within(within(coluna).getByRole("navigation", { name: "Índice do plano" }));
    expect(sumario.getByRole("button", { name: /^Sobre/ })).toHaveAttribute("aria-current");
    await user.click(sumario.getByRole("button", { name: /^Agentes/ }));
    expect(sumario.getByRole("button", { name: /^Agentes/ })).toHaveAttribute("aria-current");
    // Nada rolou no plano: o clique no Code é seleção, não deslize.
    expect(rolouPara).not.toHaveBeenCalled();
    // E os dois arquivos continuam na tela, com o manifesto aceso na mesa.
    expect(screen.getByLabelText(`Código de ${alvo.slug}.yaml`)).toBeInTheDocument();
  });

  /* O sumário do Workflows ENTRA aberto (usuário, 14/09). A aba Squads usa a
     mesma `Moldura` na mesma posição da árvore, e sem uma chave própria o
     React reaproveitava a instância: recolher a lista de squads e abrir o
     Workflows trazia o sumário já recolhido. */
  /* As colunas das bibliotecas entram fechadas (usuário, 16/09); o sumário do
     Workflows não, porque guarda as abas Plano · Code. */
  it("a coluna da aba Squads entra fechada, e o sumário do Workflows entra aberto", async () => {
    const user = userEvent.setup();
    renderCompose(alvo.slug, "squads");
    expect(screen.getByRole("button", { name: "Expandir" })).toHaveAttribute(
      "aria-expanded",
      "false",
    );

    await user.click(screen.getByRole("button", { name: "Editar Workflow" }));
    expect(screen.getByRole("button", { name: "Recolher" })).toHaveAttribute(
      "aria-expanded",
      "true",
    );
  });

  it("na mesa cada agente é uma linha que abre: fechada quem é, aberta o que traz", async () => {
    const user = userEvent.setup();
    renderCompose();

    const membro = alvo.members[0];
    const agente = corpus.agents.find((a) => a.slug === membro.agentSlug)!;
    // Editar/Substituir/Remover/⋮ não levam mais o nome no rótulo (15/09 à
    // tarde): a linha é o único botão cujo nome acessível COMEÇA pelo nome.
    const linha = within(mesa()).getByRole("button", { name: new RegExp(`^${agente.name}`) });
    expect(linha).toHaveTextContent(agente.name);
    expect(within(mesa()).queryByText("Repertório")).not.toBeInTheDocument();

    await user.click(linha);
    expect(await within(mesa()).findByText("Repertório")).toBeInTheDocument();
    expect(within(mesa()).getByText("Métodos")).toBeInTheDocument();
    expect(within(mesa()).getByText("Dossiês")).toBeInTheDocument();
  });

  it("a mesa não expõe endereço interno: nem id de assento, nem arquétipo cru", () => {
    renderCompose();
    for (const role of receita.roles) {
      expect(within(mesa()).queryByText(role.roleId)).not.toBeInTheDocument();
      expect(within(mesa()).queryByText(role.archetype)).not.toBeInTheDocument();
    }
  });

  it("quem conduz abre a mesa, com o título editável e sem ações de elenco", () => {
    renderCompose();
    const linhas = mesa().querySelectorAll("tbody > tr");
    expect(linhas[0]).toHaveAttribute("data-orchestrator");
    expect(
      within(linhas[0] as HTMLElement).getByLabelText("Título do orquestrador"),
    ).toHaveValue(alvo.orchestratorTitle);
    // Ele não é elenco: não tem o que substituir nem de onde sair. O único
    // botão da linha é o ⋮ do nível (15/09).
    const botoes = within(linhas[0] as HTMLElement).getAllByRole("button");
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual(["Nível de raciocínio"]);
  });

  describe("o squad vem do banco (CV3-03)", () => {
    afterEach(() => {
      doBanco.modo = "loja";
    });

    it("o Continuar do Processo grava as fases do squad e rola até o Entregável", async () => {
      gravador.chamadas = [];
      renderCompose();
      await userEvent.click(screen.getByRole("button", { name: "Continuar para Entregável" }));
      await waitFor(() => expect(rolouPara).toHaveBeenCalledWith("entregavel"));
      expect(gravador.chamadas).toEqual([alvo.slug]);
      expect(held.toastError).not.toHaveBeenCalled();
    });

    it("gravação recusada vira toast e o plano fica no Processo", async () => {
      gravador.resultado = { ok: false, mensagem: "Só administradores MJV podem salvar o squad." };
      try {
        renderCompose();
        await userEvent.click(screen.getByRole("button", { name: "Continuar para Entregável" }));
        await waitFor(() =>
          expect(held.toastError).toHaveBeenCalledWith("Fases não salvas", {
            description: "Só administradores MJV podem salvar o squad.",
          }),
        );
        expect(rolouPara).not.toHaveBeenCalledWith("entregavel");
      } finally {
        gravador.resultado = { ok: true, acao: "nova_versao" };
      }
    });

    it("enquanto a ficha carrega, mostra o carregamento — nem o NotFound, nem a loja", () => {
      doBanco.modo = "carregando";
      renderCompose();
      expect(screen.getByText("Carregando squad…")).toBeInTheDocument();
      expect(screen.queryByText(/não está na biblioteca/)).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Título do orquestrador")).not.toBeInTheDocument();
    });

    it("erro do banco vira alerta, sem cair no squad da fixture", () => {
      doBanco.modo = "erro";
      renderCompose();
      expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar o squad · HTTP 500");
      expect(screen.queryByLabelText("Título do orquestrador")).not.toBeInTheDocument();
    });
  });

  it("slug desconhecido cai no NotFound com caminho de volta", () => {
    renderCompose("nao-existe");
    expect(screen.getByText(/não está na biblioteca/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Voltar à biblioteca" })).toBeInTheDocument();
  });

  it("form e código são o MESMO spec: editar a tarefa aparece no YAML (pin 17)", async () => {
    const user = userEvent.setup();
    renderCompose();

    const painel = await abrirFase(user, 2);
    const caixa = within(painel).getByLabelText(
      "Especialista de Setor Financeiro participa desta fase",
    );
    if (caixa.getAttribute("aria-checked") !== "true") await user.click(caixa);
    await user.click(
      within(painel).getByRole("button", {
        name: /^(Definir tarefa|Tarefa específica) de Especialista de Setor Financeiro$/,
      }),
    );
    const popup = await screen.findByRole("dialog", { name: /o que esta fase pede a/i });
    const tarefa = within(popup).getByLabelText("Tarefa de Especialista de Setor Financeiro");
    await user.clear(tarefa);
    await user.type(tarefa, "Leia pela lente editada");
    await user.click(within(popup).getByRole("button", { name: "Salvar" }));

    await user.click(screen.getByRole("tab", { name: "Code" }));
    // A fase vive DENTRO da receita — é lá que o arquivo dela está no corpus.
    const codigo = screen.getByLabelText<HTMLTextAreaElement>(`Código de ${receita.slug}.md`);
    expect(codigo.value).toContain("Leia pela lente editada");
    expect(codigo.value).toContain("primitive: parallel-inquiry");
  });

  it("a aba Code mostra os dois arquivos do corpus, com o caminho real", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    expect(screen.getByText("crew_data/squads/")).toBeInTheDocument();
    expect(screen.getByText("crew_data/engine/session-recipes/")).toBeInTheDocument();
    expect(screen.getByLabelText(`Código de ${alvo.slug}.yaml`)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Editar/ })).not.toBeInTheDocument();
    const bloco = screen.getByText(`${alvo.slug}.yaml`).closest("[data-slot='code-block']");
    expect(
      within(bloco as HTMLElement).getByRole("button", { name: "Copiar" }),
    ).toBeInTheDocument();
  });

  /* A aba Agentes troca os DOIS lados pela estrutura de /canvas/library/agents:
     a lateral deixou de ser a do compor, e a direita passou a ser a ficha. */
  it("a aba Agentes traz a estrutura da biblioteca: árvore de agentes e ficha", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));

    expect(lateral().queryByText("Contexto")).not.toBeInTheDocument();
    expect(lateral().queryByText("Identidade")).not.toBeInTheDocument();
    expect(lateral().getByText("Analisador de Padrões")).toBeInTheDocument();
    expect(lateral().getByText("Avaliador Crítico")).toBeInTheDocument();

    await user.click(lateral().getByText("Analisador de Padrões"));
    expect(screen.getByRole("heading", { name: "Analisador de Padrões" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Nome do agente" })).not.toBeInTheDocument();
    /* O subtítulo é a DESCRIÇÃO do agente no acervo. Antes este teste afirmava
       "Clusters e síntese navegável", que era ficção do dublê antigo: ele montava o
       `Expert` à mão com um `role` próprio, e o adaptador real nunca produziu esse campo
       separado — `role` é a descrição (`studioAgentToExpert`). */
    expect(screen.getByText(/Lente de síntese temática/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    expect(screen.getByRole("textbox", { name: "Nome do agente" })).toHaveValue(
      "Analisador de Padrões",
    );
  });

  /* O ciclo inteiro da autoria da ficha. O modo de falha é MUDO — o
     `agent/update` acontece na loja, e o card continua servindo o nome que a
     API mandou, porque as duas metades vêm de fontes diferentes. */
  it("a ficha do agente salva o nome, e a tela passa a mostrar o novo", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));

    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    await user.clear(campo);
    await user.type(campo, "Analisador de Sinais");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("heading", { name: "Analisador de Sinais" })).toBeInTheDocument();
    expect(lateral().getByRole("button", { name: "Analisador de Sinais" })).toBeInTheDocument();
    expect(lateral().queryByText("Analisador de Padrões")).not.toBeInTheDocument();
  });

  /* Trocar a variante com um agente aberto devolve os cards da variante, como
     na biblioteca. Até 16/09 a lista trocava e a ficha ficava à direita. */
  it("trocar a aba de agentes com um agente aberto volta aos cards da aba", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByRole("button", { name: "Analisador de Padrões" }));
    expect(screen.getByRole("button", { name: "Editar conteúdo" })).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Criar agente" })).toHaveLength(1);

    await user.click(screen.getByRole("tab", { name: "Especialistas" }));
    expect(screen.queryByRole("button", { name: "Editar conteúdo" })).not.toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Criar agente" })).toHaveLength(2);
  });

  /* O avatar escolhido na biblioteca grava na loja no Salvar e volta na ficha
     fora de edição (16/09): a loja É a lista desde a T14, e o card lê dela. */
  it("o avatar escolhido na biblioteca sobrevive ao Salvar", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByRole("button", { name: "Analisador de Padrões" }));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Trocar imagem de Analisador de Padrões" }));
    const dialogo = await screen.findByRole("dialog", { name: "Defina o novo avatar" });
    // A Analista de Mercado tem dono: não está em Livre, e em Todos aparece sem poder ser escolhida.
    expect(within(dialogo).queryByRole("radio", { name: "Analista de Mercado" })).not.toBeInTheDocument();
    /* "Todos" também é opção do gênero (17/09): a aba se pede pelo grupo. */
    await user.click(
      within(within(dialogo).getByRole("tablist", { name: "Uso" })).getByRole("tab", { name: "Todos" }),
    );
    expect(within(dialogo).getByRole("radio", { name: "Analista de Mercado" })).toBeDisabled();
    /* Uma arte, um agente (05/10): a escolhível é a sem dono, que se mostra pelo código. */
    await user.click(within(dialogo).getByRole("radio", { name: "h-007" }));
    await user.click(within(dialogo).getByRole("button", { name: "Usar avatar" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("button", { name: "Editar conteúdo" })).toBeInTheDocument();
    expect(screen.getByRole("img", { name: "Analisador de Padrões" })).toHaveAttribute(
      "src",
      expect.stringContaining("h-007"),
    );
  });

  /* A classe se troca na ficha (16/09): salvar um especialista como
     stakeholder leva a tela para a aba Stakeholders, com a ficha aberta. */
  it("trocar a classe na ficha e salvar leva o agente e a tela para a outra aba", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(screen.getByRole("tab", { name: "Especialistas" }));
    await user.click(lateral().getByRole("button", { name: "Analisador de Padrões" }));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    const grupo = screen.getByRole("group", { name: "Classe do agente" });
    await user.click(within(grupo).getByRole("radio", { name: "Stakeholder" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("tab", { name: "Stakeholders" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("heading", { name: "Analisador de Padrões" })).toBeInTheDocument();
    // O crachá da ficha escreve a classe (17/09); o do card segue só ícone.
    expect(screen.getByText("Stakeholder")).toBeInTheDocument();
    expect(lateral().getByRole("button", { name: "Analisador de Padrões" })).toBeInTheDocument();
  });

  /* Ponto de vista e raciocínio (reunião técnica de 14/09) são as seções
     `## Sua lente` e `## Seu processo padrão` do card, que só a loja tem. O
     modo de falha a pinar é o mesmo do nome: gravar na loja e a ficha seguir
     mostrando o texto velho. */
  it("a ficha edita e grava o ponto de vista e o raciocínio do card, só em edição", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Avaliador Crítico"));
    // Em leitura o prompt não aparece (usuário, 16/09).
    expect(screen.queryByText("Ponto de vista")).not.toBeInTheDocument();
    expect(screen.queryByText("Raciocínio")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    expect(screen.getByText("Ponto de vista")).toBeInTheDocument();
    const campo = screen.getByRole("textbox", { name: "Raciocínio do agente" });
    expect((campo as HTMLTextAreaElement).value).toContain(
      "Explicite as suposições críticas de cada conceito.",
    );
    await user.clear(campo);
    await user.type(campo, "1. Leia o briefing inteiro.");
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(screen.queryByText("Raciocínio")).not.toBeInTheDocument();

    // O que se gravou é o que a próxima edição abre.
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    expect(screen.getByRole("textbox", { name: "Raciocínio do agente" })).toHaveValue(
      "1. Leia o briefing inteiro.",
    );
  });

  /* "Editar agente" pela mesa (usuário, 11/09): a ficha abre em edição na
     aba Agentes, e Salvar ou Cancelar devolvem ao Workflows, no bloco Agentes. */
  it("Editar agente pela mesa abre a ficha em edição, e Salvar volta à mesa", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));

    expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/agents`);
    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    expect(campo).toHaveValue("Analisador de Padrões");
    await user.clear(campo);
    await user.type(campo, "Analisador de Sinais");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`));
    await waitFor(() => expect(rolouPara).toHaveBeenCalledWith("mesa"));
    expect(within(mesa()).getByText("Analisador de Sinais")).toBeInTheDocument();
  });

  it("Cancelar depois de Editar agente pela mesa também volta, sem gravar", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`);
    expect(within(mesa()).getByText("Analisador de Padrões")).toBeInTheDocument();
  });

  /* O eco do gesto (21/09). Salvar e Cancelar devolvem a mesma tela, então
     sem o aviso os dois eram o mesmo acontecimento do lugar de quem usa —
     não dava para saber se a edição tinha valido. */
  it("salvar um agente avisa que salvou; cancelar não avisa nada", async () => {
    const user = userEvent.setup();
    renderCompose();
    const editar = () =>
      user.click(
        within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }),
      );

    await editar();
    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(held.toastSuccess).not.toHaveBeenCalled();

    await editar();
    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    await user.clear(campo);
    await user.type(campo, "Analisador de Sinais");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(held.toastSuccess).toHaveBeenCalledWith("Agente salvo");
  });

  /* `scrollToPlanBlock` desiste EM SILÊNCIO quando o elemento ainda não está
     no DOM (`plan-nav.ts:168`), e a volta pararia no bloco 1 sem nenhum sinal.
     O `setTimeout` de `terminouEdicao` existe por isso; este teste é o que
     segura o prazo dele. */
  it("ao voltar da ficha, o bloco Agentes já existe quando a rolagem é chamada", async () => {
    const user = userEvent.setup();
    let existiaNaHora: boolean | null = null;
    rolouPara.mockImplementation((id: string) => {
      existiaNaHora = document.getElementById(planBlockElementId(id)) !== null;
    });
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(rolouPara).toHaveBeenCalledWith("mesa"));
    expect(existiaNaHora).toBe(true);
  });

  /* O squad acima dá um papel a cada assento; o Comitê de Crise põe TRÊS
     agentes no mesmo (`role: panelist`). A volta da ficha é por slug de
     agente, não por assento, e é isto que este teste fixa — foi a primeira
     suspeita quando a volta falhou na tela, em 21/09. */
  it("com três assentos no mesmo papel, editar pela mesa e salvar volta ao Workflows", async () => {
    const user = userEvent.setup();
    renderCompose("comite-de-crise-risco");
    await user.click(
      within(linhaDaMesa("Gestora de Risco e Compliance")).getByRole("button", { name: "Editar" }),
    );

    expect(onde()).toBe("/canvas/studio/squads/comite-de-crise-risco/agents");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(onde()).toBe("/canvas/studio/squads/comite-de-crise-risco/workflow"));
  });

  /* A volta é da ORIGEM, não do agente (21/09). A coluna da esquerda troca a
     ficha com um clique, então entrar pelo lápis de um agente e sair salvando
     outro é gesto comum — e antes disto a pessoa ficava presa na aba Agentes,
     com o "Agente salvo" dizendo que tinha dado tudo certo. */
  it("entrar pelo lápis e salvar OUTRO agente ainda devolve ao Workflows", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));
    await user.click(lateral().getByText("Avaliador Crítico"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`));
  });

  /* O caminho de volta explícito (21/09): enquanto há origem, o cabeçalho
     das bibliotecas oferece a volta. É navegação, e não uma variante do
     Salvar — sobrevive a quantas gravações a pessoa fizer. */
  it("depois do lápis, o cabeçalho oferece a volta ao Workflows", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));

    await user.click(screen.getByRole("button", { name: "Voltar ao Workflows" }));
    expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`);
    await waitFor(() => expect(rolouPara).toHaveBeenCalledWith("mesa"));
  });

  describe("a aba Agentes lista pela v3 (AV3-05)", () => {
    afterEach(() => {
      acervoFalso.modo = "lista";
    });

    it("carregando: avisa, em vez de dizer que a categoria está vazia", () => {
      acervoFalso.modo = "carregando";
      renderCompose(null, "agents");
      expect(screen.getByText("Carregando agentes…")).toBeInTheDocument();
    });

    it("erro: alerta com a mensagem, sem cair em outra fonte", () => {
      acervoFalso.modo = "erro";
      renderCompose(null, "agents");
      expect(screen.getByRole("alert")).toHaveTextContent("Não foi possível carregar os agentes · HTTP 500");
    });

    /* O cliente do seletor do Studio vale também aqui (usuário, 15/10): a lista pede o
       recorte do cliente ao servidor, e a combo da sidebar fica onde estava. */
    it("escolher um cliente no seletor do Studio pede a lista desse cliente", async () => {
      const user = userEvent.setup();
      renderCompose(null, "agents");
      expect(listaFalsa.filtro).toMatchObject({ cliente: null });

      await user.click(screen.getByText("Visão geral"));
      await user.click(await screen.findByText("Bradesco"));

      expect(listaFalsa.filtro).toMatchObject({ cliente: "t-bradesco" });
      expect(seletor.trocas).toEqual([]);
    });

    it("cada sub-aba pede o seu recorte ao servidor", async () => {
      const user = userEvent.setup();
      renderCompose(null, "agents");
      expect(listaFalsa.filtro).toMatchObject({ tab: "agent-all", q: "", groupId: null });

      await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
      expect(listaFalsa.filtro?.tab).toBe("agent-stakeholder");

      await user.click(screen.getByRole("tab", { name: "Especialistas" }));
      expect(listaFalsa.filtro?.tab).toBe("agent-expert");
    });

    /* O orquestrador não vem de `/participants` (é o título do squad): buscar
       "facilitador estrategico" no Comitê de Oportunidades não achava ninguém
       (usuário, 20/10). Spec `studio-orquestrador-na-aba-agentes`. */
    describe("o orquestrador do squad (ORQ-01..ORQ-05)", () => {
      it("a busca sem acento acha o orquestrador, e o clique abre o resumo", async () => {
        expect(alvo.orchestratorTitle).toBe("Facilitador Estratégico");
        const user = userEvent.setup();
        renderCompose(alvo.slug, "agents");

        await user.click(screen.getByRole("button", { name: "Buscar" }));
        await user.type(screen.getByLabelText("Buscar agente"), "facilitador estrategico");

        await user.click(screen.getByRole("button", { name: "Facilitador Estratégico" }));
        expect(screen.getByText("Orquestrador deste squad", { selector: "p.text-sm" })).toBeInTheDocument();
        expect(screen.queryByRole("button", { name: "Editar na Mesa" })).not.toBeInTheDocument();
      });

      it("a busca que não casa com o título tira o orquestrador", async () => {
        const user = userEvent.setup();
        renderCompose(alvo.slug, "agents");
        expect(screen.getAllByText("Facilitador Estratégico").length).toBeGreaterThan(0);

        await user.click(screen.getByRole("button", { name: "Buscar" }));
        await user.type(screen.getByLabelText("Buscar agente"), "xyz");

        expect(screen.queryByText("Facilitador Estratégico")).not.toBeInTheDocument();
      });

      it("fica fora de Stakeholders, e sem squad não existe", async () => {
        const user = userEvent.setup();
        const { unmount } = renderCompose(alvo.slug, "agents");
        await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
        expect(screen.queryByText("Facilitador Estratégico")).not.toBeInTheDocument();
        unmount();

        renderCompose(null, "agents");
        expect(screen.queryByText("Orquestrador deste squad")).not.toBeInTheDocument();
      });
    });

    describe("rolagem infinita", () => {
      let original: typeof IntersectionObserver;
      beforeEach(() => {
        /* O stub global nunca dispara; este dispara no `observe()`, como a sentinela já
           visível dispara de verdade. */
        original = globalThis.IntersectionObserver;
        globalThis.IntersectionObserver = class {
          constructor(private readonly cb: IntersectionObserverCallback) {}
          observe() {
            this.cb(
              [{ isIntersecting: true } as IntersectionObserverEntry],
              this as unknown as IntersectionObserver,
            );
          }
          unobserve() {}
          disconnect() {}
        } as unknown as typeof IntersectionObserver;
      });
      afterEach(() => {
        globalThis.IntersectionObserver = original;
      });

      it("a sentinela no fim da galeria pede a próxima página", () => {
        const loadMore = vi.fn();
        listaFalsa.hasMore = true;
        listaFalsa.loadMore = loadMore;
        renderCompose(null, "agents");

        expect(screen.getByTestId("carregar-mais")).toBeInTheDocument();
        expect(loadMore).toHaveBeenCalled();
      });

      it("sem próxima página, não há sentinela nem pedido", () => {
        const loadMore = vi.fn();
        listaFalsa.loadMore = loadMore;
        renderCompose(null, "agents");

        expect(screen.queryByTestId("carregar-mais")).not.toBeInTheDocument();
        expect(loadMore).not.toHaveBeenCalled();
      });

      it("enquanto a página seguinte chega, avisa e não pede outra", () => {
        const loadMore = vi.fn();
        listaFalsa.hasMore = true;
        listaFalsa.loadingMore = true;
        listaFalsa.loadMore = loadMore;
        renderCompose(null, "agents");

        expect(
          within(screen.getByTestId("carregar-mais")).getByRole("status"),
        ).toHaveTextContent("Carregando mais…");
        expect(loadMore).not.toHaveBeenCalled();
      });
    });
  });

  /* A sub-aba Personas (ASM-16..ASM-19), reescrita para a lista de participantes
     (`squad-studio-participants`) e depois para a paginação: as pessoas chegam na mesma
     lista dos agentes, recortadas no servidor; a barra de grupos sai de
     `/participants/groups`, e o perfil completo só vem no clique. */
  describe("a sub-aba Personas (ASM-16..ASM-19)", () => {
    const abrirPersonas = async (user: ReturnType<typeof userEvent.setup>) => {
      renderCompose(null, "agents");
      await user.click(screen.getByRole("tab", { name: "Personas" }));
    };
    const barraDeGrupos = () =>
      within(screen.getByRole("tablist", { name: "Grupo de personas" }));

    it("a barra traz os grupos do escopo, com Todos, e a grade mostra a gente de todos", async () => {
      const user = userEvent.setup();
      await abrirPersonas(user);

      const barra = barraDeGrupos();
      expect(barra.getByRole("tab", { name: "Todos" })).toBeInTheDocument();
      expect(barra.getByRole("tab", { name: "Corretores de seguros" })).toBeInTheDocument();
      expect(barra.getByRole("tab", { name: "Segurados recentes" })).toBeInTheDocument();
      expect(screen.getAllByText("Marina Alves").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Clara Nogueira").length).toBeGreaterThan(0);
    });

    it("trocar de grupo pede a lista daquele grupo, e Todos volta a pedir sem grupo", async () => {
      const user = userEvent.setup();
      await abrirPersonas(user);
      expect(listaFalsa.filtro).toMatchObject({ tab: "agent-persona", groupId: null });

      await user.click(barraDeGrupos().getByRole("tab", { name: "Segurados recentes" }));

      expect(listaFalsa.filtro).toMatchObject({ tab: "agent-persona", groupId: "pg-segurados" });
      expect(screen.getAllByText("Clara Nogueira").length).toBeGreaterThan(0);
      expect(screen.queryByText("Marina Alves")).not.toBeInTheDocument();
      // O perfil completo só é pedido no clique.
      expect(personasFalsas.grupoPedido).toBeNull();

      await user.click(barraDeGrupos().getByRole("tab", { name: "Todos" }));
      expect(listaFalsa.filtro?.groupId).toBeNull();
      expect(screen.getAllByText("Marina Alves").length).toBeGreaterThan(0);
    });

    it("sair da sub-aba Personas larga o grupo (ele não vai junto com `agent_class`)", async () => {
      const user = userEvent.setup();
      await abrirPersonas(user);
      await user.click(barraDeGrupos().getByRole("tab", { name: "Segurados recentes" }));

      await user.click(screen.getByRole("tab", { name: "Especialistas" }));

      expect(listaFalsa.filtro).toMatchObject({ tab: "agent-expert", groupId: null });
    });

    it("mjv-admin sem cliente: a lista aparece, porque ele vê tudo (D-3)", async () => {
      // O seletor da suíte está em "Visão geral" (`seletor.cliente = null`).
      const user = userEvent.setup();
      await abrirPersonas(user);

      expect(screen.queryByText(/Escolha um cliente no seletor do topo/)).not.toBeInTheDocument();
      expect(screen.getAllByText("Marina Alves").length).toBeGreaterThan(0);
    });

    it("carregando: avisa, em vez de dizer que o acervo está vazio (ASM-19)", async () => {
      personasFalsas.modo = "carregando";
      const user = userEvent.setup();
      await abrirPersonas(user);

      expect(screen.getByText("Carregando personas…")).toBeInTheDocument();
      expect(
        screen.queryByText("Nenhuma persona sintética gerada ainda."),
      ).not.toBeInTheDocument();
    });

    it("erro: mostra a mensagem da falha, sem cair no mock (ASM-19)", async () => {
      personasFalsas.modo = "erro";
      const user = userEvent.setup();
      await abrirPersonas(user);

      expect(
        screen.getByText("Não foi possível carregar as personas: HTTP 500"),
      ).toBeInTheDocument();
    });

    it("sem persona nenhuma: o vazio do produto, e as outras sub-abas seguem inteiras", async () => {
      personasFalsas.modo = "sem-personas";
      const user = userEvent.setup();
      await abrirPersonas(user);

      expect(screen.getByText("Nenhuma persona sintética gerada ainda.")).toBeInTheDocument();

      await user.click(screen.getByRole("tab", { name: "Especialistas" }));
      expect(
        screen.queryByText("Nenhuma persona sintética gerada ainda."),
      ).not.toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: /Criar agente/ }).length).toBeGreaterThan(0);
    });

    it("a busca da aba vai ao servidor e recorta as personas de todos os grupos", async () => {
      const user = userEvent.setup();
      await abrirPersonas(user);

      await user.click(screen.getByRole("button", { name: "Buscar" }));
      await user.type(screen.getByLabelText("Buscar agente"), "Rafael");

      expect(listaFalsa.filtro).toMatchObject({ tab: "agent-persona", q: "Rafael" });
      expect(screen.getAllByText("Rafael Souza").length).toBeGreaterThan(0);
      expect(screen.queryByText("Marina Alves")).not.toBeInTheDocument();
      expect(screen.queryByText("Clara Nogueira")).not.toBeInTheDocument();
    });

    it("a tela não filtra de novo o que o servidor devolveu para a busca", async () => {
      /* O "servidor" casa a busca por campos que a tela não vê (a descrição do grupo, o
         arquétipo): o que ele devolve aparece inteiro. */
      listaFalsa.ignorarBusca = true;
      const user = userEvent.setup();
      await abrirPersonas(user);

      await user.click(screen.getByRole("button", { name: "Buscar" }));
      await user.type(screen.getByLabelText("Buscar agente"), "xyz");

      expect(listaFalsa.filtro?.q).toBe("xyz");
      expect(screen.getAllByText("Marina Alves").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Clara Nogueira").length).toBeGreaterThan(0);
    });

    it("\"Todos\" mostra as personas junto com os agentes (DV-4)", () => {
      renderCompose(null, "agents");

      const umAgente = acervoFalso.agents[0].name;
      expect(screen.getAllByText(umAgente).length).toBeGreaterThan(0);
      expect(screen.getAllByText("Marina Alves").length).toBeGreaterThan(0);
      expect(screen.getAllByText("Clara Nogueira").length).toBeGreaterThan(0);
    });

    it("clicar numa persona pede o grupo DELA e abre o perfil completo (SSP-16)", async () => {
      const user = userEvent.setup();
      await abrirPersonas(user);
      expect(screen.queryByText("Resumo de Clara Nogueira.")).not.toBeInTheDocument();

      await user.click(screen.getAllByText("Clara Nogueira")[0]);

      expect(personasFalsas.grupoPedido).toBe("pg-segurados");
      // O resumo só existe no perfil completo: a lista não o traz.
      expect(await screen.findByText("Resumo de Clara Nogueira.")).toBeInTheDocument();
    });

    it("enquanto o perfil completo não chega, a pré-visualização fica com o da lista", async () => {
      personasFalsas.perfilModo = "carregando";
      const user = userEvent.setup();
      await abrirPersonas(user);

      await user.click(screen.getAllByText("Clara Nogueira")[0]);

      expect(personasFalsas.grupoPedido).toBe("pg-segurados");
      expect(screen.getByRole("heading", { name: "Clara Nogueira" })).toBeInTheDocument();
      expect(screen.queryByText("Resumo de Clara Nogueira.")).not.toBeInTheDocument();
    });
  });

  it("quem entra pela aba Agentes não tem de onde voltar, e o botão não aparece", () => {
    renderCompose(alvo.slug, "agents");
    expect(
      screen.queryByRole("button", { name: "Voltar ao Workflows" }),
    ).not.toBeInTheDocument();
  });

  /* Trocar de aba NO HEADER é gesto próprio: cancela a dívida. Sem isto, uma
     edição feita muito depois devolveria a pessoa ao plano sem motivo. */
  it("escolher outra aba no header cancela a volta", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));
    expect(screen.getByRole("button", { name: "Voltar ao Workflows" })).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Dossiês" }));
    expect(
      screen.queryByRole("button", { name: "Voltar ao Workflows" }),
    ).not.toBeInTheDocument();
  });

  /* A ficha grava na loja, não no corpus: dizer "Agente salvo" sem dizer até
     onde isso vale prometeria mais do que acontece. Mesma linha de Métodos. */
  it("em edição a ficha NÃO diz mais que o salvar vale só nesta sessão", async () => {
    /* O helper dizia a verdade enquanto a escrita do painel não tinha rota. Ela tem
       (`PUT /squad/v1/agents/{slug}`), e a frase virou aviso de uma limitação que deixou
       de existir — ASM-20. O teste fica, invertido: é o que impede alguém de trazê-la de
       volta junto com um componente copiado. */
    const user = userEvent.setup();
    renderCompose();
    await user.click(within(linhaDaMesa("Analisador de Padrões")).getByRole("button", { name: "Editar" }));

    expect(screen.queryByText(/Salvar vale nesta sessão/)).not.toBeInTheDocument();
  });

  /* Arquivar (o ícone da ficha, 15/10) e o 409 de uso, que tem corpo próprio (F-4): a
     recusa vira diálogo com nomes, não toast. Os dois caminhos, 204 e 409, em ordem. */
  it("Arquivar um agente livre o tira da lista", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Arquivar" }));

    await waitFor(() =>
      expect(lateral().queryByText("Analisador de Padrões")).not.toBeInTheDocument(),
    );
    // A ficha do que sumiu fecha junto: ela não tem mais o que mostrar.
    expect(screen.queryByRole("heading", { name: "Analisador de Padrões" })).toBeNull();
  });

  it("Arquivar recusado por uso NOMEIA quem impede, e o agente FICA", async () => {
    /* O corpo é o que `RespostaEmUso` manda (`v3/schemas.py`), já traduzido pelo parser do
       `agents-api` — `entidade` vira `tipo`. Um toast "está em uso por 2" deixaria a
       pessoa sem saber ONDE desfazer o vínculo; o diálogo diz os squads. */
    acervoFalso.bloqueadores = [
      { tipo: "squad", slug: "discovery", name: "Discovery" },
      { tipo: "squad", slug: "growth", name: "Growth" },
    ];
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Arquivar" }));

    const dialogo = within(await screen.findByRole("dialog"));
    expect(dialogo.getByText("Discovery")).toBeInTheDocument();
    expect(dialogo.getByText("Growth")).toBeInTheDocument();
    expect(lateral().getByText("Analisador de Padrões")).toBeInTheDocument();
    expect(held.toastError).not.toHaveBeenCalled();
  });

  it("desistir da confirmação de Excluir não exclui", async () => {
    held.confirmResult = false;
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Excluir" }));

    expect(lateral().getByText("Analisador de Padrões")).toBeInTheDocument();
    expect(arquivoFalso.gestos).toEqual([]);
  });

  it("Excluir pela ficha confirma, exclui de vez e tira o agente da lista", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);
    const agente = acervoFalso.agents.find((a) => a.name === "Analisador de Padrões")!;

    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Excluir" }));

    await waitFor(() =>
      expect(lateral().queryByText("Analisador de Padrões")).not.toBeInTheDocument(),
    );
    expect(arquivoFalso.gestos).toEqual([
      `arquivar-agente:${agente.slug}`,
      `excluir-agente:${agente.slug}`,
    ]);
  });

  it("a aba Arquivados de agentes lista o arquivado, com Restaurar e Excluir", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Arquivar" }));
    await user.click(screen.getByRole("tab", { name: "Arquivados" }));

    await waitFor(() => expect(lateral().getByText("Analisador de Padrões")).toBeInTheDocument());
    await user.click(lateral().getByText("Analisador de Padrões"));
    expect(screen.getByRole("button", { name: "Excluir agente" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Restaurar" }));
    expect(await screen.findByText("Nenhum agente arquivado.")).toBeInTheDocument();
  });

  it("os checkboxes da grade de agentes arquivam vários de uma vez", async () => {
    const user = userEvent.setup();
    renderCompose(alvo.slug, "agents");
    const [a, b] = acervoFalso.agents;

    await user.click(screen.getByRole("checkbox", { name: `Selecionar ${a.name}` }));
    await user.click(screen.getByRole("checkbox", { name: `Selecionar ${b.name}` }));
    await user.click(screen.getByRole("button", { name: "Arquivar" }));

    expect(arquivoFalso.gestos).toEqual([
      `arquivar-agente:${a.slug}`,
      `arquivar-agente:${b.slug}`,
    ]);
    expect(screen.queryByRole("checkbox", { name: `Selecionar ${a.name}` })).toBeNull();
  });

  /* "Criar agente" na aba Agentes (11/09): nasce na loja, abre em edição;
     Cancelar o tira de volta, Salvar o confirma na lista. */
  it("Criar agente abre a ficha nova em edição, e Cancelar a descarta", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    /* Dois "Criar agente": o do cabeçalho e o card fantasma, PRIMEIRO da
       galeria (11/09), como o "+ Criar squad" da prateleira. */
    const [cabecalho, fantasma] = screen.getAllByRole("button", { name: "Criar agente" });
    expect(cabecalho).toBeInTheDocument();
    expect(fantasma.parentElement?.firstElementChild).toBe(fantasma);
    await user.click(fantasma);
    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    expect(campo).toHaveValue("Novo agente");
    expect(lateral().getByRole("button", { name: "Novo agente" })).toBeInTheDocument();
    /* A lista é alfabética, mas o rascunho fica no TOPO dos agentes: "Novo agente"
       ainda não é nome, e ordenado ele sumiria no "N" com a ficha dele aberta. Acima
       dele só o orquestrador do squad, que não é agente do acervo (20/10). */
    const linhas = lateral()
      .getAllByRole("button")
      .filter((b) => b.hasAttribute("aria-current") || b.closest("[data-slot='tooltip-trigger']") === b);
    expect(linhas[0]).toHaveAccessibleName(alvo.orchestratorTitle);
    expect(linhas[1]).toHaveAccessibleName("Novo agente");

    await user.click(screen.getByRole("button", { name: "Cancelar" }));
    expect(lateral().queryByText("Novo agente")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Nome do agente" })).not.toBeInTheDocument();
  });

  it("Criar agente e Salvar mantém o agente na lista, com o nome dado", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getAllByRole("button", { name: "Criar agente" })[0]);
    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    await user.clear(campo);
    await user.type(campo, "Economista Comportamental");
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    expect(screen.getByRole("heading", { name: "Economista Comportamental" })).toBeInTheDocument();
    expect(lateral().getByRole("button", { name: "Economista Comportamental" })).toBeInTheDocument();
    // E a ficha continua editável: é agente da loja, como os do corpus.
    expect(screen.getByRole("button", { name: "Editar conteúdo" })).toBeInTheDocument();
  });

  it("na aba de stakeholders o botão cria um stakeholder", async () => {
    const user = userEvent.setup();
    renderCompose(alvo.slug, "agents");
    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    // O card fantasma da galeria também troca de substantivo com a aba.
    const botoes = screen.getAllByRole("button", { name: "Criar stakeholder" });
    expect(botoes).toHaveLength(2);
    await user.click(botoes[1]);
    expect(screen.getByRole("textbox", { name: "Nome do agente" })).toHaveValue("Novo stakeholder");
  });

  /* O "Squads que usam este agente" SAIU da ficha na T18. O vínculo reverso só existe no
     banco, e `state.squads` é a fixture: a lista dizia respeito a squads do repositório,
     que o painel não tem. Volta quando houver `GET /squad/v1/agents/{slug}/usos`. */
  it("a ficha não afirma quais squads usam o agente — não há rota que prove", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose(alvo.slug, "agents");
    const lateral = () => within(container.querySelector("aside")!);
    await user.click(lateral().getByText("Analisador de Padrões"));

    expect(
      screen.queryByRole("button", { name: "Squads que usam este agente" }),
    ).not.toBeInTheDocument();
  });

  it("cancelar a edição da ficha devolve o valor de antes", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));

    const campo = screen.getByRole("textbox", { name: "Nome do agente" });
    await user.clear(campo);
    await user.type(campo, "Nome que não vai valer");
    await user.click(screen.getByRole("button", { name: "Cancelar" }));

    expect(screen.getByRole("heading", { name: "Analisador de Padrões" })).toBeInTheDocument();
    expect(screen.queryByText("Nome que não vai valer")).not.toBeInTheDocument();
  });

  it("a ficha adiciona um método cadastrado ao repertório do agente", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Adicionar método" }));

    const dialogo = within(screen.getByRole("dialog"));
    await user.type(dialogo.getByRole("searchbox", { name: "Buscar método" }), "swot");
    await user.click(dialogo.getByText("swot-analysis"));

    await user.click(screen.getByRole("button", { name: "Salvar" }));
    /* O que se afirma é o que a tela MANDA gravar: o método novo no corpo do `PUT`. Até
       30/09 a asserção era o repertório reaparecer na lista, e isso só valia no dublê, que
       devolvia os métodos gravados à loja. A lista de verdade (`/squad/v1/agents` antes,
       `/squad/v1/participants` agora) não traz repertório: é crachá. */
    await waitFor(() => {
      const gravado = acervoFalso.agents.find((a) => a.name === "Analisador de Padrões");
      expect(gravado?.methodBindings.map((b) => b.methodSlug)).toContain("swot-analysis");
    });
  });

  /* A lista de participantes não traz repertório: os métodos vêm da FICHA. Sem a junção,
     a ficha e a árvore diziam "nenhum método" de um agente que tem. */
  it("ao abrir o agente, os métodos vinculados aparecem na ficha e na árvore", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);
    const agente = corpus.agents.find((a) => a.name === "Analisador de Padrões")!;
    expect(agente.methodBindings.length).toBeGreaterThan(0);
    const nome =
      corpus.methods.find((m) => m.slug === agente.methodBindings[0].methodSlug)?.name ??
      agente.methodBindings[0].methodSlug;

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));

    // A ficha (o cartão do agente) mostra o método, não o vazio.
    const cartao = await screen.findByRole("article");
    expect(within(cartao).getByText(nome)).toBeInTheDocument();
    // A árvore: a pasta "Métodos" do agente, fora da ficha e das abas do header.
    const pasta = screen
      .getAllByText("Métodos")
      .find((el) => !cartao.contains(el) && !el.closest('[role="tab"]'))!;
    await user.click(pasta);
    const naArvore = screen.getAllByText(nome).filter((el) => !cartao.contains(el));
    expect(naArvore.length).toBeGreaterThan(0);
    expect(screen.queryByText("Nenhum método declarado")).toBeNull();
  });

  it("a ficha tira um método do repertório, e o PUT vai sem ele", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);
    const agente = corpus.agents.find((a) => a.name === "Analisador de Padrões")!;
    const alvoDoX = agente.methodBindings[0].methodSlug;
    const nome = corpus.methods.find((m) => m.slug === alvoDoX)?.name ?? alvoDoX;

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: `Tirar ${nome} do repertório` }));
    await user.click(screen.getByRole("button", { name: "Salvar" }));

    await waitFor(() => {
      const gravado = acervoFalso.agents.find((a) => a.name === "Analisador de Padrões");
      expect(gravado?.methodBindings.map((b) => b.methodSlug)).not.toContain(alvoDoX);
    });
  });

  /* ASM-14 / D-3: cadastrar método pela ficha SAIU. Ele gravava no `method/create` do
     reducer — sessão de navegador —, então o card prometido em `library/methods` nunca
     existia: o método entrava no repertório, sumia no F5, e o vínculo ficava pendurado
     em nada. Cadastrar é gesto da aba Métodos. */
  it("o seletor de método só escolhe — cadastrar saiu da ficha", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    await user.click(lateral().getByText("Analisador de Padrões"));
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Adicionar método" }));

    const dialogo = within(screen.getByRole("dialog"));
    expect(dialogo.queryByRole("button", { name: "Criar método" })).not.toBeInTheDocument();
    // E a saída para quem não achou o que queria é NOMEADA, não um beco sem saída.
    await user.type(dialogo.getByRole("searchbox", { name: "Buscar método" }), "zzz-nao-existe");
    expect(dialogo.getByText(/Cadastre-o na aba Métodos/)).toBeInTheDocument();
  });

  it("a aba Dossiês traz a seção do acervo, com os dossiês que a rota devolveu", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Dossiês" }));

    expect(lateral().queryByText("Identidade")).not.toBeInTheDocument();
    for (const d of acervoDeDossies) {
      expect(lateral().getByText(d.name)).toBeInTheDocument();
    }
  });

  /* O `canUpload` era a constante `true`, com um comentário dizendo que bastava
     autorar. Era falso desde que as rotas nasceram: o mjv-member via os botões todos e
     levava 403 em cada clique. */
  it("sem curadoria, a aba Dossiês não oferece nenhuma porta de escrita", async () => {
    papel.podeCurarAcervo = false;
    try {
      const user = userEvent.setup();
      renderCompose();

      await user.click(screen.getByRole("tab", { name: "Dossiês" }));

      expect(screen.queryByRole("button", { name: "Enviar arquivo" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Nova pasta" })).not.toBeInTheDocument();
    } finally {
      papel.podeCurarAcervo = true;
    }
  });

  it("a aba Métodos traz a seção da biblioteca, com os modos do acervo", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Métodos" }));

    expect(lateral().queryByText("Identidade")).not.toBeInTheDocument();
    expect(
      within(container).getByRole("complementary", { name: "Modos dos métodos" }),
    ).toBeInTheDocument();
  });

  /* As três seções da biblioteca dentro do compor trazem busca e o controle de
     cada uma, sem título: a aba acesa no header já diz onde se está. Nas três a
     busca é a lupa da ponta direita, e o campo rotulado aparece ao abrir. */
  it("as três abas trazem busca e o controle de cada uma, sem título", async () => {
    const user = userEvent.setup();
    renderCompose();

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    expect(screen.queryByRole("heading", { name: "Agentes", level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Buscar agente")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    expect(screen.getByLabelText("Buscar agente")).toBeInTheDocument();
    for (const rotulo of ["Todos", "Especialistas", "Stakeholders", "Personas"]) {
      expect(screen.getByRole("tab", { name: rotulo })).toBeInTheDocument();
    }

    await user.click(screen.getByRole("tab", { name: "Dossiês" }));
    expect(screen.queryByRole("heading", { name: "Dossiês", level: 1 })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    expect(screen.getByLabelText("Buscar na biblioteca")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Métodos" }));
    expect(screen.queryByRole("heading", { name: "Métodos", level: 1 })).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Buscar método")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Buscar" }));
    expect(screen.getByLabelText("Buscar método")).toBeInTheDocument();
  });

  it("trocar o tipo de agente filtra a lateral — a aba deixou de ser fixa", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();
    const lateral = () => within(container.querySelector("aside")!);

    await user.click(screen.getByRole("tab", { name: "Agentes" }));
    expect(lateral().getByText("Analisador de Padrões")).toBeInTheDocument();

    await user.click(screen.getByRole("tab", { name: "Stakeholders" }));
    expect(lateral().queryByText("Analisador de Padrões")).not.toBeInTheDocument();
  });

  it("a busca do cabeçalho filtra a lista de métodos", async () => {
    const user = userEvent.setup();
    const { container } = renderCompose();

    await user.click(screen.getByRole("tab", { name: "Métodos" }));
    expect(within(container).getAllByText(/abstraction-laddering/).length).toBeGreaterThan(0);

    await user.click(screen.getByRole("button", { name: "Buscar" }));
    await user.type(screen.getByLabelText("Buscar método"), "how-might");
    expect(within(container).getAllByText(/how-might-we/).length).toBeGreaterThan(0);
    expect(within(container).queryAllByText(/abstraction-laddering/)).toHaveLength(0);
  });

  /* O índice do Plano é o sumário da lateral; os blocos não são abas. Fora das
     abas do header: ele tem a aba "Entregável", homônima do bloco 4, e essa é
     legítima. */
  it("o Workflows não tem linha de abas do índice, nem título de seção", () => {
    renderCompose();
    expect(screen.queryByRole("heading", { name: "Workflows", level: 1 })).not.toBeInTheDocument();
    const abasDoHeader = screen.getByRole("tab", { name: "Squad Studio" }).closest('[role="tablist"]');
    /* O documento do template, desenhado no bloco 4 desde 17/09, tem as abas
       DELE — e uma delas se chama "Processo", como o bloco 3. São abas do
       entregável, não uma segunda linha do índice do plano: saem da conta. */
    const documento = screen.queryByRole("region", { name: "Documento do entregável" });
    for (const item of PLAN_NAV) {
      const foraDoHeader = screen
        .queryAllByRole("tab", { name: item.label })
        .filter((t) => t.closest('[role="tablist"]') !== abasDoHeader && !documento?.contains(t));
      expect(foraDoHeader).toEqual([]);
    }
  });

  /* O sumário é `nav`, e não `tablist`: ele NAVEGA um documento, não troca de
     painel. A peça é o `SidebarStepItem`, então a ordem vem da trilha. */
  it("o sumário traz os cinco blocos como trilha de etapas, e clicar rola até o bloco", async () => {
    const user = userEvent.setup();
    renderCompose();

    const sumario = within(screen.getByRole("navigation", { name: "Índice do plano" }));
    for (const item of PLAN_NAV) {
      expect(sumario.getByRole("button", { name: new RegExp(item.label) })).toBeInTheDocument();
    }
    await user.click(sumario.getByRole("button", { name: /^Verificação/ }));
    expect(rolouPara).toHaveBeenCalledWith("verificacao");
  });

  /* O galho do Processo e a fila do bloco 3 são a MESMA escolha (usuário,
     10/09). */
  it("clicar numa fase do galho leva a fila do Processo para a mesma fase", async () => {
    const user = userEvent.setup();
    renderCompose();

    const fila = () => within(processo()).getAllByRole("tab");
    expect(fila()[0]).toHaveAttribute("aria-selected", "true");

    const segunda = entryPoints(receita)[1];
    const sumario = within(screen.getByRole("navigation", { name: "Índice do plano" }));
    await user.click(
      sumario.getByRole("button", { name: (nome) => nome.startsWith(segunda.name) }),
    );

    expect(fila()[1]).toHaveAttribute("aria-selected", "true");
    expect(fila()[0]).toHaveAttribute("aria-selected", "false");
    expect(rolouPara).toHaveBeenCalledWith("processo");
  });

  it("o sumário não abre accordion — nenhuma etapa tem chevron de detalhe", () => {
    renderCompose();
    const sumario = within(screen.getByRole("navigation", { name: "Índice do plano" }));
    expect(sumario.queryByRole("button", { name: "Detalhes" })).not.toBeInTheDocument();
    for (const item of PLAN_NAV) {
      expect(
        sumario.getAllByRole("button", { name: new RegExp(`^${item.label}(,|$)`) }),
      ).toHaveLength(1);
    }
  });

  /* O estado da etapa não pode viver só na cor e no ícone: `aria-current` diz
     onde a leitura está, e o texto depois do rótulo diz o que cada etapa é. */
  it("o sumário anuncia a etapa atual por aria-current e o estado das outras por texto", () => {
    renderCompose();
    const sumario = within(screen.getByRole("navigation", { name: "Índice do plano" }));
    const botoes = sumario.getAllByRole("button");
    const atuais = botoes.filter((b) => b.getAttribute("aria-current") === "step");
    expect(atuais).toHaveLength(1);
    expect(atuais[0]).not.toHaveAccessibleName(/concluída|pendente/);
    for (const b of botoes) {
      if (b === atuais[0]) continue;
      expect(b).toHaveAccessibleName(/, (concluída|pendente)$/);
    }
    const mesaNoSumario = sumario.getByRole("button", { name: /^Agentes/ });
    if (mesaNoSumario !== atuais[0]) expect(mesaNoSumario).toHaveAccessibleName("Agentes, concluída");
  });

  it("o índice do plano tem um bloco para cada item, e o bloco existe na página", () => {
    const { container } = renderCompose();
    expect(PLAN_NAV).toHaveLength(5);
    for (const item of PLAN_NAV) {
      expect(container.ownerDocument.getElementById(planBlockElementId(item.id))).toBeTruthy();
    }
  });

  /* `?view=plan` ainda chega de criar, copiar e do "Editar" da prateleira: a
     URL não quebra, só deixou de ter o que escolher. */
  /* O estúdio SEM squad (2026-09-11): a URL tem um slot de squad, opcional,
     e uma aba. A sidebar entra aqui, e é aqui que se escolhe o squad. */
  /* O mjv-member com concessão abre o estúdio para EDITAR, mas criar squad é
     só do mjv-admin (16/09): somem as três portas que o estúdio tem, o botão do
     cabeçalho, o card fantasma e o Duplicar da ficha. */
  describe("o estúdio para quem não cria squad", () => {
    afterEach(() => {
      papel.podeCriarSquad = true;
    });

    it("não oferece Criar squad nem Duplicar, e editar continua de pé", async () => {
      papel.podeCriarSquad = false;
      const user = userEvent.setup();
      renderCompose(null);

      expect(screen.queryByRole("button", { name: "Criar squad" })).not.toBeInTheDocument();

      await user.click(screen.getByRole("heading", { name: alvo.name }));
      expect(screen.getByRole("heading", { name: alvo.name, level: 2 })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Duplicar" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Editar Workflow" })).toBeInTheDocument();
    });
  });

  describe("o estúdio sem squad", () => {
    /* Com um cliente escolhido, Todas, Ativas e Rascunhos mostram só os squads que ele
       usa — associados a ele ou a todos os clientes (usuário, 20/10). Não há mais aba
       com o nome do cliente: ela repetia Todas. */
    it("com um cliente escolhido, Todas, Ativas e Rascunhos são só os squads dele", async () => {
      seletor.cliente = "t-itau";
      const outro = corpus.squads.find((s) => s.slug !== alvo.slug && s.name.trim())!;
      const geral = corpus.squads.find(
        (s) => s.slug !== alvo.slug && s.slug !== outro.slug && s.name.trim(),
      )!;
      audiencias.mapa = {
        [alvo.slug]: { tenantIds: ["t-itau"], allClients: false },
        [outro.slug]: { tenantIds: ["t-bradesco"], allClients: false },
        [geral.slug]: { tenantIds: [], allClients: true },
      };
      const user = userEvent.setup();
      try {
        renderCompose(null);
        expect(screen.queryByRole("tab", { name: "Itaú" })).not.toBeInTheDocument();
        expect(screen.getByRole("tab", { name: "Todas" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getByRole("heading", { name: alvo.name })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: geral.name })).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: outro.name })).not.toBeInTheDocument();

        for (const aba of ["Ativas", "Rascunhos"]) {
          await user.click(screen.getByRole("tab", { name: aba }));
          expect(screen.queryByRole("heading", { name: outro.name })).not.toBeInTheDocument();
        }
      } finally {
        seletor.cliente = null;
        audiencias.mapa = {};
      }
    });

    /* O segundo nível do squad aberto: as vistas da aba do cliente (23/10) e o grupo
       Clientes, a peça do Settings; sem Perfil nem o repertório dos agentes, que
       saíram em 24/09. */
    it("o squad aberto tem as vistas e o grupo Clientes associados na coluna", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      const coluna = within(screen.getByRole("complementary", { name: alvo.name }));
      expect(coluna.getByRole("button", { name: "Squad" })).toBeInTheDocument();
      expect(coluna.getByText("Clientes associados")).toBeInTheDocument();
      expect(coluna.getByText("Nenhum cliente associado.")).toBeInTheDocument();
      expect(coluna.queryByRole("button", { name: "Perfil" })).toBeNull();
      expect(coluna.queryByText("Agentes")).toBeNull();
    });

    it("Processos e Entregável trocam o resumo da ficha, e a trilha volta ao Squad", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      const coluna = within(screen.getByRole("complementary", { name: alvo.name }));
      await user.click(coluna.getByRole("button", { name: "Processos" }));
      expect(screen.getByRole("table", { name: "Agentes por fase" })).toBeInTheDocument();
      // A linha do nome fica: o título e o Editar Workflow seguem sobre a vista.
      expect(screen.getByRole("heading", { name: alvo.name })).toBeInTheDocument();
      const trilha = within(screen.getByRole("navigation", { name: "breadcrumb" }));
      expect(trilha.getByText("Processos")).toBeInTheDocument();
      await user.click(coluna.getByRole("button", { name: "Entregável" }));
      expect(screen.queryByRole("table", { name: "Agentes por fase" })).not.toBeInTheDocument();
      expect(screen.getByRole("region", { name: "Entregável" })).toBeInTheDocument();
      await user.click(trilha.getByRole("button", { name: alvo.name }));
      expect(screen.queryByRole("region", { name: "Entregável" })).not.toBeInTheDocument();
    });

    /* O seletor do header é do Studio (usuário, 15/10): escolher um cliente recorta a
       lista e NÃO troca o cliente da plataforma (a combo da sidebar). */
    it("escolher um cliente no seletor do Studio não troca o cliente da plataforma", async () => {
      audiencias.mapa = { [alvo.slug]: { tenantIds: ["t-bradesco"], allClients: false } };
      const user = userEvent.setup();
      try {
        renderCompose(null);
        await user.click(screen.getByText("Visão geral"));
        /* O card também diz "Bradesco" no rodapé (os clientes do squad, como no PC):
           o clique é no item do seletor. */
        const opcoes = await screen.findAllByText("Bradesco");
        await user.click(opcoes.find((el) => el.closest('[role="menu"], [role="listbox"], [role="dialog"]')) ?? opcoes[0]);

        expect(seletor.trocas).toEqual([]);
        expect(screen.getByRole("tab", { name: "Todas" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getByRole("heading", { name: alvo.name })).toBeInTheDocument();
      } finally {
        audiencias.mapa = {};
      }
    });

    it("em Visão geral, Todas é o acervo inteiro", () => {
      const outro = corpus.squads.find((s) => s.slug !== alvo.slug && s.name.trim())!;
      audiencias.mapa = { [outro.slug]: { tenantIds: ["t-bradesco"], allClients: false } };
      try {
        renderCompose(null);
        expect(screen.getByRole("tab", { name: "Todas" })).toHaveAttribute("aria-selected", "true");
        expect(screen.getByRole("heading", { name: alvo.name })).toBeInTheDocument();
        expect(screen.getByRole("heading", { name: outro.name })).toBeInTheDocument();
      } finally {
        audiencias.mapa = {};
      }
    });

    /* EV3-01/EV3-06: a estante do Studio é a da v3, e enquanto ela não chega não há
       card nem "Nenhum squad"; em erro, a mensagem — nunca a fixture. */
    /* Uso na tela (01/11): a grade lia o banco (rascunhos inclusos) e a trilha contava a
       loja, que tem só os publicados: "2 squads" sobre uma grade de oito cards. */
    it("a trilha conta o que a grade mostra, rascunhos do banco inclusos", () => {
      estanteV3.soNoBanco = [{ slug: "rascunho-do-banco", name: "Rascunho do banco" }];
      try {
        renderCompose(null);
        const cards = screen.getAllByRole("heading", { level: 3 }).length;
        expect(screen.getByText("Rascunho do banco")).toBeInTheDocument();
        const trilha = within(screen.getByRole("navigation", { name: "breadcrumb" }));
        expect(trilha.getByText(new RegExp(`^${cards} squads$`))).toBeInTheDocument();
      } finally {
        estanteV3.soNoBanco = [];
      }
    });

    it("EV3-01: a estante do Studio pede a lista da v3", () => {
      estanteV3.ativo = [];
      renderCompose(null);
      expect(screen.getByRole("heading", { name: alvo.name })).toBeInTheDocument();
      expect(estanteV3.ativo.length).toBeGreaterThan(0);
      expect(estanteV3.ativo.every(Boolean)).toBe(true);
    });

    it("EV3-06: carregando a v3, a estante diz que carrega e não mostra card nem vazio", () => {
      estanteV3.modo = "carregando";
      try {
        renderCompose(null);
        expect(screen.getByText("Carregando squads…")).toBeInTheDocument();
        expect(screen.queryByRole("heading", { name: alvo.name })).not.toBeInTheDocument();
        expect(screen.queryByText(/Nenhum squad com esses filtros/)).not.toBeInTheDocument();
      } finally {
        estanteV3.modo = "loja";
      }
    });

    it("EV3-06: com a v3 em erro, a estante mostra o erro e não cai na fixture", () => {
      estanteV3.modo = "erro";
      try {
        renderCompose(null);
        expect(screen.getByRole("alert")).toHaveTextContent(
          "Não foi possível carregar os squads · HTTP 500",
        );
        expect(screen.queryByRole("heading", { name: alvo.name })).not.toBeInTheDocument();
      } finally {
        estanteV3.modo = "loja";
      }
    });

    it("a aba Squads é a lista dos autorados, na moldura da biblioteca, e a trilha diz quantos squads há", () => {
      renderCompose(null);
      expect(screen.getByRole("tab", { name: "Squad Studio" })).toHaveAttribute("aria-selected", "true");
      // O seletor de squad do header saiu (22/10): a contagem mora só na trilha.
      expect(screen.queryByRole("button", { name: "Squad aberto" })).not.toBeInTheDocument();
      // "Criar squad" no header e no card fantasma, como na biblioteca.
      expect(screen.getAllByRole("button", { name: "Criar squad" })).toHaveLength(2);
      // A coluna lista os squads por nome, com a trilha no topo: sem recorte
      // nem squad aberto, o primeiro passo é só a contagem, sem botão.
      fireEvent.click(screen.getByRole("button", { name: "Expandir" }));
      const lista = within(screen.getByRole("complementary", { name: "Lista de squads" }));
      // A trilha mora na linha do conteúdo (18/09), não na coluna.
      const contagens = screen.getAllByText(`${corpus.squads.length} squads`);
      expect(contagens.some((el) => el.getAttribute("aria-current") === "page")).toBe(true);
      expect(lista.getByRole("button", { name: alvo.name })).not.toHaveAttribute("aria-current");
      // O que é do squad não aparece: nem Publicar, nem o plano; o Workflows não é aba.
      expect(screen.queryByRole("button", { name: "Publicar" })).not.toBeInTheDocument();
      expect(screen.queryByRole("region", { name: "Workflow" })).not.toBeInTheDocument();
      expect(screen.queryByRole("navigation", { name: "Índice do plano" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Workflows" })).not.toBeInTheDocument();
      for (const aba of ["Agentes", "Dossiês", "Métodos", "Entregável"]) {
        expect(screen.getByRole("tab", { name: aba })).toBeEnabled();
      }
    });

    /* A faixa de hover `Editar dados · Editar workflow` saiu em 22/09 (usuário):
       o card inteiro escolhe o squad e mostra a ficha à direita, cujo rodapé
       abre o Workflows. */
    it("o card da lista não tem faixa de hover, e o clique nele abre a ficha", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      expect(screen.queryByRole("button", { name: `Editar dados ${alvo.name}` })).toBeNull();
      expect(screen.queryByRole("button", { name: `Editar workflow ${alvo.name}` })).toBeNull();
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}`);
      expect(screen.getByRole("heading", { name: alvo.name, level: 2 })).toBeInTheDocument();
    });

    /* O arquivo de squads (porte do `a65fdb4`): Arquivar e Excluir na ficha, checkboxes
       na grade com as ações na linha da trilha, e a aba Arquivados com Restaurar e
       Excluir. */
    it("Arquivar pela ficha tira o squad da coluna e o leva à aba Arquivados", async () => {
      const user = userEvent.setup();
      renderCompose();
      await user.click(screen.getByRole("tab", { name: "Squad Studio" }));
      await user.click(screen.getByRole("button", { name: "Arquivar" }));

      expect(arquivoFalso.gestos).toEqual([`arquivar:${alvo.slug}`]);
      expect(onde()).toBe("/canvas/studio/squads");
      expect(screen.getAllByText(`${corpus.squads.length - 1} squads`).length).toBeGreaterThan(0);

      await user.click(screen.getByRole("tab", { name: "Arquivados" }));
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      await user.click(screen.getByRole("button", { name: "Restaurar" }));
      expect(arquivoFalso.gestos).toEqual([`arquivar:${alvo.slug}`, `restaurar:${alvo.slug}`]);
      expect(screen.getByText("Nenhum squad arquivado.")).toBeInTheDocument();
    });

    it("os checkboxes da grade arquivam vários; na aba Arquivados, Excluir os exclui de vez", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      const [a, b] = corpus.squads.filter((s) => s.name.trim());

      await user.click(screen.getByRole("checkbox", { name: `Selecionar ${a.name}` }));
      await user.click(screen.getByRole("checkbox", { name: `Selecionar ${b.name}` }));
      await user.click(screen.getByRole("button", { name: "Arquivar" }));
      expect(arquivoFalso.gestos).toEqual([`arquivar:${a.slug}`, `arquivar:${b.slug}`]);

      await user.click(screen.getByRole("tab", { name: "Arquivados" }));
      await user.click(screen.getByRole("checkbox", { name: `Selecionar ${a.name}` }));
      await user.click(screen.getByRole("button", { name: "Excluir" }));
      expect(arquivoFalso.gestos).toContain(`excluir:${a.slug}`);
      expect(screen.queryByRole("heading", { name: a.name })).toBeNull();
      expect(screen.getByRole("heading", { name: b.name })).toBeInTheDocument();
    });

    it("/canvas/studio/workflows sem squad cai na lista", () => {
      renderCompose(null, "workflows");
      expect(onde()).toBe("/canvas/studio/squads");
    });

    it("com squad aberto, a aba Squads mantém o slug e acende o squad na lista", async () => {
      const user = userEvent.setup();
      renderCompose();
      await user.click(screen.getByRole("tab", { name: "Squad Studio" }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}`);
      await user.click(screen.getByRole("button", { name: "Expandir" }));
      const lista = within(screen.getByRole("complementary", { name: "Lista de squads" }));
      expect(lista.getByRole("button", { name: alvo.name })).toHaveAttribute("aria-current", "true");
      // Clicar noutro nome seleciona o outro squad, e a ficha dele aparece.
      const outro = corpus.squads.find((s) => s.slug !== alvo.slug && s.name.trim())!;
      await user.click(lista.getByRole("button", { name: outro.name }));
      expect(onde()).toBe(`/canvas/studio/squads/${outro.slug}`);
      expect(screen.getByRole("heading", { name: outro.name, level: 2 })).toBeInTheDocument();
      // O primeiro passo da trilha (na linha do conteúdo) solta o squad e devolve a grade.
      await user.click(screen.getByRole("button", { name: `${corpus.squads.length} squads` }));
      expect(onde()).toBe("/canvas/studio/squads");
      expect(screen.getAllByRole("button", { name: "Criar squad" })).toHaveLength(2);
    });

    /* Com um squad aberto o cabeçalho da grade sai (usuário, 26/09): as abas
       de situação, a busca e "Criar squad". Até aqui trocar a aba soltava o
       squad; agora quem solta é a trilha, e o cabeçalho volta com a grade. */
    it("com um squad aberto, o cabeçalho de situação, busca e Criar squad some", async () => {
      const user = userEvent.setup();
      renderCompose();
      await user.click(screen.getByRole("tab", { name: "Squad Studio" }));
      expect(screen.getByRole("heading", { name: alvo.name, level: 2 })).toBeInTheDocument();

      expect(screen.queryByRole("tablist", { name: "Situação do squad" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Ativas" })).not.toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Rascunhos" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Criar squad" })).not.toBeInTheDocument();
      expect(screen.queryByRole("searchbox", { name: "Buscar squad" })).not.toBeInTheDocument();
      expect(screen.queryByLabelText("Buscar squad")).not.toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: `${corpus.squads.length} squads` }));
      expect(onde()).toBe("/canvas/studio/squads");
      expect(screen.getByRole("tab", { name: "Ativas" })).toBeInTheDocument();
      expect(screen.getAllByRole("button", { name: "Criar squad" })).toHaveLength(2);
    });

    it("o card mostra a ficha à direita, e o rodapé dela abre o Workflows", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}`);
      // A ficha da biblioteca, sem diálogo e só com o resumo: a lateral de agentes
      // saiu do estúdio (23/09), porque a coluna da Moldura já é a navegação.
      expect(screen.getByRole("heading", { name: alvo.name, level: 2 })).toBeInTheDocument();
      expect(screen.queryByRole("complementary", { name: "Resumo e agentes do squad" })).not.toBeInTheDocument();
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Duplicar" })).toBeInTheDocument();

      await user.click(screen.getByRole("button", { name: "Editar Workflow" }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`);
      expect(screen.getByLabelText("Nome do squad")).toHaveValue(alvo.name);
    });

    /* As duas portas de edição do squad, que o comentário de 11/09 já nomeava:
       os DADOS na ficha, o processo no Workflows. */
    it("Editar conteúdo abre nome e descrição na própria ficha, e Salvar leva para a tela", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));

      await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
      // Em edição o rodapé é só sair e gravar.
      expect(screen.queryByRole("button", { name: "Duplicar" })).not.toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Cancelar" })).toBeInTheDocument();

      const nome = screen.getByLabelText("Nome do squad");
      await user.clear(nome);
      await user.type(nome, "Comitê revisado");
      await user.click(screen.getByRole("button", { name: "Salvar" }));

      expect(screen.getByRole("heading", { name: "Comitê revisado", level: 2 })).toBeInTheDocument();
      // Salvou e voltou a ler: o rodapé de leitura está de volta.
      expect(screen.getByRole("button", { name: "Duplicar" })).toBeInTheDocument();
      // E foi ao banco (22/10): até aqui o F5 voltava o nome antigo.
      await waitFor(() => expect(gravador.chamadas).toContain(`tela:${alvo.slug}`));
    });

    it("Cancelar descarta o que foi digitado e a ficha volta ao nome salvo", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));

      const nome = screen.getByLabelText("Nome do squad");
      await user.clear(nome);
      await user.type(nome, "Não vai valer");
      await user.click(screen.getByRole("button", { name: "Cancelar" }));

      expect(screen.getByRole("heading", { name: alvo.name, level: 2 })).toBeInTheDocument();
    });

    /* A ficha diz QUAIS clientes, não quantos: o selo já dá a contagem, e quem
       abre a ficha quer os nomes. */
    /* O segundo nível do squad aberto é o grupo Clientes, como no PC (24/09): os
       clientes saem da ficha e vão para a coluna, com o "Associar a clientes". */
    it("o squad aberto tem só o grupo Clientes associados na coluna", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));
      const coluna = within(screen.getByRole("complementary", { name: alvo.name }));
      expect(coluna.getByText("Clientes associados")).toBeInTheDocument();
      expect(coluna.getByText("Nenhum cliente associado.")).toBeInTheDocument();
      expect(screen.queryByText("Clientes que usam")).not.toBeInTheDocument();
    });

    /* A linha do cliente não se clica nem abre conteúdo (23/10): a única ação é a
       lixeira do hover, que desassocia. */
    it("o cliente da coluna só se desassocia, e a ficha fica", async () => {
      audiencias.mapa = { [alvo.slug]: { tenantIds: ["t-bradesco"], allClients: false } };
      const user = userEvent.setup();
      try {
        renderCompose(null);
        await user.click(screen.getByRole("heading", { name: alvo.name }));
        const coluna = within(screen.getByRole("complementary", { name: alvo.name }));
        expect(coluna.getByText("Bradesco")).toBeInTheDocument();
        expect(coluna.queryByRole("button", { name: /^B\s*Bradesco$/ })).toBeNull();
        expect(screen.queryByText(/mora na aba dele/)).not.toBeInTheDocument();
        expect(coluna.getByRole("button", { name: "Desassociar Bradesco" })).toBeInTheDocument();
      } finally {
        audiencias.mapa = {};
      }
    });

    /* A seta "Duplicar para outro cliente" saiu em 22/09 (usuário): dar acesso a
       um cliente é a seção Clientes do squad original, não uma cópia. Duplicar
       volta a ser o botão simples, sem menu. */
    it("Duplicar é um botão só, sem seta de cliente", async () => {
      const user = userEvent.setup();
      renderCompose(null);
      await user.click(screen.getByRole("heading", { name: alvo.name }));

      expect(screen.getByRole("button", { name: "Duplicar" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Duplicar para outro cliente" })).toBeNull();
    });

    it("a aba está na URL: /agents abre em Agentes, sem squad", () => {
      renderCompose(null, "agents");
      expect(screen.getByRole("tab", { name: "Agentes" })).toHaveAttribute("aria-selected", "true");
      expect(screen.getByRole("tab", { name: "Todos" })).toHaveAttribute("aria-selected", "true");
    });

    it("a aba Entregável sem squad é a biblioteca, sem 'Usar neste squad'", async () => {
      const user = userEvent.setup();
      renderCompose(null, "deliverable");
      expect(screen.getByRole("tab", { name: "Estrutura" })).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Expandir" }));
      await user.click(screen.getAllByRole("button", { name: /^Mural de ideias/ })[0]);
      expect(screen.queryByRole("button", { name: "Usar neste squad" })).not.toBeInTheDocument();
    });

    it("o canto da Estrutura diz de qual squad ela é, e trocar leva à estrutura do outro", async () => {
      const user = userEvent.setup();
      renderCompose(null, "deliverable");
      await user.click(screen.getByRole("button", { name: "Expandir" }));
      await user.click(screen.getAllByRole("button", { name: /^Mural de ideias/ })[0]);
      // Sem squad aberto, o seletor diz quem usa a estrutura aberta.
      await user.click(screen.getByRole("button", { name: "Squad da estrutura: Sprint de conceito" }));
      await user.click(screen.getByRole("menuitem", { name: "Comitê de Oportunidades" }));
      expect(onde()).toBe("/canvas/studio/squads/opportunity-committee/deliverable");
      // Com o squad aberto, a estrutura em uso é a dele, e o seletor diz o nome.
      expect(
        await screen.findByRole("button", { name: "Squad da estrutura: Comitê de Oportunidades" }),
      ).toBeInTheDocument();
    });

    it("trocar de aba navega, e o squad aberto vai junto na URL", async () => {
      const user = userEvent.setup();
      renderCompose();
      await user.click(screen.getByRole("tab", { name: "Dossiês" }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/dossiers`);
      await irAoWorkflow(user);
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}/workflow`);
    });

    it("soltar o squad pela trilha com rascunho sujo pergunta antes, e o não fica onde está", async () => {
      held.confirmResult = false;
      const user = userEvent.setup();
      renderCompose();
      await user.type(screen.getByLabelText("Nome do squad"), " x");
      expect(screen.getByRole("button", { name: "Salvar squad" })).toBeEnabled();

      await user.click(screen.getByRole("tab", { name: "Squad Studio" }));
      await user.click(screen.getByRole("button", { name: `${corpus.squads.length} squads` }));
      expect(onde()).toBe(`/canvas/studio/squads/${alvo.slug}`);
      await irAoWorkflow(user);
      expect(screen.getByLabelText("Nome do squad")).toHaveValue(`${alvo.name} x`);
    });
  });

  it("a vista Code vem sem título de seção, e a barra do workflow fica, para voltar ao plano", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    expect(screen.queryByRole("heading", { name: "Code", level: 1 })).not.toBeInTheDocument();
    const barra = screen.getByRole("region", { name: "Workflow" });
    expect(within(barra).getByRole("tab", { name: "Code" })).toHaveAttribute("aria-selected", "true");
    await user.click(within(barra).getByRole("tab", { name: "Plano" }));
    expect(screen.getByLabelText("Nome do squad")).toBeInTheDocument();
  });

  it("`?view=code` abre o Workflows já na vista Code", () => {
    renderCompose(alvo.slug, "?view=code");
    expect(screen.getByLabelText(`Código de ${alvo.slug}.yaml`)).toBeInTheDocument();
    expect(screen.queryByLabelText("Nome do squad")).not.toBeInTheDocument();
  });

  it("as abas da biblioteca não perdem o rascunho do compor", async () => {
    // Trocar de aba é navegação, não descarte.
    const user = userEvent.setup();
    renderCompose();
    const nome = screen.getByLabelText<HTMLInputElement>("Nome do squad");
    await user.clear(nome);
    await user.type(nome, "Comitê renomeado");

    await user.click(screen.getByRole("tab", { name: "Dossiês" }));
    await user.click(screen.getByRole("tab", { name: "Métodos" }));
    await irAoWorkflow(user);

    expect(screen.getByLabelText("Nome do squad")).toHaveValue("Comitê renomeado");
  });

  it("digitar no código escreve no rascunho, e o plano mostra o resultado", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    const editor = screen.getByLabelText<HTMLTextAreaElement>(`Código de ${alvo.slug}.yaml`);
    fireEvent.change(editor, {
      target: { value: editor.value.replace(/^name: .*/m, "name: Comitê renomeado") },
    });

    await user.click(screen.getByRole("tab", { name: "Plano" }));
    await waitFor(() =>
      expect(screen.getByLabelText("Nome do squad")).toHaveValue("Comitê renomeado"),
    );
  });

  it("YAML quebrado não vira rascunho: a mensagem fica no arquivo", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    const editor = screen.getByLabelText<HTMLTextAreaElement>(`Código de ${alvo.slug}.yaml`);
    fireEvent.change(editor, { target: { value: "name: [aberta\n" } });

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(/YAML inválido/),
    );
    expect(editor).toHaveValue("name: [aberta\n");
  });

  it("a numeração de linha acompanha o texto enquanto se edita", async () => {
    const user = userEvent.setup();
    renderCompose();
    await user.click(screen.getByRole("tab", { name: "Code" }));

    const editor = screen.getByLabelText<HTMLTextAreaElement>(`Código de ${alvo.slug}.yaml`);
    fireEvent.change(editor, { target: { value: "name: Um\nlanguage: pt-BR\ncontext: x" } });

    const card = editor.closest("[data-slot='code-block']")!;
    expect(card.querySelector("[data-slot='code-gutter']")).toHaveTextContent("1 2 3");
    expect(within(card as HTMLElement).getByText("3 linhas · só este squad")).toBeInTheDocument();
  });

  /* Sem agente, sem assento (26/10): até então remover o último agente deixava a
     linha "Assento vago" e um erro "validator está sem agente" bloqueando o publicar. */
  it("remover o último agente de um assento tira o assento da mesa, sem pendência de assento vago", async () => {
    const user = userEvent.setup();
    renderCompose(alvo.slug, "", [], true);

    const agenteValidator = corpus.agents.find(
      (a) => a.slug === alvo.members.find((m) => m.role === "validator")!.agentSlug,
    )!;
    await user.click(
      within(linhaDaMesa(agenteValidator.name)).getByRole("button", { name: "Remover" }),
    );

    expect(within(mesa()).queryByText("Assento vago")).not.toBeInTheDocument();
    expect(within(mesa()).queryByLabelText("Escalar agente em validator")).not.toBeInTheDocument();
    expect(mesa().querySelector('[data-role="validator"]')).toBeNull();
    expect(screen.queryByText(/validator está sem agente/)).not.toBeInTheDocument();
  });

  it("substituir é uma ação só: o dialog mostra o alcance e a mesa troca de agente", async () => {
    const user = userEvent.setup();
    renderCompose();

    const sai = corpus.agents.find(
      (a) => a.slug === alvo.members.find((m) => m.role === "validator")!.agentSlug,
    )!;
    const entra = corpus.agents.find(
      (a) => !alvo.members.some((m) => m.agentSlug === a.slug),
    )!;

    await user.click(within(linhaDaMesa(sai.name)).getByRole("button", { name: "Substituir" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/A troca alcança|Nenhuma fase cita/)).toBeInTheDocument();
    /* A lista de agentes (23/09; era um select): a linha marca, o rodapé confirma. */
    const linha = within(dialog).getByText(entra.name).closest("button")!;
    await user.click(linha);
    expect(linha).toHaveAttribute("aria-current", "true");
    await user.click(within(dialog).getByRole("button", { name: "Substituir" }));

    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(within(linhaDaMesa(entra.name)).getByRole("button", { name: "Substituir" })).toBeInTheDocument();
    expect(within(mesa()).queryByText(sai.name)).not.toBeInTheDocument();
  });

  /* O gravar do header segue o pipeline (21/10): rodável é Salvar squad, que
     grava a tela e põe no ar; com pendência é Salvar rascunho. Sem Publicar, sem diálogo,
     sem Despublicar, e sem o aviso "Alterações não salvas": é o botão que acende quando há
     o que gravar. A situação desce para o canto do conteúdo. */
  const salvarSquad = () => screen.getByRole("button", { name: "Salvar squad" });

  it("squad ativo: o header tem Salvar squad apagado, sem Publicar nem Despublicar", () => {
    renderCompose();
    expect(salvarSquad()).toBeDisabled();
    expect(screen.queryByRole("button", { name: "Publicar" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Despublicar" })).not.toBeInTheDocument();
    expect(screen.queryByText("Alterações não salvas")).not.toBeInTheDocument();
    expect(screen.getByText("Ativa")).toBeInTheDocument();
  });

  it("squad ativo: Salvar squad acende com a edição e grava a tela, sem publicar de novo", async () => {
    gravador.chamadas.length = 0;
    publicacao.chamadas.length = 0;
    const user = userEvent.setup();
    renderCompose();

    await user.type(screen.getByLabelText("Nome do squad"), " v2");
    expect(salvarSquad()).toBeEnabled();
    await user.click(salvarSquad());

    await waitFor(() =>
      expect(held.toastSuccess).toHaveBeenCalledWith("Squad salvo", {
        description: "A versão nova já está no ar.",
      }),
    );
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // No v4 o PUT sobre o squad ativo já grava a versão publicada.
    expect(gravador.chamadas).toContain(`tela:${alvo.slug}`);
    expect(publicacao.chamadas).toEqual([]);
    expect(salvarSquad()).toBeDisabled();
    expect(screen.getByLabelText("Nome do squad")).toHaveValue(`${alvo.name} v2`);
  });

  it("squad em rascunho e rodável: Salvar squad acende sem edição, grava a tela e publica", async () => {
    gravador.chamadas.length = 0;
    publicacao.chamadas.length = 0;
    const user = userEvent.setup();
    renderCompose(alvo.slug, "", [], true);
    expect(screen.getByText("Rascunho")).toBeInTheDocument();

    await user.click(salvarSquad());
    await waitFor(() =>
      expect(held.toastSuccess).toHaveBeenCalledWith("Squad salvo", {
        description: "O squad passa a Ativa e já roda nas sessões.",
      }),
    );
    expect(gravador.chamadas).toContain(`tela:${alvo.slug}`);
    expect(publicacao.chamadas).toEqual([alvo.slug]);
    expect(screen.getByText("Ativa")).toBeInTheDocument();
    expect(salvarSquad()).toBeDisabled();
  });

  it("publicar que o banco recusa avisa o motivo e deixa o squad em rascunho", async () => {
    publicacao.erro = new ApiError(422, "agent 'x' has no published version");
    held.toastSuccess.mockClear();
    try {
      const user = userEvent.setup();
      renderCompose(alvo.slug, "", [], true);
      await user.click(salvarSquad());

      await waitFor(() =>
        expect(held.toastError).toHaveBeenCalledWith("Squad não publicado", {
          description: expect.stringContaining("não pode ser publicado"),
        }),
      );
      expect(held.toastSuccess).not.toHaveBeenCalled();
      expect(screen.getByText("Rascunho")).toBeInTheDocument();
      expect(salvarSquad()).toBeEnabled();
    } finally {
      publicacao.erro = null;
    }
  });

  it("com pendência o botão é Salvar rascunho: despublica antes de gravar, e o squad volta a Rascunho", async () => {
    gravador.chamadas.length = 0;
    publicacao.despublicadas.length = 0;
    const user = userEvent.setup();
    renderCompose();
    await user.clear(screen.getByLabelText("Nome do squad"));

    const botao = screen.getByRole("button", { name: "Salvar rascunho" });
    expect(botao).toBeEnabled();
    await user.click(screen.getByRole("button", { name: "Ver 1 pendência" }));
    expect(within(await screen.findByRole("dialog")).getByText(/O squad está sem nome/)).toBeInTheDocument();
    await user.keyboard("{Escape}");

    await user.click(botao);
    await waitFor(() =>
      expect(held.toastSuccess).toHaveBeenCalledWith("Rascunho salvo", expect.anything()),
    );
    // Antes do PUT: sobre a versão ativa ele publicaria o squad sem nome.
    expect(publicacao.despublicadas).toEqual([alvo.slug]);
    expect(gravador.chamadas).toContain(`tela:${alvo.slug}`);
    expect(screen.getByText("Rascunho")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Salvar rascunho" })).toBeDisabled();
  });

  it("Salvar rascunho que o banco recusa ao despublicar avisa e não grava", async () => {
    gravador.chamadas.length = 0;
    const user = userEvent.setup();
    renderCompose();
    await user.clear(screen.getByLabelText("Nome do squad"));

    publicacao.erro = new ApiError(409, "workflow is not published");
    try {
      await user.click(screen.getByRole("button", { name: "Salvar rascunho" }));
      await waitFor(() =>
        expect(held.toastError).toHaveBeenCalledWith("Rascunho não salvo", {
          description: "O squad já não está publicado.",
        }),
      );
      expect(gravador.chamadas).not.toContain(`tela:${alvo.slug}`);
      expect(screen.getByText("Ativa")).toBeInTheDocument();
    } finally {
      publicacao.erro = null;
    }
  });

  /* O co-uso continua no produto — no bloco 3 do PLANO, que é onde o processo
     se lê e, desde 11/09, se escolhe. */
  it("o co-uso do processo é dito no plano, no bloco do select do processo", () => {
    const compartilhada = corpus.recipes.find(
      (r) => corpus.squads.filter((s) => s.recipeSlug === r.slug).length > 1,
    )!;
    const usuarios = corpus.squads.filter((s) => s.recipeSlug === compartilhada.slug);
    renderCompose(usuarios[0].slug, "", [], true);

    const bloco3 = within(processo());
    expect(bloco3.getByRole("combobox", { name: "Processo do squad" })).toBeInTheDocument();
    expect(screen.getByText(/também rodam? este processo/)).toHaveTextContent(usuarios[1].name);
  });

  it("o select do processo não lista a receita vazia de outro squad", async () => {
    const user = userEvent.setup();
    renderCompose(alvo.slug, "", ["squad-novo", "squad-novo-2"]);
    await user.click(within(processo()).getByRole("combobox", { name: "Processo do squad" }));
    const opcoes = (await screen.findAllByRole("option")).map((o) => o.textContent ?? "");
    expect(opcoes.some((o) => o.includes("squad-novo-2-receita"))).toBe(false);
    expect(opcoes.some((o) => o.includes("squad-novo-receita"))).toBe(false);
  });

  it("trocar de processo: o select passa a ser do processo escolhido e a mesa fica", async () => {
    const crise = corpus.recipes.find((r) => r.slug === "crisis-committee")!;
    const user = userEvent.setup();
    renderCompose();
    /* Com a decisão respondida o bloco Agentes fica na tela mesmo vazio: um bloco sem
       resposta só aparece quando os anteriores têm (a ordem da §6.5), e trocar
       de processo mexe na mesa. */
    await user.type(screen.getByLabelText(DECISION_QUESTION), "x");

    await user.click(within(processo()).getByRole("combobox", { name: "Processo do squad" }));
    const rotulo = (crise.name || crise.slug).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    await user.click(await screen.findByRole("option", { name: new RegExp(rotulo) }));

    expect(screen.getByRole("combobox", { name: "Processo do squad" })).toHaveTextContent(
      crise.name || crise.slug,
    );
    /* A mesa continua a mesma — sugeridos + escolhidos, e só eles: os assentos
       vagos do template novo não entram (quick 032, usuário 07/10). */
    const ocupados = new Set(alvo.members.map((m) => m.role));
    for (const role of crise.roles.filter((r) => !ocupados.has(r.roleId))) {
      expect(within(mesa()).queryByLabelText(`Escalar agente em ${role.roleId}`)).not.toBeInTheDocument();
    }
    for (const membro of alvo.members) {
      const nome = corpus.agents.find((a) => a.slug === membro.agentSlug)?.name ?? membro.agentSlug;
      expect(within(mesa()).getAllByText(nome).length).toBeGreaterThan(0);
    }
    expect(screen.getByRole("button", { name: /^Salvar (squad|rascunho)$/ })).toBeEnabled();
  });

  describe("ComposeView — squad em branco (Montar do zero)", () => {
    it("abre no plano, sem select de processo: em branco, quem escolhe são as portas do bloco 3", () => {
      renderCompose("squad-novo", "", ["squad-novo", "squad-novo-2"]);
      expect(screen.getByRole("navigation", { name: "Índice do plano" })).toBeInTheDocument();
      expect(screen.queryByRole("tab", { name: "Canva" })).not.toBeInTheDocument();
      expect(screen.queryByRole("combobox", { name: "Processo do squad" })).not.toBeInTheDocument();
      // Sem nome, o campo do plano espera o nome: o slug não aparece no header (22/10).
      expect(screen.getByLabelText("Nome do squad")).toHaveValue("");
    });

    /** Senta o primeiro agente do acervo na mesa: com ela vazia, o Continuar dos Agentes trava. */
    async function sentarUmAgente(user: ReturnType<typeof userEvent.setup>) {
      await user.click(within(mesa()).getByRole("button", { name: "Adicionar assento" }));
      const dialog = await screen.findByRole("dialog");
      await user.click(within(dialog).getByText(corpus.agents[0].name));
    }

    /* 22/10: até aqui só o `Sugerir squad` gravava o squad novo, e o montado à mão nunca
       chegava ao banco. Agora o primeiro Continuar grava (POST) e segue com o slug aceito. */
    it("o Continuar dos Agentes grava o squad novo no banco antes da mesa", async () => {
      criacao.chamadas = [];
      gravador.chamadas = [];
      doBanco.modo = "sessao";
      const user = userEvent.setup();
      renderCompose("squad-novo", "", ["squad-novo", "squad-novo-2"]);
      await user.type(screen.getByLabelText("Nome do squad"), "Comitê de teste");
      await user.type(
        screen.getByPlaceholderText(/entrar ou não em entrega expressa/),
        "Lançar ou não o produto",
      );
      await sentarUmAgente(user);

      await user.click(await screen.findByRole("button", { name: "Continuar para Processo" }));

      await waitFor(() => expect(criacao.chamadas).toEqual(["Comitê de teste"]));
      await waitFor(() => expect(onde()).toContain("/canvas/studio/squads/comit-de-teste"));
    });

    it("sem nome, o Continuar pede o nome e não grava", async () => {
      criacao.chamadas = [];
      doBanco.modo = "sessao";
      const user = userEvent.setup();
      renderCompose("squad-novo", "", ["squad-novo", "squad-novo-2"]);
      await user.type(
        screen.getByPlaceholderText(/entrar ou não em entrega expressa/),
        "Lançar ou não o produto",
      );
      await sentarUmAgente(user);

      await user.click(await screen.findByRole("button", { name: "Continuar para Processo" }));

      await waitFor(() =>
        expect(held.toastError).toHaveBeenCalledWith("Dê um nome ao squad antes de seguir", expect.anything()),
      );
      expect(criacao.chamadas).toEqual([]);
    });

    it("o índice trava o que ainda não pode ser respondido: só o Sobre está aberto", () => {
      renderCompose("squad-novo", "", ["squad-novo", "squad-novo-2"]);
      const sumario = within(screen.getByRole("navigation", { name: "Índice do plano" }));
      expect(sumario.getAllByRole("button")).toHaveLength(1);
      expect(sumario.getByRole("button", { name: /^Sobre/ })).toBeInTheDocument();
      expect(sumario.getByText("Agentes")).toBeInTheDocument();
      expect(sumario.getAllByText(/, indisponível/)).toHaveLength(4);
    });

  });
});
