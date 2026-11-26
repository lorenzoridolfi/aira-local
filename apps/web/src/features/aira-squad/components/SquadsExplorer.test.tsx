import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { SquadsExplorer } from "./SquadsExplorer";
import type { Expert, ExpertSkill, ExpertSquad } from "../types";

/**
 * Rede de segurança do explorer de Times. Como o irmão de Perfis, é um
 * DESPACHANTE: da ExplorerSelection resolve time/expert/habilidade e escolhe
 * o que renderizar na área de preview (detalhe do time, anexo, habilidade,
 * perfil, emptyState ou a visão geral). Cada teste fixa um ramo do despacho.
 *
 * Desambiguação com a árvore à esquerda: ela mostra o nome CURTO do time
 * ("Discovery"), a galeria e o detalhe mostram o nome completo ("Time de
 * Discovery"); o card de detalhe do expert mostra a `description`, que a
 * árvore não mostra.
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
const EXPERTS = [ANA, BRUNO];

const SQUAD: ExpertSquad = {
  id: "sq1",
  name: "Time de Discovery",
  mission: "descobrir oportunidades escondidas",
  leadId: "e1",
  leadTitle: "Research lead",
  members: [
    { expertId: "e1", skillIds: ["e1-s1"] },
    { expertId: "e2", skillIds: ["e2-s1"] },
  ],
  keywords: [],
};

function renderExplorer(props: Partial<Parameters<typeof SquadsExplorer>[0]> = {}) {
  const onSelect = vi.fn();
  const result = render(
    <SquadsExplorer
      squads={[SQUAD]}
      experts={EXPERTS}
      selection={null}
      onSelect={onSelect}
      {...props}
    />,
  );
  return { ...result, onSelect };
}

describe("SquadsExplorer — visão geral (sem seleção)", () => {
  it("mostra a galeria de times e emite a seleção ao clicar no card", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer();
    // nome completo = card da galeria; a árvore usa o nome curto
    await user.click(screen.getByText("Time de Discovery"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "squad", squadId: "sq1" });
  });

  it("sem times mostra o vazio do catálogo", () => {
    renderExplorer({ squads: [] });
    expect(screen.getByText("Nenhum squad no catálogo ainda.")).toBeInTheDocument();
  });

  it("emptyState substitui a visão geral quando nada está selecionado", () => {
    renderExplorer({ emptyState: <p>escolha um time</p> });
    expect(screen.getByText("escolha um time")).toBeInTheDocument();
    expect(screen.queryByText("Time de Discovery")).not.toBeInTheDocument();
  });
});

describe("SquadsExplorer — preview do item selecionado", () => {
  it("seleção de time renderiza o detalhe com missão e membros", () => {
    renderExplorer({ selection: { kind: "squad", squadId: "sq1" } });
    expect(screen.getByText("descobrir oportunidades escondidas")).toBeInTheDocument();
    expect(screen.getByText("Experts")).toBeInTheDocument();
  });

  /* O lead na grade de Experts (spec `squads-do-json-na-biblioteca`, SQJSON-21..24).
     `SquadDetail` renderizava só `squad.members`, e o `leadTitle` apenas MARCA um card já
     presente — nunca cria um. Com o lead fora da lista (orquestrador sintético do corpus e
     do adapter do JSON) ele sumia do detalhe. */
  /* Escopado na seção "Experts": o detalhe também renderiza o card do entregável final,
     que é um `card-title` a mais e vem antes da grade. */
  const gradeDeExperts = () => screen.getByText("Experts").closest("section")!;
  const tituloDosCards = () =>
    [...gradeDeExperts().querySelectorAll('[data-slot="card-title"]')].map((el) => el.textContent);

  it("renderiza o lead na grade, em primeiro lugar, mesmo sem ser membro", () => {
    const LEAD = expert("orch:sq1", "Coordenação");
    render(
      <SquadsExplorer
        squads={[{ ...SQUAD, leadId: "orch:sq1" }]}
        experts={[...EXPERTS, LEAD]}
        selection={{ kind: "squad", squadId: "sq1" }}
        onSelect={vi.fn()}
      />,
    );
    // O card do lead vem primeiro e usa o leadTitle no lugar do nome do expert.
    expect(tituloDosCards()).toEqual(["Research lead", "Pesquisadora", "Estrategista"]);
  });

  it("não duplica o lead quando ele também é membro, e mantém a ordem", () => {
    // SQUAD.leadId === "e1", que também está em members: um card só, e à frente.
    renderExplorer({ selection: { kind: "squad", squadId: "sq1" } });
    expect(tituloDosCards()).toEqual(["Research lead", "Estrategista"]);
  });

  it("lead que é membro mostra as habilidades escopadas, não o catálogo inteiro", () => {
    /* Dois renders do MESMO expert, mudando só o escopo do time: com escopo vazio o rodapé
       de habilidades some (`skills.length > 0`), com escopo cheio ele traz dois ícones.
       Comparar os dois evita fixar quantos ícones o card tem de chrome — número que muda
       ao mexer no ExpertCard e transformaria este teste em alarme falso. Conta-se ícone
       porque o nome da habilidade só vive no tooltip, que não abre em teste.

       O discriminante: montar o card do lead do zero (com `skillIds` indefinido) em vez de
       reusar a entrada de `members` ignora o escopo, e os dois renders ficam idênticos. */
    const LEAD = expert("e1", "Pesquisadora", {
      skills: [skill("e1-s1", "Escopada"), skill("e1-s2", "De fora")],
    });
    const iconesComEscopo = (skillIds: string[]) => {
      const { unmount } = render(
        <SquadsExplorer
          squads={[{ ...SQUAD, members: [{ expertId: "e1", skillIds }] }]}
          experts={[LEAD]}
          selection={{ kind: "squad", squadId: "sq1" }}
          onSelect={vi.fn()}
        />,
      );
      const card = gradeDeExperts().querySelector('[data-slot="card"]')!;
      const total = card.querySelectorAll("svg").length;
      unmount();
      return total;
    };
    expect(iconesComEscopo([])).toBeLessThan(iconesComEscopo(["e1-s1", "e1-s2"]));
  });

  it("lead que não resolve na lista de experts não quebra a grade", () => {
    render(
      <SquadsExplorer
        squads={[{ ...SQUAD, leadId: "fantasma" }]}
        experts={EXPERTS}
        selection={{ kind: "squad", squadId: "sq1" }}
        onSelect={vi.fn()}
      />,
    );
    expect(screen.getByText("Pesquisadora")).toBeInTheDocument();
    expect(screen.getByText("Estrategista")).toBeInTheDocument();
    expect(screen.queryByText("Research lead")).not.toBeInTheDocument();
  });

  it("mostra os atalhos do detalhe só quando os callbacks existem", async () => {
    const user = userEvent.setup();
    const onUseSquad = vi.fn();
    const onEditSquad = vi.fn();
    const { unmount } = renderExplorer({
      selection: { kind: "squad", squadId: "sq1" },
      onUseSquad,
      onEditSquad,
    });
    await user.click(screen.getByRole("button", { name: /Usar este squad/ }));
    expect(onUseSquad).toHaveBeenCalledWith("sq1");
    await user.click(screen.getByRole("button", { name: /Editar/ }));
    expect(onEditSquad).toHaveBeenCalledWith(SQUAD);
    unmount();

    renderExplorer({ selection: { kind: "squad", squadId: "sq1" } });
    expect(screen.queryByRole("button", { name: /Usar este squad/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Editar/ })).not.toBeInTheDocument();
  });

  it("clicar num membro do detalhe emite a seleção do expert", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderExplorer({
      selection: { kind: "squad", squadId: "sq1" },
    });
    // o cargo do lead substitui o nome no card compacto do detalhe
    await user.click(screen.getByText("Research lead"));
    expect(onSelect).toHaveBeenCalledWith({ kind: "expert", expertId: "e1" });
  });

  it("seleção de expert renderiza o card de detalhe (com descrição)", () => {
    renderExplorer({ selection: { kind: "expert", expertId: "e2" } });
    expect(screen.getByText("descrição longa de Estrategista")).toBeInTheDocument();
  });

  it("seleção de habilidade renderiza o doc da habilidade", () => {
    renderExplorer({
      selection: { kind: "skill", expertId: "e2", skillId: "e2-s1" },
    });
    expect(screen.getByText("Carregável sob demanda")).toBeInTheDocument();
    expect(screen.getByText("Estrategista / Instrumentos")).toBeInTheDocument();
  });

  it("seleção de anexo renderiza o preview do artefato com o breadcrumb", () => {
    renderExplorer({
      selection: {
        kind: "artifact",
        expertId: "e2",
        skillId: "e2-s1",
        folder: null,
        file: "Habilidade.md",
      },
    });
    expect(screen.getByText("Conteúdo ilustrativo")).toBeInTheDocument();
    // folder null some do breadcrumb
    expect(screen.getByText("Estrategista / Skill de Estrategista")).toBeInTheDocument();
  });
});

