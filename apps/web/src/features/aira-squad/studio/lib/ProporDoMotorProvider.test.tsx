/**
 * O `propor` que a fronteira da autoria publica: o compositor do v4 primeiro
 * (`POST /squad/studio/propose`), o stub de reserva, e a tela sabendo qual dos
 * dois respondeu (`origem`).
 */

import { describe, expect, it, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";

import { apiFetch } from "@/lib/api";
import { loadStudioCorpus } from "./studio-fixture";
import { loadModulosCorpus } from "./modulos";
import type { ProporSquad, SquadProposal } from "../plan/proposal";
import { useProporSquad } from "./propor-context";
import { ProporDoMotorProvider } from "./ProporDoMotorProvider";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));
const sessao = vi.hoisted(() => ({ token: "tok" as string | null }));
vi.mock("@/providers/AuthProvider", () => ({ useAuth: () => ({ accessToken: sessao.token }) }));
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({
    deferred: false,
    customerHeaders: { "x-customer-id": "acme" },
    scopeKey: "acme",
  }),
}));

const corpus = loadStudioCorpus();
const acervo = {
  agents: corpus.agents,
  recipes: corpus.recipes,
  squads: corpus.squads,
  modulos: loadModulosCorpus(),
};
const entrada = {
  objectiveChain: { goal: "", decision: "onde investir", truth: "" },
  description: "",
  context: "",
  anexos: [],
};

async function proporPublicado(): Promise<ProporSquad> {
  let publicado: ProporSquad | null = null;
  function Leitor() {
    publicado = useProporSquad();
    return null;
  }
  render(
    <ProporDoMotorProvider>
      <Leitor />
    </ProporDoMotorProvider>,
  );
  await waitFor(() => expect(publicado).not.toBeNull());
  return publicado!;
}

describe("ProporDoMotorProvider", () => {
  beforeEach(() => {
    vi.mocked(apiFetch).mockReset();
    sessao.token = "tok";
  });

  it("chama o compositor do v4 com o token e o cliente, e a proposta vem do motor", async () => {
    vi.mocked(apiFetch).mockResolvedValue({
      resumo: "Comitê",
      baseadoEm: null,
      assentos: [
        { assento: "a", foco: "", arquetipo: "expert", agente: null, novo: null, motivo: "" },
      ],
      fases: [
        { slug: "s", nome: "Síntese", primitiva: "synthesis", participantes: [], tarefa: "", motivo: "" },
      ],
      entregavel: { template: null, modulos: [], abas: [], motivo: "" },
    });
    const propor = await proporPublicado();

    const [proposta] = (await propor(entrada, acervo)) as SquadProposal[];

    expect(proposta!.origem).toBe("motor");
    const [caminho, opcoes] = vi.mocked(apiFetch).mock.calls[0]!;
    expect(caminho).toBe("/squad/studio/propose");
    expect(opcoes).toMatchObject({
      method: "POST",
      token: "tok",
      headers: { "x-customer-id": "acme" },
    });
  });

  it("sem o motor, cai no stub, e a proposta diz que foi exemplo", async () => {
    /* Sem sessão o compositor nem vai à rede (a rota exige identidade); é a mesma
       reserva de um 502, sem um mock que lança dentro da árvore do React. */
    sessao.token = null;
    const propor = await proporPublicado();

    const [proposta] = (await propor(entrada, acervo)) as SquadProposal[];

    expect(proposta!.origem).toBe("exemplo");
    expect(apiFetch).not.toHaveBeenCalled();
  });
});
