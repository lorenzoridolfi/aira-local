import { useEffect } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import {
  AgentRepertoirePanel,
  SquadTreePanel,
  AgentsListPanel,
  squadShortName,
  trilhaDaLista,
} from "./AgentsExplorerPanel";
import { Trilha } from "./Moldura";
import { StudioProvider, useStudioStore } from "../studio/lib/studio-store";
import { loadStudioCorpus } from "../studio/lib/studio-fixture";
import { personasDosGrupos } from "../lib/persona-profile";
import type { Expert, ExpertSquad, ExpertSkill } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/**
 * Rede de segurança dos dois painéis-árvore (Times e Agentes). Fixa o
 * comportamento observável: quais nós aparecem por aba, o que a expansão
 * revela e qual ExplorerSelection cada clique emite.
 */

const skill = (id: string, name: string, extra: Partial<ExpertSkill> = {}): ExpertSkill => ({
  id,
  name,
  description: `descrição de ${name}`,
  icon: "ideation",
  files: ["Habilidade.md"],
  folders: [],
  ...extra,
});

const expert = (id: string, name: string, extra: Partial<Expert> = {}): Expert => ({
  id,
  name,
  role: "Papel",
  description: "descrição",
  traits: [],
  sexo: "Feminino",
  idade: 33,
  tone: "blue",
  avatarUrl: `/assets/${id}.webp`,
  skills: [skill(`${id}-s1`, `Skill de ${name}`)],
  ...extra,
});

const ANA = expert("e1", "Pesquisadora");
const BRUNO = expert("e2", "Estrategista", {
  skills: [
    skill("e2-s1", "Mapa de valor", {
      files: ["Habilidade.md"],
      folders: [{ name: "Referências", files: ["exemplo.md"] }],
    }),
  ],
});
const CLIENTE = expert("e3", "Cliente corporativo", { kind: "stakeholder" });
/* Agente com dossiê e com método SEM anexo — a forma do corpus (o backend monta
   `skills` dos vínculos, sempre com `files: []`). É nela que o ícone do nó tem
   de dizer o FORMATO do arquivo, não "pasta". */
const DORA = expert("e4", "Analista", {
  skills: [skill("brainstorming", "brainstorming", { files: [], folders: [] })],
  knowledgeIds: ["k-panorama-pix", "k-benchmark-neobancos"],
});

const EXPERTS = [ANA, BRUNO, CLIENTE];

const SQUAD: ExpertSquad = {
  id: "sq1",
  name: "Time de Discovery",
  mission: "descobrir",
  leadId: "e1",
  leadTitle: "Research lead",
  members: [
    { expertId: "e1", skillIds: ["e1-s1"] },
    { expertId: "e2", skillIds: ["e2-s1"] },
  ],
  keywords: [],
};

const PERSONA_GROUP: PersonaGroup = {
  id: "pg1",
  label: "Corretores de seguros",
  description: "grupo de teste",
  // id real do MOCK_USERS: é por ele que `personasDosGrupos` acha a pessoa.
  persona_ids: ["1"],
};
const PERSONAS = personasDosGrupos([PERSONA_GROUP]);
const ANA_CAROLINA = { kind: "persona-user", personaGroupId: "pg1", userId: "1" } as const;

describe("squadShortName", () => {
  it('remove o prefixo "Time de" e capitaliza o resto', () => {
    expect(squadShortName("Time de Discovery")).toBe("Discovery");
    expect(squadShortName("time de inovação")).toBe("Inovação");
  });
});

