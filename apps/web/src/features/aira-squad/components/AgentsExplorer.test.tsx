import { useEffect, type ReactNode } from "react";
import { describe, it, expect, vi } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { AgentsExplorer } from "./AgentsExplorer";
import { StudioProvider, useStudioStore } from "../studio/lib/studio-store";
import { loadStudioCorpus } from "../studio/lib/studio-fixture";
import { personasDosGrupos } from "../lib/persona-profile";
import { ARTES } from "../lib/avatar-library";
import type { Expert, ExpertSkill, ExplorerSelection } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/**
 * Rede de segurança do explorer de Agentes. O componente é um DESPACHANTE: a
 * partir da ExplorerSelection resolve expert/habilidade/persona e decide o
 * que renderizar na área de preview (anexo, habilidade, perfil, persona,
 * emptyState ou a visão geral). Cada teste fixa um ramo desse despacho.
 */

/**
 * O estúdio com o acervo de agentes já semeado.
 *
 * O store NÃO nasce mais com `corpus.agents` (T9 de `studio-agentes-sem-mock`): quem povoa
 * a coleção é `GET /squad/v1/agents`. A fixture continua sendo o conteúdo — é dela que
 * saem os `dossierBindings` que o painel do documento resolve —, mas entra pela ação que
 * a rota vai despachar. Segurar os filhos até a flag subir mantém a árvore montada uma vez
 * só, já com o vínculo resolvido.
 */
function Acervo({ children }: { children: ReactNode }) {
  const { state, dispatch } = useStudioStore();
  useEffect(() => {
    const corpus = loadStudioCorpus();
    dispatch({ type: "agents/loaded", agents: corpus.agents });
    /* Os cards dos métodos também entram pela rota (`methods/loaded`): é deles que
       o `methodOf` do repertório tira o detalhe do método selecionado. */
    dispatch({ type: "methods/loaded", methods: corpus.methods });
  }, [dispatch]);
  return state.agentesCarregados ? <>{children}</> : null;
}

function ComEstudio({ children }: { children: ReactNode }) {
  return (
    <StudioProvider>
      <Acervo>{children}</Acervo>
    </StudioProvider>
  );
}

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
  role: `papel de ${name}`,
  description: `descrição longa de ${name}`,
  traits: [],
  sexo: "Feminino",
  idade: 33,
  tone: "blue",
  avatarUrl: `/assets/${id}.webp`,
  skills: [skill(`${id}-s1`, `Skill de ${name}`)],
  ...extra,
});

const ANA = expert("e1", "Pesquisadora");
const BRUNO = expert("e2", "Estrategista");
const CLIENTE = expert("e3", "Cliente corporativo", { kind: "stakeholder" });
const EXPERTS = [ANA, BRUNO, CLIENTE];

const PERSONA_GROUP: PersonaGroup = {
  id: "pg1",
  label: "Corretores de seguros",
  description: "grupo de corretores para teste",
  // id real do MOCK_USERS: é por ele que `personasDosGrupos` acha a pessoa.
  persona_ids: ["1"],
};
const PERSONAS = personasDosGrupos([PERSONA_GROUP]);
/** Nome/resumo da persona "1" no MOCK_USERS. */
const PERSONA_USER_NAME = "Ana Carolina Silva";
const PERSONA_USER_RESUMO =
  "Profissional criativa com foco em experiências digitais acessíveis.";

function renderExplorer(props: Partial<Parameters<typeof AgentsExplorer>[0]> = {}) {
  const onSelect = vi.fn();
  const result = render(
    <AgentsExplorer
      experts={EXPERTS}
      personas={PERSONAS}
      selection={null}
      onSelect={onSelect}
      agentTab="agent-expert"
      {...props}
    />,
  );
  return { ...result, onSelect };
}

/** O card do overview não é botão; a árvore à esquerda é. Filtra o nó do card. */
function textOutsideTree(text: string): HTMLElement {
  const nodes = screen.getAllByText(text).filter((n) => !n.closest("button"));
  expect(nodes.length).toBeGreaterThan(0);
  return nodes[0];
}

/** Os elementos aparecem no documento exatamente nesta ordem. */
function emOrdemNoDocumento(els: HTMLElement[]): boolean {
  return els.every(
    (el, i) =>
      i === 0 || Boolean(els[i - 1].compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING),
  );
}

