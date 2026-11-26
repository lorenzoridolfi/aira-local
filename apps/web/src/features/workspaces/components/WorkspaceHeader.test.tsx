/**
 * Rede do gatilho de configurações do header.
 *
 * O nome do espaço é clicável e abre as configurações. Antes era um
 * `<div role="button">` com `tabIndex` e handler próprio de Enter/Espaço;
 * agora é um `<button>` nativo. O que precisa continuar valendo é o
 * comportamento observável: ele é UM botão acessível pelo nome do espaço,
 * dispara `onOpenSettings` no clique e no Enter — uma vez só por acionamento
 * (o handler manual de teclado somado ao clique nativo dispararia dobrado).
 */

import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { WorkspaceHeader } from "./WorkspaceHeader";

vi.mock("@/components/shared/TenantSwitcher", () => ({
  TenantSwitcher: () => null,
}));

function renderHeader(onOpenSettings?: () => void) {
  return render(
    <WorkspaceHeader
      name="Espaço MJV"
      color="#123456"
      isKnowledgePanelOpen={false}
      onToggleKnowledgePanel={vi.fn()}
      isChatPanelOpen={false}
      onToggleChatPanel={vi.fn()}
      onOpenSettings={onOpenSettings}
    />,
  );
}

describe("WorkspaceHeader — gatilho de configurações", () => {
  it("expõe o nome do espaço como botão e abre as configurações no clique", async () => {
    const onOpenSettings = vi.fn();
    renderHeader(onOpenSettings);

    await userEvent.click(screen.getByRole("button", { name: /Espaço MJV/ }));
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });

  it("abre pelo Enter, e só uma vez por acionamento", async () => {
    const onOpenSettings = vi.fn();
    renderHeader(onOpenSettings);

    const trigger = screen.getByRole("button", { name: /Espaço MJV/ });
    trigger.focus();
    await userEvent.keyboard("{Enter}");
    expect(onOpenSettings).toHaveBeenCalledTimes(1);
  });
});