describe("SquadTreePanel — árvore de Times", () => {
  it("lista o time com a contagem de experts e abre o activeSquadId por padrão", () => {
    render(
      <SquadTreePanel
        squads={[SQUAD]}
        experts={EXPERTS}
        selection={null}
        onSelect={vi.fn()}
        activeSquadId="sq1"
      />,
    );
    expect(screen.getByText("Discovery")).toBeInTheDocument();
    expect(screen.getByLabelText("2 experts")).toHaveTextContent("2");
    // aberto por padrão: os membros já aparecem
    expect(screen.getByText("Pesquisadora")).toBeInTheDocument();
    expect(screen.getByText("Estrategista")).toBeInTheDocument();
  });

  it("mantém o time fechado sem activeSquadId e o abre no clique, selecionando-o", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SquadTreePanel
        squads={[SQUAD]}
        experts={EXPERTS}
        selection={null}
        onSelect={onSelect}
      />,
    );
    expect(screen.queryByText("Pesquisadora")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Discovery/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "squad", squadId: "sq1" });
    expect(screen.getByText("Pesquisadora")).toBeInTheDocument();
  });

  it("abre o expert, mostra Métodos e Dossiês na raiz dele e emite a seleção", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <SquadTreePanel
        squads={[SQUAD]}
        experts={EXPERTS}
        selection={null}
        onSelect={onSelect}
        activeSquadId="sq1"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Pesquisadora/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e1" });
    // sem pasta "Repertório" no meio: as duas pastas são filhas diretas do expert
    expect(screen.queryByText("Repertório")).not.toBeInTheDocument();
    expect(screen.getByText("Métodos")).toBeInTheDocument();
    expect(screen.getByText("Dossiês")).toBeInTheDocument();
  });

  it("expande o time que contém o expert selecionado fora da árvore", () => {
    render(
      <SquadTreePanel
        squads={[SQUAD]}
        experts={EXPERTS}
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    // sem activeSquadId: quem abriu o time foi o efeito de seleção externa
    expect(screen.getByText("Estrategista")).toBeInTheDocument();
  });

  it("mostra sob o time só as habilidades habilitadas para aquele membro", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const squadComUmaSkill: ExpertSquad = {
      ...SQUAD,
      members: [{ expertId: "e2", skillIds: [] }],
    };
    render(
      <SquadTreePanel
        squads={[squadComUmaSkill]}
        experts={EXPERTS}
        selection={null}
        onSelect={onSelect}
        activeSquadId="sq1"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Estrategista/ }));
    expect(screen.getByText("Métodos")).toBeInTheDocument();
    expect(screen.queryByText("Mapa de valor")).not.toBeInTheDocument();
  });
});

/**
 * Coluna 1 — a LISTA. Depois de 08/09 ela é plana: o agente é linha-botão e
 * não expande mais, porque o repertório dele mudou de coluna. O que ela precisa
 * garantir é que a lista NÃO some quando um agente é escolhido — era isso que o
 * drill-in fazia, e é a diferença que o usuário pediu.
 */
