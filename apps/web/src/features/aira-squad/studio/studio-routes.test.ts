import { describe, expect, it } from "vitest";
import {
  STUDIO_NEW_SQUAD_PATH,
  isStudioTab,
  legacyComposePath,
  studioPath,
  studioTabOfSegment,
} from "./studio-routes";

describe("studio-routes", () => {
  it("sem squad, a aba é o segmento; o Workflows não existe e cai na lista", () => {
    expect(studioPath(null)).toBe("/canvas/studio/squads");
    expect(studioPath(null, "workflows")).toBe("/canvas/studio/squads");
    expect(studioPath(null, "agents")).toBe("/canvas/studio/agents");
    expect(studioPath(null, "deliverable")).toBe("/canvas/studio/deliverable");
  });

  it("com squad, a lista é o segmento ausente, o Workflows é `workflow` e as outras abas vêm depois do slug", () => {
    expect(studioPath("comite")).toBe("/canvas/studio/squads/comite/workflow");
    expect(studioPath("comite", "workflows")).toBe("/canvas/studio/squads/comite/workflow");
    expect(studioPath("comite", "squads")).toBe("/canvas/studio/squads/comite");
    expect(studioPath("comite", "dossiers")).toBe("/canvas/studio/squads/comite/dossiers");
  });

  it("`new` é uma porta fixa debaixo de squads, onde um slug nunca a alcança", () => {
    expect(STUDIO_NEW_SQUAD_PATH).toBe("/canvas/studio/squads/new");
  });

  it("só os segmentos conhecidos são aba", () => {
    expect(isStudioTab("agents")).toBe(true);
    expect(isStudioTab("squads")).toBe(true);
    expect(isStudioTab("workflows")).toBe(true);
    expect(isStudioTab("plan")).toBe(false);
    expect(isStudioTab(undefined)).toBe(false);
  });

  it("studioTabOfSegment: com slug, ausente = lista e `workflow` = plano; `squads`/`workflows` não são aba ali", () => {
    expect(studioTabOfSegment("comite", undefined)).toBe("squads");
    expect(studioTabOfSegment("comite", "workflow")).toBe("workflows");
    expect(studioTabOfSegment("comite", "agents")).toBe("agents");
    expect(studioTabOfSegment("comite", "squads")).toBeNull();
    expect(studioTabOfSegment("comite", "workflows")).toBeNull();
    expect(studioTabOfSegment("comite", "plan")).toBeNull();
  });

  it("studioTabOfSegment: sem slug, o segmento é a aba e o Workflows não existe", () => {
    expect(studioTabOfSegment(undefined, undefined)).toBe("squads");
    expect(studioTabOfSegment(undefined, "squads")).toBe("squads");
    expect(studioTabOfSegment(undefined, "dossiers")).toBe("dossiers");
    expect(studioTabOfSegment(undefined, "workflow")).toBeNull();
    expect(studioTabOfSegment(undefined, "workflows")).toBeNull();
  });

  it("a URL antiga do compor vira a do estúdio, e só `?view=deliverable` muda de aba", () => {
    expect(legacyComposePath("comite", null)).toBe("/canvas/studio/squads/comite/workflow");
    expect(legacyComposePath("comite", "plan")).toBe("/canvas/studio/squads/comite/workflow");
    expect(legacyComposePath("comite", "deliverable")).toBe(
      "/canvas/studio/squads/comite/deliverable",
    );
  });
});
