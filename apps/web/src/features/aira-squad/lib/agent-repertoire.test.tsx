/**
 * O repertório que o painel da aba Agentes mostra, resolvido contra o acervo do store.
 *
 * O caso que manda aqui é o vínculo SEM arquivo: ele é o dossiê inteiro (D-7 do acervo), e
 * até 23/10 não virava item nenhum — o agente que abre um dossiê todo aparecia sem dossiê.
 */

import { createElement, useEffect, type ReactNode } from "react";
import { describe, expect, it } from "vitest";
import { renderHook, waitFor } from "@testing-library/react";

import { StudioProvider, useStudioStore } from "../studio/lib/studio-store";
import type { StudioAgent, StudioDossier } from "../studio/lib/studio-types";
import type { Expert } from "../types";
import { useAgentRepertoire } from "./agent-repertoire";

const fatia = (slice: string, ordinal: number) => ({
  slice,
  filename: `${slice}.md`,
  ordinal,
  size: 1,
  updatedAt: "",
  sources: [],
});

const SETOR: StudioDossier = {
  slug: "setor",
  name: "Setor",
  description: "",
  origin: "panel",
  updatedAt: "",
  slices: [fatia("regulacao", 1), fatia("mercado", 0)],
};

const agente = (dossierBindings: StudioAgent["dossierBindings"]): StudioAgent => ({
  slug: "ana",
  name: "Ana",
  archetype: "expert",
  description: "",
  model: null,
  persona: "",
  origin: "panel",
  tensions: [],
  methodBindings: [],
  dossierBindings,
});

function comAcervo(agent: StudioAgent) {
  return ({ children }: { children: ReactNode }) => {
    function Semeia() {
      const { dispatch } = useStudioStore();
      useEffect(() => {
        dispatch({ type: "dossiers/loaded", dossiers: [SETOR] });
        dispatch({ type: "agents/loaded", agents: [agent] });
      }, [dispatch]);
      return null;
    }
    return createElement(StudioProvider, null, createElement(Semeia), children);
  };
}

const ANA = { id: "ana" } as Expert;

describe("dossiersOf", () => {
  it("vínculo sem arquivo é o dossiê inteiro, na ordem das fatias", async () => {
    const { result } = renderHook(() => useAgentRepertoire(), {
      wrapper: comAcervo(agente([{ dossierSlug: "setor", files: [], purpose: "", ordinal: 0 }])),
    });
    await waitFor(() =>
      expect(result.current.dossiersOf(ANA).map((d) => d.name)).toEqual(["mercado", "regulacao"]),
    );
  });

  it("vínculo com arquivo segue sendo só aquele arquivo", async () => {
    const { result } = renderHook(() => useAgentRepertoire(), {
      wrapper: comAcervo(
        agente([{ dossierSlug: "setor", files: ["regulacao.md"], purpose: "", ordinal: 0 }]),
      ),
    });
    await waitFor(() =>
      expect(result.current.dossiersOf(ANA).map((d) => d.name)).toEqual(["regulacao"]),
    );
  });
});
