/**
 * DeliverableWorkshopPanel — readout do workshop de co-criação. @mock
 *
 * O conteúdo é FIXO no módulo (é uma simulação de entregável); o que varia é o
 * cabeçalho, montado a partir do time e dos experts recebidos. Os testes fixam
 * as duas coisas: o cabeçalho reage às props, e cada uma das 5 abas entrega a
 * sua seção — as abas do Radix só montam o conteúdo ATIVO, então percorrê-las
 * é a única forma de exercitar as seções.
 */

import { describe, it, expect } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { DeliverableWorkshopPanel } from "./DeliverableWorkshopPanel";
import type { Expert, ExpertSquad } from "../types";

const skill = (id: string, name: string) => ({
  id,
  name,
  description: "d",
  icon: "synthesis" as const,
  files: [],
  folders: [],
});

const expert = (id: string, name: string): Expert => ({
  id,
  name,
  role: "r",
  description: "d",
  traits: [],
  sexo: "Feminino",
  idade: 35,
  tone: "blue",
  skills: [skill(`${id}-skill`, `Habilidade de ${name}`)],
});

const LEAD = expert("facilitador", "Facilitação de workshop");
const MEMBRO = expert("catalisador-criativo", "Catálise criativa");

const SQUAD: ExpertSquad = {
  id: "squad-innovation-v3",
  name: "Inovação",
  mission: "m",
  leadId: LEAD.id,
  leadTitle: "Research lead",
  keywords: [],
  members: [
    { expertId: LEAD.id, skillIds: [`${LEAD.id}-skill`] },
    { expertId: MEMBRO.id, skillIds: [`${MEMBRO.id}-skill`] },
  ],
};

const renderPanel = (squad = SQUAD, experts = [LEAD, MEMBRO]) =>
  render(<DeliverableWorkshopPanel squad={squad} experts={experts} />);

const abrirAba = async (user: ReturnType<typeof userEvent.setup>, nome: RegExp) =>
  user.click(screen.getByRole("tab", { name: nome }));

describe("DeliverableWorkshopPanel — cabeçalho do documento", () => {
  it("assina com o lead, a habilidade final e os avatares da sessão", () => {
    renderPanel();

    expect(screen.getByText("Habilidade de Facilitação de workshop")).toBeInTheDocument();
    expect(screen.getByText("Facilitação de workshop")).toBeInTheDocument();
    expect(screen.getByText(/2 experts na sessão/)).toBeInTheDocument();
    expect(screen.getAllByRole("img")).toHaveLength(2);
  });

  it("sem lead resolvido, usa a autoria genérica e o título padrão da habilidade", () => {
    renderPanel({ ...SQUAD, leadId: "sumiu" }, [MEMBRO]);

    expect(screen.getByText("Soluções do Workshop")).toBeInTheDocument();
    expect(screen.getByText("o lead do squad")).toBeInTheDocument();
    // Só o membro conhecido entra na faixa de avatares.
    expect(screen.getAllByRole("img")).toHaveLength(1);
  });

  it("o desafio da sessão abre o documento", () => {
    renderPanel();

    expect(screen.getByText(/logística reversa de retornáveis/)).toBeInTheDocument();
  });
});

describe("DeliverableWorkshopPanel — as 5 abas do readout", () => {
  it("abre na Síntese, com o conceito recomendado", () => {
    renderPanel();

    expect(screen.getByText("Conceito recomendado")).toBeInTheDocument();
    expect(screen.getAllByText("Programa de pontos na devolução").length).toBeGreaterThan(0);
  });

  it("Ideias lista o inventário ordenado por potencial", async () => {
    const user = userEvent.setup();
    renderPanel();

    await abrirAba(user, /Ideias/);

    expect(screen.getByText(/Ordenadas pelo potencial avaliado em sessão/)).toBeInTheDocument();
    expect(screen.getByText("Comunidade de retornadores")).toBeInTheDocument();
    expect(screen.getByText("Educação ambiental no ponto de venda")).toBeInTheDocument();
  });

  it("Priorização traz a matriz de impacto x viabilidade", async () => {
    const user = userEvent.setup();
    renderPanel();

    await abrirAba(user, /Priorização/);

    expect(screen.getByText("Matriz de impacto e viabilidade")).toBeInTheDocument();
    // "Impacto" aparece no eixo e na legenda das barras.
    expect(screen.getAllByText("Impacto").length).toBeGreaterThan(0);
    expect(screen.getByText("Ganhos rápidos")).toBeInTheDocument();
  });

  it("Protótipos mostra os 2 conceitos que seguem para validação", async () => {
    const user = userEvent.setup();
    renderPanel();

    await abrirAba(user, /Protótipos/);

    expect(screen.getByText(/Os 2 conceitos do quadrante prioritário/)).toBeInTheDocument();
    expect(screen.getAllByText("Conceito inicial")).toHaveLength(2);
    expect(screen.getAllByText("Hipótese em teste")).toHaveLength(2);
  });

  it("Plano de ação traz o roadmap de 8 semanas", async () => {
    const user = userEvent.setup();
    renderPanel();

    await abrirAba(user, /Plano de ação/);

    expect(screen.getByText("Roadmap de validação")).toBeInTheDocument();
    expect(screen.getByText(/8 semanas até a recomendação final/)).toBeInTheDocument();
  });

  it("trocar de aba desmonta a seção anterior", async () => {
    const user = userEvent.setup();
    renderPanel();
    expect(screen.getByText("Conceito recomendado")).toBeInTheDocument();

    await abrirAba(user, /Plano de ação/);

    expect(screen.queryByText("Conceito recomendado")).not.toBeInTheDocument();
  });
});
