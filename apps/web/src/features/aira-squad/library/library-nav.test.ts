import { describe, it, expect } from "vitest";
// `?raw` do Vite: o App.tsx entra como STRING, sem ser executado (importá-lo de
// verdade puxaria a árvore inteira de providers). Evita `node:fs` — o tsconfig
// do web não inclui @types/node.
import appSource from "@/App.tsx?raw";
import {
  LIBRARY_TABS,
  libraryTabFromPathname,
  participantesDaAba,
  squadCategoryLabel,
} from "./library-nav";
import type { Expert } from "../types";
import type { PersonaMember } from "../lib/persona-profile";

describe("library-nav — as seções apontam para rotas que existem", () => {
  /* As rotas abaixo são as registradas no App.tsx. O módulo já apontou para
     /canvas/squads*, que nunca teve rota: clicar em Perfis ou Sessões caía no
     catch-all e devolvia o usuário para "/" — sem erro nenhum. */
  it("as seções vivem sob /canvas/library", () => {
    expect(LIBRARY_TABS.map((t) => t.path)).toEqual([
      "/canvas/library/squads",
      "/canvas/library/profiles",
      "/canvas/library/knowledge",
      "/canvas/library/sessions",
    ]);
  });

  /* ⚠️ Conhecimento VOLTOU ao menu. Ela havia saído em 30/07 na troca da
     biblioteca pelo container do web-mock (cd046b17, "remoção deliberada de
     funcionalidade já em develop"); a spec `biblioteca-ui-do-febraban` a
     reinstala por decisão explícita do usuário (D-01), junto do porte do aside
     do aira-demo-febraban. Se voltar a sair, é este teste que diz onde mexer. */
  it("a seção Conhecimento está no menu", () => {
    expect(LIBRARY_TABS.map((t) => t.id)).toEqual([
      "squads",
      "profiles",
      "knowledge",
      "activity",
    ]);
  });

  it("a rota-base é a home — nenhuma seção ativa", () => {
    expect(libraryTabFromPathname("/canvas/library")).toBeNull();
  });

  it("resolve a seção ativa pelo sufixo do pathname", () => {
    expect(libraryTabFromPathname("/canvas/library/squads")).toBe("squads");
    expect(libraryTabFromPathname("/canvas/library/profiles")).toBe("profiles");
    expect(libraryTabFromPathname("/canvas/library/knowledge")).toBe("knowledge");
    // O id continua "activity"; o segmento da rota é "sessions".
    expect(libraryTabFromPathname("/canvas/library/sessions")).toBe("activity");
  });

  it("pathname desconhecido cai na home, não numa seção", () => {
    expect(libraryTabFromPathname("/canvas/library/inexistente")).toBeNull();
    expect(libraryTabFromPathname("/qualquer/outra")).toBeNull();
  });
});

/* A vitrine não filtra mais por categoria (a troca pelo web-mock removeu as
   tabs temáticas). O que resta do bloco de categorias serve ao badge do
   SquadCard — é só isso que precisa continuar de pé. */
describe("categoria do squad — rótulo do badge", () => {
  it("traduz a categoria para o rótulo em português", () => {
    expect(squadCategoryLabel("risk")).toBe("Risco & compliance");
    expect(squadCategoryLabel("operations")).toBe("Operações");
  });

  it("squad sem categoria cai na primeira (Inovação)", () => {
    expect(squadCategoryLabel(undefined)).toBe("Inovação");
  });
});

/* Toda seção do menu precisa de uma <Route> em App.tsx. Sem esta trava, uma
   seção nova com path errado cai no catch-all e devolve o usuário para "/" —
   sem erro nenhum na tela nem no console. Foi exatamente o que aconteceu na
   primeira tentativa de portar o aside do aira-demo-febraban, que apontava para
   /canvas/squads/*. */