describe("SquadsExplorer — seleções que não resolvem", () => {
  it("time inexistente cai no emptyState", () => {
    renderExplorer({
      selection: { kind: "squad", squadId: "fantasma" },
      emptyState: <p>escolha um time</p>,
    });
    expect(screen.getByText("escolha um time")).toBeInTheDocument();
  });

  it("expert inexistente cai na visão geral", () => {
    renderExplorer({ selection: { kind: "expert", expertId: "fantasma" } });
    expect(screen.getByText("Time de Discovery")).toBeInTheDocument();
  });

  it("habilidade inexistente no expert cai na visão geral", () => {
    renderExplorer({
      selection: { kind: "skill", expertId: "e2", skillId: "fantasma" },
    });
    expect(screen.queryByText("Carregável sob demanda")).not.toBeInTheDocument();
    expect(screen.getByText("Time de Discovery")).toBeInTheDocument();
  });

  it("anexo sem expert resolvido cai na visão geral", () => {
    renderExplorer({
      selection: {
        kind: "artifact",
        expertId: "fantasma",
        skillId: "e2-s1",
        folder: null,
        file: "Habilidade.md",
      },
    });
    expect(screen.queryByText("Conteúdo ilustrativo")).not.toBeInTheDocument();
    expect(screen.getByText("Time de Discovery")).toBeInTheDocument();
  });

  it("seleção de persona (kind alheio a Times) cai na visão geral", () => {
    renderExplorer({
      selection: { kind: "persona-user", personaGroupId: "pg1", userId: "1" },
    });
    expect(screen.getByText("Time de Discovery")).toBeInTheDocument();
  });

  it("activeSquadId abre o time na árvore sem selecioná-lo", () => {
    const { onSelect } = renderExplorer({ activeSquadId: "sq1" });
    // membros visíveis = time expandido pela árvore
    expect(screen.getByText("Pesquisadora")).toBeInTheDocument();
    expect(onSelect).not.toHaveBeenCalled();
  });
});
