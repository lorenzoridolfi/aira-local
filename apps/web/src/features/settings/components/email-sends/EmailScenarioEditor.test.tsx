import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

const { toast, setMessage, resetMessage } = vi.hoisted(() => ({
  toast: { success: vi.fn(), error: vi.fn() },
  setMessage: vi.fn(),
  resetMessage: vi.fn(),
}));
vi.mock("sonner", () => ({ toast }));

const msg = { subject: "s", body_html: "<p>b</p>", cta_label: "c" };
vi.mock("../../hooks/use-email-templates", () => ({
  useEmailTemplates: () => ({
    getMessage: () => ({ ...msg }),
    setMessage,
    resetMessage,
    hasOverride: () => false,
  }),
}));
// Editores pesados (tiptap) — fora do escopo deste teste.
vi.mock("@/components/ui/minimal-tiptap", () => ({
  MinimalTiptapEditor: () => <div data-testid="tiptap" />,
}));
// Input do assunto com onChange real, para conseguir sujar o draft (isDirty)
// e habilitar o botão Salvar (disabled={!isDirty}).
vi.mock("../invite-template/HighlightedField", () => ({
  HighlightedInput: (props: {
    value: string;
    onChange: (e: { target: { value: string } }) => void;
  }) => <input data-testid="subject" value={props.value} onChange={props.onChange} />,
}));

import { EmailScenarioEditor } from "./EmailScenarioEditor";

const scenario = {
  id: "welcome",
  label: "Boas-vindas",
  trigger: "Ao criar a conta.",
  applicableProfiles: [],
} as never;

async function dirtyAndSave() {
  await userEvent.type(screen.getByTestId("subject"), "x");
  await userEvent.click(screen.getByRole("button", { name: "Salvar" }));
}

describe("EmailScenarioEditor — F3 toast falso", () => {
  beforeEach(() => vi.clearAllMocks());

  it("NÃO dispara success quando setMessage rejeita", async () => {
    setMessage.mockRejectedValueOnce(new Error("falhou"));
    render(<EmailScenarioEditor scenario={scenario} locale={"pt-BR" as never} />);
    await dirtyAndSave();
    expect(toast.error).toHaveBeenCalledOnce();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("dispara success quando setMessage resolve", async () => {
    setMessage.mockResolvedValueOnce(undefined);
    render(<EmailScenarioEditor scenario={scenario} locale={"pt-BR" as never} />);
    await dirtyAndSave();
    expect(toast.success).toHaveBeenCalledOnce();
    expect(toast.error).not.toHaveBeenCalled();
  });
});