describe("AgentsExplorer — visão geral (sem seleção)", () => {
  it('aba "expert" mostra os cards de expert e esconde os stakeholders', () => {
    renderExplorer();
    // `role` só aparece no card da galeria (a árvore lista só o nome)
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
    expect(screen.getByText("papel de Estrategista")).toBeInTheDocument();
    expect(screen.queryByText("papel de Cliente corporativo")).not.toBeInTheDocument();
  });

  it("clicar num card da galeria emite a seleção do expert", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer();
    await user.click(textOutsideTree("papel de Pesquisadora"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e1" });
  });

  it('aba "stakeholder" mostra só os stakeholders', () => {
    renderExplorer({ agentTab: "agent-stakeholder" });
    expect(screen.getByText("papel de Cliente corporativo")).toBeInTheDocument();
    expect(screen.queryByText("papel de Pesquisadora")).not.toBeInTheDocument();
  });

  /* "Todos" (12/09) é o recorte inteiro, como o "Todas" de Squads: um "Todos"
     que escondesse uma das abas ao lado leria como defeito. */
  it('aba "Todos" mostra as três variantes, personas incluídas', () => {
    renderExplorer({ agentTab: "agent-all" });
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
    expect(screen.getByText("papel de Cliente corporativo")).toBeInTheDocument();
    expect(textOutsideTree(PERSONA_USER_NAME)).toBeInTheDocument();
  });

  /* A galeria é um índice por NOME (06/10): agentes e personas intercalados em
     ordem alfabética. Até então a persona vinha depois de todos os agentes. */
  it('aba "Todos" intercala agentes e personas em ordem alfabética', () => {
    renderExplorer({ agentTab: "agent-all" });
    const cards = [
      textOutsideTree(PERSONA_USER_NAME), // "Ana Carolina Silva"
      screen.getByText("papel de Cliente corporativo"),
      screen.getByText("papel de Estrategista"),
      screen.getByText("papel de Pesquisadora"),
    ];
    expect(emOrdemNoDocumento(cards)).toBe(true);
  });

  it("o rascunho em criação fica no topo da galeria, logo após o card de criar", () => {
    const rascunho = expert("agente-novo", "Novo agente");
    renderExplorer({
      agentTab: "agent-all",
      experts: [...EXPERTS, rascunho],
      rascunhoId: "agente-novo",
      onCreateExpert: vi.fn(),
    });
    const cards = [
      screen.getByRole("button", { name: "Criar agente" }),
      screen.getByText("papel de Novo agente"),
      textOutsideTree(PERSONA_USER_NAME),
      screen.getByText("papel de Cliente corporativo"),
    ];
    expect(emOrdemNoDocumento(cards)).toBe(true);
  });

  it('aba "Todos" cria agente, e não stakeholder', () => {
    renderExplorer({ agentTab: "agent-all", onCreateExpert: vi.fn() });
    expect(screen.getByRole("button", { name: "Criar agente" })).toBeInTheDocument();
  });

  /* Até três ícones de método no card; o resto vira "+N" (16/09). */
  it("o card com mais de três métodos mostra três ícones e +N", () => {
    const cinco = expert("e9", "Generalista", {
      skills: [1, 2, 3, 4, 5].map((i) => skill(`e9-s${i}`, `Método ${i}`)),
    });
    const { unmount } = renderExplorer({ experts: [cinco] });
    expect(screen.getByText("+2")).toBeInTheDocument();
    const icones = screen.getByText("+2").parentElement!.querySelectorAll("svg");
    expect(icones).toHaveLength(3);
    // Com três ou menos, nada de "+".
    unmount();
    renderExplorer({ experts: [ANA] });
    expect(screen.queryByText(/^\+\d+$/)).not.toBeInTheDocument();
  });

  it("aba sem nenhum perfil na categoria mostra o vazio de perfis", () => {
    renderExplorer({ experts: [CLIENTE], agentTab: "agent-expert" });
    expect(screen.getByText("Nenhum perfil nesta categoria ainda.")).toBeInTheDocument();
  });

  it('aba "persona" sem personas mostra o vazio de personas', () => {
    renderExplorer({ personas: [], agentTab: "agent-persona" });
    expect(
      screen.getByText("Nenhuma persona sintética gerada ainda."),
    ).toBeInTheDocument();
  });

  /* A persona é um indivíduo (14/09): o card diz o NOME dela e, embaixo, o
     grupo de onde ela veio. Era o card do grupo, e abria o modal de /personas. */
  it('aba "persona" mostra a pessoa com o grupo dela, e o card abre a ficha', async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer({ agentTab: "agent-persona" });
    expect(textOutsideTree("Corretores de seguros")).toBeInTheDocument();

    await user.click(textOutsideTree(PERSONA_USER_NAME));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "persona-user",
      personaGroupId: "pg1",
      userId: "1",
    });
  });

  /* A barra de grupos (14/09): segundo nível dentro da aba Personas. */
  describe("barra de grupos da aba Personas", () => {
    const OUTRO_GRUPO: PersonaGroup = {
      id: "pg2",
      label: "Gestores de projeto",
      description: "",
      persona_ids: ["2"], // Roberto Mendes, no MOCK_USERS
    };
    const DOIS_GRUPOS = personasDosGrupos([PERSONA_GROUP, OUTRO_GRUPO]);

    it("abre em Todos, com um botão por grupo", () => {
      renderExplorer({ agentTab: "agent-persona", personas: DOIS_GRUPOS });
      const barra = screen.getByRole("tablist", { name: "Grupo de personas" });
      expect(
        [...barra.querySelectorAll("[role=tab]")].map((t) => t.textContent),
      ).toEqual(["Todos", "Corretores de seguros", "Gestores de projeto"]);
      expect(screen.getByRole("tab", { name: "Todos" })).toHaveAttribute("aria-selected", "true");
      expect(textOutsideTree(PERSONA_USER_NAME)).toBeInTheDocument();
      expect(textOutsideTree("Roberto Mendes")).toBeInTheDocument();
    });

    it("escolher um grupo recorta a grade e a lista da esquerda", async () => {
      const user = userEvent.setup();
      renderExplorer({ agentTab: "agent-persona", personas: DOIS_GRUPOS });
      await user.click(screen.getByRole("tab", { name: "Gestores de projeto" }));

      expect(screen.queryByText(PERSONA_USER_NAME)).not.toBeInTheDocument();
      expect(textOutsideTree("Roberto Mendes")).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Roberto Mendes" })).toBeInTheDocument();
      expect(screen.getByText("1 persona")).toBeInTheDocument();
    });

    it("com a ficha de alguém aberta, trocar de grupo volta à grade", async () => {
      const user = userEvent.setup();
      const onResetSelection = vi.fn();
      renderExplorer({
        agentTab: "agent-persona",
        personas: DOIS_GRUPOS,
        selection: { kind: "persona-user", personaGroupId: "pg1", userId: "1" },
        onResetSelection,
      });
      await user.click(screen.getByRole("tab", { name: "Gestores de projeto" }));
      expect(onResetSelection).toHaveBeenCalled();
    });

    it("não aparece com um grupo só, nem fora da aba Personas", () => {
      const { unmount } = renderExplorer({ agentTab: "agent-persona" });
      expect(screen.queryByRole("tablist", { name: "Grupo de personas" })).not.toBeInTheDocument();
      unmount();

      renderExplorer({ agentTab: "agent-all", personas: DOIS_GRUPOS });
      expect(screen.queryByRole("tablist", { name: "Grupo de personas" })).not.toBeInTheDocument();
    });

    /* Controlada (`personaGroups`): os grupos vêm de quem chama, que recorta no servidor
       (lista paginada). "Todos" fica, e é o default. */
    describe("controlada por `personaGroups`", () => {
      it("os grupos são os de quem chama, com Todos, e abre em Todos", () => {
        const onPersonaGroupChange = vi.fn();
        renderExplorer({
          agentTab: "agent-persona",
          personas: PERSONAS,
          personaGroups: [PERSONA_GROUP, OUTRO_GRUPO],
          onPersonaGroupChange,
        });
        const barra = screen.getByRole("tablist", { name: "Grupo de personas" });
        expect(
          [...barra.querySelectorAll("[role=tab]")].map((t) => t.textContent),
        ).toEqual(["Todos", "Corretores de seguros", "Gestores de projeto"]);
        expect(screen.getByRole("tab", { name: "Todos" })).toHaveAttribute("aria-selected", "true");
        expect(onPersonaGroupChange).toHaveBeenLastCalledWith(null);
      });

      it("escolher um grupo avisa quem chama, e Todos avisa `null`", async () => {
        const user = userEvent.setup();
        const onPersonaGroupChange = vi.fn();
        renderExplorer({
          agentTab: "agent-persona",
          personas: DOIS_GRUPOS,
          personaGroups: [PERSONA_GROUP, OUTRO_GRUPO],
          onPersonaGroupChange,
        });

        await user.click(screen.getByRole("tab", { name: "Gestores de projeto" }));
        expect(onPersonaGroupChange).toHaveBeenLastCalledWith("pg2");

        await user.click(screen.getByRole("tab", { name: "Todos" }));
        expect(onPersonaGroupChange).toHaveBeenLastCalledWith(null);
      });

      it("aparece mesmo com um grupo só: a lista paginada pode não tê-lo carregado", () => {
        renderExplorer({
          agentTab: "agent-persona",
          personas: [],
          personaGroups: [OUTRO_GRUPO],
        });
        expect(screen.getByRole("tab", { name: "Gestores de projeto" })).toBeInTheDocument();
      });
    });
  });

  it("o rodapé da galeria vem logo depois da grade", () => {
    renderExplorer({ rodapeDaGaleria: <p>rodapé da galeria</p> });
    expect(screen.getByText("rodapé da galeria")).toBeInTheDocument();
  });

  it("emptyState substitui a visão geral quando nada está selecionado", () => {
    renderExplorer({ emptyState: <p>escolha um perfil</p> });
    expect(screen.getByText("escolha um perfil")).toBeInTheDocument();
    expect(screen.queryByText("papel de Pesquisadora")).not.toBeInTheDocument();
  });
});

