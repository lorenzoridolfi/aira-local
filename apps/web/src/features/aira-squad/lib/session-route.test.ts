/**
 * Contrato da URL da sessão (`/canvas/<id>/<aba>`) — CSU-1, CSU-2, CSU-7.
 *
 * Módulo puro: os testes de rota/navegação vivem em `CanvasView.session-route.test.tsx`
 * e `LegacySessionRedirect.test.tsx`.
 */

import { describe, it, expect } from "vitest";
import {
  HUB_TAB_BY_SLUG,
  RESERVED_CANVAS_SEGMENTS,
  SESSION_TAB_SLUG,
  hubTabFromSlug,
  initialSessionTab,
  isSessionId,
  sessionTabPath,
} from "./session-route";

describe("session-route — slugs das abas", () => {
  it("traduz nos dois sentidos", () => {
    expect(SESSION_TAB_SLUG.deliverable).toBe("entregavel");
    expect(SESSION_TAB_SLUG.files).toBe("arquivos");
    expect(HUB_TAB_BY_SLUG.entregavel).toBe("deliverable");
    expect(HUB_TAB_BY_SLUG.arquivos).toBe("files");
  });

  it("hubTabFromSlug: slug ausente ou inválido cai em deliverable (CSU-2)", () => {
    expect(hubTabFromSlug("arquivos")).toBe("files");
    expect(hubTabFromSlug("entregavel")).toBe("deliverable");
    expect(hubTabFromSlug(undefined)).toBe("deliverable");
    expect(hubTabFromSlug("")).toBe("deliverable");
    expect(hubTabFromSlug("xpto")).toBe("deliverable");
    // Nome do tipo interno NÃO é slug válido (a URL é em PT-BR).
    expect(hubTabFromSlug("files")).toBe("deliverable");
  });
});

describe("session-route — sessionTabPath", () => {
  it("monta o path das duas abas", () => {
    expect(sessionTabPath("abc-123", "files")).toBe("/canvas/abc-123/arquivos");
    expect(sessionTabPath("abc-123", "deliverable")).toBe("/canvas/abc-123/entregavel");
  });

  it("faz encode do id — id com caractere de path não vaza segmento", () => {
    expect(sessionTabPath("a b", "files")).toBe("/canvas/a%20b/arquivos");
    expect(sessionTabPath("a/b", "deliverable")).toBe("/canvas/a%2Fb/entregavel");
  });
});

describe("session-route — aba inicial pelo status", () => {
  it("sessão em andamento abre em Arquivos", () => {
    expect(initialSessionTab("running")).toBe("files");
    expect(initialSessionTab("awaiting")).toBe("files");
  });

  it("sessão na fila do tenant abre em Arquivos, como em andamento (FILA-10)", () => {
    expect(initialSessionTab("queued")).toBe("files");
  });

  it("sessão pausada abre em Arquivos: as fases feitas estão ali (PAU-15)", () => {
    expect(initialSessionTab("paused")).toBe("files");
  });

  it("sessão parada abre em Entregável", () => {
    expect(initialSessionTab("done")).toBe("deliverable");
    expect(initialSessionTab("error")).toBe("deliverable");
    expect(initialSessionTab("interrupted")).toBe("deliverable");
    expect(initialSessionTab(undefined)).toBe("deliverable");
  });
});

describe("session-route — segmentos reservados (CSU-7)", () => {
  it("nenhum segmento reservado é id de sessão", () => {
    for (const reserved of RESERVED_CANVAS_SEGMENTS) {
      expect(isSessionId(reserved)).toBe(false);
    }
    // Cobre explicitamente os quatro — a lista não pode encolher sem quebrar isto.
    expect(RESERVED_CANVAS_SEGMENTS.has("triage")).toBe(true);
    expect(RESERVED_CANVAS_SEGMENTS.has("library")).toBe(true);
    expect(RESERVED_CANVAS_SEGMENTS.has("squads")).toBe(true);
    /* "studio" saiu em 01/09 junto com /canvas/studio e VOLTOU em 11/09: o
       Squad Studio tem rota estática própria de novo (`/canvas/studio/*`,
       studio/studio-routes.ts), com o squad opcional na URL. */
    expect(RESERVED_CANVAS_SEGMENTS.has("studio")).toBe(true);
  });

  it("id ausente/vazio não é id de sessão", () => {
    expect(isSessionId(undefined)).toBe(false);
    expect(isSessionId("")).toBe(false);
  });

  it("id de verdade passa", () => {
    expect(isSessionId("abc-123")).toBe(true);
    // Nome parecido com reservado não é reservado (comparação exata).
    expect(isSessionId("squads-2")).toBe(true);
  });
});
