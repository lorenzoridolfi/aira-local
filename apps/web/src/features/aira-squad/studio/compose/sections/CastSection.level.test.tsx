/**
 * A linha da mesa (15/09): ações expostas, nível no menu ⋮.
 *
 * O que se pina:
 *  - cada assento com agente E o orquestrador têm o ⋮ "Nível de raciocínio"
 *    (sem o nome, 15/09 à tarde), com os quatro presets e o da sessão
 *    marcado por padrão;
 *  - só as linhas de agente têm Editar, Substituir e Remover expostos; a do
 *    orquestrador não, porque ele não tem assento;
 *  - escolher grava `members[].level` só daquele assento, ou
 *    `orchestratorLevel`, e não toca no `model` que o YAML declara;
 *  - a linha escreve o nível só quando ele não é o da sessão ("Padrão",
 *    15/09 à noite; era "Nível da sessão");
 *  - o nível é rascunho local — o aviso disso saiu da mesa em 15/09, à
 *    tarde (segue só no bloco do juiz, `QualityGateSection`).
 *
 * O dia em que o motor ler o nível, os casos de gravação passam a afirmar
 * o YAML.
 */

import { useState } from "react";
import { describe, it, expect } from "vitest";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { loadStudioCorpus } from "../../lib/studio-fixture";
import { StudioProvider } from "../../lib/studio-store";
import { CastSection } from "./CastSection";
import type { StudioSquad } from "../../lib/studio-types";

const corpus = loadStudioCorpus();
const alvo = corpus.squads.find((s) => s.recipeSlug === "crisis-committee") ?? corpus.squads[0];
const receita = corpus.recipes.find((r) => r.slug === alvo.recipeSlug)!;
const primeiro = alvo.members[0];
const agente = corpus.agents.find((a) => a.slug === primeiro.agentSlug)!;

let ultimo: StudioSquad = alvo;

function Harness() {
  const [squad, setSquad] = useState<StudioSquad>(alvo);
  ultimo = squad;
  return (
    <CastSection
      squad={squad}
      roles={receita.roles}
      agents={corpus.agents}
      dossiers={corpus.dossiers}
      phases={receita.phases}
      template={receita.readoutTemplate}
      orchestratorTitle={squad.orchestratorTitle}
      onChange={(u) => setSquad((s) => u(s))}
      onChangeRecipe={() => {}}
    />
  );
}

function abrir() {
  return render(
    <StudioProvider>
      <Harness />
    </StudioProvider>,
  );
}

/** A linha se acha pelo NOME visível: texto na do agente, valor do input na
    do orquestrador. Os botões da linha (Substituir/Remover/⋮) não têm
    mais o nome no rótulo — só a linha distingue quem é quem. */
const linhaDo = (nome: string) =>
  (screen.queryByText(nome) ?? screen.getByDisplayValue(nome)).closest("tr")!;

async function escolher(nome: string, nivel: string) {
  const user = userEvent.setup();
  await user.click(within(linhaDo(nome)).getByRole("button", { name: "Nível de raciocínio" }));
  await user.click(await screen.findByRole("menuitemradio", { name: nivel }));
}

describe("CastSection — a linha da mesa", () => {
  it("cada assento E o orquestrador têm o ⋮ do nível, com o da sessão marcado", async () => {
    const user = userEvent.setup();
    abrir();
    const menus = screen.getAllByRole("button", { name: "Nível de raciocínio" });
    expect(menus).toHaveLength(alvo.members.length + 1);

    await user.click(menus[0]);
    const opcoes = await screen.findAllByRole("menuitemradio");
    expect(opcoes.map((o) => o.textContent)).toEqual([
      "Padrão",
      "Rápido",
      "Equilibrado",
      "Profundo",
    ]);
    expect(screen.getByRole("menuitemradio", { name: "Padrão" })).toHaveAttribute(
      "aria-checked",
      "true",
    );
  });

  it("as ações do assento ficam expostas na linha do agente, e não na do orquestrador", () => {
    abrir();

    const doAgente = within(linhaDo(agente.name));
    expect(doAgente.getByRole("button", { name: "Substituir" })).toBeInTheDocument();
    expect(doAgente.getByRole("button", { name: "Remover" })).toBeInTheDocument();
    // Montando o squad não se edita o agente (usuário, 22/09): sem lápis.
    expect(doAgente.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();

    const doOrquestrador = within(linhaDo(alvo.orchestratorTitle));
    expect(doOrquestrador.getAllByRole("button")).toHaveLength(1);
  });

  it("remover tira o agente da mesa num clique, sem confirmação", async () => {
    const user = userEvent.setup();
    abrir();
    await user.click(within(linhaDo(agente.name)).getByRole("button", { name: "Remover" }));
    expect(
      ultimo.members.some((m) => m.role === primeiro.role && m.agentSlug === primeiro.agentSlug),
    ).toBe(false);
  });

  it("o nível do orquestrador grava `orchestratorLevel` e aparece na linha", async () => {
    abrir();
    await escolher(alvo.orchestratorTitle, "Profundo");
    expect(ultimo.orchestratorLevel).toBe("profundo");
    for (const m of ultimo.members) expect(m.level ?? null).toBeNull();
    expect(within(linhaDo(alvo.orchestratorTitle)).getByText("Profundo")).toBeInTheDocument();
  });

  it("escolher um nível grava `members[].level` só daquele assento, sem tocar no modelo", async () => {
    abrir();
    await escolher(agente.name, "Rápido");

    const gravado = ultimo.members.find(
      (m) => m.role === primeiro.role && m.agentSlug === primeiro.agentSlug,
    )!;
    expect(gravado.level).toBe("rapido");
    expect(gravado.model ?? null).toBe(primeiro.model ?? null);
    for (const m of ultimo.members) {
      if (m !== gravado) expect(m.level ?? null).toBeNull();
    }
    expect(within(linhaDo(agente.name)).getByText("Rápido")).toBeInTheDocument();
  });

  it("voltar ao Padrão grava `null` e limpa a linha", async () => {
    abrir();
    await escolher(agente.name, "Equilibrado");
    await escolher(agente.name, "Padrão");
    expect(ultimo.members.every((m) => (m.level ?? null) === null)).toBe(true);
    expect(within(linhaDo(agente.name)).queryByText("Equilibrado")).not.toBeInTheDocument();
  });
});