describe("AgentsExplorer — o orquestrador do squad", () => {
  const ORQUESTRADOR = { titulo: "Facilitador Estratégico" };

  it("entra primeiro na galeria e na lista, e o clique emite a seleção dele", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer({ orquestrador: ORQUESTRADOR });

    const card = textOutsideTree("Facilitador Estratégico");
    expect(emOrdemNoDocumento([card, textOutsideTree("papel de Estrategista")])).toBe(true);
    expect(screen.getByRole("button", { name: "Facilitador Estratégico" })).toBeInTheDocument();

    await user.click(card);
    expect(onSelect).toHaveBeenCalledWith({ kind: "orchestrator" });
  });

  it("com a galeria vazia, ele ainda aparece em vez do vazio de perfis", () => {
    renderExplorer({ experts: [], orquestrador: ORQUESTRADOR });
    expect(screen.queryByText("Nenhum perfil nesta categoria ainda.")).not.toBeInTheDocument();
    expect(textOutsideTree("Facilitador Estratégico")).toBeInTheDocument();
  });

  it("selecionado, abre o resumo só de leitura, aceso na lista", () => {
    renderExplorer({ orquestrador: ORQUESTRADOR, selection: { kind: "orchestrator" } });

    expect(screen.getByRole("heading", { name: "Facilitador Estratégico" })).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Facilitador Estratégico" }),
    ).toHaveAttribute("aria-current", "true");
    expect(screen.queryByRole("button", { name: "Editar na Mesa" })).not.toBeInTheDocument();
  });

  it("sem a prop, nada do orquestrador", () => {
    renderExplorer();
    expect(screen.queryByText("Orquestrador deste squad")).not.toBeInTheDocument();
  });
});

