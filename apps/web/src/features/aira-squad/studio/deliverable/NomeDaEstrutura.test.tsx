/**
 * O nome da estrutura (26/10; do SQUAD desde 29/10): no topo da coluna Estrutura, a
 * estrutura em uso se renomeia como a aba, pelo lápis do hover ou pelo duplo clique,
 * e o nome grava no squad (`deliverableNome`) e vale no título, na trilha e na
 * coluna. Em branco, volta ao genérico. Os outros templates, e o estúdio sem squad,
 * só leem o nome: o template é o ponto de partida, e o nome é da estrutura do squad.
 */

import { useState } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { loadModulosCorpus } from "../lib/modulos";
import { loadStudioCorpus } from "../lib/studio-fixture";
import type { StudioSquad } from "../lib/studio-types";
import { DeliverableView } from "./DeliverableView";

/* A lista de templates do banco (`useTemplatesDoBanco`) e o SourceChip dos módulos leem a
   sessão; aqui não há rede: a lista fica `null` (nada bloqueado) e a sessão é um dublê. */
vi.mock("../lib/use-templates-do-banco", () => ({ useTemplatesDoBanco: () => null }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: "fake-token" }) }));
vi.mock("@/providers/TenantProvider", () => ({ useTenant: () => ({ currentTenantId: null }) }));

const corpus = loadModulosCorpus();
const studio = loadStudioCorpus();
const crise = studio.squads.find((s) => s.recipeSlug === "crisis-committee")!;
const processo = studio.recipes.find((r) => r.slug === "crisis-committee")!;
const semEscolha: StudioSquad = { ...crise, deliverableModules: undefined, deliverableTabs: undefined };

let ultimo: StudioSquad;

/* O estado mora aqui, como no `DeliverableView.test.tsx`: o que a vista grava é o que
   `ultimo` mostra. */
function Harness({ inicial }: { inicial: StudioSquad }) {
  const [squad, setSquad] = useState(inicial);
  ultimo = squad;
  return (
    <DeliverableView
      squad={squad}
      recipe={processo}
      agents={studio.agents}
      corpus={corpus}
      onChangeSquad={(f) => setSquad((s) => f(s))}
    />
  );
}

const abrir = (squad: StudioSquad = semEscolha) => render(<Harness inicial={squad} />);

const coluna = () => screen.getByRole("complementary", { name: /^Grupos de/ });
const abrirColuna = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(within(coluna()).getByRole("button", { name: "Expandir" }));

describe("o nome da estrutura", () => {
  it("o lápis abre o campo, o Enter grava no squad, e o nome novo vale no título, na trilha e na coluna", async () => {
    const user = userEvent.setup();
    abrir();
    expect(screen.getByRole("heading", { name: "Mapa de impactos" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Renomear a estrutura" }));
    const campo = screen.getByRole("textbox", { name: "Nome da estrutura" });
    await user.clear(campo);
    await user.type(campo, "Impactos da crise{Enter}");
    expect(ultimo.deliverableNome).toBe("Impactos da crise");
    expect(screen.getByRole("heading", { name: "Impactos da crise" })).toBeInTheDocument();
    // A trilha ("13 templates / Impactos da crise") e a coluna da esquerda acompanham.
    expect(screen.getAllByText("Impactos da crise").length).toBeGreaterThan(1);
    await abrirColuna(user);
    expect(within(coluna()).getAllByText("Impactos da crise").length).toBeGreaterThan(0);
    expect(within(coluna()).queryByText("Mapa de impactos")).not.toBeInTheDocument();
  });

  it("o nome gravado no squad abre com a estrutura, no lugar do genérico", () => {
    abrir({ ...semEscolha, deliverableNome: "Impactos da crise" });
    expect(screen.getByRole("heading", { name: "Impactos da crise" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Mapa de impactos" })).not.toBeInTheDocument();
  });

  it("o duplo clique no nome também abre o campo, e o Esc desiste sem gravar", async () => {
    const user = userEvent.setup();
    abrir();
    await user.dblClick(screen.getByRole("heading", { name: "Mapa de impactos" }));
    const campo = screen.getByRole("textbox", { name: "Nome da estrutura" });
    await user.type(campo, " editado{Escape}");
    expect(screen.getByRole("heading", { name: "Mapa de impactos" })).toBeInTheDocument();
    expect(ultimo.deliverableNome).toBeUndefined();
  });

  it("em branco, o nome volta ao genérico do template", async () => {
    const user = userEvent.setup();
    abrir({ ...semEscolha, deliverableNome: "Impactos da crise" });
    await user.click(screen.getByRole("button", { name: "Renomear a estrutura" }));
    const campo = screen.getByRole("textbox", { name: "Nome da estrutura" });
    await user.clear(campo);
    await user.type(campo, "  {Enter}");
    expect(ultimo.deliverableNome).toBeNull();
    expect(screen.getByRole("heading", { name: "Mapa de impactos" })).toBeInTheDocument();
  });

  /* O nome é da estrutura do squad: um template que não está em uso é só o ponto de
     partida, e o nome dele é o genérico, sem lápis. */
  it("um template que não está em uso não se renomeia, e perdeu a frase do Usar neste squad", async () => {
    const user = userEvent.setup();
    abrir();
    await abrirColuna(user);
    await user.click(within(coluna()).getAllByRole("button", { name: /^Mural de ideias/ })[0]);
    expect(screen.getByRole("heading", { name: "Mural de ideias" })).toBeInTheDocument();
    expect(screen.queryByText("Use este template neste squad para editar a estrutura.")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renomear a estrutura" })).not.toBeInTheDocument();
    await user.dblClick(screen.getByRole("heading", { name: "Mural de ideias" }));
    expect(screen.queryByRole("textbox", { name: "Nome da estrutura" })).not.toBeInTheDocument();
  });

  it("sem squad aberto não há lápis: a biblioteca só lê", async () => {
    const user = userEvent.setup();
    render(
      <DeliverableView squad={null} recipe={null} agents={studio.agents} corpus={corpus} onChangeSquad={() => {}} />,
    );
    await abrirColuna(user);
    await user.click(within(coluna()).getAllByRole("button", { name: /^Mapa de impactos/ })[0]);
    expect(screen.getByRole("heading", { name: "Mapa de impactos" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Renomear a estrutura" })).not.toBeInTheDocument();
  });
});
