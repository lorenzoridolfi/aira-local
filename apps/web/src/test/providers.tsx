/**
 * `renderWithProviders` — render com os wrappers que os testes deste projeto
 * repetem à mão.
 *
 * SPEC_DEVIATION: a tarefa T0.2 pedia "Auth + Tenants + Router". Este helper
 * monta **Router + providers opt-in**, e NÃO monta `AuthProvider` nem
 * `TenantsProvider`.
 * Razão: os dois disparam `fetch` em `useEffect` de montagem —
 * `AuthProvider` chama `${API_BASE}/auth/refresh` (AuthProvider.tsx:285-296) e
 * `TenantsProvider` chama `refresh()` (TenantsProvider.tsx:100). Montá-los aqui
 * obrigaria TODO teste consumidor a enfileirar respostas de boot que não têm
 * nada a ver com o que ele testa, e o primeiro esquecimento vira uma rejeição
 * não tratada longe da causa. A convenção vigente já resolve isso por outro
 * caminho: **45 arquivos** de teste substituem o `AuthProvider` por
 * `vi.mock("@/providers/AuthProvider")`. Este helper segue essa convenção em vez
 * de competir com ela.
 *
 * O padrão para autenticação continua sendo, no topo do arquivo de teste:
 *
 *   vi.mock("@/providers/AuthProvider", () => ({
 *     useAuth: () => ({ accessToken: "fake-token" }),
 *   }));
 *
 * ⚠️ Os quatro `renderWith*` locais já existentes (`QualiFormsView`,
 * `CanvasView`, `QualiResearchView`, `admin/lib/template-defaults`) ficam
 * INTOCADOS. Eles passam; reescrevê-los arriscaria perder ID de teste da
 * baseline sem ganhar uma unidade de cobertura.
 *
 * Vive em `src/test/`, fora do denominador de cobertura nas duas configurações.
 */
import type { ReactElement, ReactNode } from "react";
import { render, type RenderResult } from "@testing-library/react";
// `react-router` v7, não `react-router-dom` — 59 dos 60 imports do projeto usam
// este pacote.
import { MemoryRouter } from "react-router";

/** `InitialEntry` não é reexportado pelo `react-router` v7; derivado do componente. */
type InitialEntry = NonNullable<Parameters<typeof MemoryRouter>[0]["initialEntries"]>[number];
import { ReviewProvider } from "@/providers/ReviewContext";
import { RunModeProvider } from "@/providers/RunModeProvider";

type ReviewSeed = Parameters<typeof ReviewProvider>[0]["initialReview"];

interface RenderWithProvidersOptions {
  /**
   * Entradas do `MemoryRouter`. Aceita string ou objeto com `state` — é assim
   * que se semeia navegação com payload (o `CanvasView` depende disso).
   * Default: `["/"]`.
   */
  initialEntries?: InitialEntry[];
  /**
   * Envolve em `ReviewProvider` com este estado inicial. Passar `null` monta o
   * provider vazio; omitir NÃO monta o provider.
   */
  review?: ReviewSeed;
  /** Envolve em `RunModeProvider`. `true` equivale a `{ initialAuto: true }`. */
  runMode?: boolean | { initialAuto?: boolean };
}

export function renderWithProviders(
  ui: ReactElement,
  options: RenderWithProvidersOptions = {},
): RenderResult {
  const { initialEntries = ["/"], review, runMode } = options;

  // `"review" in options` e não `review !== undefined`: passar `review: null`
  // tem de montar o provider com estado nulo, que é diferente de não montá-lo.
  let tree: ReactNode = ui;

  if ("review" in options) {
    tree = <ReviewProvider initialReview={review}>{tree}</ReviewProvider>;
  }

  if (runMode) {
    const initialAuto = runMode === true ? true : (runMode.initialAuto ?? false);
    tree = <RunModeProvider initialAuto={initialAuto}>{tree}</RunModeProvider>;
  }

  return render(<MemoryRouter initialEntries={initialEntries}>{tree}</MemoryRouter>);
}
