import { act, fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { ConfirmProvider, useConfirm } from "./use-confirm";

/** Botão de teste que dispara confirm() e registra a resposta. */
function ConfirmTrigger({
  onResolve,
  label = "Pedir confirmação",
}: {
  onResolve: (value: boolean) => void;
  label?: string;
}) {
  const confirm = useConfirm();
  return (
    <button
      type="button"
      onClick={async () => {
        const ok = await confirm({
          title: "Tem certeza?",
          confirmLabel: "Sim",
          cancelLabel: "Não",
        });
        onResolve(ok);
      }}
    >
      {label}
    </button>
  );
}

describe("useConfirm", () => {
  it("resolves true when user confirms", async () => {
    const user = userEvent.setup();
    const onResolve = vi.fn();

    render(
      <ConfirmProvider>
        <ConfirmTrigger onResolve={onResolve} />
      </ConfirmProvider>,
    );

    await user.click(screen.getByRole("button", { name: /pedir/i }));
    await user.click(await screen.findByRole("button", { name: "Sim" }));

    expect(onResolve).toHaveBeenCalledWith(true);
  });

  it("resolves false when user cancels", async () => {
    const user = userEvent.setup();
    const onResolve = vi.fn();

    render(
      <ConfirmProvider>
        <ConfirmTrigger onResolve={onResolve} />
      </ConfirmProvider>,
    );

    await user.click(screen.getByRole("button", { name: /pedir/i }));
    await user.click(await screen.findByRole("button", { name: "Não" }));

    expect(onResolve).toHaveBeenCalledWith(false);
  });

  it("resolves previous promise as false when confirm() is called again", async () => {
    const user = userEvent.setup();
    const firstResolve = vi.fn();
    const secondResolve = vi.fn();

    render(
      <ConfirmProvider>
        <ConfirmTrigger onResolve={firstResolve} label="Primeiro" />
        <ConfirmTrigger onResolve={secondResolve} label="Segundo" />
      </ConfirmProvider>,
    );

    await user.click(screen.getByRole("button", { name: "Primeiro" }));
    // Segundo confirm antes do usuário responder ao primeiro. O overlay
    // do AlertDialog intercepta pointer-events, então userEvent não
    // consegue clicar. Usamos fireEvent para disparar o click puro.
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: "Segundo", hidden: true }),
      );
    });

    // O primeiro promise deve ter sido resolvido como false.
    expect(firstResolve).toHaveBeenCalledWith(false);

    // O segundo ainda está pendente — confirma.
    await user.click(await screen.findByRole("button", { name: "Sim" }));
    expect(secondResolve).toHaveBeenCalledWith(true);
  });

  it("resolves pending promise as false on provider unmount", async () => {
    const user = userEvent.setup();
    const onResolve = vi.fn();

    const { unmount } = render(
      <ConfirmProvider>
        <ConfirmTrigger onResolve={onResolve} />
      </ConfirmProvider>,
    );

    await user.click(screen.getByRole("button", { name: /pedir/i }));
    // Desmonta o provider sem o usuário responder.
    await act(async () => {
      unmount();
    });

    expect(onResolve).toHaveBeenCalledWith(false);
  });
});
