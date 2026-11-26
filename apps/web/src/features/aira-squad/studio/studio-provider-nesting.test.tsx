/**
 * O estúdio tem um <StudioProvider> acima dele na árvore de ROTAS.
 *
 * Por que um teste só para isto: em 23/09/2026 as rotas de `/canvas/studio/*`
 * foram registradas direto sob o `StudioGuard`, que faz o gate e devolve
 * `<Outlet />` — mas NÃO monta o store. A página explodia em
 * "useStudioStore precisa de um <StudioProvider> acima na árvore", e nada
 * apontou o defeito antes do browser: `tsc` não modela contexto de React, e
 * todos os testes do estúdio renderizam os componentes DIRETO, embrulhando o
 * provider à mão — nunca pelo router. O buraco era exatamente este.
 *
 * Quem monta o store é a `AuthoringBoundary`, e ela cobre a biblioteca inteira
 * de propósito: duplicar acontece na prateleira (`/canvas/library/squads`) e o
 * compor é outra rota, então um provider por rota descartaria a cópia no
 * caminho. O segundo caso abaixo prende essa continuidade.
 *
 * ⚠ LIMITE deste teste: ele REPLICA o aninhamento de `App.tsx`, não o importa
 * — mesma convenção (e mesma fraqueza) do `canvas-routes.test.tsx`. Ele prende
 * o INVARIANTE ("o estúdio precisa da fronteira acima") e falha se alguém
 * reaninhar aqui, mas não percebe se a `<Route element={<AuthoringBoundary />}>`
 * sumir do `App.tsx`. Ao mexer nas rotas do estúdio lá, mexa aqui.
 *
 * O elemento das rotas é uma SONDA, não a ComposeView: o que se testa é o
 * aninhamento, e arrastar a tela real traria a fixture do corpus e os hooks de
 * rede sem provar nada a mais.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import { MemoryRouter, Route, Routes } from "react-router";

const ctrl = vi.hoisted(() => ({ canManage: true }));
vi.mock("@/providers/app-role", () => ({
  useCanManageSquad: () => ctrl.canManage,
  useCanEditClientContext: () => false,
}));
/* A fronteira carrega os arquivos do banco (`CargaDosArquivos`), e quem os lê pede o
   token: sem sessão aqui, o token é nulo e a carga não vai à rede. */
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: null }),
}));
/* O `Sugerir squad` que a fronteira publica manda o cliente escolhido no cabeçalho. */
vi.mock("@/providers/TenantProvider", () => ({
  useTenantScope: () => ({ deferred: false, customerHeaders: undefined, scopeKey: "" }),
}));

import { AuthoringBoundary } from "./AuthoringBoundary";
import { StudioGuard } from "./StudioGuard";
import { useStudioStore, useStudioStoreOptional } from "./lib/studio-store";

/* Sonda do ESTÚDIO: pede o store como a ComposeView pede (hook estrito). Sem
   provider acima ela LANÇA — é assim que a falha de 23/09 aparecia. */
function Sonda({ nome }: { nome: string }) {
  const { state } = useStudioStore();
  return (
    <div data-testid="sonda">
      {nome}:{state ? "com-store" : "sem-store"}
    </div>
  );
}

/* Sonda da BIBLIOTECA: o hook OPCIONAL, que é o que a prateleira usa de
   verdade (`lib/agent-repertoire.ts`). A diferença é o contrato: para quem
   não autora, a fronteira é transparente e a ausência do store é ESPERADA —
   se a prateleira pedisse o estrito, o não-autor quebraria ao abrir a
   biblioteca. */
function SondaOpcional({ nome }: { nome: string }) {
  const ctx = useStudioStoreOptional();
  return (
    <div data-testid="sonda">
      {nome}:{ctx ? "com-store" : "sem-store"}
    </div>
  );
}

/* Replica o aninhamento de App.tsx: AuthoringBoundary por cima da biblioteca E
   do estúdio, StudioGuard só por cima do estúdio. */
function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route element={<AuthoringBoundary />}>
          <Route path="canvas/library/squads" element={<SondaOpcional nome="prateleira" />} />
          <Route element={<StudioGuard />}>
            <Route path="canvas/studio/:tab" element={<Sonda nome="estudio" />} />
            <Route path="canvas/studio/squads/:slug/:tab?" element={<Sonda nome="compor" />} />
          </Route>
        </Route>
        <Route path="*" element={<div data-testid="sonda">fora</div>} />
      </Routes>
    </MemoryRouter>,
  );
}

const sonda = async () => (await screen.findByTestId("sonda")).textContent;

describe("aninhamento do StudioProvider nas rotas do estúdio", () => {
  beforeEach(() => {
    ctrl.canManage = true;
  });

  it.each([
    ["/canvas/studio/squads", "estudio"],
    ["/canvas/studio/squads/comite", "compor"],
    ["/canvas/studio/squads/comite/dossiers", "compor"],
  ])("%s tem o store acima na árvore", async (path, nome) => {
    renderAt(path);
    expect(await sonda()).toBe(`${nome}:com-store`);
  });

  /* A continuidade que justifica a fronteira cobrir a biblioteca: se o provider
     morasse só sob o StudioGuard, a prateleira ficaria sem store e a cópia
     criada nela não sobreviveria à navegação até o compor. */
  it("a prateleira da biblioteca divide o MESMO provider com o estúdio", async () => {
    renderAt("/canvas/library/squads");
    expect(await sonda()).toBe("prateleira:com-store");
  });

  /* O outro lado do contrato. Sem a capability o StudioGuard desvia para a
     prateleira, e lá a fronteira é transparente: Outlet puro, sem provider e
     sem baixar o chunk da fixture do corpus. "sem-store" aqui é o ACERTO —
     a AuthoringBoundary não é gate. */
  it("sem a capability, desvia para a prateleira e NÃO monta o provider", async () => {
    ctrl.canManage = false;
    renderAt("/canvas/studio/squads");
    expect(await sonda()).toBe("prateleira:sem-store");
  });
});