describe("AgentsExplorer — preview do item selecionado", () => {
  it("seleção de expert renderiza o card de detalhe (com descrição)", () => {
    renderExplorer({ selection: { kind: "expert", expertId: "e1" } });
    expect(screen.getByText("descrição longa de Pesquisadora")).toBeInTheDocument();
  });

  /* A ficha usa o MESMO `AgentBadge` do card (12/09). Desde 15/09 os
     arquétipos saíram da tela (reunião técnica de 14/09); desde 16/09 o crachá
     é a CLASSE só com ícone, com o nome no tooltip e no nome acessível. A
     ficha não tem o sobrescrito da aba (14/09). */
  it("a ficha não mostra o arquétipo, e o crachá ESCREVE a classe", () => {
    const { unmount } = renderExplorer({
      experts: [expert("e9", "Consolidador", { archetype: "synthesizer" })],
      selection: { kind: "expert", expertId: "e9" },
    });
    expect(screen.queryByText("Sintetizador")).not.toBeInTheDocument();
    expect(screen.queryByText("Especialistas")).not.toBeInTheDocument();
    expect(screen.queryByText("Experts")).not.toBeInTheDocument();
    /* Sem `kind`, conta como especialista, como nas abas. Na ficha o nome está
       escrito (17/09), então não há crachá de ícone nem tooltip a abrir. */
    const cracha = screen.getByText("Especialista");
    expect(cracha.querySelector("svg")).not.toBeNull();
    expect(screen.queryByRole("img", { name: "Especialista" })).not.toBeInTheDocument();
    unmount();

    renderExplorer({
      experts: [expert("e8", "Cliente final", { archetype: "stakeholder", kind: "stakeholder" })],
      selection: { kind: "expert", expertId: "e8" },
      agentTab: "agent-stakeholder",
    });
    expect(screen.getByText("Stakeholder")).toBeInTheDocument();
    expect(screen.queryByText("Especialista")).not.toBeInTheDocument();
  });

  /* No card da grade o crachá segue só com o ícone (17/09): ali ele é marca de
     canto, e a palavra repetida em cada card não distingue nada. */
  it("o card da grade mantém o crachá só com ícone e o nome no tooltip", async () => {
    const user = userEvent.setup();
    renderExplorer({ experts: [expert("e9", "Consolidador")] });
    const cracha = screen.getByRole("img", { name: "Especialista" });
    expect(cracha).not.toHaveTextContent("Especialista");
    await user.hover(cracha);
    expect(await screen.findByRole("tooltip", { name: "Especialista" })).toBeInTheDocument();
  });

  it("o card e a ficha da persona levam o crachá de persona", () => {
    const { unmount } = renderExplorer({ agentTab: "agent-persona" });
    expect(screen.getByRole("img", { name: "Persona" })).toBeInTheDocument();
    unmount();

    renderExplorer({
      agentTab: "agent-persona",
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "1" },
    });
    expect(screen.getByText(PERSONA_USER_RESUMO)).toBeInTheDocument();
    // Na ficha o crachá escreve a classe (17/09); no card acima, só o ícone.
    expect(screen.getByText("Persona")).toBeInTheDocument();
  });

  /* Ponto de vista e raciocínio (15/09): só quem passa `perspectiveOf` (o
     compor) tem as seções, e só em edição (16/09): em leitura a ficha não
     mostra o prompt. */
  it("a ficha mostra ponto de vista e raciocínio só em edição, e só com a perspectiva", async () => {
    const user = userEvent.setup();
    const { unmount } = renderExplorer({
      selection: { kind: "expert", expertId: "e1" },
      perspectiveOf: () => ({ pointOfView: "- **Prioriza:** evidência.", reasoning: "" }),
    });
    expect(screen.queryByText("Ponto de vista")).not.toBeInTheDocument();
    unmount();

    const segunda = renderExplorer({
      selection: { kind: "expert", expertId: "e1" },
      onSaveAgent: vi.fn(),
      perspectiveOf: () => ({ pointOfView: "- **Prioriza:** evidência.", reasoning: "" }),
    });
    expect(screen.queryByText("Ponto de vista")).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    expect(screen.getByText("Ponto de vista")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Ponto de vista do agente" })).toHaveValue(
      "- **Prioriza:** evidência.",
    );
    /* A seção vazia também entra em edição: é onde se preenche. */
    expect(screen.getByRole("textbox", { name: "Raciocínio do agente" })).toHaveValue("");
    /* Os campos longos são o `Textarea` do DS, dono do teto de 10 linhas com
       scroll (16/09): a cópia à mão crescia sem limite. */
    for (const nome of ["Descrição do agente", "Ponto de vista do agente", "Raciocínio do agente"]) {
      expect(screen.getByRole("textbox", { name: nome })).toHaveAttribute("data-slot", "textarea");
    }
    segunda.unmount();

    /* Sem a perspectiva, nem em edição. */
    renderExplorer({
      selection: { kind: "expert", expertId: "e1" },
      onSaveAgent: vi.fn(),
    });
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    expect(screen.queryByText("Ponto de vista")).not.toBeInTheDocument();
  });

  /* Em edição o crachá vira a escolha da classe (16/09): as três classes das
     abas, Persona à vista mas indisponível. Editar e Salvar moram abaixo de
     Métodos. */
  it("em edição a classe se escolhe entre as três, e os botões ficam na linha do nome", async () => {
    const user = userEvent.setup();
    const onSaveAgent = vi.fn();
    renderExplorer({ selection: { kind: "expert", expertId: "e1" }, onSaveAgent });

    const editar = screen.getByRole("button", { name: "Editar conteúdo" });
    // As ações moram DENTRO do cartão, na linha do nome, antes de Métodos
    // (usuário, 23/09, à tarde). "Métodos" também é pasta na coluna de
    // repertório: o rótulo é o da ficha.
    const cartao = () => screen.getByRole("article");
    const naLinhaDoNome = (botao: HTMLElement) =>
      cartao().contains(botao) &&
      Boolean(
        botao.compareDocumentPosition(within(cartao()).getByText("Métodos")) &
          Node.DOCUMENT_POSITION_FOLLOWING,
      );
    expect(naLinhaDoNome(editar)).toBe(true);
    expect(screen.queryByRole("group", { name: "Classe do agente" })).not.toBeInTheDocument();

    await user.click(editar);
    expect(screen.queryByRole("img", { name: "Especialista" })).not.toBeInTheDocument();
    const grupo = screen.getByRole("group", { name: "Classe do agente" });
    const opcao = (nome: string) => within(grupo).getByRole("radio", { name: nome });
    expect(opcao("Especialista")).toHaveAttribute("aria-checked", "true");
    expect(opcao("Persona")).toHaveAttribute("aria-disabled", "true");

    // Persona não se escolhe; Stakeholder sim.
    await user.click(opcao("Persona"));
    expect(opcao("Especialista")).toHaveAttribute("aria-checked", "true");
    await user.click(opcao("Stakeholder"));
    expect(opcao("Stakeholder")).toHaveAttribute("aria-checked", "true");

    const salvar = screen.getByRole("button", { name: "Salvar" });
    expect(naLinhaDoNome(salvar)).toBe(true);
    await user.click(salvar);
    expect(onSaveAgent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "e1" }),
      expect.objectContaining({ kind: "stakeholder" }),
    );
  });

  /* Em edição a imagem abre a biblioteca de avatares prontos (16/09); a
     escolha aparece na ficha na hora e só grava no Salvar. */
  it("em edição a imagem abre a biblioteca de avatares, e o escolhido vai no Salvar", async () => {
    const user = userEvent.setup();
    const onSaveAgent = vi.fn();
    renderExplorer({ selection: { kind: "expert", expertId: "e1" }, onSaveAgent });

    expect(screen.queryByRole("button", { name: "Trocar imagem de Pesquisadora" })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Trocar imagem de Pesquisadora" }));

    const dialogo = await screen.findByRole("dialog", { name: "Defina o novo avatar" });
    const usar = within(dialogo).getByRole("button", { name: "Usar avatar" });
    expect(usar).toHaveAttribute("aria-disabled", "true");
    /* A arte sem dono se mostra pelo código (05/10); a de outro agente não se escolhe. */
    await user.click(within(dialogo).getByRole("radio", { name: "h-007" }));
    expect(usar).not.toHaveAttribute("aria-disabled", "true");
    await user.click(usar);
    expect(screen.queryByRole("dialog", { name: "Defina o novo avatar" })).not.toBeInTheDocument();

    // A ficha mostra o corpo do avatar escolhido antes de salvar.
    expect(screen.getByRole("img", { name: "Pesquisadora" })).toHaveAttribute(
      "src",
      expect.stringContaining("h-007"),
    );
    await user.click(screen.getByRole("button", { name: "Salvar" }));
    expect(onSaveAgent).toHaveBeenCalledWith(
      expect.objectContaining({ id: "e1" }),
      expect.objectContaining({ avatarUrl: expect.stringContaining("h-007-avatar") }),
    );
  });

  /* A biblioteca recorta por uso e abre em Livre; o cabeçalho troca a vista
     entre rosto e corpo (16/09). Desde 17/09 o gênero é o segundo eixo da
     coluna, e a busca por nome mora no cabeçalho. */
  it("a biblioteca de avatares recorta Livre, Em uso e Todos, e troca avatar por corpo", async () => {
    const user = userEvent.setup();
    const url = (id: string) => `/assets/experts-aira-squad/webp/avatars/${id}-avatar.webp`;
    renderExplorer({
      experts: [
        expert("e1", "Pesquisadora", { avatarUrl: url("m-002") }),
        expert("e2", "Estrategista", { avatarUrl: url("m-004") }),
      ],
      selection: { kind: "expert", expertId: "e1" },
      onSaveAgent: vi.fn(),
    });
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Trocar imagem de Pesquisadora" }));
    const dialogo = await screen.findByRole("dialog", { name: "Defina o novo avatar" });
    const radio = (nome: string) => within(dialogo).queryByRole("radio", { name: nome });
    /* "Todos" é opção dos DOIS eixos da coluna: a aba se pede pelo grupo. */
    const filtro = (grupo: string, nome: string) =>
      within(within(dialogo).getByRole("tablist", { name: grupo })).getByRole("tab", { name: nome });

    expect(filtro("Uso", "Livre")).toHaveAttribute("aria-selected", "true");
    expect(radio("Analista de Mercado")).not.toBeInTheDocument();
    expect(radio("Avaliador Crítico")).not.toBeInTheDocument();
    // Desde 05/10 a arte com dono no manifesto não é Livre, mesmo sem ninguém da lista nela.
    expect(radio("Catalisador Criativo")).not.toBeInTheDocument();
    expect(radio("h-007")).toBeInTheDocument();

    const comDono = ARTES.filter((a) => a.agente).length;
    await user.click(filtro("Uso", "Em uso"));
    expect(within(dialogo).getAllByRole("radio")).toHaveLength(comDono);
    expect(within(radio("Analista de Mercado")!).getByText("Atual")).toBeInTheDocument();

    await user.click(filtro("Uso", "Todos"));
    // Todas as artes do manifesto, que o teste de `avatar-library` amarra aos arquivos de `public/`.
    expect(within(dialogo).getAllByRole("radio")).toHaveLength(ARTES.length);
    expect(within(radio("Avaliador Crítico")!).getByText("Em uso")).toBeInTheDocument();
    // A arte de outro agente aparece, com o selo, mas não se escolhe.
    expect(radio("Avaliador Crítico")).toBeDisabled();

    const imagem = () => radio("Avaliador Crítico")!.querySelector("img")!;
    expect(imagem()).toHaveAttribute("src", url("m-004"));
    await user.click(within(dialogo).getByRole("tab", { name: "Corpo" }));
    expect(imagem()).toHaveAttribute("src", "/assets/experts-aira-squad/webp/m-004.webp");
  });

  /* Os dois eixos da coluna se somam, e a busca do cabeçalho corta por cima
     dos dois; o vazio devolve o caminho com "Limpar filtros" (17/09). */
  it("a biblioteca filtra por gênero e por nome, e o vazio limpa os filtros", async () => {
    const user = userEvent.setup();
    renderExplorer({ selection: { kind: "expert", expertId: "e1" }, onSaveAgent: vi.fn() });
    await user.click(screen.getByRole("button", { name: "Editar conteúdo" }));
    await user.click(screen.getByRole("button", { name: "Trocar imagem de Pesquisadora" }));
    const dialogo = await screen.findByRole("dialog", { name: "Defina o novo avatar" });
    const filtro = (grupo: string, nome: string) =>
      within(within(dialogo).getByRole("tablist", { name: grupo })).getByRole("tab", { name: nome });
    const radios = () => within(dialogo).queryAllByRole("radio");

    await user.click(filtro("Uso", "Todos"));
    expect(radios()).toHaveLength(ARTES.length);

    /* O gênero é o `sexo` da arte; o Avaliador Crítico é feminino no acervo. */
    await user.click(filtro("Gênero", "Feminino"));
    const femininos = radios().length;
    expect(femininos).toBeGreaterThan(0);
    expect(femininos).toBeLessThan(ARTES.length);
    expect(within(dialogo).getByRole("radio", { name: "Avaliador Crítico" })).toBeInTheDocument();

    // A busca ignora acento e caixa, e soma ao gênero em vigor.
    await user.click(within(dialogo).getByRole("button", { name: "Buscar" }));
    await user.type(within(dialogo).getByRole("searchbox", { name: "Buscar avatar" }), "critico");
    expect(radios()).toHaveLength(1);
    expect(within(dialogo).getByRole("radio", { name: "Avaliador Crítico" })).toBeInTheDocument();

    // Cruzar com Masculino zera, e o vazio devolve o acervo inteiro.
    await user.click(filtro("Gênero", "Masculino"));
    expect(radios()).toHaveLength(0);
    await user.click(within(dialogo).getByRole("button", { name: "Limpar filtros" }));
    expect(radios()).toHaveLength(ARTES.length);
  });

  it("mostra o botão Editar só quando onEditExpert é fornecido", async () => {
    const user = userEvent.setup();
    const onEditExpert = vi.fn();
    const { unmount } = renderExplorer({
      selection: { kind: "expert", expertId: "e1" },
      onEditExpert,
    });
    await user.click(screen.getByRole("button", { name: "Editar" }));
    expect(onEditExpert).toHaveBeenCalledWith(ANA);
    unmount();

    renderExplorer({ selection: { kind: "expert", expertId: "e1" } });
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
  });

  it("clicar numa habilidade do card de detalhe emite a seleção da habilidade", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer({
      selection: { kind: "expert", expertId: "e1" },
    });
    /* O MESMO método aparece duas vezes na tela desde 08/09: na coluna do
       repertório e no card. Este teste é o do CARD — as colunas são <aside>. */
    const noCard = screen
      .getAllByRole("button", { name: /Skill de Pesquisadora/ })
      .find((botao) => !botao.closest("aside"));
    await user.click(noCard!);
    expect(onSelect).toHaveBeenCalledWith({
      kind: "skill",
      expertId: "e1",
      skillId: "e1-s1",
    });
  });

  it("seleção de habilidade renderiza o doc da habilidade", () => {
    renderExplorer({
      selection: { kind: "skill", expertId: "e1", skillId: "e1-s1" },
    });
    expect(screen.getByText("Carregável sob demanda")).toBeInTheDocument();
    expect(screen.getByText("Pesquisadora / Métodos")).toBeInTheDocument();
  });

  /* Contra a FIXTURE REAL do corpus: é o que faz o método e o dossiê abrirem o
     painel DA BIBLIOTECA (`MethodDetailPanel` / `KnowledgeDocPanel`) em vez do
     `SkillView`. Sem corpus montado o despachante cai no `SkillView` de antes —
     coberto pelo teste logo acima. */
  describe("com o corpus montado", () => {
    /** Agente do corpus: `id` = slug, e é por ele que o vínculo é resolvido. */
    const ANALISTA: Expert = {
      ...EXPERTS[0],
      id: "analista-de-mercado",
      name: "Analista de Mercado",
      skills: [
        {
          id: "market-sizing",
          name: "market-sizing",
          description: "dimensionar",
          icon: "market",
          files: [],
          folders: [],
        },
      ],
      knowledgeIds: [],
    };

    it("seleção de método abre o detalhe do card, não o doc da habilidade", () => {
      render(
        <ComEstudio>
          <AgentsExplorer
            experts={[ANALISTA]}
            selection={{ kind: "skill", expertId: "analista-de-mercado", skillId: "market-sizing" }}
            onSelect={vi.fn()}
            agentTab="agent-expert"
          />
        </ComEstudio>,
      );
      // A barra do CodeBlock com o nome do arquivo é a marca do MethodDetailPanel.
      expect(screen.getByText("market-sizing.md")).toBeInTheDocument();
      /* LEITURA (21/09): o repertório do agente não grava, e o painel não
         desenha o que não pode fazer. Até aqui ele mostrava Salvar e, no
         clique, recusava — e o helper ao lado ainda prometia a gravação. */
      expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reverter" })).not.toBeInTheDocument();
      expect(screen.queryByText(/Salvar vale nesta sessão/)).not.toBeInTheDocument();
      expect(screen.queryByText("Carregável sob demanda")).not.toBeInTheDocument();
    });

    it("seleção de dossiê abre o painel do documento, em leitura e com o Usado por", () => {
      render(
        <ComEstudio>
          <AgentsExplorer
            experts={[ANALISTA]}
            selection={{
              kind: "dossier",
              expertId: "analista-de-mercado",
              docId: "corpus:setor-financeiro/comportamento-pme",
            }}
            onSelect={vi.fn()}
            agentTab="agent-expert"
          />
        </ComEstudio>,
      );
      /* LEITURA (21/09): o dossiê se edita na seção Dossiês, e aqui ele é
         referência do agente — sem renomear, sem Salvar. */
      expect(screen.queryByRole("button", { name: "Salvar" })).not.toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Reverter" })).not.toBeInTheDocument();
      // O menu conta AGENTE — e o vínculo vem do corpus, não da vitrine.
      expect(
        screen.getByRole("button", { name: "Agentes que usam este dossiê" }),
      ).toBeInTheDocument();
    });
  });

  it("seleção de anexo renderiza o preview do artefato com o breadcrumb", () => {
    renderExplorer({
      selection: {
        kind: "artifact",
        expertId: "e1",
        skillId: "e1-s1",
        folder: "Referências",
        file: "exemplo.md",
      },
    });
    expect(screen.getByText("Conteúdo ilustrativo")).toBeInTheDocument();
    expect(
      screen.getByText("Pesquisadora / Skill de Pesquisadora / Referências"),
    ).toBeInTheDocument();
  });

  it("seleção de persona individual renderiza o perfil dela inline", () => {
    renderExplorer({
      agentTab: "agent-persona",
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "1" },
    });
    expect(screen.getByText(PERSONA_USER_RESUMO)).toBeInTheDocument();
    expect(screen.getAllByText(PERSONA_USER_NAME).length).toBeGreaterThan(0);
  });
});

