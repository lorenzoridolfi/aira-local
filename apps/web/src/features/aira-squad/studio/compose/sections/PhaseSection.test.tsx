/**
 * "Métodos que as lentes recebem" no cartão da fase (MET-16, 21/10).
 *
 * O que se pina:
 *  - fase com participantes mostra o controle, com Todos · Nenhum · Até N, e
 *    o valor do spec marcado (ausente = Todos);
 *  - fase só do orquestrador (sem participantes) não o mostra;
 *  - trocar a resposta escreve `injectMethods` no spec: `null`, `0` ou N ≥ 1,
 *    e "Até N" começa em 1;
 *  - o teto não aceita menos de 1.
 */

import { useState } from "react";
import { describe, it, expect } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { PhaseSection } from "./PhaseSection";
import type { PhaseSpec, StudioPhase } from "../../lib/studio-types";

const SPEC: PhaseSpec = {
  name: "Leitura",
  primitive: "parallel-inquiry",
  variant: null,
  participants: ["analista"],
  task: "",
  tasks: {},
  rounds: [],
  slots: {},
  gate: null,
  hitl: false,
  artifact: null,
  fields: null,
  inject: null,
  budget: null,
  units: null,
  unit: null,
  unitsFrom: null,
  consolidate: null,
  rationale: {},
};

let ultimo: PhaseSpec = SPEC;

function Harness({ inicial }: { inicial: PhaseSpec }) {
  const [spec, setSpec] = useState<PhaseSpec>(inicial);
  ultimo = spec;
  const phase: StudioPhase = { phaseId: "leitura", ordinal: 0, spec };
  return (
    <PhaseSection
      phase={phase}
      index={2}
      roles={[{ roleId: "analista", archetype: "expert", hint: "", minCount: 1, maxCount: 1, ordinal: 0 }]}
      onChangeSpec={(u) => setSpec((s) => u(s))}
      onRemove={() => {}}
    />
  );
}

const abrir = (over: Partial<PhaseSpec> = {}) => {
  const inicial = { ...SPEC, ...over };
  ultimo = inicial;
  render(<Harness inicial={inicial} />);
};

const grupo = () => screen.getByRole("group", { name: /Métodos da fase 2/ });
const opcao = (nome: string) => within(grupo()).getByRole("radio", { name: nome });
const teto = () => screen.getByRole("spinbutton", { name: /Até quantos métodos/ });

describe("PhaseSection · métodos que as lentes recebem", () => {
  it("com participantes, mostra as três opções e Todos quando o spec não tem a chave", () => {
    abrir();
    expect(screen.getByText("Métodos que as lentes recebem")).toBeInTheDocument();
    expect(grupo()).toBeInTheDocument();
    expect(opcao("Todos")).toHaveAttribute("aria-checked", "true");
    expect(opcao("Nenhum")).toHaveAttribute("aria-checked", "false");
    expect(opcao("Até N")).toHaveAttribute("aria-checked", "false");
    expect(screen.queryByRole("spinbutton", { name: /Até quantos métodos/ })).toBeNull();
  });

  it("sem participantes (só o orquestrador), o controle some", () => {
    abrir({ participants: [] });
    expect(screen.queryByText("Métodos que as lentes recebem")).toBeNull();
    expect(screen.queryByRole("group", { name: /Métodos da fase 2/ })).toBeNull();
  });

  it.each([
    [null, "Todos"],
    [0, "Nenhum"],
    [3, "Até N"],
  ] as const)("o valor %s do spec marca %s", (valor, nome) => {
    abrir({ injectMethods: valor });
    expect(opcao(nome)).toHaveAttribute("aria-checked", "true");
  });

  it("trocar as opções escreve null, 0 ou N no spec, e Até N começa em 1", async () => {
    const user = userEvent.setup();
    abrir({ injectMethods: null });

    await user.click(opcao("Nenhum"));
    expect(ultimo.injectMethods).toBe(0);

    await user.click(opcao("Até N"));
    expect(ultimo.injectMethods).toBe(1);
    expect(teto()).toHaveValue(1);

    fireEvent.change(teto(), { target: { value: "4" } });
    expect(ultimo.injectMethods).toBe(4);
    expect(screen.getByText(/no máximo 4 métodos/)).toBeInTheDocument();

    await user.click(opcao("Todos"));
    expect(ultimo.injectMethods).toBeNull();
    // Os outros campos da fase não mudam com o corte.
    expect(ultimo).toEqual({ ...SPEC, injectMethods: null });
  });

  it("o teto não aceita menos de 1 nem fração", () => {
    abrir({ injectMethods: 2 });
    for (const invalido of ["0", "-3", "1.5"]) {
      fireEvent.change(teto(), { target: { value: invalido } });
      expect(ultimo.injectMethods).toBe(2);
    }
  });
});