describe("library-nav — nenhuma seção aponta para rota inexistente", () => {
  it("todo path de LIBRARY_TABS está registrado no App.tsx", () => {
    for (const tab of LIBRARY_TABS) {
      // O App.tsx declara as rotas sem a barra inicial (são filhas de "/").
      const segmento = tab.path.replace(/^\//, "");
      expect(appSource, `seção "${tab.id}" (${tab.path})`).toContain(
        `path="${segmento}"`,
      );
    }
  });
});

/* Fixtures mínimas: o helper só lê id/nome/kind do agente e grupo/pessoa da persona. */
const agente = (id: string, name: string, kind: Expert["kind"] = "expert") =>
  ({ id, name, kind }) as Expert;
const persona = (groupId: string, userId: string, nome: string) =>
  ({ group: { id: groupId }, user: { id: userId, nome } }) as unknown as PersonaMember;
const nomes = (itens: ReturnType<typeof participantesDaAba>) => itens.map((i) => i.nome);

describe("participantesDaAba — agentes e personas em ordem alfabética", () => {
  const AGENTES = [
    agente("e1", "Pesquisadora"),
    agente("e2", "estrategista"),
    agente("e3", "Cliente corporativo", "stakeholder"),
  ];
  const PERSONAS = [persona("g1", "1", "Ana Carolina"), persona("g1", "2", "Rafael")];

  it('em "Todos" intercala agentes e personas pelo nome', () => {
    const itens = participantesDaAba(AGENTES, PERSONAS, "agent-all");
    expect(nomes(itens)).toEqual([
      "Ana Carolina",
      "Cliente corporativo",
      "estrategista",
      "Pesquisadora",
      "Rafael",
    ]);
    expect(itens.map((i) => i.kind)).toEqual(["persona", "agent", "agent", "agent", "persona"]);
  });

  it("ignora caixa e acento, como a collation do banco", () => {
    const itens = participantesDaAba(
      [agente("a", "Érica"), agente("b", "eduardo"), agente("c", "Elisa"), agente("d", "Ábaco")],
      [],
      "agent-all",
    );
    expect(nomes(itens)).toEqual(["Ábaco", "eduardo", "Elisa", "Érica"]);
  });

  it("número no nome vale pelo valor", () => {
    const itens = participantesDaAba(
      [agente("a", "Agente 10"), agente("b", "Agente 2")],
      [],
      "agent-all",
    );
    expect(nomes(itens)).toEqual(["Agente 2", "Agente 10"]);
  });

  it("nome igual desempata pela chave, independente da ordem de chegada", () => {
    const ida = participantesDaAba(
      [agente("z-ana", "Ana")],
      [persona("g1", "7", "ana")],
      "agent-all",
    );
    const volta = participantesDaAba(
      [agente("z-ana", "Ana")],
      [persona("g1", "7", "ana")].reverse(),
      "agent-all",
    );
    expect(ida.map((i) => i.key)).toEqual(["g1/7", "z-ana"]);
    expect(volta.map((i) => i.key)).toEqual(["g1/7", "z-ana"]);
  });

  it("as abas de uma variante só também saem em ordem", () => {
    expect(nomes(participantesDaAba(AGENTES, PERSONAS, "agent-expert"))).toEqual([
      "estrategista",
      "Pesquisadora",
    ]);
    expect(nomes(participantesDaAba(AGENTES, PERSONAS, "agent-stakeholder"))).toEqual([
      "Cliente corporativo",
    ]);
    expect(
      nomes(participantesDaAba(AGENTES, [persona("g", "2", "Rafael"), persona("g", "1", "Bia")], "agent-persona")),
    ).toEqual(["Bia", "Rafael"]);
  });

  it("listas vazias dão lista vazia", () => {
    expect(participantesDaAba([], [], "agent-all")).toEqual([]);
    expect(participantesDaAba(AGENTES, [], "agent-persona")).toEqual([]);
  });

  it("o rascunho em criação fica no topo, fora da ordem", () => {
    const itens = participantesDaAba(
      [...AGENTES, agente("agente-novo", "Novo agente")],
      PERSONAS,
      "agent-all",
      "agente-novo",
    );
    expect(nomes(itens)[0]).toBe("Novo agente");
    expect(nomes(itens).slice(1)).toEqual([
      "Ana Carolina",
      "Cliente corporativo",
      "estrategista",
      "Pesquisadora",
      "Rafael",
    ]);
  });

  it("rascunho fora da aba não entra nem fixa nada", () => {
    const itens = participantesDaAba(AGENTES, PERSONAS, "agent-persona", "e1");
    expect(nomes(itens)).toEqual(["Ana Carolina", "Rafael"]);
  });
});
