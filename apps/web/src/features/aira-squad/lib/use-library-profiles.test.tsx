/**
 * Suíte do `useLibraryProfiles` (spec `library-perfis-do-crew-data`, T9).
 *
 * ⚠ Monta com `render()` + componente-sonda, NÃO com `renderHook`. Medido na suíte
 * irmã (`use-squad-catalog.test.tsx`): sob `<StrictMode>`, `render()` invoca os
 * efeitos 2x (como o browser) e `renderHook` com wrapper invoca **1x** — o caso de
 * requisição duplicada passaria contra código bugado. Não trocar de helper.
 */

import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, waitFor } from "@testing-library/react";
import { StrictMode } from "react";

import { apiFetch } from "@/lib/api";

import { useLibraryProfiles, type LibraryProfiles } from "./use-library-profiles";
import type { Expert } from "../types";

vi.mock("@/lib/api", () => ({ apiFetch: vi.fn() }));

let token: string | null = "fake-token";
vi.mock("@/providers/AuthProvider", () => ({
  useAuth: () => ({ accessToken: token }),
}));

const apiFetchMock = vi.mocked(apiFetch);

const PROFILES_PATH = "/squad/v1/catalog/profiles";

const PROFILES = [
  { id: "design-thinker", name: "Design Thinker", kind: "expert" },
  { id: "cliente-usuario", name: "Cliente/Usuário", kind: "stakeholder" },
] as unknown as Expert[];

let latest: LibraryProfiles;

function Probe() {
  latest = useLibraryProfiles();
  return null;
}

const tree = (
  <StrictMode>
    <Probe />
  </StrictMode>
);

beforeEach(() => {
  token = "fake-token";
  apiFetchMock.mockReset();
  apiFetchMock.mockImplementation(async () => PROFILES);
});

describe("useLibraryProfiles", () => {
  it("carrega os perfis e expõe no shape do contrato", async () => {
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(latest.profiles.map((p) => p.id)).toEqual(["design-thinker", "cliente-usuario"]);
    expect(latest.error).toBeNull();
    expect(apiFetchMock.mock.calls[0][0]).toBe(PROFILES_PATH);
  });

  it("dispara UMA requisição sob StrictMode (o double-invoke não duplica o pedido)", async () => {
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(apiFetchMock).toHaveBeenCalledTimes(1);
  });

  it("sem sessão ainda, nenhuma leitura sai", () => {
    token = null;
    render(tree);

    expect(apiFetchMock).not.toHaveBeenCalled();
    expect(latest.profiles).toEqual([]);
  });

  it("array vazio tem identidade estável entre renders", async () => {
    apiFetchMock.mockImplementation(async () => {
      throw new Error("500");
    });
    render(tree);
    await waitFor(() => expect(latest.error).not.toBeNull());

    const primeiro = latest.profiles;
    render(tree);
    await waitFor(() => expect(latest.error).not.toBeNull());

    expect(latest.profiles).toBe(primeiro);
  });

  it("falha vira Error, não string", async () => {
    apiFetchMock.mockImplementation(async () => {
      throw new Error("catálogo indisponível");
    });
    render(tree);
    await waitFor(() => expect(latest.loading).toBe(false));

    expect(latest.error).toBeInstanceOf(Error);
    expect(latest.error?.message).toContain("catálogo indisponível");
    expect(latest.profiles).toEqual([]);
  });
});