describe("AgentsExplorer — seleções que não resolvem", () => {
  it("expert inexistente cai no emptyState", () => {
    renderExplorer({
      selection: { kind: "expert", expertId: "fantasma" },
      emptyState: <p>escolha um perfil</p>,
    });
    expect(screen.getByText("escolha um perfil")).toBeInTheDocument();
  });

  it("habilidade inexistente no expert cai na visão geral", () => {
    renderExplorer({
      selection: { kind: "skill", expertId: "e1", skillId: "fantasma" },
    });
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
    expect(screen.queryByText("Carregável sob demanda")).not.toBeInTheDocument();
  });

  it("anexo de expert inexistente cai na visão geral", () => {
    renderExplorer({
      selection: {
        kind: "artifact",
        expertId: "fantasma",
        skillId: "e1-s1",
        folder: null,
        file: "Habilidade.md",
      },
    });
    expect(screen.queryByText("Conteúdo ilustrativo")).not.toBeInTheDocument();
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
  });

  /* A pessoa existe, mas não NESTE grupo: o endereço é o par, e um par que
     não resolve não abre a ficha de ninguém. */
  it("persona fora do grupo do endereço cai na visão geral", () => {
    renderExplorer({
      agentTab: "agent-persona",
      selection: { kind: "persona-user", personaGroupId: "fantasma", userId: "1" },
    });
    expect(screen.queryByText(PERSONA_USER_RESUMO)).not.toBeInTheDocument();
    expect(textOutsideTree(PERSONA_USER_NAME)).toBeInTheDocument();
  });

  it("persona individual inexistente no grupo cai na visão geral", () => {
    renderExplorer({
      agentTab: "agent-persona",
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "fantasma" },
    });
    expect(screen.queryByText(PERSONA_USER_RESUMO)).not.toBeInTheDocument();
    expect(textOutsideTree(PERSONA_USER_NAME)).toBeInTheDocument();
  });

  it("seleção de squad (kind alheio a Agentes) cai na visão geral", () => {
    const selection: ExplorerSelection = { kind: "squad", squadId: "sq1" };
    renderExplorer({ selection });
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
  });
});