describe("AgentsListPanel — coluna dos agentes", () => {
  it('aba "expert" lista só os experts (stakeholder fica fora)', () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Pesquisadora")).toBeInTheDocument();
    expect(screen.getByText("Estrategista")).toBeInTheDocument();
    expect(screen.queryByText("Cliente corporativo")).not.toBeInTheDocument();
  });

  it('aba "stakeholder" lista só os stakeholders', () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        agentTab="agent-stakeholder"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Cliente corporativo")).toBeInTheDocument();
    expect(screen.queryByText("Pesquisadora")).not.toBeInTheDocument();
  });

  it('aba "Todos" lista os agentes de toda variante e as personas', () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        personas={PERSONAS}
        agentTab="agent-all"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Pesquisadora" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cliente corporativo" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Ana Carolina Silva" })).toBeInTheDocument();
  });

  /* A lista segue a ordem da galeria (06/10): alfabética, agentes e personas
     intercalados. Até então a persona vinha depois de todos os agentes. */
  it('aba "Todos" intercala agentes e personas em ordem alfabética', () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        personas={PERSONAS}
        agentTab="agent-all"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    const linhas = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(linhas.filter((n) => n !== "Expandir")).toEqual([
      "Ana Carolina Silva",
      "Cliente corporativo",
      "Estrategista",
      "Pesquisadora",
    ]);
  });

  it("aba de uma variante só também sai em ordem alfabética", () => {
    render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    const linhas = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(linhas.filter((n) => n !== "Expandir")).toEqual(["Estrategista", "Pesquisadora"]);
  });

  it("o rascunho em criação fica no topo da lista, fora da ordem", () => {
    render(
      <AgentsListPanel
        experts={[ANA, BRUNO, expert("agente-novo", "Novo agente")]}
        personas={PERSONAS}
        agentTab="agent-all"
        rascunhoId="agente-novo"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    const linhas = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(linhas.filter((n) => n !== "Expandir")).toEqual([
      "Novo agente",
      "Ana Carolina Silva",
      "Estrategista",
      "Pesquisadora",
    ]);
  });

  it("o agente é linha-botão: sem seta de accordion e sem repertório na coluna", () => {
    render(
      <AgentsListPanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    const linha = screen.getByRole("button", { name: /Estrategista/ });
    // sem filhos, o ArtifactTree não dá `aria-expanded` nem desenha a seta
    expect(linha).not.toHaveAttribute("aria-expanded");
    expect(screen.queryByText("Métodos")).not.toBeInTheDocument();
    expect(screen.queryByText("Dossiês")).not.toBeInTheDocument();
  });

  it("clicar no agente emite a seleção dele", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <AgentsListPanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={null}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Estrategista/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e2" });
  });

  /* A diferença para o drill-in de 03/09, que trocava a coluna inteira pelo
     repertório e obrigava a uma linha de volta. Aqui trocar de agente é um
     clique, não dois. */
  it("com um agente escolhido, os OUTROS continuam na coluna", () => {
    render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Estrategista" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pesquisadora" })).toBeInTheDocument();
    // e nenhuma volta: nunca se saiu do nível
    expect(
      screen.queryByRole("button", { name: /voltar para agentes/ }),
    ).not.toBeInTheDocument();
  });

  it("navegar no repertório não tira o agente da coluna", () => {
    render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "skill", expertId: "e2", skillId: "e2-s1" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: /Estrategista/ })).toBeInTheDocument();
  });

  /* Até 14/09 a linha era o GRUPO, e as pessoas desciam para a coluna do
     repertório. Agora a persona é um indivíduo e tem a própria linha. */
  it("aba Personas lista as pessoas, uma linha cada, e não o grupo", () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        personas={PERSONAS}
        agentTab="agent-persona"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.queryByText("Pesquisadora")).not.toBeInTheDocument();
    const pessoa = screen.getByRole("button", { name: "Ana Carolina Silva" });
    expect(pessoa).not.toHaveAttribute("aria-expanded");
    expect(screen.queryByText("Corretores de seguros")).not.toBeInTheDocument();
  });

  it("clicar na persona abre a ficha dela", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <AgentsListPanel
        experts={EXPERTS}
        personas={PERSONAS}
        agentTab="agent-persona"
        selection={null}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Ana Carolina Silva" }));
    expect(onSelect).toHaveBeenCalledWith(ANA_CAROLINA);
  });

  it("a persona escolhida fica acesa na lista", () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        personas={PERSONAS}
        agentTab="agent-persona"
        selection={ANA_CAROLINA}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Ana Carolina Silva" })).toHaveAttribute(
      "aria-current",
      "true",
    );
  });

  it("renderiza vazio quando não há nada na aba", () => {
    const { container } = render(
      <AgentsListPanel experts={[]} agentTab="agent-expert" selection={null} onSelect={vi.fn()} />,
    );
    // só o chevron é chrome da coluna (a trilha mora no conteúdo desde 18/09); item de lista não há
    expect(container.querySelectorAll("button")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  /* ── O rail (08/09): a coluna recolhe, e quem manda no fim é o usuário ── */

  it("a coluna começa RECOLHIDA, sem agente escolhido", () => {
    render(
      <AgentsListPanel
        experts={EXPERTS}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    // O rótulo do chevron nomeia a AÇÃO, então ele diz em que estado se está.
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  /* A seção abre na galeria, que já lista os mesmos agentes em cards. A regra
     antiga derivava a largura da SELEÇÃO (escolher um agente recolhia), e ela
     caiu junto com o default: sem seleção, que é como se entra, ela mandava
     abrir. Agora a seleção não mexe na largura em momento nenhum. */
  it("escolher um agente não mexe na largura da coluna", () => {
    const { rerender } = render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();

    rerender(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("no rail o agente continua alcançável pelo nome", () => {
    render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    // Recolhido, o nome sai da vista mas não do nome acessível: o avatar
    // sozinho não diz quem é, e é por ele que se troca de agente.
    expect(screen.getByRole("button", { name: "Pesquisadora" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Estrategista" })).toBeInTheDocument();
  });

  /* Escolher um agente RECOLHE a coluna (08/09), mesmo que a pessoa a tenha
     aberto: a partir do clique quem fala do escolhido é o painel ao lado. O que
     a escolha dela ainda governa é o INTERVALO entre duas escolhas — abrir a
     coluna com um agente já aberto, e navegar dentro dele sem ela fechar. */
  it("escolher OUTRO agente recolhe a coluna que a pessoa tinha aberto", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Expandir" }));
    expect(screen.getByRole("button", { name: "Recolher" })).toBeInTheDocument();

    rerender(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e1" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Expandir" })).toBeInTheDocument();
  });

  it("navegar DENTRO do agente aberto não fecha a coluna", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "Expandir" }));

    // método DO MESMO agente: a raiz selecionada não mudou, a largura também não
    rerender(
      <AgentsListPanel
        experts={[ANA, BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "skill", expertId: "e2", skillId: "e2-s1" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByRole("button", { name: "Recolher" })).toBeInTheDocument();
  });

  /* A trilha da lista (`trilhaDaLista`) saiu da coluna em 18/09: a `Moldura` a
     monta na linha do conteúdo. Aqui ela é testada como o `AgentsExplorer` a
     desenha, `Trilha` sobre os passos da função. */
  const trilha = (p: Parameters<typeof trilhaDaLista>[0]) => <Trilha passos={trilhaDaLista(p)} />;

  it("a contagem diz quantos agentes a lista tem, com o plural certo", () => {
    const { rerender } = render(
      trilha({ experts: [ANA, BRUNO], personas: [], agentTab: "agent-expert", selection: null }),
    );
    expect(screen.getByText("2 agentes")).toBeInTheDocument();

    rerender(trilha({ experts: [ANA], personas: [], agentTab: "agent-expert", selection: null }));
    expect(screen.getByText("1 agente")).toBeInTheDocument();
  });

  it("na aba Personas a contagem fala de personas", () => {
    render(trilha({ experts: EXPERTS, personas: PERSONAS, agentTab: "agent-persona", selection: null }));
    // a trilha conta os agentes do catálogo; a persona conta na aba dela
    expect(screen.getByText("3 agentes")).toBeInTheDocument();
    expect(screen.getByText("1 persona")).toBeInTheDocument();
  });

  /* A trilha (16/09): "N agentes / M personas", e o primeiro passo volta a
     Todos. Sem recorte ele é só a contagem, sem botão. */
  it("com uma variante escolhida, o primeiro passo da trilha volta a Todos", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const { rerender } = render(
      trilha({ experts: EXPERTS, personas: PERSONAS, agentTab: "agent-persona", selection: null, onTabChange }),
    );
    await user.click(screen.getByRole("button", { name: /^\d+ agentes?$/ }));
    expect(onTabChange).toHaveBeenCalledWith("agent-all");

    rerender(trilha({ experts: EXPERTS, personas: PERSONAS, agentTab: "agent-all", selection: null, onTabChange }));
    expect(screen.queryByRole("button", { name: /^\d+ agentes?$/ })).not.toBeInTheDocument();
  });

  /* Com alguém aberto a trilha ganha o nome dele, e os dois passos de cima
     voltam aos cards: o primeiro aos de Todos, o segundo aos da variante. */
  it("com um agente aberto, a trilha o nomeia e os passos de cima voltam aos cards", async () => {
    const user = userEvent.setup();
    const onTabChange = vi.fn();
    const onReset = vi.fn();
    render(
      trilha({
        experts: EXPERTS,
        personas: [],
        agentTab: "agent-expert",
        selection: { kind: "expert", expertId: BRUNO.id },
        onTabChange,
        onReset,
      }),
    );
    const nav = screen.getByRole("navigation", { name: "breadcrumb" });
    expect(nav).toHaveTextContent("3 agentes/2 especialistas/Estrategista");

    await user.click(screen.getByRole("button", { name: "2 especialistas" }));
    expect(onReset).toHaveBeenCalledTimes(1);
    expect(onTabChange).not.toHaveBeenCalled();

    await user.click(screen.getByRole("button", { name: "3 agentes" }));
    expect(onTabChange).toHaveBeenCalledWith("agent-all");
    expect(onReset).toHaveBeenCalledTimes(2);
  });

  /**
   * Props RESERVADAS da linha "Agentes" (busca / criar): estão na API do
   * componente, mas ainda não são renderizadas nem chamadas. Este teste fixa
   * esse contrato. Quando a linha "Agentes" for implementada, ele deve mudar
   * para afirmar o botão de busca e o de criar.
   */
  it("ignora as props reservadas da linha Agentes (searchable / criar)", async () => {
    const user = userEvent.setup();
    const onCreateExpert = vi.fn();
    render(
      <AgentsListPanel
        experts={[ANA]}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
        searchable
        onCreateExpert={onCreateExpert}
      />,
    );
    // nenhuma linha "Agentes", nenhum controle de busca/criar
    expect(screen.queryByText("Agentes")).not.toBeInTheDocument();
    // os únicos botões da coluna são o chevron do rail e o próprio agente
    const botoes = screen.getAllByRole("button");
    expect(botoes.map((b) => b.getAttribute("aria-label"))).toEqual([
      "Expandir",
      "Pesquisadora",
    ]);

    await user.click(screen.getByRole("button", { name: "Pesquisadora" }));
    expect(onCreateExpert).not.toHaveBeenCalled();
  });
});

/**
 * Coluna 2 — o REPERTÓRIO do que está escolhido na coluna 1. É ela que herdou
 * a árvore: Métodos e Dossiês de um agente. A persona não tem repertório, e
 * com ela escolhida a coluna não existe.
 */
describe("AgentRepertoirePanel — coluna do repertório", () => {
  /* Sem escolha a coluna NÃO EXISTE — nem rail, nem botão de abrir. Ela é o
     repertório de alguém, e sem esse alguém não há o que ela seja. Um rail
     vazio com um chevron prometeria conteúdo que não há. */
  it("sem agente escolhido, a coluna não aparece", () => {
    const { container } = render(
      <AgentRepertoirePanel
        experts={EXPERTS}
        agentTab="agent-expert"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  /* Até 14/09 a coluna listava as pessoas do grupo escolhido. Com a persona
     escolhida uma a uma, não há o que listar: a ficha dela ocupa o lugar. */
  it("com uma persona escolhida, a coluna não aparece", () => {
    const { container } = render(
      <AgentRepertoirePanel
        experts={EXPERTS}
        agentTab="agent-persona"
        selection={ANA_CAROLINA}
        onSelect={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  /* Em "Todos" a coluna ao lado lista as três variantes, então o repertório
     abre para o agente de qualquer uma delas, stakeholder incluído. */
  it('na aba "Todos" abre o repertório do stakeholder', () => {
    render(
      <AgentRepertoirePanel
        experts={[CLIENTE]}
        agentTab="agent-all"
        selection={{ kind: "expert", expertId: "e3" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Métodos")).toBeInTheDocument();
  });

  /* As pastas entram FECHADAS (08/09). Abrir as duas ao escolher um agente
     despejava dezenas de linhas de uma vez, e quem clicou queria ver QUEM é o
     agente — a ficha ao lado responde isso. Os testes abaixo abrem a pasta
     antes de falar do conteúdo dela, que é o gesto que o usuário faz. */
  it("as pastas do agente vêm fechadas, e abrir revela o conteúdo", async () => {
    const user = userEvent.setup();
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Métodos")).toBeInTheDocument();
    expect(screen.getByText("Dossiês")).toBeInTheDocument();
    expect(screen.queryByText("Mapa de valor")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Métodos/ }));
    expect(screen.getByText("Mapa de valor")).toBeInTheDocument();
  });

  it("navega método → anexo na raiz → anexo em subpasta, emitindo cada seleção", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Métodos/ }));
    await user.click(screen.getByRole("button", { name: /Mapa de valor/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "skill", expertId: "e2", skillId: "e2-s1" });

    await user.click(screen.getByRole("button", { name: /Habilidade\.md/ }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "artifact",
      expertId: "e2",
      skillId: "e2-s1",
      folder: null,
      file: "Habilidade.md",
    });

    await user.click(screen.getByRole("button", { name: /Referências/ }));
    await user.click(screen.getByRole("button", { name: /exemplo\.md/ }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "artifact",
      expertId: "e2",
      skillId: "e2-s1",
      folder: "Referências",
      file: "exemplo.md",
    });
  });

  it("abrir e fechar uma pasta não emite seleção nenhuma", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Métodos/ }));
    expect(screen.getByText("Mapa de valor")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Métodos/ }));
    expect(screen.queryByText("Mapa de valor")).not.toBeInTheDocument();
    // pasta é dobra, não destino: nem abrindo nem fechando ela escolhe algo
    expect(onSelect).not.toHaveBeenCalled();
  });

  /* `knowledgeIds` é campo da VITRINE. Desde a T18 o catálogo do repertório é só o acervo
     de rota (`state.dossiers`): o `MOCK_KNOWLEDGE_DOCS`, que era o acervo de antes do CRUD
     de dossiês, saiu de `agent-repertoire.ts`. Um id que o acervo não conhece continua
     virando LINHA, com o endereço legível — sumir com ele esconderia um vínculo que
     existe —, mas o nome bonito e o ícone por formato (pdf/xlsx) foram junto com o seed.

     O caminho que a tela de fato usa é o `dossierBindings`, no bloco "com o corpus
     montado" abaixo: `studioAgentToExpert` nunca preenche `knowledgeIds`. */
  it("dossiê fora do acervo vira linha com o endereço, e clicar emite a seleção", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <AgentRepertoirePanel
        experts={[DORA]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e4" }}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Dossiês/ }));
    const linha = screen.getByRole("button", { name: /k-panorama-pix/ });
    expect(screen.getByRole("button", { name: /k-benchmark-neobancos/ })).toBeInTheDocument();

    await user.click(linha);
    expect(onSelect).toHaveBeenCalledWith({
      kind: "dossier",
      expertId: "e4",
      docId: "k-panorama-pix",
    });
  });

  it("método sem anexo é um arquivo, não uma pasta", async () => {
    const user = userEvent.setup();
    render(
      <AgentRepertoirePanel
        experts={[DORA]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e4" }}
        onSelect={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Métodos/ }));
    const metodo = screen.getByRole("button", { name: /brainstorming/ });
    expect(metodo.querySelector("svg")).toHaveClass("lucide-file-text");
  });

  it("seleção fora da aba não abre a coluna (stakeholder na aba Experts)", () => {
    const { container } = render(
      <AgentRepertoirePanel
        experts={EXPERTS}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e3" }}
        onSelect={vi.fn()}
      />,
    );
    expect(container).toBeEmptyDOMElement();
  });

  /* ── O cabeçalho (08/09): sem título, porque o nome já está em outros dois ── */

  /* A coluna chegou a encabeçar com o nome de quem está aberto. Ele saiu na
     tarde do mesmo dia: o nome aparece na linha ACESA da lista ao lado e no
     título do preview à direita, e um terceiro no meio era ruído. O que a
     ausência dele NÃO pode causar é a coluna sumir — ela continua existindo, e
     é o que estes dois guardam. */
  it("a coluna abre sem repetir o nome do agente escolhido", () => {
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.queryByRole("heading", { name: "Estrategista" })).not.toBeInTheDocument();
    // mas a coluna está lá: a árvore é o que prova
    expect(screen.getByText("Métodos")).toBeInTheDocument();
  });


  /* ── "Perfil" (08/09): a linha que nomeia o que a ficha à direita mostra ── */

  /* O fechar saiu a pedido, e com ele a única volta para a galeria: a coluna
     não desfaz mais a escolha. No lugar dele entrou "Perfil", que não fecha
     nada — leva de volta à FICHA do agente depois de abrir um método ou um
     dossiê, que era o estado sem nome. */
  it("Perfil abre a árvore e emite a seleção da ficha do agente", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    const onResetSelection = vi.fn();
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "skill", expertId: "e2", skillId: "e2-s1" }}
        onSelect={onSelect}
        onResetSelection={onResetSelection}
      />,
    );
    // primeira linha da árvore, antes das pastas
    const linhas = screen.getAllByRole("button");
    expect(linhas[0]).toHaveTextContent("Perfil");

    await user.click(screen.getByRole("button", { name: /Perfil/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e2" });
    // não é um fechar disfarçado: a escolha do agente continua de pé
    expect(onResetSelection).not.toHaveBeenCalled();
  });

  it("a coluna não tem mais botão de fechar", () => {
    render(
      <AgentRepertoirePanel
        experts={[BRUNO]}
        agentTab="agent-expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
        onResetSelection={vi.fn()}
      />,
    );
    expect(screen.queryByRole("button", { name: "Fechar" })).not.toBeInTheDocument();
  });

  /* Contra a FIXTURE REAL do corpus (`studio-corpus.json`), e não contra um
     mock: o que quebrou antes foi o JOIN — a pasta Dossiês vinha dos
     `knowledgeIds` da vitrine, que quase nenhum agente do corpus tem, e o
     vínculo que o motor de fato lê (`dossierBindings`) não chegava à tela. Um
     mock passaria com o join errado. */
  describe("com o corpus montado", () => {
    /* O store NÃO nasce mais com `corpus.agents` (T9 de `studio-agentes-sem-mock`): quem
       povoa a coleção é `GET /squad/v1/agents`. A fixture continua sendo o conteúdo — é
       ela que tem os `dossierBindings` que este bloco confere —, mas entra pela ação que
       a rota vai despachar. Segurar os filhos até a flag subir mantém a árvore montada
       uma vez só, já com o vínculo resolvido. */
    function ComAcervo({ children }: { children: React.ReactNode }) {
      const { state, dispatch } = useStudioStore();
      useEffect(() => {
        dispatch({ type: "agents/loaded", agents: loadStudioCorpus().agents });
      }, [dispatch]);
      return state.agentesCarregados ? <>{children}</> : null;
    }

    const comCorpus = (ui: React.ReactElement) =>
      render(
        <StudioProvider>
          <ComAcervo>{ui}</ComAcervo>
        </StudioProvider>,
      );

    it("o agente que declara dossiê lista as slices dele, e clicar emite a seleção", async () => {
      const user = userEvent.setup();
      const onSelect = vi.fn();
      // `id` = slug do corpus: é por ele que o vínculo é resolvido.
      const analista = expert("analista-de-mercado", "Analista de Mercado", { skills: [] });
      comCorpus(
        <AgentRepertoirePanel
          experts={[analista]}
          agentTab="agent-expert"
          selection={{ kind: "expert", expertId: "analista-de-mercado" }}
          onSelect={onSelect}
        />,
      );

      await user.click(screen.getByRole("button", { name: /Dossiês/ }));
      const slice = screen.getByRole("button", { name: /seguros-open-insurance-mercado/ });
      expect(slice).toBeInTheDocument();
      await user.click(slice);
      expect(onSelect).toHaveBeenCalledWith({
        kind: "dossier",
        expertId: "analista-de-mercado",
        docId: "corpus:setor-financeiro/seguros-open-insurance-mercado",
      });
    });

    it("agente com `dossiers: false` no card diz que não há dossiê, em vez de virar linha morta", async () => {
      const user = userEvent.setup();
      // O card de `analisador-de-padroes` declara `dossiers: false` — a pasta
      // existe e precisa contar isso; sem filho o ArtifactTree nem desenha a seta.
      const analisador = expert("analisador-de-padroes", "Analisador de Padrões", {
        skills: [],
      });
      comCorpus(
        <AgentRepertoirePanel
          experts={[analisador]}
          agentTab="agent-expert"
          selection={{ kind: "expert", expertId: "analisador-de-padroes" }}
          onSelect={vi.fn()}
        />,
      );
      await user.click(screen.getByRole("button", { name: /Dossiês/ }));
      expect(screen.getByText("Nenhum dossiê declarado")).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: /Métodos/ }));
      expect(screen.getByText("Nenhum método declarado")).toBeInTheDocument();
    });
  });
});
