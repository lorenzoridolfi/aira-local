import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExpertsExplorerPanel, ExpertsListPanel, squadShortName } from "./ExpertsExplorerPanel";
import { PERSONA_PROFILE_FILE } from "../lib/persona-profile";
import type { Expert, ExpertSquad, ExpertSkill } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/**
 * Rede de segurança dos dois painéis-árvore (Times e Perfis). Fixa o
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
  // ids reais do MOCK_USERS — resolvePersonaUsers cai em TODAS as personas
  // quando a lista fica vazia, o que encheria a árvore.
  persona_ids: ["1"],
};

describe("squadShortName", () => {
  it('remove o prefixo "Time de" e capitaliza o resto', () => {
    expect(squadShortName("Time de Discovery")).toBe("Discovery");
    expect(squadShortName("time de inovação")).toBe("Inovação");
  });
});

describe("ExpertsExplorerPanel — árvore de Times", () => {
  it("lista o time com a contagem de experts e abre o activeSquadId por padrão", () => {
    render(
      <ExpertsExplorerPanel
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
      <ExpertsExplorerPanel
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

  it("abre o expert, mostra Instrumentos e emite a seleção do expert", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ExpertsExplorerPanel
        squads={[SQUAD]}
        experts={EXPERTS}
        selection={null}
        onSelect={onSelect}
        activeSquadId="sq1"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Pesquisadora/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e1" });
    expect(screen.getByText("Instrumentos")).toBeInTheDocument();
  });

  it("expande o time que contém o expert selecionado fora da árvore", () => {
    render(
      <ExpertsExplorerPanel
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
      <ExpertsExplorerPanel
        squads={[squadComUmaSkill]}
        experts={EXPERTS}
        selection={null}
        onSelect={onSelect}
        activeSquadId="sq1"
      />,
    );
    await user.click(screen.getByRole("button", { name: /Estrategista/ }));
    expect(screen.getByText("Instrumentos")).toBeInTheDocument();
    expect(screen.queryByText("Mapa de valor")).not.toBeInTheDocument();
  });
});

describe("ExpertsListPanel — árvore de Perfis", () => {
  it('aba "expert" lista só os experts (stakeholder fica fora)', () => {
    render(
      <ExpertsListPanel
        experts={EXPERTS}
        profileTab="expert"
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
      <ExpertsListPanel
        experts={EXPERTS}
        profileTab="stakeholder"
        selection={null}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Cliente corporativo")).toBeInTheDocument();
    expect(screen.queryByText("Pesquisadora")).not.toBeInTheDocument();
  });

  it("navega expert → Instrumentos → habilidade → anexo, emitindo cada seleção", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ExpertsListPanel
        experts={[BRUNO]}
        profileTab="expert"
        selection={null}
        onSelect={onSelect}
      />,
    );
    await user.click(screen.getByRole("button", { name: /Estrategista/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e2" });

    await user.click(screen.getByRole("button", { name: /Instrumentos/ }));
    await user.click(screen.getByRole("button", { name: /Mapa de valor/ }));
    expect(onSelect).toHaveBeenCalledWith({ kind: "skill", expertId: "e2", skillId: "e2-s1" });

    // arquivo na raiz da habilidade
    await user.click(screen.getByRole("button", { name: /Habilidade\.md/ }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "artifact",
      expertId: "e2",
      skillId: "e2-s1",
      folder: null,
      file: "Habilidade.md",
    });

    // arquivo dentro de subpasta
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

  it("expande o expert vindo de uma seleção externa (card da visão geral)", () => {
    render(
      <ExpertsListPanel
        experts={[BRUNO]}
        profileTab="expert"
        selection={{ kind: "expert", expertId: "e2" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Instrumentos")).toBeInTheDocument();
  });

  it('aba "persona" lista o grupo, as personas e o perfil completo', async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ExpertsListPanel
        experts={EXPERTS}
        personaGroups={[PERSONA_GROUP]}
        profileTab="persona"
        selection={null}
        onSelect={onSelect}
      />,
    );
    expect(screen.queryByText("Pesquisadora")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Corretores de seguros/ }));
    // o grupo é agrupador puro (sem `source`): abrir não emite seleção
    expect(onSelect).not.toHaveBeenCalled();

    expect(screen.getByText("Ana Carolina Silva")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Ana Carolina Silva/ }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "persona-user",
      personaGroupId: "pg1",
      userId: "1",
    });

    await user.click(screen.getByRole("button", { name: new RegExp(PERSONA_PROFILE_FILE) }));
    expect(onSelect).toHaveBeenCalledWith({
      kind: "persona-file",
      personaGroupId: "pg1",
      file: PERSONA_PROFILE_FILE,
    });
  });

  it("não reemite a seleção ao FECHAR um nó já aberto", async () => {
    const user = userEvent.setup();
    const onSelect = vi.fn();
    render(
      <ExpertsListPanel
        experts={[BRUNO]}
        profileTab="expert"
        selection={null}
        onSelect={onSelect}
        activeExpertId="e2"
      />,
    );
    // já aberto por activeExpertId
    expect(screen.getByText("Instrumentos")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Estrategista/ }));
    expect(onSelect).not.toHaveBeenCalled();
    expect(screen.queryByText("Instrumentos")).not.toBeInTheDocument();
  });

  /**
   * Props RESERVADAS da linha "Perfis" (busca / criar / voltar): estão na API
   * do componente, mas ainda não são renderizadas nem chamadas. Este teste
   * fixa esse contrato — o painel ignora as três. Quando a linha "Perfis" for
   * implementada, este teste deve mudar para afirmar o botão de busca, o de
   * criar e o clique no rótulo "Perfis".
   */
  it("ignora as props reservadas da linha Perfis (searchable / criar / reset)", async () => {
    const user = userEvent.setup();
    const onResetSelection = vi.fn();
    const onCreateExpert = vi.fn();
    render(
      <ExpertsListPanel
        experts={[ANA]}
        profileTab="expert"
        selection={null}
        onSelect={vi.fn()}
        onResetSelection={onResetSelection}
        searchable
        onCreateExpert={onCreateExpert}
      />,
    );
    // nenhuma linha "Perfis", nenhum controle de busca/criar
    expect(screen.queryByText("Perfis")).not.toBeInTheDocument();
    const botoes = screen.getAllByRole("button");
    expect(botoes).toHaveLength(1); // só o próprio expert
    expect(botoes[0]).toHaveTextContent("Pesquisadora");

    await user.click(botoes[0]);
    expect(onResetSelection).not.toHaveBeenCalled();
    expect(onCreateExpert).not.toHaveBeenCalled();
  });

  it("renderiza vazio quando não há nada na aba", () => {
    const { container } = render(
      <ExpertsListPanel experts={[]} profileTab="expert" selection={null} onSelect={vi.fn()} />,
    );
    expect(container.querySelectorAll("button")).toHaveLength(0);
  });
});