/**
 * O cabeçalho da seção entra POR DENTRO do explorer (2026-09-08), e ATRAVESSA
 * a largura toda: as colunas de navegação começam ABAIXO dele.
 *
 * Ele já foi irmão do explorer, uma faixa que reservava à esquerda uma célula
 * da largura da navegação — e ela ora sobrava ora faltava, porque a coluna de
 * agentes recolhe em rail e a do repertório vai e vem. A correção foi trazê-lo
 * para dentro; a primeira tentativa o pôs na coluna do CONTEÚDO, com a
 * navegação subindo por fora até o topo, e aí a barra de abas aparecia ao LADO
 * do trilho de avatares em vez de acima. As abas dizem o que a seção inteira
 * mostra, a navegação inclusive, então elas ficam por cima das duas colunas.
 */
describe("AgentsExplorer — o cabeçalho da seção", () => {
  it("atravessa a largura toda, antes da navegação", () => {
    const { container } = renderExplorer({
      header: <div>faixa da seção</div>,
    });
    const faixa = screen.getByText("faixa da seção");

    // não está DENTRO de nenhuma coluna de navegação (elas são <aside>)
    expect(faixa.closest("aside")).toBeNull();

    /* e vem ANTES da primeira delas no documento: é isso que põe a navegação
       ABAIXO dele em vez de ao lado. */
    const colunas = [...container.querySelectorAll("aside")];
    expect(colunas.length).toBeGreaterThan(0);
    expect(
      colunas[0].compareDocumentPosition(faixa) & Node.DOCUMENT_POSITION_PRECEDING,
    ).toBeTruthy();
  });

  it("continua sobre o conteúdo quando um método abre o painel da biblioteca", () => {
    /* O ramo do método troca a área da direita inteira por outro painel. O
       cabeçalho não pode ir junto: ele é da SEÇÃO, não do item aberto. */
    render(
      <ComEstudio>
        <AgentsExplorer
          experts={EXPERTS}
          personas={PERSONAS}
          selection={{ kind: "skill", expertId: "e1", skillId: "e1-s1" }}
          onSelect={vi.fn()}
          agentTab="agent-expert"
          header={<div>faixa da seção</div>}
        />
      </ComEstudio>,
    );
    expect(screen.getByText("faixa da seção")).toBeInTheDocument();
  });

  it("sem header, o explorer segue montando como antes", () => {
    renderExplorer();
    expect(screen.queryByText("faixa da seção")).not.toBeInTheDocument();
  });
});

