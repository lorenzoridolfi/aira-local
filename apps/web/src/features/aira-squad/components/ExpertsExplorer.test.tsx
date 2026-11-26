import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { ExpertsExplorer } from "./ExpertsExplorer";
import { PERSONA_PROFILE_FILE } from "../lib/persona-profile";
import type { Expert, ExpertSkill, ExplorerSelection } from "../types";
import type { PersonaGroup } from "@/features/synthetic-users/types";

/**
 * Rede de segurança do explorer de Perfis. O componente é um DESPACHANTE: a
 * partir da ExplorerSelection resolve expert/habilidade/persona e decide o
 * que renderizar na área de preview (anexo, habilidade, perfil, persona,
 * emptyState ou a visão geral). Cada teste fixa um ramo desse despacho.
 *
 * O PersonaExplorerModal é stubbado: ele é um dialog responsivo pesado e o
 * contrato aqui é apenas COM QUE props o explorer o abre.
 */

vi.mock("@/features/synthetic-users/components/PersonaExplorerModal", () => ({
  PersonaExplorerModal: ({
    open,
    cluster,
    initialUserId,
    users,
    onOpenChange,
  }: {
    open: boolean;
    cluster: PersonaGroup | null;
    initialUserId?: string;
    users?: { id: string }[];
    onOpenChange: (open: boolean) => void;
  }) =>
    open ? (
      <div data-testid="persona-modal">
        <span data-testid="persona-modal-group">{cluster?.label ?? "sem grupo"}</span>
        <span data-testid="persona-modal-user">{initialUserId ?? "sem persona"}</span>
        <span data-testid="persona-modal-users">{users?.length ?? -1}</span>
        <button type="button" onClick={() => onOpenChange(false)}>
          fechar modal
        </button>
      </div>
    ) : null,
}));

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
  // id real do MOCK_USERS — resolvePersonaUsers cai em TODAS as personas
  // quando a lista fica vazia, o que encheria a árvore.
  persona_ids: ["1"],
};
/** Nome/resumo da persona "1" no MOCK_USERS (fonte do resolvePersonaUsers). */
const PERSONA_USER_NAME = "Ana Carolina Silva";
const PERSONA_USER_RESUMO =
  "Profissional criativa com foco em experiências digitais acessíveis.";

function renderExplorer(props: Partial<Parameters<typeof ExpertsExplorer>[0]> = {}) {
  const onSelect = vi.fn();
  const result = render(
    <ExpertsExplorer
      experts={EXPERTS}
      personaGroups={[PERSONA_GROUP]}
      selection={null}
      onSelect={onSelect}
      profileTab="expert"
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

describe("ExpertsExplorer — visão geral (sem seleção)", () => {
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
    renderExplorer({ profileTab: "stakeholder" });
    expect(screen.getByText("papel de Cliente corporativo")).toBeInTheDocument();
    expect(screen.queryByText("papel de Pesquisadora")).not.toBeInTheDocument();
  });

  it("aba sem nenhum perfil na categoria mostra o vazio de perfis", () => {
    renderExplorer({ experts: [CLIENTE], profileTab: "expert" });
    expect(screen.getByText("Nenhum perfil nesta categoria ainda.")).toBeInTheDocument();
  });

  it('aba "persona" sem grupos mostra o vazio de personas', () => {
    renderExplorer({ personaGroups: [], profileTab: "persona" });
    expect(
      screen.getByText("Nenhuma persona sintética gerada ainda."),
    ).toBeInTheDocument();
  });

  it('aba "persona" abre o modal do grupo pelo card e fecha pelo onOpenChange', async () => {
    const user = userEvent.setup();
    renderExplorer({ profileTab: "persona" });
    expect(screen.queryByTestId("persona-modal")).not.toBeInTheDocument();

    await user.click(textOutsideTree("Corretores de seguros"));
    expect(screen.getByTestId("persona-modal-group")).toHaveTextContent(
      "Corretores de seguros",
    );
    // pelo card não há persona em foco, mas a lista do grupo é resolvida
    expect(screen.getByTestId("persona-modal-user")).toHaveTextContent("sem persona");
    expect(screen.getByTestId("persona-modal-users")).toHaveTextContent("1");

    await user.click(screen.getByRole("button", { name: "fechar modal" }));
    expect(screen.queryByTestId("persona-modal")).not.toBeInTheDocument();
  });

  it("emptyState substitui a visão geral quando nada está selecionado", () => {
    renderExplorer({ emptyState: <p>escolha um perfil</p> });
    expect(screen.getByText("escolha um perfil")).toBeInTheDocument();
    expect(screen.queryByText("papel de Pesquisadora")).not.toBeInTheDocument();
  });
});

describe("ExpertsExplorer — preview do item selecionado", () => {
  it("seleção de expert renderiza o card de detalhe (com descrição)", () => {
    renderExplorer({ selection: { kind: "expert", expertId: "e1" } });
    expect(screen.getByText("descrição longa de Pesquisadora")).toBeInTheDocument();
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
    await user.click(screen.getByRole("button", { name: /Skill de Pesquisadora/ }));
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
    expect(screen.getByText("Pesquisadora / Instrumentos")).toBeInTheDocument();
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

  it("seleção do perfil-completo renderiza o preview do grupo de personas", () => {
    renderExplorer({
      profileTab: "persona",
      selection: {
        kind: "persona-file",
        personaGroupId: "pg1",
        file: PERSONA_PROFILE_FILE,
      },
    });
    expect(screen.getByText("grupo de corretores para teste")).toBeInTheDocument();
  });

  it("seleção de persona individual renderiza o perfil dela inline", () => {
    renderExplorer({
      profileTab: "persona",
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "1" },
    });
    expect(screen.getByText(PERSONA_USER_RESUMO)).toBeInTheDocument();
    expect(screen.getAllByText(PERSONA_USER_NAME).length).toBeGreaterThan(0);
  });
});

describe("ExpertsExplorer — seleções que não resolvem", () => {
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

  it("grupo de personas inexistente cai na visão geral", () => {
    renderExplorer({
      profileTab: "persona",
      selection: {
        kind: "persona-file",
        personaGroupId: "fantasma",
        file: PERSONA_PROFILE_FILE,
      },
    });
    expect(textOutsideTree("Corretores de seguros")).toBeInTheDocument();
  });

  it("persona individual inexistente no grupo cai na visão geral", () => {
    renderExplorer({
      profileTab: "persona",
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "fantasma" },
    });
    expect(screen.queryByText(PERSONA_USER_RESUMO)).not.toBeInTheDocument();
    expect(textOutsideTree("Corretores de seguros")).toBeInTheDocument();
  });

  it("seleção de squad (kind alheio a Perfis) cai na visão geral", () => {
    const selection: ExplorerSelection = { kind: "squad", squadId: "sq1" };
    renderExplorer({ selection });
    expect(screen.getByText("papel de Pesquisadora")).toBeInTheDocument();
  });
});
