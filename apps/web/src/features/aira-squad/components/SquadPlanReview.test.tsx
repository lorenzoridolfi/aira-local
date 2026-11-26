import { describe, it, expect, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { SquadPlanReview } from "./SquadPlanReview";
import { NOT_PROVIDED } from "../lib/not-provided";
import type { Expert, ExpertSkill, ExpertSquad } from "../types";

/* Duas decisões por linha do plano, ambas com ordem de precedência própria:
   1. o nome exibido — o lead mostra o CARGO, exceto quando o cargo é o
      sentinela "não previsto", em que volta a mostrar o nome do expert;
   2. o canto direito — entregável final (só o lead), nada em modo informativo,
      switch no resto. */

const skill = (id: string, name: string): ExpertSkill => ({
  id,
  name,
  description: `Descrição de ${name}`,
  icon: "analysis",
  files: [],
  folders: [],
});

const expert = (id: string, name: string, skills: ExpertSkill[]): Expert => ({
  id,
  name,
  role: `Papel de ${name}`,
  description: "",
  traits: [],
  sexo: "Feminino",
  idade: 30,
  tone: "blue",
  skills,
});

const LEAD = expert("e-lead", "Pesquisa de mercado", [skill("s-final", "Relatório final")]);
const MEMBRO = expert("e-membro", "Análise de dados", [skill("s-proc", "Planilha")]);
const EXPERTS = [LEAD, MEMBRO];

const squad = (leadTitle: string): ExpertSquad => ({
  id: "sq-1",
  name: "Squad de teste",
  mission: "",
  leadId: LEAD.id,
  leadTitle,
  members: [
    { expertId: LEAD.id, skillIds: ["s-final"] },
    { expertId: MEMBRO.id, skillIds: ["s-proc"] },
  ],
  keywords: [],
});

function renderPlan(leadTitle: string, readOnly = false) {
  return render(
    <SquadPlanReview
      squad={squad(leadTitle)}
      experts={EXPERTS}
      memberIds={[LEAD.id, MEMBRO.id]}
      activeIds={[LEAD.id, MEMBRO.id]}
      onToggleExpert={vi.fn()}
      onAddExpert={vi.fn()}
      readOnly={readOnly}
    />,
  );
}

describe("SquadPlanReview — nome exibido na linha do expert", () => {
  it("lead com cargo definido mostra o CARGO no lugar do nome", () => {
    renderPlan("Research lead");

    expect(screen.getByText("Research lead")).toBeInTheDocument();
    expect(screen.queryByText(LEAD.name)).not.toBeInTheDocument();
  });

  it("lead com cargo 'não previsto' cai de volta pro nome do expert", () => {
    renderPlan(NOT_PROVIDED);

    expect(screen.getByText(LEAD.name)).toBeInTheDocument();
    expect(screen.queryByText(NOT_PROVIDED)).not.toBeInTheDocument();
  });

  it("lead com cargo vazio (sem lead title) também mostra o nome do expert", () => {
    renderPlan("");

    expect(screen.getByText(LEAD.name)).toBeInTheDocument();
  });

  it("expert que não é lead sempre mostra o próprio nome", () => {
    renderPlan("Research lead");

    expect(screen.getByText(MEMBRO.name)).toBeInTheDocument();
  });
});

describe("SquadPlanReview — canto direito da linha", () => {
  it("a linha do lead traz o entregável final e nenhum switch", () => {
    renderPlan("Research lead");

    expect(screen.getByText("Relatório final")).toBeInTheDocument();
    expect(screen.queryByLabelText(`Desativar ${LEAD.name}`)).not.toBeInTheDocument();
  });

  it("a linha de quem não é lead traz o switch de participação", () => {
    renderPlan("Research lead");

    expect(screen.getByLabelText(`Desativar ${MEMBRO.name}`)).toBeInTheDocument();
  });

  it("em modo informativo o switch some, mas o entregável do lead permanece", () => {
    renderPlan("Research lead", true);

    expect(screen.getByText("Relatório final")).toBeInTheDocument();
    expect(screen.queryByLabelText(`Desativar ${MEMBRO.name}`)).not.toBeInTheDocument();
  });
});