/* A lista da aba junta duas fontes: o agente do corpus, que tem card e se
   grava, e o da vitrine, que não tem onde um update pousar. Até 21/09 a ficha
   oferecia Editar para os dois, e o Salvar do segundo era descartado em
   silêncio — a tela voltava como se tivesse gravado. */
describe("AgentsExplorer — quem pode ser editado", () => {
  const aberta = { kind: "expert" as const, expertId: "e1" };

  it("sem recorte, todo agente da ficha se edita", () => {
    renderExplorer({ selection: aberta, onSaveAgent: vi.fn() });
    expect(screen.getByRole("button", { name: "Editar conteúdo" })).toBeInTheDocument();
  });

  it("o agente fora do recorte abre a ficha em leitura, sem Editar", () => {
    renderExplorer({
      selection: aberta,
      onSaveAgent: vi.fn(),
      podeAutorarAgente: (expert) => expert.id !== "e1",
    });
    expect(screen.queryByRole("button", { name: "Editar conteúdo" })).not.toBeInTheDocument();
  });
});

/* O repertório é leitura, mas não é beco: leva ao DONO da peça (as seções
   Métodos e Dossiês), como o critério do bloco 5 do plano leva a Métodos. Sem
   isso, quem lê um método aqui teria de trocar de aba e reencontrá-lo à mão. */
describe("AgentsExplorer — o caminho até quem edita", () => {
  const metodoAberto = {
    kind: "skill" as const,
    expertId: "analista-de-mercado",
    skillId: "market-sizing",
  };
  const dossieAberto = {
    kind: "dossier" as const,
    expertId: "analista-de-mercado",
    docId: "corpus:setor-financeiro/comportamento-pme",
  };
  /* O mesmo agente dos testes de repertório acima: um método com slug real do
     acervo (`market-sizing`) e um dossiê do corpus. */
  const ANALISTA_DE_MERCADO: Expert = {
    ...EXPERTS[0],
    id: "analista-de-mercado",
    name: "Analista de Mercado",
    skills: [skill("market-sizing", "market-sizing")],
    knowledgeIds: [],
  };
  const montar = (props: Partial<Parameters<typeof AgentsExplorer>[0]>) =>
    render(
      <ComEstudio>
        <AgentsExplorer
          experts={[ANALISTA_DE_MERCADO]}
          selection={null}
          onSelect={vi.fn()}
          agentTab="agent-expert"
          {...props}
        />
      </ComEstudio>,
    );

  it("o método aberto leva à seção Métodos, pelo slug", async () => {
    const user = userEvent.setup();
    const onEditarMetodo = vi.fn();
    montar({ selection: metodoAberto, onEditarMetodo });

    await user.click(screen.getByRole("button", { name: "Editar em Métodos" }));
    expect(onEditarMetodo).toHaveBeenCalledWith("market-sizing");
  });

  it("o dossiê aberto leva à seção Dossiês, pelo id", async () => {
    const user = userEvent.setup();
    const onEditarDossie = vi.fn();
    montar({ selection: dossieAberto, onEditarDossie });

    await user.click(screen.getByRole("button", { name: "Editar em Dossiês" }));
    expect(onEditarDossie).toHaveBeenCalledWith("corpus:setor-financeiro/comportamento-pme");
  });

  it("sem quem leve, o painel não oferece o caminho", () => {
    montar({ selection: metodoAberto });
    expect(
      screen.queryByRole("button", { name: "Editar em Métodos" }),
    ).not.toBeInTheDocument();
  });
});
